# 🧭 Trip Planner

A small self-hosted website for planning a group trip. One Docker container, one SQLite file, no external accounts.

**Features**

- **Overview**: trip name, dates, a countdown ("23 days to go", or "Day 3 of 7" during the trip), quick stats, what's coming up and trip notes.
- **Daily schedule**: one card per day of the trip. Each day can have a theme, plus timed or "anytime" items with a category, location (links to Google Maps), booking link and notes. You can export everything to your calendar as `.ics`.
- **Mood board**: a masonry board of uploaded images, image links, web links and sticky notes. You can drag and drop or paste images straight onto the page.
- **Food map**: an OpenStreetMap map of places to eat. Add a place by clicking the map, searching by name or address, or pasting a Google Maps link. Each place gets a status (want to try / booked / been there / not for us), a type, price, star rating and notes, and you can filter by status and type.
- **Ideas**: anyone can suggest ideas, everyone votes, and the winners can be pushed onto the schedule with one click.
- **Packing list**: a shared list plus one list per person, with progress bars.
- **Budget**: log who paid what and who it's split between. Shows totals per category, balances, and the fewest transfers needed to settle up.
- **Users**: editors can change everything. Viewers (say, the family back home) can only look.
- Open tabs pick up other people's changes every few seconds.

## Quick start (Docker)

```bash
cp .env.example .env      # then edit USERS and passwords
docker compose up -d --build
```

Open <http://localhost:3000>. All data (database and uploaded images) lives in `./data`, so back up that folder.

### Configuration (`.env`)

| Variable | Meaning |
|---|---|
| `USERS` | `name:password[:role]`, comma separated. The role is `editor` (default) or `viewer`. Example: `alice:pw1,bob:pw2,mum:pw3:viewer` |
| `READ_ACCESS` | `private` (default): you must log in to see anything. `public`: anyone with the link can view, and only editors can edit. |
| `TRAVELLERS` | Optional list of names for the budget split and packing lists. Defaults to all editors. |
| `SESSION_SECRET` | Optional secret for signing login cookies. If unset, one is generated and stored in `data/`. |
| `SESSION_DAYS` | How long a login lasts (default 30). |
| `TUNNEL_TOKEN` | Cloudflare Tunnel token (see below). |

Changing `USERS` and restarting takes effect immediately. A removed user is logged out everywhere.

## Exposing it with Cloudflare Tunnel

**Option A: cloudflared in the same compose file (easiest)**

1. In the Cloudflare dashboard go to **Zero Trust → Networks → Tunnels → Create a tunnel** (type *Cloudflared*).
2. Copy the tunnel token into `.env` as `TUNNEL_TOKEN=...`.
3. In the tunnel's **Public Hostname** tab, add e.g. `trip.example.com` → service `http://trip:3000`.
4. Start both containers:

   ```bash
   docker compose --profile tunnel up -d --build
   ```

**Option B: you already run cloudflared somewhere.** Point a public hostname at `http://<docker-host>:3000`. If cloudflared runs on the same host, keep the `127.0.0.1:3000` port mapping. If it runs elsewhere, change the mapping to `"3000:3000"`.

**Optional extra lock:** put a Cloudflare Access application (email one-time PIN) in front of the hostname, so only invited emails reach the login page at all.

The app trusts `X-Forwarded-*` headers. Cookies are marked `Secure` automatically when served over HTTPS through the tunnel.

## Running without Docker

Requires Node 22.13+ (it uses the built-in `node:sqlite`, so there are no native modules to compile).

```bash
npm install
USERS=me:secret npm start      # http://localhost:3000
```

## Under the hood

- `server.js`: Express API, cookie auth, uploads, `.ics` export
- `db.js`: SQLite schema (`data/trip.db`)
- `public/`: plain HTML, CSS and JS frontend, no build step. Leaflet is served locally from `node_modules`.
- Map tiles come from OpenStreetMap and place search from Nominatim, both called directly from the browser.

**Backups:** `data/trip.db` plus `data/uploads/`. Copying the folder while the app is stopped is the safest option.
