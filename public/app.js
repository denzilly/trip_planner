'use strict';
/* Trip Planner frontend — plain JS, no build step. */

// ---------------- helpers ----------------
const $ = (sel, root = document) => root.querySelector(sel);

/** h('div.card#id', {onclick, ...attrs}, ...children) — always uses textContent, so user data is never parsed as HTML. */
function h(spec, attrs, ...kids) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs !== undefined) kids.unshift(attrs);
    attrs = {};
  }
  const [, tag = 'div', rest = ''] = spec.match(/^([a-z0-9]*)(.*)$/i);
  const el = document.createElement(tag || 'div');
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) m[1] === '.' ? el.classList.add(m[2]) : (el.id = m[2]);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') { if (v) el.className += ' ' + v; }
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
}
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const extLink = (url, text) => (safeUrl(url) ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text || hostOf(url)) : null);
const mapsLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

// Line icons (24x24, drawn with currentColor). Static markup only, never user data.
const ICONS = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  plane: '<path d="M2 16l20-6-2-3-7 2-5-5-2 1 3 6-5 1-2-2-1 1z"/>',
  board: '<rect x="3" y="3" width="8" height="10" rx="1.5"/><rect x="13" y="3" width="8" height="6" rx="1.5"/><rect x="13" y="11" width="8" height="10" rx="1.5"/><rect x="3" y="15" width="8" height="6" rx="1.5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9V16h7v-2.1A6 6 0 0012 3z"/>',
  bag: '<rect x="4" y="7" width="16" height="14" rx="2"/><path d="M9 7V4h6v3M4 13h16"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  ticket: '<path d="M3 8a2 2 0 002-2h14a2 2 0 002 2v2a2 2 0 000 4v2a2 2 0 00-2 2H5a2 2 0 00-2-2v-2a2 2 0 000-4z"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 010 6.8M18 14.8c2 .7 3.2 2.5 3.5 5.2"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 01-1 1H4a1 1 0 01-1-1z"/><path d="M9 21v-6h6v6"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  food: '<path d="M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10M17 21V3c-2.5 1-4 3.5-4 7v4h4"/>',
  note: '<path d="M5 3h10l4 4v14H5z"/><path d="M15 3v4h4M8 12h8M8 16h6"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1z"/><circle cx="12" cy="13" r="4"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0112 7a4.5 4.5 0 017.5 3c0 5.4-7.5 10-7.5 10z"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  clip: '<path d="M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.4 8.4a1.7 1.7 0 01-2.4-2.4l7.7-7.7"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checklist: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 10l1.5 1.5L11 9M7 16l1.5 1.5L11 15M14 10.5h3M14 16.5h3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
  handshake: '<path d="M3 12l4-4 4 2 3-2 7 5-4 4-3-2-2 2-3-2-2 1z"/>',
  wallet: '<path d="M4 7h15a1 1 0 011 1v11a1 1 0 01-1 1H5a1 1 0 01-1-1z"/><path d="M4 7l11-3v3M16 13.5h2"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  warning: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
};
function icon(name, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icon ${cls}`.trim());
  svg.innerHTML = ICONS[name] || '';
  return svg;
}
// Decorative wave lines for the big coloured banners
function waves() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 420 220');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'waves');
  svg.innerHTML = [60, 100, 140, 180].map((y) => `<path d="M0 ${y}c60-30 120 30 180 0s120-30 180 0 60 30 60 30"/>`).join('');
  return svg;
}
const AVATAR_TONES = ['', 'c1', 'c2', 'c3', 'c4'];
const avatar = (name, i = 0) => h('span.avatar', { class: AVATAR_TONES[i % AVATAR_TONES.length], title: name }, (name || '?').slice(0, 1).toUpperCase());

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.me?.user) { state.me.user = null; render(); }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, 4000); } };

// dates (all local, YYYY-MM-DD strings)
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayIso = () => iso(new Date());
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return iso(d); };
const fmtDay = (s) => parseDate(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtShort = (s) => parseDate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtMonth = (s) => parseDate(s).toLocaleDateString(undefined, { month: 'short' });
const fmtWeekday = (s) => parseDate(s).toLocaleDateString(undefined, { weekday: 'short' });
const fmtLong = (s) => parseDate(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
function dateRange(a, b) {
  if (!a || !b || b < a) return [];
  const out = []; const d = parseDate(a);
  while (iso(d) <= b && out.length < 121) { out.push(iso(d)); d.setDate(d.getDate() + 1); }
  return out;
}
const fmtRange = (a, b) => (a ? `${fmtShort(a)}${b && b !== a ? ' – ' + fmtShort(b) : ''}${b ? ' ' + parseDate(b).getFullYear() : ''}` : 'No dates yet');
function countdown(t) {
  if (!t.start_date) return '';
  const today = todayIso();
  const d = daysBetween(today, t.start_date);
  if (d > 1) return `In ${d} days`;
  if (d === 1) return 'Tomorrow!';
  if (d === 0) return 'Starts today';
  if (t.end_date && today <= t.end_date) return 'Happening now';
  return 'Been there';
}

// ---------------- state ----------------
const state = { me: null, trip: null, tid: null, rev: 0, modalOpen: false, openDays: new Set() };
const hidePast = () => localStorage.getItem('hidePastDays') === '1';
const T = (p = '') => `/api/trips/${state.tid}${p}`; // API path inside the current trip
const R = (p = '') => `#/t/${state.tid}${p ? '/' + p : ''}`; // page link inside the current trip
const people = () => (state.trip?.members || []).map((m) => m.name);
const isOwner = () => state.trip?.role === 'owner';
const money = (n) => {
  const cur = (state.trip?.currency || 'EUR').toUpperCase();
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(n || 0); }
  catch { return `${(n || 0).toFixed(2)} ${cur}`; }
};

// ---------------- modals / forms ----------------
function openModal(build, { wide } = {}) {
  state.modalOpen = true;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { state.modalOpen = false; bg.remove(); document.removeEventListener('keydown', onKey); close.onclose?.(); };
  const box = h('div.modal', { class: wide ? 'wide' : '' });
  const bg = h('div.modal-bg', { onmousedown: (e) => { if (e.target === bg) close(); } }, box);
  box.append(build(close));
  document.addEventListener('keydown', onKey);
  document.body.append(bg);
  return close;
}

/**
 * fields: [{name, label, type: text|textarea|date|time|number|select|url|color|checks|stars|password, options, full,
 *           required, placeholder, step, hint, onchange(value, inputs)}]
 * Resolves with the values object, or null when cancelled.
 */
function formModal(title, fields, values = {}, { submitLabel = 'Save', onDelete, deleteLabel = 'Delete', confirmDelete = 'Delete this?', validate } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const close = openModal((close) => {
      const inputs = {};
      const fieldEls = fields.filter(Boolean).map((f) => {
        const v = values[f.name] ?? f.default ?? '';
        let input;
        if (f.type === 'textarea') input = h('textarea', { name: f.name, placeholder: f.placeholder || '' }, v);
        else if (f.type === 'select') {
          input = h('select', { name: f.name }, f.options.map((o) => {
            const [val, lbl] = Array.isArray(o) ? o : [o, o];
            return h('option', { value: val, selected: String(val) === String(v) }, lbl);
          }));
        } else if (f.type === 'checks') {
          const sel = new Set(v || []);
          input = h('div.checks', f.options.map((o) => h('label', h('input', { type: 'checkbox', value: o, checked: sel.has(o) }), o)));
          input.getValue = () => [...input.querySelectorAll('input:checked')].map((i) => i.value);
        } else if (f.type === 'stars') {
          let cur = Number(v) || 0;
          const btns = [1, 2, 3, 4, 5].map((n) => h('button.ghost', { type: 'button', onclick: () => { cur = cur === n ? 0 : n; paint(); } }));
          const paint = () => btns.forEach((b, i) => (b.textContent = i < cur ? '★' : '☆'));
          paint();
          input = h('div.row.stars', btns);
          input.getValue = () => cur;
        } else {
          input = h('input', { name: f.name, type: f.type || 'text', value: v, placeholder: f.placeholder || '', step: f.step || null, autocomplete: f.autocomplete || null });
        }
        if (f.required) input.required = true;
        if (f.onchange) input.addEventListener('change', () => f.onchange(input.value, inputs));
        inputs[f.name] = input;
        return h('div', { class: f.full || f.type === 'textarea' || f.type === 'checks' ? 'full' : '' },
          h('label', f.label), input, f.hint && h('div.hint', f.hint));
      });

      const err = h('div.err');
      const form = h('form', {
        onsubmit: (e) => {
          e.preventDefault();
          const out = {};
          for (const f of fields.filter(Boolean)) {
            const i = inputs[f.name];
            out[f.name] = i.getValue ? i.getValue() : f.type === 'number' ? (i.value === '' ? null : Number(i.value)) : i.value.trim();
          }
          const problem = validate?.(out);
          if (problem) { err.textContent = problem; return; }
          result = out;
          close();
        },
      },
      h('h2', title),
      h('div.fields', fieldEls),
      err,
      h('div.foot',
        onDelete ? h('button.danger', { type: 'button', onclick: async () => { if (confirm(confirmDelete)) { close(); await onDelete(); } } }, deleteLabel) : null,
        h('div.spacer'),
        h('button', { type: 'button', onclick: close }, 'Cancel'),
        h('button.primary', { type: 'submit' }, submitLabel)));
      setTimeout(() => form.querySelector('input:not([type=checkbox]), textarea, select')?.focus(), 30);
      return form;
    });
    close.onclose = () => resolve(result);
  });
}

