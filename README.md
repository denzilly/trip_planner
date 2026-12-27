# 🧭 Trip Planner

A small self-hosted website for planning a group trip. One Docker container, one SQLite file, no external accounts.

**Features**

- **Accounts and trips**: anyone can sign up, create trips, and invite people with a link (`/join/…`). Opening the link lets them sign up or log in and join. Each person sees their own list of trips.
- **Days** (a trip's main page): one card per day of the trip, with sections for 🏨 **Stay**, 🎟 **Activities**, 🍽 **Food** and 🔗 **Links & details**. A stay runs from check-in to check-out and shows on every night in between. Each entry can have a time, an address (links to Google Maps), a link, a booking reference and notes. Flights show on the day they depart. Attach files (tickets, PDFs, photos, up to 15 MB each) to any day; only trip members can open them. A **Collapse past days** switch folds days that are over down to their header (each one can still be opened); it's remembered in your browser. Everything can be exported to your calendar as `.ics`.
- **Flights**: flight number, route, local departure and arrival times, booking reference, who's on the flight, plus a link and notes.
- **To-do**: a shared list of things to sort out, each with an optional person, due date and trip day. Tagged with a day, a to-do also shows on that day until it's done. Overdue and upcoming items are highlighted, a **Mine** filter shows what's assigned to you, and ticked items record who finished them.
- **Mood board**: a masonry board of uploaded images, image links, web links and sticky notes. You can drag and drop or paste images straight onto the page.
- **Food**: a grid of dishes you want to eat, each with a picture and optionally where to get it, a link and notes. Everyone marks dishes as eaten for themselves, with a score out of 5. "Plan a meal" puts a dish on a day.
- **Ideas**: suggest ideas, vote on them, and put the winners on a day.
- **Packing list**: a shared list plus one list per trip member.
- **Budget**: log who paid what and who it's split between. Shows totals, balances, and the fewest transfers needed to settle up.
- Every trip member can edit everything. The owner can also rename or delete the trip, remove people, and make a new invite link (which stops the old one working).
- Open tabs pick up other people's changes every few seconds.

## Quick start (Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

Open <http://localhost:3000> and create an account. All data (database, uploaded images and files) lives in `./data`, so back up that folder.

### Configuration (`.env`)

| Variable | Meaning |
|---|---|
| `SIGNUPS` | `open` (default): anyone who can reach the site can create an account. `invite`: only people holding a trip invite link can sign up. The first account is always allowed. |
| `SESSION_SECRET` | Optional secret for signing login cookies. If unset, one is generated and stored in `data/`. |
| `SESSION_DAYS` | How long a login lasts (default 30). |
| `TUNNEL_TOKEN` | Cloudflare Tunnel token (see below). |

If the site is reachable from the internet, consider `SIGNUPS=invite`.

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
npm start      # http://localhost:3000
```

## Resetting a password

There's no email-based reset. Instead, an admin with shell access to the server runs:

```bash
docker exec -it trip-planner node reset-password.js          # list accounts
docker exec -it trip-planner node reset-password.js bart     # set a new password (asks twice, input hidden)
```

Without Docker, use `npm run reset-password -- bart`. The change takes effect immediately, with no restart needed. Browsers already logged in to that account stay logged in. To sign everyone out, change `SESSION_SECRET` (or delete `data/.session-secret`) and restart.

## Under the hood

- `server.js`: Express API, accounts (scrypt-hashed passwords, signed session cookie), trips and invites, uploads, `.ics` export
- `db.js`: SQLite schema (`data/planner.db`). Every table except `users` is scoped to a trip.
- `public/`: plain HTML, CSS and JS frontend, no build step.

**Backups:** `data/planner.db` plus `data/uploads/`. Copying the folder while the app is stopped is the safest option.
