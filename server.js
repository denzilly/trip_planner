'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const { db, DATA_DIR } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
// "public": anyone with the link can view, only logged-in editors can change things.
// "private": you must log in to see anything.
const READ_ACCESS = (process.env.READ_ACCESS || 'private').toLowerCase();
const SESSION_DAYS = Number(process.env.SESSION_DAYS) || 30;
const SECURE_COOKIE = (process.env.SECURE_COOKIE || 'auto').toLowerCase();

// ---------- users ----------
// USERS="alice:secret,bob:hunter2,grandma:cookies:viewer"
function parseUsers(spec) {
  const users = new Map();
  for (const entry of (spec || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [name, password, role = 'editor'] = entry.split(':');
    if (!name || !password) continue;
    users.set(name.toLowerCase(), {
      name,
      hash: crypto.createHash('sha256').update(password).digest(),
      role: role === 'viewer' ? 'viewer' : 'editor',
    });
  }
  return users;
}
const USERS = parseUsers(process.env.USERS);
if (USERS.size === 0) {
  console.warn('[trip] No USERS configured. Falling back to demo:demo (editor). Set USERS in your .env!');
  USERS.set('demo', { name: 'demo', hash: crypto.createHash('sha256').update('demo').digest(), role: 'editor' });
}

// People who split costs / get a packing list. Defaults to all editors.
const TRAVELLERS = (process.env.TRAVELLERS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (!TRAVELLERS.length) for (const u of USERS.values()) if (u.role === 'editor') TRAVELLERS.push(u.name);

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

function makeToken(username) {
  const payload = Buffer.from(JSON.stringify({ u: username, exp: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}
function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (exp < Date.now()) return null;
    return USERS.get(String(u).toLowerCase()) || null; // removed users lose access immediately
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

// ---------- change counter so open browsers can refresh ----------
let revision = Date.now();
const bump = () => { revision += 1; };

// ---------- app ----------
const app = express();
app.set('trust proxy', true); // behind cloudflared / reverse proxy
app.disable('x-powered-by');
app.use(express.json({ limit: '200kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); // OSM tiles & Nominatim need a referer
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

const canRead = (req) => READ_ACCESS === 'public' || !!req.user;
const requireRead = (req, res, next) => (canRead(req) ? next() : res.status(401).json({ error: 'Login required' }));
const requireEdit = (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Login required' });
  if (req.user.role !== 'editor') return res.status(403).json({ error: 'View-only account' });
  next();
};

// ---------- auth routes ----------
const attempts = new Map(); // ip -> { n, until }
app.post('/api/login', (req, res) => {
  const ip = req.ip;
  const a = attempts.get(ip) || { n: 0, until: 0 };
  if (a.until > Date.now()) return res.status(429).json({ error: 'Too many attempts, try again in a minute' });
  const { username = '', password = '' } = req.body || {};
  const user = USERS.get(String(username).toLowerCase().trim());
  const hash = crypto.createHash('sha256').update(String(password)).digest();
  if (!user || !crypto.timingSafeEqual(hash, user.hash)) {
    a.n += 1;
    if (a.n >= 5) { a.n = 0; a.until = Date.now() + 60_000; }
    attempts.set(ip, a);
    return res.status(401).json({ error: 'Wrong username or password' });
  }
  attempts.delete(ip);
  setSession(req, res, makeToken(user.name), SESSION_DAYS * 86400);
  res.json({ name: user.name, role: user.role });
});
app.post('/api/logout', (req, res) => {
  setSession(req, res, '', 0);
  res.json({ ok: true });
});
app.get('/api/me', (req, res) => {
  res.json({
    user: req.user ? { name: req.user.name, role: req.user.role } : null,
    readAccess: READ_ACCESS,
    canRead: canRead(req),
    travellers: TRAVELLERS,
  });
});
app.get('/api/rev', requireRead, (req, res) => res.json({ rev: revision }));

// ---------- field validation ----------
const clip = (v, n = 2000) => String(v ?? '').slice(0, n);
const types = {
  str: (v) => clip(v, 500),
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
};

const resources = {
  schedule: {
    order: 'date, CASE WHEN time = \'\' THEN 1 ELSE 0 END, time, id',
    fields: { date: 'date', time: 'time', end_time: 'time', title: 'str', category: 'str', location: 'str', notes: 'text', url: 'url' },
    required: ['date', 'title'],
  },
  places: {
    order: 'id DESC',
    fields: { name: 'str', lat: 'num', lng: 'num', category: 'str', status: 'str', price: 'str', rating: 'int', address: 'str', notes: 'text', url: 'url' },
    required: ['name', 'lat', 'lng'],
  },
  ideas: { order: 'id DESC', fields: { text: 'str', notes: 'text', url: 'url' }, required: ['text'], json: ['votes'] },
  packing: { order: 'done, id', fields: { text: 'str', who: 'str', done: 'bool' }, required: ['text'] },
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
  if (!partial) {
    for (const r of res.required) if (!out[r] && out[r] !== 0) throw new Error(`${r} is required`);
  } else {
    for (const r of res.required) if (r in out && !out[r] && out[r] !== 0) throw new Error(`${r} is required`);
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

// ---------- trip settings ----------
app.get('/api/trip', requireRead, (req, res) => res.json(db.prepare('SELECT * FROM trip WHERE id = 1').get()));
app.put('/api/trip', requireEdit, (req, res) => {
  const f = { name: 'str', destination: 'str', start_date: 'date', end_date: 'date', notes: 'text', currency: 'str' };
  const b = req.body || {};
  const sets = [];
  const vals = [];
  for (const [k, t] of Object.entries(f)) if (b[k] !== undefined) { sets.push(`${k} = ?`); vals.push(types[t](b[k])); }
  for (const k of ['map_lat', 'map_lng', 'map_zoom']) {
    if (b[k] !== undefined) { sets.push(`${k} = ?`); vals.push(b[k] === null ? null : types.num(b[k])); }
  }
  if (sets.length) db.prepare(`UPDATE trip SET ${sets.join(', ')} WHERE id = 1`).run(...vals);
  bump();
  res.json(db.prepare('SELECT * FROM trip WHERE id = 1').get());
});

// ---------- day notes ----------
app.get('/api/days', requireRead, (req, res) => res.json(db.prepare('SELECT * FROM day_notes').all()));
app.put('/api/days/:date', requireEdit, (req, res) => {
  const date = types.date(req.params.date);
  if (!date) return res.status(400).json({ error: 'Bad date' });
  const { title = '', notes = '' } = req.body || {};
  db.prepare('INSERT INTO day_notes (date, title, notes) VALUES (?, ?, ?) ON CONFLICT(date) DO UPDATE SET title = excluded.title, notes = excluded.notes')
    .run(date, types.str(title), types.text(notes));
  bump();
  res.json({ date, title, notes });
});

// ---------- calendar export ----------
app.get('/api/schedule.ics', requireRead, (req, res) => {
  const trip = db.prepare('SELECT * FROM trip WHERE id = 1').get();
  const rows = db.prepare(`SELECT * FROM schedule ORDER BY ${resources.schedule.order}`).all();
  const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const dt = (d, t) => d.replace(/-/g, '') + (t ? `T${t.replace(':', '')}00` : '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//trip-planner//EN', `X-WR-CALNAME:${esc(trip.name)}`];
  for (const r of rows) {
    lines.push('BEGIN:VEVENT', `UID:trip-${r.id}@trip-planner`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`);
    if (r.time) {
      lines.push(`DTSTART:${dt(r.date, r.time)}`);
      const end = r.end_time && r.end_time > r.time ? r.end_time : null;
      if (end) lines.push(`DTEND:${dt(r.date, end)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dt(r.date)}`);
    }
    lines.push(`SUMMARY:${esc(r.title)}`);
    if (r.location) lines.push(`LOCATION:${esc(r.location)}`);
    if (r.notes || r.url) lines.push(`DESCRIPTION:${esc([r.notes, r.url].filter(Boolean).join('\n'))}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="trip.ics"');
  res.send(lines.join('\r\n'));
});

// ---------- uploads (mood board images) ----------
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
app.post('/api/mood/upload', requireEdit, upload.array('images', 20), (req, res) => {
  const stmt = db.prepare('INSERT INTO mood (kind, image, text, created_by) VALUES (\'image\', ?, ?, ?)');
  const caption = types.text(req.body?.text || '');
  const ids = (req.files || []).map((f) => stmt.run(f.filename, caption, req.user.name).lastInsertRowid);
  if (!ids.length) return res.status(400).json({ error: 'No valid images (jpg, png, gif, webp, avif up to 15 MB)' });
  bump();
  res.json({ ids: ids.map(Number) });
});
app.use('/uploads', requireRead, express.static(UPLOAD_DIR, { maxAge: '30d', immutable: true }));

// ---------- idea voting ----------
app.post('/api/ideas/:id/vote', requireEdit, (req, res) => {
  const row = db.prepare('SELECT votes FROM ideas WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  let votes = [];
  try { votes = JSON.parse(row.votes || '[]'); } catch {}
  votes = votes.includes(req.user.name) ? votes.filter((v) => v !== req.user.name) : [...votes, req.user.name];
  db.prepare('UPDATE ideas SET votes = ? WHERE id = ?').run(JSON.stringify(votes), req.params.id);
  bump();
  res.json({ votes });
});

// ---------- generic CRUD ----------
app.param('resource', (req, res, next, name) => {
  if (!Object.hasOwn(resources, name)) return res.status(404).json({ error: 'Unknown resource' });
  req.resource = resources[name];
  req.table = name;
  next();
});
app.get('/api/:resource', requireRead, (req, res) => {
  res.json(db.prepare(`SELECT * FROM ${req.table} ORDER BY ${req.resource.order}`).all().map((r) => hydrate(req.resource, r)));
});
app.post('/api/:resource', requireEdit, (req, res) => {
  let data;
  try { data = clean(req.resource, req.body || {}, false); } catch (e) { return res.status(400).json({ error: e.message }); }
  data.created_by = req.user.name;
  const keys = Object.keys(data);
  const info = db.prepare(`INSERT INTO ${req.table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(data));
  bump();
  res.status(201).json(hydrate(req.resource, db.prepare(`SELECT * FROM ${req.table} WHERE id = ?`).get(info.lastInsertRowid)));
});
app.put('/api/:resource/:id', requireEdit, (req, res) => {
  let data;
  try { data = clean(req.resource, req.body || {}, true); } catch (e) { return res.status(400).json({ error: e.message }); }
  if (req.table === 'schedule') data.updated_at = new Date().toISOString();
  const keys = Object.keys(data);
  if (keys.length) {
    const info = db.prepare(`UPDATE ${req.table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(data), req.params.id);
    if (!info.changes) return res.status(404).json({ error: 'Not found' });
  }
  bump();
  res.json(hydrate(req.resource, db.prepare(`SELECT * FROM ${req.table} WHERE id = ?`).get(req.params.id)));
});
app.delete('/api/:resource/:id', requireEdit, (req, res) => {
  if (req.table === 'mood') {
    const row = db.prepare('SELECT image FROM mood WHERE id = ?').get(req.params.id);
    if (row?.image) fs.rm(path.join(UPLOAD_DIR, path.basename(row.image)), { force: true }, () => {});
  }
  db.prepare(`DELETE FROM ${req.table} WHERE id = ?`).run(req.params.id);
  bump();
  res.json({ ok: true });
});

// ---------- static frontend ----------
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules/leaflet/dist'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 15 MB)' : 'Server error' });
});

app.listen(PORT, () => {
  console.log(`[trip] listening on :${PORT}  read access: ${READ_ACCESS}  users: ${[...USERS.values()].map((u) => `${u.name}(${u.role})`).join(', ')}`);
});