// ---------------- auth ----------------
function renderAuth() {
  const box = $('#auth');
  box.replaceChildren();
  const u = state.me?.user;
  if (u) {
    box.append(
      avatar(u.name),
      h('div.who', h('strong', u.name),
        h('button.ghost', { onclick: run(async () => { await api('POST', '/api/logout'); location.hash = '#/'; location.reload(); }) }, 'Log out')));
  }
}

async function authPage(inviteCode) {
  let invite = null;
  if (inviteCode) invite = await api('GET', `/api/join/${encodeURIComponent(inviteCode)}`).catch((e) => ({ error: e.message }));
  let mode = invite && !invite.error ? 'signup' : 'login';
  const err = h('div.err');
  const user = h('input', { name: 'username', autocomplete: 'username', required: true, placeholder: 'e.g. Sam' });
  const pass = h('input', { name: 'password', type: 'password', required: true });
  const submit = h('button.primary', { type: 'submit' });
  const passHint = h('div.hint', 'At least 8 characters');
  const tabs = h('div.tabs');
  const paint = () => {
    tabs.replaceChildren(
      h('button', { type: 'button', class: mode === 'signup' ? 'on' : '', onclick: () => { mode = 'signup'; paint(); } }, 'Create account'),
      h('button', { type: 'button', class: mode === 'login' ? 'on' : '', onclick: () => { mode = 'login'; paint(); } }, 'Log in'));
    submit.textContent = mode === 'signup' ? (invite && !invite.error ? 'Create account & join' : 'Create account') : (invite && !invite.error ? 'Log in & join' : 'Log in');
    pass.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    passHint.hidden = mode !== 'signup';
    err.textContent = '';
  };
  paint();
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      try {
        await api('POST', mode === 'signup' ? '/api/signup' : '/api/login', { username: user.value, password: pass.value, invite: inviteCode || '' });
        if (invite && !invite.error) {
          const r = await api('POST', `/api/join/${encodeURIComponent(inviteCode)}`);
          history.replaceState(null, '', `#/t/${r.id}`);
          toast('Welcome aboard!');
        }
        await boot();
      } catch (ex) { err.textContent = ex.message; }
    },
  }, tabs, h('div', h('label', 'Your name'), user), h('div', h('label', 'Password'), pass, passHint), err, submit);

  return h('div.login',
    invite && !invite.error
      ? h('div.card.invite-card',
        h('div.small.muted', 'You’re invited to'),
        h('h2', invite.name),
        h('div.muted', [invite.destination, invite.start_date && fmtRange(invite.start_date, invite.end_date)].filter(Boolean).join('  ·  ')),
        invite.members?.length ? h('div.small', { style: { marginTop: '.4rem' } }, `Going: ${invite.members.join(', ')}`) : null)
      : invite?.error ? h('div.card.invite-card', invite.error) : null,
    h('div.card',
      h('div.login-brand', h('span.logo', icon('compass')), h('h1', 'Trip Planner')),
      h('p.muted', invite && !invite.error ? 'Create an account (or log in) to join the trip.' : 'Plan trips together: days, stays, food, flights and more.'),
      form));
}

// ---------------- router ----------------
const tripRoutes = { '': days, flights, todo: todos, mood: moodBoard, food: foodMap, ideas, packing, budget };
const tripNav = [['', 'Days', 'calendar'], ['flights', 'Flights', 'plane'], ['todo', 'To-do', 'checklist'], ['mood', 'Mood board', 'board'], ['food', 'Food map', 'pin'], ['ideas', 'Ideas', 'bulb'], ['packing', 'Packing', 'bag'], ['budget', 'Budget', 'coin']];
let cleanup = null;

async function render() {
  const view = $('#view');
  const nav = $('#nav');
  if (cleanup) { cleanup(); cleanup = null; }
  renderAuth();
  document.body.classList.toggle('signed-out', !state.me?.user);
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  try {
    if (!state.me?.user) {
      nav.replaceChildren(); state.tid = null;
      document.title = 'Trip Planner';
      view.replaceChildren(await authPage(parts[0] === 'join' ? parts[1] : null));
      return;
    }
    if (parts[0] === 't' && /^\d+$/.test(parts[1] || '')) {
      const tid = Number(parts[1]);
      if (state.tid !== tid) state.rev = 0;
      state.tid = tid;
      state.trip = await api('GET', T());
      const page = parts[2] || '';
      const fn = tripRoutes[page] || days;
      nav.replaceChildren(
        h('a.nav-link.nav-back', { href: '#/' }, icon('back'), 'All trips'),
        h('div.nav-label', 'This trip'),
        h('a.nav-trip', { href: R(), title: state.trip.name }, state.trip.name),
        ...tripNav.map(([p, label, ic]) => h('a.nav-link', { href: R(p), class: p === page ? 'active' : '', 'aria-current': p === page ? 'page' : null }, icon(ic), label)));
      document.title = `${state.trip.name} · Trip Planner`;
      // On phones the menu is a sideways-scrolling strip: keep the current page in view.
      const active = nav.querySelector('.active');
      if (active && nav.scrollWidth > nav.clientWidth) {
        const a = active.getBoundingClientRect(); const n = nav.getBoundingClientRect();
        nav.scrollLeft += a.left - n.left - (n.width - a.width) / 2;
      }
      const el = await fn();
      view.replaceChildren(el);
      if (el._mounted) cleanup = el._mounted() || null;
      return;
    }
    state.tid = null; state.trip = null;
    nav.replaceChildren(h('a.nav-link.active', { href: '#/', 'aria-current': 'page' }, icon('grid'), 'My trips'));
    document.title = 'Trip Planner';
    view.replaceChildren(parts[0] === 'join' && parts[1] ? await joinPage(parts[1]) : await tripsPage());
  } catch (e) {
    view.replaceChildren(h('div.empty', h('div', icon('warning')), e.message, h('div', { style: { marginTop: '1rem' } }, h('a', { href: '#/' }, 'Back to my trips'))));
  }
}
const refresh = () => softRefresh();

// poll for changes made by other people in the same trip
setInterval(async () => {
  if (!state.tid || document.hidden || state.modalOpen) return;
  if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  try {
    const { rev } = await api('GET', T('/rev'));
    if (state.rev && rev !== state.rev) { state.rev = rev; await softRefresh(true); }
    state.rev = rev;
  } catch {}
}, 10000);
async function softRefresh(fromPoll) {
  const y = window.scrollY;
  if (fromPoll && location.hash.includes('/food') && foodMap.refresh) return foodMap.refresh();
  await render();
  window.scrollTo(0, y);
}
async function mutate(method, url, body) {
  const r = await api(method, url, body);
  try { state.rev = (await api('GET', T('/rev'))).rev; } catch {}
  return r;
}

// ---------------- my trips ----------------
const tripFields = [
  { name: 'name', label: 'Trip name', required: true, full: true, placeholder: 'e.g. Lisbon with the gang' },
  { name: 'destination', label: 'Destination', full: true, placeholder: 'e.g. Lisbon, Portugal' },
  { name: 'start_date', label: 'First day', type: 'date', required: true },
  { name: 'end_date', label: 'Last day', type: 'date', required: true },
];
const checkTripDates = (v) => {
  if (v.end_date < v.start_date) return 'The last day is before the first day.';
  if (daysBetween(v.start_date, v.end_date) > 120) return 'Trips can be at most 120 days long.';
  return null;
};

async function tripsPage() {
  const trips = await api('GET', '/api/trips');
  const create = run(async () => {
    const v = await formModal('New trip', [...tripFields, { name: 'currency', label: 'Currency for the budget', placeholder: 'EUR', default: 'EUR' }],
      {}, { submitLabel: 'Create trip', validate: checkTripDates });
    if (!v) return;
    const t = await api('POST', '/api/trips', v);
    location.hash = `#/t/${t.id}`;
    setTimeout(() => inviteModal(), 400);
  });
  const joinInput = h('input', { placeholder: 'Paste an invite link…' });
  const join = (e) => {
    e.preventDefault();
    const m = joinInput.value.trim().match(/join\/([\w-]+)/) || joinInput.value.trim().match(/^([\w-]{10,})$/);
    if (!m) return toast('That doesn’t look like an invite link');
    location.hash = `#/join/${m[1]}`;
  };
  const card = (t) => h('a.card.trip-card', { href: `#/t/${t.id}` },
    h('div.trip-banner', waves(), countdown(t) && h('span.countdown', countdown(t)), h('div.trip-name', t.name)),
    h('div.trip-info',
      t.destination && h('div', icon('pin'), t.destination),
      h('div', icon('calendar'), fmtRange(t.start_date, t.end_date)),
      h('div.small.muted', icon('users'), t.member_names || '')));

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'My trips'), h('p.muted', 'Trips you’ve created or joined.')),
      h('div.spacer'),
      h('button.primary', { onclick: create }, icon('plus'), 'New trip')),
    trips.length ? h('div.trip-grid', trips.map(card))
      : h('div.empty', { style: { marginBottom: '1.5rem' } }, h('div', icon('compass')), h('p', 'No trips yet.'), h('button.primary', { onclick: create }, icon('plus'), 'Plan your first trip')),
    h('form.card.join-box', { onsubmit: join },
      h('div', h('h2', { style: { margin: 0 } }, 'Joining someone else’s trip?'), h('div.small.muted', 'Open the invite link they sent you, or paste it here.')),
      h('div.row', { style: { flexWrap: 'nowrap' } }, joinInput, h('button', { type: 'submit' }, 'Join'))));
}

