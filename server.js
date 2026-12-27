'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { db, DATA_DIR } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const SESSION_DAYS = Number(process.env.SESSION_DAYS) || 30;
const SECURE_COOKIE = (process.env.SECURE_COOKIE || 'auto').toLowerCase();
// "open": anyone can create an account. "invite": only people holding a trip invite link
// can sign up (the very first account is always allowed).
const SIGNUPS = (process.env.SIGNUPS || 'open').toLowerCase() === 'invite' ? 'invite' : 'open';

// ---------- passwords ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored || DUMMY_HASH).split('$');
  const got = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ---------- sessions (stateless signed cookie) ----------
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(DATA_DIR, '.session-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, s, { mode: 0o600 });
    return s;
  }
}
const SECRET = loadSecret();
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');

function makeToken(userId) {
  const payload = Buffer.from(JSON.stringify({ u: userId, exp: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
const userById = db.prepare('SELECT id, name FROM users WHERE id = ?');
function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (exp < Date.now()) return null;
    return userById.get(u) || null; // deleted users lose access immediately
  } catch {
    return null;
  }
}
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isSecure(req) {
  if (SECURE_COOKIE === 'true') return true;
  if (SECURE_COOKIE === 'false') return false;
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}
function setSession(req, res, value, maxAgeSec) {
  const parts = [`trip_session=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (isSecure(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// ---------- per-trip change counter so open browsers can refresh ----------
const revisions = new Map();
const rev = (tid) => revisions.get(tid) || 1;
const bump = (tid) => revisions.set(tid, rev(tid) + 1);

// ---------- app ----------
const app = express();
app.set('trust proxy', true); // behind cloudflared / reverse proxy
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  req.user = readToken(parseCookies(req.headers.cookie).trip_session);
  next();
});

// CSRF guard: state-changing requests must come from our own origin.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'Bad origin' });
    } catch {
      return res.status(403).json({ error: 'Bad origin' });
    }
  }
  next();
});

const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Please log in' }));

// ---------- field validation ----------
const clip = (v, n = 2000) => String(v ?? '').slice(0, n);
const types = {
  str: (v) => clip(v, 500).trim(),
  text: (v) => clip(v, 10000),
  date: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''),
  time: (v) => (/^\d{2}:\d{2}$/.test(v) ? v : ''),
  num: (v) => (Number.isFinite(Number(v)) ? Number(v) : 0),
  int: (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0),
  bool: (v) => (v ? 1 : 0),
  url: (v) => {
    const s = clip(v, 2000).trim();
    return /^https?:\/\//i.test(s) ? s : '';
  },
  color: (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#fde68a'),
  json: (v) => JSON.stringify(Array.isArray(v) ? v.map((x) => clip(x, 100)).slice(0, 50) : []),
  kind: (v) => (['stay', 'activity', 'food', 'info'].includes(v) ? v : 'activity'),
};

// ---------- auth routes ----------
const attempts = new Map(); // ip -> { n, until }
function rateLimited(req, res) {
  const a = attempts.get(req.ip);
  if (a && a.until > Date.now()) { res.status(429).json({ error: 'Too many attempts, try again in a minute' }); return true; }
  return false;
}
function noteFailure(req) {
  const a = attempts.get(req.ip) || { n: 0, until: 0 };
  a.n += 1;
  if (a.n >= 5) { a.n = 0; a.until = Date.now() + 60_000; }
  attempts.set(req.ip, a);
}

app.post('/api/signup', (req, res) => {
  if (rateLimited(req, res)) return;
  const { username = '', password = '', invite = '' } = req.body || {};
  const name = String(username).trim();
  if (!/^[\p{L}\p{N} _.'-]{2,30}$/u.test(name)) return res.status(400).json({ error: 'Pick a name of 2–30 letters, numbers or spaces' });
  if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (SIGNUPS === 'invite') {
    const anyUser = db.prepare('SELECT 1 FROM users LIMIT 1').get();
    const validInvite = invite && db.prepare('SELECT 1 FROM trips WHERE invite_code = ?').get(String(invite));
    if (anyUser && !validInvite) {
      noteFailure(req);
      return res.status(403).json({ error: 'Sign-up is by invite only. Open the invite link a friend sent you.' });
    }
  }
  if (db.prepare('SELECT 1 FROM users WHERE name = ?').get(name)) return res.status(409).json({ error: 'That name is taken' });
  const info = db.prepare('INSERT INTO users (name, pass) VALUES (?, ?)').run(name, hashPassword(String(password)));
  setSession(req, res, makeToken(Number(info.lastInsertRowid)), SESSION_DAYS * 86400);
  res.status(201).json({ id: Number(info.lastInsertRowid), name });
});

app.post('/api/login', (req, res) => {
  if (rateLimited(req, res)) return;
  const { username = '', password = '' } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE name = ?').get(String(username).trim());
  const ok = checkPassword(String(password), user?.pass);
  if (!user || !ok) {
    noteFailure(req);
    return res.status(401).json({ error: 'Wrong name or password' });
  }
  attempts.delete(req.ip);
  setSession(req, res, makeToken(user.id), SESSION_DAYS * 86400);
  res.json({ id: user.id, name: user.name });
});
app.post('/api/logout', (req, res) => {
  setSession(req, res, '', 0);
  res.json({ ok: true });
});
app.get('/api/me', (req, res) => {
  res.json({ user: req.user ? { id: req.user.id, name: req.user.name } : null, signups: SIGNUPS });
});

// ---------- trips ----------
const newInviteCode = () => crypto.randomBytes(12).toString('base64url');
const tripFields = { name: 'str', destination: 'str', start_date: 'date', end_date: 'date', notes: 'text', currency: 'str' };
const membersOf = (tid) => db.prepare(`
  SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id
  WHERE m.trip_id = ? ORDER BY m.role = 'owner' DESC, m.joined_at, u.name`).all(tid);

function tripPayload(tid, role) {
  const t = db.prepare('SELECT * FROM trips WHERE id = ?').get(tid);
  return { ...t, role, members: membersOf(tid) };
}
function checkDates(d) {
  if (d.start_date && d.end_date && d.end_date < d.start_date) return 'The end date is before the start date';
  if (d.start_date && d.end_date && (Date.parse(d.end_date) - Date.parse(d.start_date)) / 864e5 > 120) return 'Trips can be at most 120 days long';
  return null;
}

app.get('/api/trips', requireUser, (req, res) => {
  res.json(db.prepare(`
    SELECT t.id, t.name, t.destination, t.start_date, t.end_date, m.role,
      (SELECT COUNT(*) FROM members x WHERE x.trip_id = t.id) AS member_count,
      (SELECT GROUP_CONCAT(u.name, ', ') FROM members x JOIN users u ON u.id = x.user_id WHERE x.trip_id = t.id) AS member_names
    FROM trips t JOIN members m ON m.trip_id = t.id AND m.user_id = ?
    ORDER BY CASE WHEN t.end_date = '' OR t.end_date >= date('now') THEN 0 ELSE 1 END,
      CASE WHEN t.start_date = '' THEN 1 ELSE 0 END, t.start_date, t.id DESC`).all(req.user.id));
});

app.post('/api/trips', requireUser, (req, res) => {
  const b = req.body || {};
  const d = {};
  for (const [k, t] of Object.entries(tripFields)) d[k] = types[t](b[k] ?? '');
  if (!d.name) return res.status(400).json({ error: 'Give the trip a name' });
  d.currency = (d.currency || 'EUR').toUpperCase().slice(0, 3);
  const bad = checkDates(d);
  if (bad) return res.status(400).json({ error: bad });
  const info = db.prepare(`INSERT INTO trips (name, destination, start_date, end_date, notes, currency, invite_code, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(d.name, d.destination, d.start_date, d.end_date, d.notes, d.currency, newInviteCode(), req.user.id);
  const tid = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO members (trip_id, user_id, role) VALUES (?, ?, 'owner')").run(tid, req.user.id);
  res.status(201).json(tripPayload(tid, 'owner'));
});

// Invite links: anyone holding the code can see the trip's name and join it.
app.get('/api/join/:code', (req, res) => {
  const t = db.prepare('SELECT id, name, destination, start_date, end_date FROM trips WHERE invite_code = ?').get(req.params.code);
  if (!t) return res.status(404).json({ error: 'This invite link is not valid (any more). Ask for a new one.' });
  const member = req.user && db.prepare('SELECT 1 FROM members WHERE trip_id = ? AND user_id = ?').get(t.id, req.user.id);
  res.json({ ...t, id: member ? t.id : undefined, already_member: !!member, members: membersOf(t.id).map((m) => m.name) });
});
app.post('/api/join/:code', requireUser, (req, res) => {
  const t = db.prepare('SELECT id FROM trips WHERE invite_code = ?').get(req.params.code);
  if (!t) return res.status(404).json({ error: 'This invite link is not valid (any more). Ask for a new one.' });
  db.prepare("INSERT OR IGNORE INTO members (trip_id, user_id, role) VALUES (?, ?, 'member')").run(t.id, req.user.id);
  bump(t.id);
  res.json({ id: t.id });
});

// Everything under /api/trips/:tid needs you to be a member of that trip.
const trip = express.Router({ mergeParams: true });
app.use('/api/trips/:tid', requireUser, (req, res, next) => {
  const tid = Number(req.params.tid);
  const m = Number.isInteger(tid) && db.prepare('SELECT role FROM members WHERE trip_id = ? AND user_id = ?').get(tid, req.user.id);
  if (!m) return res.status(404).json({ error: 'Trip not found, or you are not part of it' });
  req.tid = tid;
  req.role = m.role;
  next();
}, trip);
const ownerOnly = (req, res, next) => (req.role === 'owner' ? next() : res.status(403).json({ error: 'Only the trip owner can do that' }));

trip.get('/', (req, res) => res.json(tripPayload(req.tid, req.role)));
trip.get('/rev', (req, res) => res.json({ rev: rev(req.tid) }));
trip.put('/', (req, res) => {
  const b = req.body || {};
  const d = {};
  for (const [k, t] of Object.entries(tripFields)) if (b[k] !== undefined) d[k] = types[t](b[k]);
  if ('name' in d && !d.name) return res.status(400).json({ error: 'Give the trip a name' });
  if (d.currency !== undefined) d.currency = (d.currency || 'EUR').toUpperCase().slice(0, 3);
  const cur = db.prepare('SELECT start_date, end_date FROM trips WHERE id = ?').get(req.tid);
  const bad = checkDates({ ...cur, ...d });
  if (bad) return res.status(400).json({ error: bad });
  const keys = Object.keys(d);
  if (keys.length) db.prepare(`UPDATE trips SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(d), req.tid);
  bump(req.tid);
  res.json(tripPayload(req.tid, req.role));
});
trip.delete('/', ownerOnly, (req, res) => {
  const uploads = db.prepare("SELECT image AS f FROM mood WHERE trip_id = ? AND image != '' UNION ALL SELECT image FROM dishes WHERE trip_id = ? AND image != '' UNION ALL SELECT file FROM files WHERE trip_id = ?").all(req.tid, req.tid, req.tid);
  db.prepare('DELETE FROM trips WHERE id = ?').run(req.tid);
  for (const { f } of uploads) removeUpload(f);
  revisions.delete(req.tid);
  res.json({ ok: true });
});
trip.post('/invite', ownerOnly, (req, res) => {
  db.prepare('UPDATE trips SET invite_code = ? WHERE id = ?').run(newInviteCode(), req.tid);
  bump(req.tid);
  res.json(tripPayload(req.tid, req.role));
});
// The owner can remove anyone else; anyone but the owner can leave.
trip.delete('/members/:uid', (req, res) => {
  const uid = Number(req.params.uid);
  const self = uid === req.user.id;
  if (!self && req.role !== 'owner') return res.status(403).json({ error: 'Only the trip owner can remove people' });
  if (self && req.role === 'owner') return res.status(400).json({ error: 'The owner can’t leave their own trip. Delete it instead.' });
  db.prepare('DELETE FROM members WHERE trip_id = ? AND user_id = ?').run(req.tid, uid);
  bump(req.tid);
  res.json({ ok: true });
});

// ---------- day notes ----------
trip.get('/days', (req, res) => res.json(db.prepare('SELECT date, title, notes FROM day_notes WHERE trip_id = ?').all(req.tid)));
trip.put('/days/:date', (req, res) => {
  const date = types.date(req.params.date);
  if (!date) return res.status(400).json({ error: 'Bad date' });
  const { title = '', notes = '' } = req.body || {};
  db.prepare(`INSERT INTO day_notes (trip_id, date, title, notes) VALUES (?, ?, ?, ?)
    ON CONFLICT(trip_id, date) DO UPDATE SET title = excluded.title, notes = excluded.notes`)
    .run(req.tid, date, types.str(title), types.text(notes));
  bump(req.tid);
  res.json({ date, title, notes });
});

// ---------- per-trip resources ----------
const resources = {
  items: {
    order: "date, CASE WHEN time = '' THEN 1 ELSE 0 END, time, id",
    fields: {
      kind: 'kind', date: 'date', end_date: 'date', time: 'time', end_time: 'time', title: 'str', category: 'str',
      location: 'str', url: 'url', booking_ref: 'str', notes: 'text',
    },
    required: ['date', 'title'],
  },
  flights: {
    order: "depart_date, CASE WHEN depart_time = '' THEN 1 ELSE 0 END, depart_time, id",
    fields: {
      airline: 'str', flight_no: 'str', from_place: 'str', to_place: 'str', depart_date: 'date', depart_time: 'time',
      arrive_date: 'date', arrive_time: 'time', booking_ref: 'str', travellers: 'json', url: 'url', notes: 'text',
    },
    required: ['from_place', 'to_place', 'depart_date'],
    json: ['travellers'],
  },
  dishes: { order: 'id DESC', fields: { name: 'str', location: 'str', url: 'url', notes: 'text' }, required: ['name'] },
  ideas: { order: 'id DESC', fields: { text: 'str', notes: 'text', url: 'url' }, required: ['text'], json: ['votes'] },
  packing: { order: 'done, id', fields: { text: 'str', who: 'str', done: 'bool' }, required: ['text'] },
  todos: {
    order: "done, CASE WHEN due_date = '' THEN 1 ELSE 0 END, due_date, id",
    fields: { text: 'str', who: 'str', due_date: 'date', day: 'date', done: 'bool', notes: 'text', url: 'url' },
    required: ['text'],
  },
  expenses: {
    order: 'date DESC, id DESC',
    fields: { description: 'str', amount: 'num', paid_by: 'str', split_between: 'json', date: 'date', category: 'str' },
    required: ['description'],
    json: ['split_between'],
  },
  mood: { order: 'id DESC', fields: { kind: 'str', url: 'url', text: 'text', color: 'color' }, required: [] },
};

function clean(res, body, partial) {
  const out = {};
  for (const [k, t] of Object.entries(res.fields)) {
    if (body[k] === undefined) continue;
    out[k] = types[t](body[k]);
  }
  for (const r of res.required) {
    if ((!partial || r in out) && !out[r] && out[r] !== 0) throw new Error(`${r.replace('_', ' ')} is required`);
  }
  return out;
}
function hydrate(res, row) {
  if (!row) return row;
  const r = { ...row };
  for (const k of res.json || []) {
    try { r[k] = JSON.parse(r[k] || '[]'); } catch { r[k] = []; }
  }
  return r;
}

// ---------- calendar export ----------
trip.get('/calendar.ics', (req, res) => {
  const t = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.tid);
  const items = db.prepare(`SELECT * FROM items WHERE trip_id = ? ORDER BY ${resources.items.order}`).all(req.tid);
  const flights = db.prepare(`SELECT * FROM flights WHERE trip_id = ? ORDER BY ${resources.flights.order}`).all(req.tid);
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const dt = (d, tm) => d.replace(/-/g, '') + (tm ? `T${tm.replace(':', '')}00` : '');
  const stamp = `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//trip-planner//EN', `X-WR-CALNAME:${esc(t.name)}`];
  const event = (uid, start, end, summary, location, description) => {
    lines.push('BEGIN:VEVENT', `UID:${uid}@trip-planner`, stamp, start);
    if (end) lines.push(end);
    lines.push(`SUMMARY:${esc(summary)}`);
    if (location) lines.push(`LOCATION:${esc(location)}`);
    if (description) lines.push(`DESCRIPTION:${esc(description)}`);
    lines.push('END:VEVENT');
  };
  for (const r of items) {
    const desc = [r.booking_ref && `Booking: ${r.booking_ref}`, r.notes, r.url].filter(Boolean).join('\n');
    if (r.kind === 'stay') {
      const out = r.end_date && r.end_date > r.date ? r.end_date : r.date;
      const next = new Date(`${out}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + (out === r.date ? 1 : 0));
      event(`trip-${t.id}-item-${r.id}`, `DTSTART;VALUE=DATE:${dt(r.date)}`, `DTEND;VALUE=DATE:${dt(next.toISOString().slice(0, 10))}`, `🏨 ${r.title}`, r.location, desc);
    } else if (r.time) {
      event(`trip-${t.id}-item-${r.id}`, `DTSTART:${dt(r.date, r.time)}`, r.end_time && r.end_time > r.time ? `DTEND:${dt(r.date, r.end_time)}` : null, r.title, r.location, desc);
    } else {
      event(`trip-${t.id}-item-${r.id}`, `DTSTART;VALUE=DATE:${dt(r.date)}`, null, r.title, r.location, desc);
    }
  }
  for (const f of flights) {
    const title = `✈️ ${[f.airline, f.flight_no].filter(Boolean).join(' ') || 'Flight'} ${f.from_place} → ${f.to_place}`;
    const desc = [f.booking_ref && `Booking: ${f.booking_ref}`, f.notes, f.url].filter(Boolean).join('\n');
    const start = f.depart_time ? `DTSTART:${dt(f.depart_date, f.depart_time)}` : `DTSTART;VALUE=DATE:${dt(f.depart_date)}`;
    const end = f.depart_time && f.arrive_time ? `DTEND:${dt(f.arrive_date || f.depart_date, f.arrive_time)}` : null;
    event(`trip-${t.id}-flight-${f.id}`, start, end, title, f.from_place, desc);
  }
  lines.push('END:VCALENDAR');
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="trip-${t.id}.ics"`);
  res.send(lines.join('\r\n'));
});

// ---------- uploads (mood board and dish pictures) ----------
const removeUpload = (file) => fs.rm(path.join(UPLOAD_DIR, path.basename(file)), { force: true }, () => {});
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif' }[file.mimetype];
      cb(null, crypto.randomBytes(12).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 20 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|gif|webp|avif)$/.test(file.mimetype)),
});
trip.post('/mood/upload', upload.array('images', 20), (req, res) => {
  const stmt = db.prepare("INSERT INTO mood (trip_id, kind, image, text, created_by) VALUES (?, 'image', ?, ?, ?)");
  const caption = types.text(req.body?.text || '');
  const ids = (req.files || []).map((f) => stmt.run(req.tid, f.filename, caption, req.user.name).lastInsertRowid);
  if (!ids.length) return res.status(400).json({ error: 'No valid images (jpg, png, gif, webp, avif up to 15 MB)' });
  bump(req.tid);
  res.json({ ids: ids.map(Number) });
});
// An uploaded image can only be seen by members of the trip it belongs to.
app.get('/uploads/:file', requireUser, (req, res) => {
  const file = path.basename(req.params.file);
  const ok = ['mood', 'dishes'].some((table) => db.prepare(`SELECT 1 FROM ${table} x JOIN members m ON m.trip_id = x.trip_id AND m.user_id = ? WHERE x.image = ?`).get(req.user.id, file));
  if (!ok) return res.status(404).end();
  res.sendFile(path.join(UPLOAD_DIR, file), { maxAge: '30d', immutable: true });
});

// ---------- files attached to a day (tickets, PDFs, ...) ----------
// Types the browser may open. Anything else is sent as a plain download, so an uploaded
// HTML or SVG file can never run on our own origin.
const OPENABLE = {
  '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.heic': 'image/heic', '.txt': 'text/plain; charset=utf-8',
  '.pkpass': 'application/vnd.apple.pkpass', // opens in Apple Wallet
};
const dayUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex')),
  }),
  defParamCharset: 'utf8', // keep accents in file names
  limits: { fileSize: 15 * 1024 * 1024, files: 20 },
});
trip.get('/files', (req, res) => {
  res.json(db.prepare('SELECT id, date, name, size, created_by FROM files WHERE trip_id = ? ORDER BY id').all(req.tid));
});
trip.post('/days/:date/files', (req, res, next) => (types.date(req.params.date) ? next() : res.status(400).json({ error: 'Bad date' })), dayUpload.array('files', 20), (req, res) => {
  if (!req.files?.length) return res.status(400).json({ error: 'No files received' });
  const stmt = db.prepare('INSERT INTO files (trip_id, date, file, name, size, created_by) VALUES (?, ?, ?, ?, ?, ?)');
  for (const f of req.files) stmt.run(req.tid, req.params.date, f.filename, types.str(f.originalname) || 'file', f.size, req.user.name);
  bump(req.tid);
  res.status(201).json({ added: req.files.length });
});
trip.get('/files/:id', (req, res) => {
  const f = db.prepare('SELECT file, name FROM files WHERE id = ? AND trip_id = ?').get(req.params.id, req.tid);
  if (!f) return res.status(404).json({ error: 'File not found' });
  const type = OPENABLE[path.extname(f.name).toLowerCase()];
  const name = encodeURIComponent(f.name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  res.setHeader('Content-Type', type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`);
  res.setHeader('Cache-Control', 'private, no-cache'); // tickets shouldn't sit in shared caches
  res.sendFile(path.join(UPLOAD_DIR, path.basename(f.file)));
});
trip.delete('/files/:id', (req, res) => {
  const f = db.prepare('SELECT file FROM files WHERE id = ? AND trip_id = ?').get(req.params.id, req.tid);
  if (!f) return res.status(404).json({ error: 'File not found' });
  db.prepare('DELETE FROM files WHERE id = ? AND trip_id = ?').run(req.params.id, req.tid);
  removeUpload(f.file);
  bump(req.tid);
  res.json({ ok: true });
});

// ---------- dishes ----------
trip.get('/dishes', (req, res) => {
  const scores = db.prepare(`SELECT s.dish_id, u.name, s.score FROM dish_scores s JOIN dishes d ON d.id = s.dish_id JOIN users u ON u.id = s.user_id
    WHERE d.trip_id = ? ORDER BY s.rowid`).all(req.tid);
  const dishes = db.prepare(`SELECT * FROM dishes WHERE trip_id = ? ORDER BY ${resources.dishes.order}`).all(req.tid);
  res.json(dishes.map((d) => ({ ...d, scores: scores.filter((s) => s.dish_id === d.id).map(({ name, score }) => ({ name, score })) })));
});
trip.param('dish', (req, res, next, id) => {
  req.dish = db.prepare('SELECT id, image FROM dishes WHERE id = ? AND trip_id = ?').get(id, req.tid);
  if (!req.dish) return res.status(404).json({ error: 'Not found' });
  next();
});
trip.post('/dishes/:dish/image', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No valid image (jpg, png, gif, webp, avif up to 15 MB)' });
  db.prepare('UPDATE dishes SET image = ? WHERE id = ?').run(req.file.filename, req.dish.id);
  if (req.dish.image) removeUpload(req.dish.image);
  bump(req.tid);
  res.json({ image: req.file.filename });
});
// Everyone marks a dish as eaten, and scores it, for themselves.
trip.put('/dishes/:dish/eaten', (req, res) => {
  const score = Math.min(5, Math.max(0, types.int(req.body?.score)));
  db.prepare('INSERT INTO dish_scores (dish_id, user_id, score) VALUES (?, ?, ?) ON CONFLICT(dish_id, user_id) DO UPDATE SET score = excluded.score')
    .run(req.dish.id, req.user.id, score);
  bump(req.tid);
  res.json({ score });
});
trip.delete('/dishes/:dish/eaten', (req, res) => {
  db.prepare('DELETE FROM dish_scores WHERE dish_id = ? AND user_id = ?').run(req.dish.id, req.user.id);
  bump(req.tid);
  res.json({ ok: true });
});

// ---------- idea voting ----------
trip.post('/ideas/:id/vote', (req, res) => {
  const row = db.prepare('SELECT votes FROM ideas WHERE id = ? AND trip_id = ?').get(req.params.id, req.tid);
  if (!row) return res.status(404).json({ error: 'Not found' });
  let votes = [];
  try { votes = JSON.parse(row.votes || '[]'); } catch {}
  votes = votes.includes(req.user.name) ? votes.filter((v) => v !== req.user.name) : [...votes, req.user.name];
  db.prepare('UPDATE ideas SET votes = ? WHERE id = ?').run(JSON.stringify(votes), req.params.id);
  bump(req.tid);
  res.json({ votes });
});

// ---------- generic CRUD, always scoped to the trip ----------
trip.param('resource', (req, res, next, name) => {
  if (!Object.hasOwn(resources, name)) return res.status(404).json({ error: 'Unknown resource' });
  req.resource = resources[name];
  req.table = name;
  next();
});
trip.get('/:resource', (req, res) => {
  res.json(db.prepare(`SELECT * FROM ${req.table} WHERE trip_id = ? ORDER BY ${req.resource.order}`).all(req.tid).map((r) => hydrate(req.resource, r)));
});
trip.post('/:resource', (req, res) => {
  let data;
  try { data = clean(req.resource, req.body || {}, false); } catch (e) { return res.status(400).json({ error: e.message }); }
  data.trip_id = req.tid;
  data.created_by = req.user.name;
  const keys = Object.keys(data);
  const info = db.prepare(`INSERT INTO ${req.table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(data));
  bump(req.tid);
  res.status(201).json(hydrate(req.resource, db.prepare(`SELECT * FROM ${req.table} WHERE id = ?`).get(info.lastInsertRowid)));
});
trip.put('/:resource/:id', (req, res) => {
  let data;
  try { data = clean(req.resource, req.body || {}, true); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (req.table === 'items') data.updated_at = new Date().toISOString();
  if (req.table === 'todos' && 'done' in data) data.done_by = data.done ? req.user.name : '';
  const keys = Object.keys(data);
  if (keys.length) {
    const info = db.prepare(`UPDATE ${req.table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND trip_id = ?`)
      .run(...Object.values(data), req.params.id, req.tid);
    if (!info.changes) return res.status(404).json({ error: 'Not found' });
  }
  bump(req.tid);
  res.json(hydrate(req.resource, db.prepare(`SELECT * FROM ${req.table} WHERE id = ? AND trip_id = ?`).get(req.params.id, req.tid)));
});
trip.delete('/:resource/:id', (req, res) => {
  if (req.table === 'mood' || req.table === 'dishes') {
    const row = db.prepare(`SELECT image FROM ${req.table} WHERE id = ? AND trip_id = ?`).get(req.params.id, req.tid);
    if (row?.image) removeUpload(row.image);
  }
  db.prepare(`DELETE FROM ${req.table} WHERE id = ? AND trip_id = ?`).run(req.params.id, req.tid);
  bump(req.tid);
  res.json({ ok: true });
});

// ---------- static frontend ----------
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/vendor/fonts/inter', express.static(path.join(__dirname, 'node_modules/@fontsource-variable/inter'), { maxAge: '7d' }));
app.use('/vendor/fonts/bricolage', express.static(path.join(__dirname, 'node_modules/@fontsource-variable/bricolage-grotesque'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html'))); // e.g. /join/<code>

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'Too many files at once (max 20)' });
  console.error(err);
  res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 15 MB)' : 'Server error' });
});

app.listen(PORT, () => {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  const trips = db.prepare('SELECT COUNT(*) AS n FROM trips').get().n;
  console.log(`[trip] listening on :${PORT}  sign-ups: ${SIGNUPS}  ${users} users, ${trips} trips`);
});