async function joinPage(code) {
  const t = await api('GET', `/api/join/${encodeURIComponent(code)}`);
  if (t.already_member) { location.replace(`#/t/${t.id}`); return h('div'); }
  return h('div.login',
    h('div.card.invite-card',
      h('div.small.muted', 'You’re invited to'),
      h('h2', t.name),
      h('div.muted', [t.destination, t.start_date && fmtRange(t.start_date, t.end_date)].filter(Boolean).join('  ·  ')),
      t.members?.length ? h('div.small', { style: { margin: '.4rem 0 1rem' } }, `Going: ${t.members.join(', ')}`) : null,
      h('div.row',
        h('button.primary', { onclick: run(async () => { const r = await api('POST', `/api/join/${encodeURIComponent(code)}`); toast('Welcome aboard!'); location.hash = `#/t/${r.id}`; }) }, icon('check'), 'Join this trip'),
        h('a.btn', { href: '#/' }, 'Not now'))));
}

// ---------------- trip settings / people ----------------
async function editTrip() {
  const t = state.trip;
  const v = await formModal('Trip details', [
    ...tripFields,
    { name: 'currency', label: 'Currency (ISO code)', placeholder: 'EUR' },
    { name: 'notes', label: 'Trip notes', type: 'textarea', placeholder: 'Emergency contacts, insurance number, door codes… things everyone needs.' },
  ], t, {
    validate: checkTripDates,
    onDelete: isOwner() ? run(async () => { await api('DELETE', T()); toast('Trip deleted'); location.hash = '#/'; }) : null,
    deleteLabel: 'Delete trip',
    confirmDelete: `Delete “${t.name}” and everything in it for everyone? This can’t be undone.`,
  });
  if (!v) return;
  await mutate('PUT', T(), v);
  refresh();
}

function inviteModal() {
  if (!state.trip) return;
  openModal((close) => {
    const body = h('div');
    const paint = () => {
      const t = state.trip;
      const link = `${location.origin}/join/${t.invite_code}`;
      const linkInput = h('input', { value: link, readOnly: true, onfocus: (e) => e.target.select() });
      body.replaceChildren(
        h('h2', 'People on this trip'),
        h('p.muted', 'Send this link to anyone you want to bring along. They’ll create an account (or log in) and join.'),
        h('div.row', { style: { flexWrap: 'nowrap' } }, linkInput,
          h('button.primary', { type: 'button', onclick: run(async () => { await navigator.clipboard.writeText(link); toast('Link copied'); }) }, icon('copy'), 'Copy')),
        isOwner() ? h('div.small', { style: { marginTop: '.4rem' } },
          h('a', { href: '#', onclick: run(async (e) => {
            e.preventDefault();
            if (!confirm('Make a new link? The old one will stop working (people already in the trip stay in).')) return;
            state.trip = await mutate('POST', T('/invite')); paint();
          }) }, 'Make a new link')) : null,
        h('ul.members', t.members.map((m) => h('li',
          avatar(m.name, t.members.indexOf(m)), h('span', m.name), m.role === 'owner' ? h('span.chip', 'owner') : null,
          m.id === state.me.user.id ? h('span.small.muted', '(you)') : null,
          h('div.spacer'),
          isOwner() && m.id !== state.me.user.id ? h('button.ghost.danger', {
            type: 'button', title: 'Remove from trip',
            onclick: run(async () => {
              if (!confirm(`Remove ${m.name} from this trip?`)) return;
              await mutate('DELETE', T(`/members/${m.id}`)); state.trip = await api('GET', T()); paint(); refresh();
            }),
          }, 'Remove') : null))),
        h('div.foot',
          !isOwner() ? h('button.danger', {
            type: 'button',
            onclick: run(async () => {
              if (!confirm('Leave this trip? You’ll need a new invite link to come back.')) return;
              await api('DELETE', T(`/members/${state.me.user.id}`)); close(); location.hash = '#/';
            }),
          }, 'Leave trip') : null,
          h('div.spacer'),
          h('button', { type: 'button', onclick: close }, 'Done')));
    };
    paint();
    return body;
  });
}

// ---------------- days (the trip's main page) ----------------
const KINDS = {
  stay: { label: 'Stay', add: 'Add a stay' },
  activity: { label: 'Activities', add: 'Add an activity' },
  food: { label: 'Food', add: 'Plan a meal' },
  info: { label: 'Links & details', add: 'Add a link or detail' },
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ACT_TYPES = ['activity', 'sight', 'tour', 'museum', 'nature', 'beach', 'sport', 'shopping', 'nightlife', 'travel', 'rest', 'other'];
const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack', drinks: 'Drinks', other: 'Other' };
const MEAL_ORDER = Object.keys(MEALS);

function itemFields(kind, dateOptions, places = []) {
  const dayField = (name, label, opts = dateOptions) => (opts.length
    ? { name, label, type: 'select', options: opts.map((d) => [d, fmtDay(d)]) }
    : { name, label, type: 'date', required: true });
  const common = {
    location: { name: 'location', label: 'Where', full: true, placeholder: 'Address or place name' },
    notes: { name: 'notes', label: 'Details', type: 'textarea' },
  };
  if (kind === 'stay') {
    const outOpts = dateOptions.length ? [...dateOptions, addDays(dateOptions[dateOptions.length - 1], 1)] : [];
    return [
      { name: 'title', label: 'Where are you staying?', required: true, full: true, placeholder: 'e.g. Casa do Mar (Airbnb)' },
      dayField('date', 'Check-in'), dayField('end_date', 'Check-out', outOpts),
      { name: 'time', label: 'Check-in from', type: 'time' }, { name: 'end_time', label: 'Check-out by', type: 'time' },
      { ...common.location, label: 'Address' },
      { name: 'booking_ref', label: 'Confirmation number' },
      { name: 'url', label: 'Booking link', type: 'url', placeholder: 'https://' },
      { ...common.notes, placeholder: 'Door code, host phone number, parking, Wi-Fi…' },
    ];
  }
  if (kind === 'food') {
    return [
      places.length ? {
        name: 'from_map', label: 'Pick from the food map (optional)', type: 'select', full: true,
        options: [['', '—'], ...places.map((p) => [p.id, p.name])],
        onchange: (id, inputs) => {
          const p = places.find((x) => String(x.id) === id);
          if (!p) return;
          inputs.title.value = p.name;
          inputs.location.value = p.address || `${p.lat}, ${p.lng}`;
          if (p.url) inputs.url.value = p.url;
        },
      } : null,
      { name: 'category', label: 'Meal', type: 'select', options: Object.entries(MEALS) },
      dayField('date', 'Day'),
      { name: 'title', label: 'Where / what', required: true, full: true, placeholder: 'e.g. Time Out Market, or “picnic on the beach”' },
      { name: 'time', label: 'Time', type: 'time' },
      { name: 'booking_ref', label: 'Reservation', placeholder: 'e.g. booked for 4, name Sam' },
      common.location,
      { name: 'url', label: 'Menu or booking link', type: 'url', full: true, placeholder: 'https://' },
      common.notes,
    ];
  }
  if (kind === 'info') {
    return [
      { name: 'title', label: 'Title', required: true, full: true, placeholder: 'e.g. Ferry tickets, Museum PDF, Car rental' },
      dayField('date', 'Day'),
      { name: 'time', label: 'Time (optional)', type: 'time' },
      { name: 'url', label: 'Link', type: 'url', full: true, placeholder: 'https://' },
      { name: 'booking_ref', label: 'Reference / code', full: true },
      { ...common.notes, placeholder: 'Anything else worth knowing' },
    ];
  }
  return [
    { name: 'title', label: 'What', required: true, full: true, placeholder: 'e.g. Sunset at the Miradouro' },
    dayField('date', 'Day'),
    { name: 'category', label: 'Type', type: 'select', options: ACT_TYPES.map((k) => [k, cap(k)]) },
    { name: 'time', label: 'Start', type: 'time' }, { name: 'end_time', label: 'End', type: 'time' },
    common.location,
    { name: 'url', label: 'Link (tickets, info)', type: 'url', placeholder: 'https://' },
    { name: 'booking_ref', label: 'Booking reference' },
    common.notes,
  ];
}
const validateItem = (kind) => (v) => {
  if (kind === 'stay' && v.end_date && v.end_date <= v.date) return 'Check-out has to be after check-in.';
  return null;
};
const tripDateOptions = (extra = []) => {
  const base = dateRange(state.trip.start_date, state.trip.end_date);
  return [...new Set([...base, ...extra.filter(Boolean)])].sort();
};
async function addItem(kind, date, prefill = {}) {
  const places = kind === 'food' ? await api('GET', T('/places')).catch(() => []) : [];
  const defaults = { date, category: kind === 'food' ? 'dinner' : kind === 'activity' ? 'activity' : '', ...(kind === 'stay' ? { end_date: addDays(date, 1) } : {}), ...prefill };
  const v = await formModal(KINDS[kind].add, itemFields(kind, tripDateOptions([date]), places), defaults, { submitLabel: 'Add', validate: validateItem(kind) });
  if (!v) return false;
  delete v.from_map;
  await mutate('POST', T('/items'), { ...v, kind });
  return true;
}
async function editItem(it) {
  const places = it.kind === 'food' ? await api('GET', T('/places')).catch(() => []) : [];
  const v = await formModal(`Edit ${KINDS[it.kind]?.label.toLowerCase() || 'item'}`, itemFields(it.kind, tripDateOptions([it.date, it.end_date]), places), it, {
    validate: validateItem(it.kind),
    onDelete: run(async () => { await mutate('DELETE', T(`/items/${it.id}`)); refresh(); }),
  });
  if (!v) return;
  delete v.from_map;
  await mutate('PUT', T(`/items/${it.id}`), v);
  refresh();
}

async function days() {
  const t = state.trip;
  const [items, dayNotes, flightList, todoList, files] = await Promise.all(['/items', '/days', '/flights', '/todos', '/files'].map((p) => api('GET', T(p))));
  const openTodos = todoList.filter((x) => x.day && !x.done);
  const notesBy = Object.fromEntries(dayNotes.map((d) => [d.date, d]));
  const tripDates = dateRange(t.start_date, t.end_date);
  const stays = items.filter((i) => i.kind === 'stay');
  const extraDates = [...items.filter((i) => i.kind !== 'stay').map((i) => i.date), ...openTodos.map((x) => x.day), ...files.map((f) => f.date)];
  const dates = [...new Set([...tripDates, ...extraDates])].sort();
  const today = todayIso();

  const timeLabel = (it) => (it.time ? `${it.time}${it.end_time ? '–' + it.end_time : ''}` : '');
  const entry = (it, { lead = timeLabel(it), sub, brief } = {}) => h('li.entry', { class: lead ? '' : 'no-lead', onclick: run(() => editItem(it)), title: 'Click to edit' },
    lead && h('div.entry-lead', lead),
    h('div.entry-main',
      h('div.entry-title', it.title),
      sub && h('div.entry-sub', sub),
      !brief && (it.location || it.url || it.booking_ref) && h('div.meta', { onclick: (e) => e.stopPropagation() },
        it.location && h('a', { href: mapsLink(it.location), target: '_blank', rel: 'noopener noreferrer' }, icon('pin'), it.location),
        it.url && h('span', icon('link'), extLink(it.url)),
        it.booking_ref && h('span.chip', icon('ticket'), it.booking_ref)),
      !brief && it.notes && h('div.notes', it.notes)));

  const section = (kind, date, entries) => h('div.sec', { class: `sec-${kind}` },
    h('div.sec-head', h('span.sec-dot'), h('span', KINDS[kind].label), h('div.spacer'),
      h('button.add', { title: KINDS[kind].add, 'aria-label': KINDS[kind].add, onclick: run(async () => { if (await addItem(kind, date)) refresh(); }) }, icon('plus'))),
    entries.length ? h('ul.entries', entries) : h('button.sec-empty', { type: 'button', onclick: run(async () => { if (await addItem(kind, date)) refresh(); }) }, KINDS[kind].add));

  const flightChip = (f, date) => {
    const arriving = f.depart_date !== date;
    return h('a.flight-chip', { href: R('flights') },
      icon('plane'), h('strong', [f.airline, f.flight_no].filter(Boolean).join(' ') || 'Flight'),
      `${f.from_place} → ${f.to_place}`,
      arriving ? ` · arrives ${f.arrive_time || ''}` : f.depart_time ? ` · ${f.depart_time}${f.arrive_time ? '–' + f.arrive_time : ''}` : '');
  };

  // to-dos tagged with this day; ticking one off removes it from here (it stays under Done on the To-do page)
  const todoRow = (x) => h('li.day-todo',
    h('input', { type: 'checkbox', 'aria-label': `Done: ${x.text}`, onchange: run(async () => { await mutate('PUT', T(`/todos/${x.id}`), { done: true }); toast('Done'); refresh(); }) }),
    h('button.day-todo-text', { type: 'button', title: 'Click to edit', onclick: run(() => editTodo(x)) }, x.text),
    x.who ? avatar(x.who, Math.max(0, people().indexOf(x.who))) : null);
  const fileChip = (f) => h('span.file-chip',
    h('a', { href: T(`/files/${f.id}`), target: '_blank', rel: 'noopener', title: `${f.name} · added by ${f.created_by}` }, icon('clip'), h('span', f.name)),
    h('button.ghost', {
      type: 'button', title: 'Delete file', 'aria-label': `Delete ${f.name}`,
      onclick: run(async () => { if (!confirm(`Delete ${f.name}?`)) return; await mutate('DELETE', T(`/files/${f.id}`)); refresh(); }),
    }, icon('x')));
  const uploadTo = (date) => run(async (e) => {
    const picked = [...e.target.files];
    e.target.value = '';
    if (!picked.length) return;
    const fd = new FormData();
    picked.forEach((f) => fd.append('files', f));
    toast(`Uploading ${picked.length} file${picked.length > 1 ? 's' : ''}…`, 60000);
    await mutate('POST', T(`/days/${date}/files`), fd);
    toast('Added');
    refresh();
  });

  const dayCard = (date) => {
    const n = tripDates.indexOf(date);
    const note = notesBy[date] || {};
    const on = (kind) => items.filter((i) => i.kind === kind && i.date === date);

    // stays: checking in and staying over (check-out is only mentioned on the check-in entry)
    const stayEntries = [];
    for (const s of stays) {
      const out = s.end_date && s.end_date > s.date ? s.end_date : addDays(s.date, 1);
      const nights = daysBetween(s.date, out);
      if (s.date === date) stayEntries.push(entry(s, { lead: 'Check-in', sub: [s.time && `from ${s.time}`, `${nights} night${nights > 1 ? 's' : ''}, until ${fmtDay(out)}${s.end_time ? ` ${s.end_time}` : ''}`].filter(Boolean).join(' · ') }));
      else if (date > s.date && date < out) stayEntries.push(entry(s, { lead: `Night ${daysBetween(s.date, date) + 1}/${nights}`, brief: true }));
    }
    const food = on('food').sort((a, b) => MEAL_ORDER.indexOf(a.category) - MEAL_ORDER.indexOf(b.category) || (a.time || '99').localeCompare(b.time || '99'));
    const dayFlights = flightList.filter((f) => f.depart_date === date || (f.arrive_date === date && f.arrive_date !== f.depart_date));

    const dayTodos = openTodos.filter((x) => x.day === date);
    const fileInput = h('input', { type: 'file', multiple: true, hidden: true, onchange: uploadTo(date) });

    const past = date < today;
    const card = h('section.card.day', { class: [date === today && 'today', past && 'past', state.openDays.has(date) && 'open'].filter(Boolean).join(' '), id: `d-${date}` },
      h('div.day-head',
        h('span.day-num', { 'aria-hidden': 'true' }, h('small', fmtMonth(date)), h('b', parseDate(date).getDate())),
        h('div', { style: { flex: 1, minWidth: '220px' } },
          h('div.day-date', fmtLong(date), date === today ? ' · today' : '', n < 0 ? ' · outside trip dates' : ''),
          h('div.day-title', h('input', {
            value: note.title || '', placeholder: 'Give this day a name… (e.g. Beach day)', 'aria-label': 'Day name',
            onchange: run(async (e) => { await mutate('PUT', T(`/days/${date}`), { title: e.target.value, notes: note.notes || '' }); toast('Saved'); }),
          }))),
        past && h('button.ghost.day-expand', {
          type: 'button', title: 'Show or hide this day', 'aria-label': 'Show or hide this day',
          onclick: () => { const open = card.classList.toggle('open'); open ? state.openDays.add(date) : state.openDays.delete(date); },
        }, icon('chevron'))),
      dayFlights.length ? h('div.day-flights', dayFlights.map((f) => flightChip(f, date))) : null,
      dayTodos.length ? h('ul.day-todos', { 'aria-label': 'To-do' }, dayTodos.map(todoRow)) : null,
      h('div.day-body',
        section('stay', date, stayEntries),
        section('activity', date, on('activity').map((it) => entry(it, { lead: timeLabel(it) || 'Anytime', sub: null }))),
        section('food', date, food.map((it) => entry(it, { lead: [MEALS[it.category] || 'Meal', it.time].filter(Boolean).join(' · ') }))),
        section('info', date, on('info').map((it) => entry(it, { lead: it.time || '' })))),
      h('div.day-extras',
        files.filter((f) => f.date === date).map(fileChip),
        fileInput,
        h('button.ghost', { type: 'button', title: 'Tickets, PDFs, photos… up to 15 MB each', onclick: () => fileInput.click() }, icon('clip'), 'Add files'),
        h('button.ghost', { type: 'button', onclick: run(() => addTodo(date)) }, icon('checklist'), 'Add to-do')));
    return card;
  };

  const cd = countdown(t);
  const hero = h('section.trip-hero',
    waves(),
    h('div.hero-main',
      h('div.hero-tags',
        cd && h('span.countdown', cd),
        t.destination && h('span', icon('pin'), t.destination)),
      h('h1', t.name),
      h('div.hero-meta',
        h('span', fmtRange(t.start_date, t.end_date), tripDates.length ? ` · ${tripDates.length} days` : ''),
        h('span.hero-people', { title: t.members.map((m) => m.name).join(', ') }, t.members.map((m, i) => avatar(m.name, i))))),
    h('div.hero-actions',
      h('button.primary', { onclick: inviteModal }, icon('users'), 'Invite people'),
      h('button', { onclick: run(editTrip) }, icon('edit'), 'Edit trip'),
      h('a.btn', { href: T('/calendar.ics'), title: 'Download everything as a calendar file (.ics)' }, icon('download'), 'Add to calendar')));

  const jump = dates.length > 3 ? h('div.day-jump', dates.map((d) => h('button', {
    class: d === today ? 'on' : '', onclick: () => $(`#d-${d}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  }, fmtShort(d), h('span', fmtWeekday(d))))) : null;

  const daysList = dates.length ? h('div.days', { class: hidePast() ? 'hide-past' : '' }, dates.map(dayCard)) : null;
  const pastCount = dates.filter((d) => d < today).length;
  const tools = pastCount ? h('div.days-tools',
    h('label.switch',
      h('input', { type: 'checkbox', role: 'switch', checked: hidePast(), onchange: (e) => {
        localStorage.setItem('hidePastDays', e.target.checked ? '1' : '0');
        daysList.classList.toggle('hide-past', e.target.checked);
      } }),
      h('span.switch-track', h('span.switch-thumb')),
      `Collapse past days (${pastCount})`)) : null;

  const el = h('div',
    hero,
    t.notes ? h('details.card.trip-notes', h('summary', icon('note'), 'Trip notes'), h('div.notes-text', t.notes)) : null,
    jump,
    tools,
    daysList
      || h('div.empty', h('p', 'This trip has no dates yet.'), h('button.primary', { onclick: run(editTrip) }, 'Set dates')));
  el._mounted = () => { if (dates.includes(today) && !state.scrolledTo) { state.scrolledTo = true; $(`#d-${today}`)?.scrollIntoView({ block: 'start' }); } };
  return el;
}

// ---------------- flights ----------------
async function flights() {
  const list = await api('GET', T('/flights'));
  const t = state.trip;
  const fields = () => [
    { name: 'airline', label: 'Airline', placeholder: 'e.g. TAP' },
    { name: 'flight_no', label: 'Flight number', placeholder: 'e.g. TP 669' },
    { name: 'from_place', label: 'From', required: true, placeholder: 'e.g. Amsterdam (AMS)' },
    { name: 'to_place', label: 'To', required: true, placeholder: 'e.g. Lisbon (LIS)' },
    { name: 'depart_date', label: 'Departs', type: 'date', required: true },
    { name: 'depart_time', label: 'Departure time (local)', type: 'time' },
    { name: 'arrive_date', label: 'Arrives', type: 'date', hint: 'Leave empty if it’s the same day' },
    { name: 'arrive_time', label: 'Arrival time (local)', type: 'time' },
    { name: 'booking_ref', label: 'Booking reference', placeholder: 'e.g. X7K2PQ' },
    { name: 'url', label: 'Booking / check-in link', type: 'url', placeholder: 'https://' },
    people().length ? { name: 'travellers', label: 'Who’s on this flight?', type: 'checks', options: people() } : null,
    { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Seats, baggage allowance, terminal, how to get to the airport…' },
  ];
  const validate = (v) => (v.arrive_date && v.arrive_date < v.depart_date ? 'Arrival is before departure.' : null);
  const add = run(async () => {
    const last = list[list.length - 1];
    const v = await formModal('Add a flight', fields(), {
      depart_date: last ? t.end_date || last.depart_date : t.start_date,
      travellers: people(),
      from_place: last?.to_place || '', to_place: last?.from_place || '',
    }, { submitLabel: 'Add flight', validate });
    if (!v) return;
    await mutate('POST', T('/flights'), v);
    refresh();
  });
  const edit = (f) => run(async () => {
    const v = await formModal('Edit flight', fields(), f, { validate, onDelete: run(async () => { await mutate('DELETE', T(`/flights/${f.id}`)); refresh(); }) });
    if (!v) return;
    await mutate('PUT', T(`/flights/${f.id}`), v);
    refresh();
  });

  const label = (f) => {
    if (t.start_date && f.depart_date <= t.start_date) return 'Outbound';
    if (t.end_date && f.depart_date >= t.end_date) return 'Return';
    return null;
  };
  const card = (f) => {
    const arrDate = f.arrive_date && f.arrive_date !== f.depart_date ? f.arrive_date : null;
    const everyone = f.travellers.length && people().length && people().every((p) => f.travellers.includes(p));
    return h('div.card.flight', { onclick: edit(f), title: 'Click to edit' },
      h('div.flight-date', label(f) && h('span.chip', label(f)), h('div.fd-day', fmtDay(f.depart_date))),
      h('div.flight-route',
        h('div.fr-end', h('div.fr-time', f.depart_time || '—'), h('div.fr-place', f.from_place)),
        h('div.fr-line', icon('plane')),
        h('div.fr-end', h('div.fr-time', f.arrive_time || '—', arrDate && h('sup', `+${daysBetween(f.depart_date, arrDate)}`)), h('div.fr-place', f.to_place))),
      h('div.flight-info',
        h('div.fi-no', [f.airline, f.flight_no].filter(Boolean).join(' ') || 'Flight'),
        f.booking_ref && h('div', h('span.chip', icon('ticket'), f.booking_ref)),
        f.travellers.length ? h('div.small.muted', icon('users'), everyone ? 'Everyone' : f.travellers.join(', ')) : null,
        f.url && h('div.small', { onclick: (e) => e.stopPropagation() }, icon('link'), extLink(f.url)),
        f.notes && h('div.small.notes', f.notes)));
  };

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'Flights'), h('p.muted', 'All the flights for this trip, with booking references and who’s on them. Times are local.')),
      h('div.spacer'),
      h('button.primary', { onclick: add }, icon('plus'), 'Add flight')),
    list.length ? h('div.flights', list.map(card))
      : h('div.empty', h('div', icon('plane')), h('p', 'No flights yet.'), h('button.primary', { onclick: add }, icon('plus'), 'Add the first one')));
}

// ---------------- mood board ----------------
async function moodBoard() {
  const items = await api('GET', T('/mood'));
  const uploadFiles = run(async (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const fd = new FormData();
    imgs.forEach((f) => fd.append('images', f));
    toast(`Uploading ${imgs.length} image${imgs.length > 1 ? 's' : ''}…`, 10000);
    await mutate('POST', T('/mood/upload'), fd);
    toast('Added to the board');
    refresh();
  });
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => uploadFiles(e.target.files) });

  const addNote = run(async () => {
    const v = await formModal('Add a note', [
      { name: 'text', label: 'Note', type: 'textarea', required: true, placeholder: 'Vibes, quotes, must-dos…' },
      { name: 'color', label: 'Colour', type: 'color', default: '#fad9be' },
    ]);
    if (!v) return;
    await mutate('POST', T('/mood'), { kind: 'note', ...v });
    refresh();
  });
  const addUrl = run(async () => {
    const v = await formModal('Add from a link', [
      { name: 'url', label: 'Image or web link', type: 'url', required: true, full: true, placeholder: 'https://…' },
      { name: 'text', label: 'Caption', full: true },
    ]);
    if (!v) return;
    const isImg = /\.(jpe?g|png|gif|webp|avif)(\?|$)/i.test(v.url) || /images\.unsplash\.com|pinimg\.com|googleusercontent/.test(v.url);
    await mutate('POST', T('/mood'), { kind: isImg ? 'imageurl' : 'link', ...v });
    refresh();
  });
  const edit = (m) => run(async () => {
    const fields = m.kind === 'note'
      ? [{ name: 'text', label: 'Note', type: 'textarea', required: true }, { name: 'color', label: 'Colour', type: 'color' }]
      : [{ name: 'text', label: 'Caption', type: 'textarea' }];
    const v = await formModal('Edit', fields, m, { onDelete: run(async () => { await mutate('DELETE', T(`/mood/${m.id}`)); refresh(); }) });
    if (!v) return;
    await mutate('PUT', T(`/mood/${m.id}`), v);
    refresh();
  });
  const del = (m) => run(async () => { if (!confirm('Remove from board?')) return; await mutate('DELETE', T(`/mood/${m.id}`)); refresh(); });
  const lightbox = (src) => { const lb = h('div.lightbox', { onclick: () => lb.remove() }, h('img', { src })); document.body.append(lb); };

  const tile = (m) => {
    const tools = h('div.tools', h('button', { onclick: edit(m), title: 'Edit', 'aria-label': 'Edit' }, icon('edit')), h('button', { onclick: del(m), title: 'Remove', 'aria-label': 'Remove' }, icon('trash')));
    const by = h('span.by', m.created_by || '');
    if (m.kind === 'image' || m.kind === 'imageurl') {
      const src = m.kind === 'image' ? `/uploads/${encodeURIComponent(m.image)}` : safeUrl(m.url);
      if (!src) return null;
      return h('div.mood', tools, h('img', { src, loading: 'lazy', alt: m.text || '', onclick: () => lightbox(src), referrerpolicy: 'no-referrer' }), m.text && h('div.cap', m.text));
    }
    if (m.kind === 'link') return h('div.mood.link', tools, safeUrl(m.url) && h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, icon('link'), hostOf(m.url)), m.text && h('div.cap', m.text), by);
    return h('div.mood.note', { style: { background: m.color } }, tools, m.text, by);
  };

  const el = h('div',
    h('div.page-head',
      h('div', h('h1', 'Mood board'), h('p.muted', 'Drop or paste images anywhere on this page. Notes and links welcome too.')),
      h('div.spacer'),
      h('div.row',
        fileInput,
        h('button.primary', { onclick: () => fileInput.click() }, icon('camera'), 'Upload images'),
        h('button', { onclick: addUrl }, icon('link'), 'Add link'),
        h('button', { onclick: addNote }, icon('note'), 'Add note'))),
    items.length ? h('div.masonry', items.map(tile)) : h('div.empty', h('div', icon('board')), 'Nothing here yet. Start pinning inspiration!'));

  el._mounted = () => {
    let depth = 0;
    const onEnter = (e) => { if ([...e.dataTransfer.types].includes('Files')) { depth++; document.body.classList.add('dropzone-active'); } };
    const onLeave = () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dropzone-active'); } };
    const onOver = (e) => e.preventDefault();
    const onDrop = (e) => { e.preventDefault(); depth = 0; document.body.classList.remove('dropzone-active'); uploadFiles(e.dataTransfer.files); };
    const onPaste = (e) => {
      if (state.modalOpen) return;
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); uploadFiles(files); }
    };
    document.addEventListener('dragenter', onEnter); document.addEventListener('dragleave', onLeave);
    document.addEventListener('dragover', onOver); document.addEventListener('drop', onDrop); document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('dragenter', onEnter); document.removeEventListener('dragleave', onLeave);
      document.removeEventListener('dragover', onOver); document.removeEventListener('drop', onDrop); document.removeEventListener('paste', onPaste);
      document.body.classList.remove('dropzone-active');
    };
  };
  return el;
}

// ---------------- food map ----------------
const FOOD_CATS = ['restaurant', 'cafe', 'bar', 'street food', 'bakery', 'dessert', 'market', 'fine dining', 'other'];
const STATUS = { want: ['Want to try', '#e06d1f'], booked: ['Booked', '#3a7ca5'], been: ['Been there', '#4e8a3a'], skip: ['Not for us', '#9a8f7e'] };
const PRICES = ['', '€', '€€', '€€€', '€€€€'];

async function geocode(q) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin', headers: { 'Accept-Language': navigator.language } });
  if (!r.ok) throw new Error('Search failed');
  return r.json();
}
// Pull coordinates out of a pasted Google Maps / OSM / Apple Maps link
function coordsFromUrl(s) {
  const m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
    || s.match(/[?&](?:q|ll|query|mlat)=(-?\d+\.\d+)(?:,|%2C|&mlon=)(-?\d+\.\d+)/i) || s.match(/^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}

async function foodMap() {
  let places = await api('GET', T('/places'));
  const filters = { status: new Set(Object.keys(STATUS)), cat: '' };
  let picking = false;
  let selected = null;
  let map; let layer;

  const banner = h('div.pick-banner', { hidden: true });
  const list = h('div.place-list');
  const mapEl = h('div#map');

  const fields = [
    { name: 'name', label: 'Name', required: true, full: true },
    { name: 'category', label: 'Type', type: 'select', options: FOOD_CATS.map((k) => [k, cap(k)]) },
    { name: 'status', label: 'Status', type: 'select', options: Object.entries(STATUS).map(([k, [l]]) => [k, l]) },
    { name: 'price', label: 'Price', type: 'select', options: PRICES.map((p) => [p, p || '—']) },
    { name: 'rating', label: 'Rating', type: 'stars' },
    { name: 'address', label: 'Address', full: true },
    { name: 'url', label: 'Link (menu, reviews, booking)', type: 'url', full: true, placeholder: 'https://' },
    { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'What to order, opening hours, who recommended it…' },
    { name: 'lat', label: 'Latitude', type: 'number', step: 'any', required: true },
    { name: 'lng', label: 'Longitude', type: 'number', step: 'any', required: true },
  ];

  const save = async (values, id) => {
    if (!Number.isFinite(values.lat) || !Number.isFinite(values.lng)) throw new Error('Pick a location on the map first');
    const p = id ? await mutate('PUT', T(`/places/${id}`), values) : await mutate('POST', T('/places'), values);
    places = await api('GET', T('/places'));
    selected = p.id;
    draw();
  };
  const openEditor = run(async (prefill, id) => {
    const v = await formModal(id ? 'Edit place' : 'Add food spot', fields, prefill, {
      onDelete: id ? run(async () => { await mutate('DELETE', T(`/places/${id}`)); places = await api('GET', T('/places')); selected = null; draw(); }) : null,
    });
    if (v) await save(v, id);
  });
  const planMeal = (p) => run(async () => {
    if (await addItem('food', state.trip.start_date || todayIso(), { title: p.name, location: p.address || `${p.lat}, ${p.lng}`, url: p.url || '' })) toast('Added to the day plan');
  });

  const stopPicking = () => { picking = false; banner.hidden = true; mapEl.classList.remove('picking'); };
  const startPicking = () => {
    picking = true; mapEl.classList.add('picking');
    const q = h('input', { placeholder: 'Search a restaurant, address, or paste a Google Maps link…' });
    const results = h('div.search-results');
    const go = run(async () => {
      const val = q.value.trim();
      if (!val) return;
      const c = coordsFromUrl(val);
      if (c) { stopPicking(); return openEditor({ ...c, status: 'want', category: 'restaurant', url: safeUrl(val) || '' }); }
      results.replaceChildren(h('span.muted.small', 'Searching…'));
      const vb = map.getBounds();
      const r = await geocode(`${val}`).catch(() => []);
      r.sort((a, b) => (vb.contains([b.lat, b.lon]) ? 1 : 0) - (vb.contains([a.lat, a.lon]) ? 1 : 0));
      results.replaceChildren(...(r.length ? r.map((x) => h('button', {
        type: 'button',
        onclick: () => {
          stopPicking();
          openEditor({ name: x.name || val, address: x.display_name, lat: Number(x.lat), lng: Number(x.lon), status: 'want', category: 'restaurant' });
        },
      }, x.display_name)) : [h('span.muted.small', 'No results — try clicking the map instead.')]));
    });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    banner.replaceChildren(
      h('div.row', h('strong', 'Click the map where it is, or search:'), h('div.spacer'), h('button.ghost', { onclick: stopPicking }, icon('x'), 'Cancel')),
      h('div.row', { style: { marginTop: '.5rem', flexWrap: 'nowrap' } }, q, h('button', { onclick: go }, 'Search')),
      results);
    banner.hidden = false;
    q.focus();
  };

  const visible = () => places.filter((p) => filters.status.has(p.status) && (!filters.cat || p.category === filters.cat));
  const popup = (p) => h('div',
    h('div.pn', p.name),
    h('div.small.muted', [cap(p.category || 'other'), STATUS[p.status]?.[0] || p.status, p.price].filter(Boolean).join(' · ')),
    p.rating ? h('div.stars', '★'.repeat(p.rating) + '☆'.repeat(5 - p.rating)) : null,
    p.notes && h('div', { style: { margin: '.3rem 0', whiteSpace: 'pre-wrap' } }, p.notes),
    h('div.row', { style: { gap: '.6rem' } },
      h('a', { href: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, target: '_blank', rel: 'noopener noreferrer' }, 'Directions ↗'),
      extLink(p.url, 'Link ↗'),
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); planMeal(p)(); } }, 'Plan a meal'),
      h('a', { href: '#', onclick: (e) => { e.preventDefault(); openEditor(p, p.id); } }, 'Edit')));

  function draw() {
    const vis = visible();
    layer.clearLayers();
    const markers = {};
    for (const p of vis) {
      const color = STATUS[p.status]?.[1] || '#9a8f7e';
      const m = L.circleMarker([p.lat, p.lng], { radius: selected === p.id ? 11 : 8, color: '#fff', weight: 2, fillColor: color, fillOpacity: 0.95 })
        .bindPopup(() => popup(p)).bindTooltip(p.name, { direction: 'top', offset: [0, -6] });
      m.on('click', () => { selected = p.id; highlight(); });
      m.addTo(layer);
      markers[p.id] = m;
    }
    list.replaceChildren(...(vis.length ? vis.map((p) => h('div.card.place', {
      class: selected === p.id ? 'sel' : '',
      'data-id': p.id,
      onclick: () => { selected = p.id; highlight(); map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15)); markers[p.id]?.openPopup(); },
    },
    h('div.row', { style: { flexWrap: 'nowrap' } },
      h('span.dot', { style: { background: STATUS[p.status]?.[1] } }),
      h('span.name', p.name),
      h('div.spacer'),
      p.price && h('span.chip', p.price)),
    h('div.small.muted', cap(p.category || 'other')),
    p.rating ? h('div.stars.small', '★'.repeat(p.rating)) : null,
    p.notes && h('div.small.muted', { style: { marginTop: '.2rem' } }, p.notes.length > 110 ? p.notes.slice(0, 110) + '…' : p.notes),
    h('div.small.muted', { style: { marginTop: '.25rem' } }, `added by ${p.created_by || '?'}`)))
      : [h('div.empty', places.length ? 'No places match the filters.' : 'No food spots yet. Hit “Add place”.')]));
    draw.markers = markers;
  }
  function highlight() {
    for (const c of list.children) c.classList.toggle('sel', Number(c.dataset.id) === selected);
    for (const [id, m] of Object.entries(draw.markers || {})) m.setRadius(Number(id) === selected ? 11 : 8);
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  const statusChecks = Object.entries(STATUS).map(([k, [l, c]]) => h('label',
    h('input', { type: 'checkbox', checked: true, onchange: (e) => { e.target.checked ? filters.status.add(k) : filters.status.delete(k); draw(); } }),
    h('span.dot', { style: { background: c } }), l));
  const catSel = h('select', { style: { width: 'auto' }, onchange: (e) => { filters.cat = e.target.value; draw(); } },
    h('option', { value: '' }, 'All types'), FOOD_CATS.map((k) => h('option', { value: k }, cap(k))));

  const el = h('div',
    h('div.page-head',
      h('div', h('h1', 'Food map'), h('p.muted', 'Everywhere we want to eat. Use “Plan a meal” to put a spot on a day.')),
      h('div.spacer'),
      h('button.primary', { onclick: () => (picking ? stopPicking() : startPicking()) }, icon('plus'), 'Add place')),
    h('div.toolbar', h('div.legend', statusChecks), h('div.spacer'), catSel),
    banner,
    h('div.food', mapEl, list));

  el._mounted = () => {
    map = L.map(mapEl, { zoomControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on('click', (e) => {
      if (!picking) return;
      stopPicking();
      openEditor({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6), status: 'want', category: 'restaurant' });
    });
    draw();
    if (places.length) map.fitBounds(L.latLngBounds(places.map((p) => [p.lat, p.lng])).pad(0.2), { maxZoom: 15 });
    else {
      map.setView([48.85, 2.35], 3);
      if (state.trip.destination) geocode(state.trip.destination).then((r) => { if (r[0]) map.setView([r[0].lat, r[0].lon], 13); }).catch(() => {});
    }
    setTimeout(() => map.invalidateSize(), 50);
    foodMap.refresh = run(async () => { places = await api('GET', T('/places')); draw(); });
    return () => { map.remove(); foodMap.refresh = null; };
  };
  return el;
}

// ---------------- ideas ----------------
async function ideas() {
  const list = (await api('GET', T('/ideas'))).sort((a, b) => b.votes.length - a.votes.length || b.id - a.id);
  const me = state.me?.user?.name;
  const fields = [
    { name: 'text', label: 'Idea', required: true, full: true, placeholder: 'e.g. Day trip to Sintra' },
    { name: 'url', label: 'Link', type: 'url', full: true, placeholder: 'https://' },
    { name: 'notes', label: 'Details', type: 'textarea' },
  ];
  const add = run(async () => { const v = await formModal('New idea', fields); if (!v) return; await mutate('POST', T('/ideas'), v); refresh(); });
  const edit = (i) => run(async () => {
    const v = await formModal('Edit idea', fields, i, { onDelete: run(async () => { await mutate('DELETE', T(`/ideas/${i.id}`)); refresh(); }) });
    if (!v) return; await mutate('PUT', T(`/ideas/${i.id}`), v); refresh();
  });
  const vote = (i) => run(async () => { await mutate('POST', T(`/ideas/${i.id}/vote`)); refresh(); });
  const plan = (i) => run(async () => {
    if (await addItem('activity', state.trip.start_date || todayIso(), { title: i.text, notes: i.notes, url: i.url })) toast('Added to the day plan');
  });

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'Ideas'), h('p.muted', 'Throw ideas in, vote on them, and put the winners on a day.')),
      h('div.spacer'),
      h('button.primary', { onclick: add }, icon('plus'), 'New idea')),
    list.length ? h('div.ideas', list.map((i) => h('div.card.idea',
      h('button.vote', { class: i.votes.includes(me) ? 'on' : '', onclick: vote(i), title: i.votes.join(', ') || 'No votes yet', 'aria-label': `Vote (${i.votes.length})`, 'aria-pressed': String(i.votes.includes(me)) },
        icon('heart'), h('span.n', i.votes.length)),
      h('div',
        h('div.idea-title', i.text),
        i.notes && h('div.small', { style: { whiteSpace: 'pre-wrap', marginTop: '.2rem' } }, i.notes),
        h('div.small.muted', { style: { marginTop: '.25rem' } },
          `by ${i.created_by || '?'}`, i.votes.length ? ` · liked by ${i.votes.join(', ')}` : '', i.url ? ' · ' : '', extLink(i.url))),
      h('div.row', { style: { gap: '.1rem' } },
        h('button', { onclick: plan(i), title: 'Put on a day' }, icon('calendar'), 'Put on a day'),
        h('button.ghost', { onclick: edit(i), title: 'Edit', 'aria-label': 'Edit' }, icon('edit'))))))
      : h('div.empty', h('div', icon('bulb')), 'No ideas yet. What would make this trip unforgettable?'));
}

// ---------------- packing ----------------
async function packing() {
  const items = await api('GET', T('/packing'));
  const groups = ['', ...people()];
  for (const i of items) if (!groups.includes(i.who)) groups.push(i.who);

  const toggle = (i) => run(async (e) => { await mutate('PUT', T(`/packing/${i.id}`), { done: e.target.checked }); refresh(); });
  const del = (i) => run(async () => { await mutate('DELETE', T(`/packing/${i.id}`)); refresh(); });
  const group = (who) => {
    const its = items.filter((i) => i.who === who);
    const input = h('input', { placeholder: 'Add item…' });
    const add = run(async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      await mutate('POST', T('/packing'), { text, who });
      refresh();
    });
    const done = its.filter((i) => i.done).length;
    return h('div.card',
      h('div.pack-head', who ? avatar(who, groups.indexOf(who) - 1) : h('span.logo', { style: { width: '2rem', height: '2rem', background: 'var(--sea)', color: 'var(--sea-ink)' } }, icon('bag')),
        h('h3', who || 'Shared'), h('div.spacer'), h('span.chip', `${done}/${its.length}`)),
      h('div.progress', { style: { margin: '.7rem 0 .7rem' } }, h('div', { style: { width: `${its.length ? (done / its.length) * 100 : 0}%` } })),
      its.length ? its.map((i) => h('label.pack-item', { class: i.done ? 'done' : '' },
        h('input', { type: 'checkbox', checked: !!i.done, onchange: toggle(i) }),
        h('span', i.text),
        h('button.ghost', { type: 'button', onclick: del(i), title: 'Remove', 'aria-label': `Remove ${i.text}` }, icon('x'))))
        : h('div.small.muted', 'Nothing yet.'),
      h('form.row', { style: { marginTop: '.6rem', flexWrap: 'nowrap' }, onsubmit: add }, input, h('button', { type: 'submit' }, 'Add')));
  };
  const starter = run(async () => {
    const basics = ['Passports / ID', 'Phone chargers', 'Travel adapter', 'Medication', 'Sunscreen', 'Toiletries', 'Travel insurance docs', 'Cash / cards', 'Headphones', 'Reusable water bottle'];
    for (const text of basics) await mutate('POST', T('/packing'), { text, who: '' });
    refresh();
  });
  return h('div',
    h('div.page-head',
      h('div', h('h1', 'Packing list'), h('p.muted', 'Shared stuff (bring one for the group) plus everyone\'s own list.')),
      h('div.spacer'),
      !items.length ? h('button', { onclick: starter }, icon('sparkle'), 'Add the basics') : null),
    h('div.pack-groups', groups.map(group)));
}

// ---------------- to-do ----------------
const todoWhoOptions = (current) => [...new Set(['', ...people(), current || ''])].map((w) => [w, w || 'Anyone']);
const todoDayOptions = (current) => [['', 'No day'], ...tripDateOptions([current]).map((d) => [d, fmtDay(d)])];
const todoFields = (t) => [
  { name: 'text', label: 'What needs doing?', required: true, full: true, placeholder: 'e.g. Book the airport transfer' },
  { name: 'who', label: 'Who’s on it', type: 'select', options: todoWhoOptions(t.who) },
  { name: 'due_date', label: 'Do it by', type: 'date' },
  { name: 'day', label: 'Show on day', type: 'select', full: true, options: todoDayOptions(t.day), hint: 'Optional. It shows on that day until it’s done.' },
  { name: 'url', label: 'Link', type: 'url', full: true, placeholder: 'https://' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];
async function addTodo(day) {
  const v = await formModal('Add a to-do', todoFields({ day }), { day }, { submitLabel: 'Add' });
  if (!v) return;
  await mutate('POST', T('/todos'), v);
  refresh();
}
async function editTodo(t) {
  const v = await formModal('Edit to-do', todoFields(t), t, { onDelete: run(async () => { await mutate('DELETE', T(`/todos/${t.id}`)); refresh(); }) });
  if (!v) return;
  await mutate('PUT', T(`/todos/${t.id}`), v);
  refresh();
}

let todoFilter = 'all'; // all | mine
async function todos() {
  const list = await api('GET', T('/todos'));
  const me = state.me.user.name;
  const today = todayIso();
  const whoOptions = todoWhoOptions();
  const edit = (t) => run(() => editTodo(t));
  const toggle = (t) => run(async (e) => { await mutate('PUT', T(`/todos/${t.id}`), { done: e.target.checked }); refresh(); });

  // quick add
  const text = h('input', { placeholder: 'Add a to-do… (e.g. Renew passport)', 'aria-label': 'New to-do' });
  const whoSel = h('select', { 'aria-label': 'Who’s on it' }, whoOptions.map(([v, l]) => h('option', { value: v }, l)));
  const due = h('input', { type: 'date', 'aria-label': 'Do it by', title: 'Do it by' });
  const daySel = h('select', { 'aria-label': 'Show on day', title: 'Show on day' }, todoDayOptions().map(([v, l]) => h('option', { value: v }, l)));
  const quickAdd = run(async (e) => {
    e.preventDefault();
    if (!text.value.trim()) return;
    await mutate('POST', T('/todos'), { text: text.value.trim(), who: whoSel.value, due_date: due.value, day: daySel.value });
    refresh();
    setTimeout(() => $('.todo-add input')?.focus(), 50);
  });
  const starter = run(async () => {
    const tripStart = state.trip.start_date;
    const before = (n) => (tripStart ? addDays(tripStart, -n) : '');
    const basics = [
      ['Check everyone’s passport / ID is valid', 60], ['Book flights', 45], ['Book places to stay', 45],
      ['Buy travel insurance', 30], ['Check visa / entry requirements', 30], ['Plan getting to and from the airport', 14],
      ['Book restaurants that need a reservation', 10], ['Download offline maps', 2],
    ];
    for (const [t, n] of basics) await mutate('POST', T('/todos'), { text: t, due_date: before(n) });
    refresh();
  });

  const dueChip = (t) => {
    if (!t.due_date) return null;
    if (t.done) return h('span.chip', icon('calendar'), fmtShort(t.due_date));
    const d = daysBetween(today, t.due_date);
    const label = d < 0 ? `Overdue · ${fmtShort(t.due_date)}` : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d < 7 ? fmtDay(t.due_date) : fmtShort(t.due_date);
    return h('span.chip', { class: d < 0 ? 'overdue' : d <= 3 ? 'soon' : '' }, icon('calendar'), label);
  };
  const row = (t) => h('li.todo', { class: t.done ? 'done' : '' },
    h('input', { type: 'checkbox', checked: !!t.done, onchange: toggle(t), 'aria-label': `Done: ${t.text}` }),
    h('div.todo-main', { onclick: edit(t), title: 'Click to edit' },
      h('div.todo-text', t.text),
      h('div.todo-meta',
        dueChip(t),
        t.day ? h('span.chip', `For ${fmtDay(t.day)}`) : null,
        t.who ? h('span.todo-who', avatar(t.who, people().indexOf(t.who)), t.who) : null,
        t.done && t.done_by ? h('span.small.muted', `done by ${t.done_by}`) : null,
        t.url ? h('span', { onclick: (e) => e.stopPropagation() }, extLink(t.url)) : null),
      t.notes && !t.done ? h('div.todo-notes', t.notes) : null),
    h('button.ghost', { onclick: edit(t), title: 'Edit', 'aria-label': `Edit ${t.text}` }, icon('edit')));

  const shown = list.filter((t) => todoFilter === 'all' || t.who === me);
  const open = shown.filter((t) => !t.done);
  const done = shown.filter((t) => t.done);
  const allDone = list.filter((t) => t.done).length;
  const mineOpen = list.filter((t) => !t.done && t.who === me).length;
  const tab = (key, label) => h('button', { type: 'button', class: todoFilter === key ? 'on' : '', onclick: () => { todoFilter = key; refresh(); } }, label);

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'To-do'), h('p.muted', 'Everything to sort out for this trip, and who’s doing it.')),
      h('div.spacer'),
      h('div.tabs.todo-tabs', tab('all', 'Everyone'), tab('mine', `Mine${mineOpen ? ` (${mineOpen})` : ''}`))),
    h('form.card.todo-add', { onsubmit: quickAdd }, text, whoSel, due, daySel, h('button.primary', { type: 'submit' }, icon('plus'), 'Add')),
    list.length ? h('div.todo-progress',
      h('div.progress', h('div', { style: { width: `${(allDone / list.length) * 100}%` } })),
      h('span.small.muted', `${allDone} of ${list.length} done`)) : null,
    open.length ? h('ul.card.todo-list', open.map(row))
      : h('div.empty', h('div', icon('checklist')),
        list.length ? (todoFilter === 'mine' ? 'Nothing assigned to you. Nice!' : 'All done. Nice work!') : 'Nothing to do yet.',
        !list.length ? h('div', { style: { marginTop: '.8rem' } }, h('button', { onclick: starter }, icon('sparkle'), 'Add the usual pre-trip to-dos')) : null),
    done.length ? h('details.todo-done', h('summary', `Done (${done.length})`), h('ul.card.todo-list', done.map(row))) : null);
}

// ---------------- budget ----------------
async function budget() {
  const exp = await api('GET', T('/expenses'));
  const travellers = people();
  const ECATS = ['food', 'stay', 'transport', 'flights', 'activities', 'shopping', 'other'];
  const payers = [...new Set([...travellers, ...exp.map((e) => e.paid_by).filter(Boolean)])];
  const fields = [
    { name: 'description', label: 'What', required: true, full: true },
    { name: 'amount', label: `Amount (${state.trip.currency || 'EUR'})`, type: 'number', step: '0.01', required: true },
    { name: 'date', label: 'Date', type: 'date' },
    { name: 'paid_by', label: 'Paid by', type: 'select', options: payers },
    { name: 'category', label: 'Category', type: 'select', options: ECATS },
    { name: 'split_between', label: 'Split between', type: 'checks', options: travellers },
  ];
  const add = run(async () => {
    const v = await formModal('Add expense', fields, { date: todayIso(), paid_by: state.me.user?.name, split_between: travellers, category: 'food' });
    if (!v) return; await mutate('POST', T('/expenses'), v); refresh();
  });
  const edit = (e) => run(async () => {
    const v = await formModal('Edit expense', fields, e, { onDelete: run(async () => { await mutate('DELETE', T(`/expenses/${e.id}`)); refresh(); }) });
    if (!v) return; await mutate('PUT', T(`/expenses/${e.id}`), v); refresh();
  });

  // balances
  const bal = Object.fromEntries(travellers.map((t) => [t, 0]));
  const paid = Object.fromEntries(travellers.map((t) => [t, 0]));
  const byCat = {};
  let total = 0;
  for (const e of exp) {
    total += e.amount;
    byCat[e.category] = (byCat[e.category] || 0) + e.amount;
    const split = e.split_between?.length ? e.split_between : travellers;
    bal[e.paid_by] = (bal[e.paid_by] || 0) + e.amount;
    paid[e.paid_by] = (paid[e.paid_by] || 0) + e.amount;
    for (const p of split) bal[p] = (bal[p] || 0) - e.amount / split.length;
  }
  // settle up: greedy match biggest debtor with biggest creditor
  const settle = [];
  const debt = Object.entries(bal).map(([n, v]) => ({ n, v: Math.round(v * 100) / 100 }));
  for (let guard = 0; guard < 50; guard++) {
    debt.sort((a, b) => a.v - b.v);
    const lo = debt[0]; const hi = debt[debt.length - 1];
    if (!lo || lo.v > -0.01 || hi.v < 0.01) break;
    const amt = Math.min(-lo.v, hi.v);
    settle.push(`${lo.n} → ${hi.n}: ${money(amt)}`);
    lo.v += amt; hi.v -= amt;
  }

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'Budget'), h('p.muted', 'Track shared costs and see who owes whom.')),
      h('div.spacer'),
      h('button.primary', { onclick: add }, icon('plus'), 'Add expense')),
    h('div.two-col',
      h('div.card.table-wrap', exp.length ? h('table',
        h('thead', h('tr', h('th', 'Date'), h('th', 'What'), h('th', 'Paid by'), h('th.hide-sm', 'Split'), h('th.num', 'Amount'), h('th'))),
        h('tbody', exp.map((e) => h('tr',
          h('td.nowrap', e.date ? fmtShort(e.date) : ''),
          h('td', e.description, ' ', h('span.chip', e.category)),
          h('td', e.paid_by),
          h('td.small.muted.hide-sm', e.split_between?.length === travellers.length ? 'everyone' : (e.split_between || []).join(', ')),
          h('td.num', money(e.amount)),
          h('td', h('button.ghost', { onclick: edit(e), title: 'Edit', 'aria-label': 'Edit expense' }, icon('edit'))))))) : h('div.empty', h('div', icon('wallet')), 'No expenses yet.')),
      h('div.grid',
        h('div.card.total-card', h('h3', 'Total spent'), h('div.big', money(total)),
          travellers.length ? h('div.small.muted', `${money(total / travellers.length)} per person`) : null,
          Object.keys(byCat).length ? h('table', { style: { marginTop: '.6rem' } }, h('tbody',
            Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => h('tr', h('td', c), h('td.num', money(v)))))) : null),
        h('div.card', h('h3', 'Balances'), h('table', h('tbody', Object.entries(bal).map(([n, v]) => h('tr',
          h('td', n), h('td.num.small.muted', `paid ${money(paid[n] || 0)}`), h('td.num', { class: v > 0.005 ? 'pos' : v < -0.005 ? 'neg' : '' }, money(v))))))),
        h('div.card', h('h3', 'Settle up'), settle.length ? h('ul.settle', settle.map((s) => h('li', s))) : h('p.muted', 'All square!')))));
}

// ---------------- boot ----------------
async function boot() {
  if (!$('#logo').firstChild) $('#logo').append(icon('compass'));
  state.me = await api('GET', '/api/me');
  await render();
}
// Invite links look like /join/<code>; the app itself routes on the #hash.
{
  const m = location.pathname.match(/^\/join\/([\w-]+)\/?$/);
  if (m) history.replaceState(null, '', `/#/join/${m[1]}`);
}
window.addEventListener('hashchange', () => { state.scrolledTo = false; render(); window.scrollTo(0, 0); });
boot().catch((e) => { $('#view').replaceChildren(h('div.empty', 'Could not load: ', e.message)); });
