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
    else if (k === 'class') el.className += ' ' + v;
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
const extLink = (url, text) => (safeUrl(url) ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text || hostOf(url)) : null);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const mapsLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.me?.user) { state.me.user = null; renderAuth(); }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast('⚠️ ' + e.message, 4000); } };

// dates (all local, YYYY-MM-DD strings)
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayIso = () => iso(new Date());
const fmtDay = (s) => parseDate(s).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtLong = (s) => parseDate(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
function dateRange(a, b) {
  if (!a || !b || b < a) return [];
  const out = []; const d = parseDate(a);
  while (iso(d) <= b && out.length < 120) { out.push(iso(d)); d.setDate(d.getDate() + 1); }
  return out;
}

// ---------------- state ----------------
const state = { me: null, trip: null, rev: 0, route: '', modalOpen: false };
const canEdit = () => state.me?.user?.role === 'editor';
const editOnly = (el) => (canEdit() ? el : null);
const money = (n) => {
  const cur = (state.trip?.currency || 'EUR').toUpperCase();
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(n || 0); }
  catch { return `${(n || 0).toFixed(2)} ${cur}`; }
};

// ---------------- modal / forms ----------------
/**
 * fields: [{name, label, type: text|textarea|date|time|number|select|url|color|checks|stars, options, full, required, placeholder, step}]
 * Resolves with the values object, or null when cancelled.
 */
function formModal(title, fields, values = {}, { submitLabel = 'Save', extra, onDelete } = {}) {
  return new Promise((resolve) => {
    state.modalOpen = true;
    const inputs = {};
    const close = (v) => { state.modalOpen = false; bg.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);

    const fieldEls = fields.map((f) => {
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
        input = h('input', { name: f.name, type: f.type || 'text', value: v, placeholder: f.placeholder || '', step: f.step || null });
      }
      if (f.required) input.required = true;
      inputs[f.name] = input;
      return h('div', { class: f.full || f.type === 'textarea' || f.type === 'checks' ? 'full' : '' }, h('label', f.label), input);
    });

    const err = h('div.err');
    const form = h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const out = {};
        for (const f of fields) {
          const i = inputs[f.name];
          out[f.name] = i.getValue ? i.getValue() : f.type === 'number' ? (i.value === '' ? null : Number(i.value)) : i.value.trim();
        }
        close(out);
      },
    },
    h('h2', title),
    h('div.fields', fieldEls, extra ? h('div.full', extra(inputs)) : null),
    err,
    h('div.foot',
      onDelete ? h('button.danger', { type: 'button', onclick: async () => { if (confirm('Delete this?')) { close(null); await onDelete(); } } }, '🗑 Delete') : null,
      h('div.spacer'),
      h('button', { type: 'button', onclick: () => close(null) }, 'Cancel'),
      h('button.primary', { type: 'submit' }, submitLabel)));
    const bg = h('div.modal-bg', { onmousedown: (e) => { if (e.target === bg) close(null); } }, h('div.modal', form));
    document.body.append(bg);
    const first = form.querySelector('input:not([type=checkbox]), textarea, select');
    if (first) setTimeout(() => first.focus(), 30);
  });
}

// ---------------- auth ----------------
function renderAuth() {
  const box = $('#auth');
  box.replaceChildren();
  const u = state.me?.user;
  if (u) {
    box.append(
      h('span.muted', `👋 ${u.name}`, u.role === 'viewer' ? ' (view only)' : ''),
      h('button.ghost', { onclick: run(async () => { await api('POST', '/api/logout'); location.reload(); }) }, 'Log out'));
  } else if (state.me?.canRead) {
    box.append(h('button', { onclick: () => loginModal() }, '🔑 Log in to edit'));
  }
}
async function loginModal() {
  const v = await formModal('Log in', [
    { name: 'username', label: 'Name', required: true, full: true },
    { name: 'password', label: 'Password', type: 'password', required: true, full: true },
  ], {}, { submitLabel: 'Log in' });
  if (!v) return;
  try {
    await api('POST', '/api/login', v);
    await boot();
  } catch (e) { toast('⚠️ ' + e.message); }
}
function loginPage() {
  const err = h('div.err');
  const user = h('input', { name: 'username', autocomplete: 'username', required: true, placeholder: 'Your name' });
  const pass = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true, placeholder: 'Password' });
  return h('div.card.login',
    h('h1', '🧭 Trip Planner'),
    h('p.muted', 'Log in to see the plans.'),
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault(); err.textContent = '';
        try { await api('POST', '/api/login', { username: user.value, password: pass.value }); await boot(); }
        catch (ex) { err.textContent = ex.message; }
      },
    }, h('div', h('label', 'Name'), user), h('div', h('label', 'Password'), pass), err, h('button.primary', { type: 'submit' }, 'Log in')));
}

// ---------------- router ----------------
const routes = {
  '': overview, schedule, mood: moodBoard, food: foodMap, ideas, packing, budget,
};
let cleanup = null;
async function render() {
  const view = $('#view');
  if (!state.me?.canRead) { $('#nav').hidden = true; view.replaceChildren(loginPage()); return; }
  $('#nav').hidden = false;
  const name = location.hash.replace(/^#\/?/, '').split('/')[0];
  const fn = routes[name] || overview;
  for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('active', a.getAttribute('href') === `#/${name}`);
  if (cleanup) { cleanup(); cleanup = null; }
  try {
    state.trip = await api('GET', '/api/trip');
    $('#brand-name').textContent = state.trip.name || 'Trip Planner';
    document.title = `${state.trip.name} · Trip Planner`;
    const el = await fn();
    view.replaceChildren(el);
    if (el._mounted) cleanup = el._mounted() || null;
  } catch (e) {
    view.replaceChildren(h('div.empty', '⚠️ ', e.message));
  }
}
const refresh = () => render();

// poll for changes made by other people
setInterval(async () => {
  if (!state.me?.canRead || document.hidden || state.modalOpen) return;
  if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  try {
    const { rev } = await api('GET', '/api/rev');
    if (state.rev && rev !== state.rev) { state.rev = rev; await softRefresh(); }
    state.rev = rev;
  } catch {}
}, 12000);
async function softRefresh() {
  const y = window.scrollY;
  if (location.hash.startsWith('#/food') && foodMap.refresh) return foodMap.refresh();
  await render();
  window.scrollTo(0, y);
}
async function mutate(method, url, body) {
  const r = await api(method, url, body);
  try { state.rev = (await api('GET', '/api/rev')).rev; } catch {}
  return r;
}

// ---------------- overview ----------------
async function overview() {
  const t = state.trip;
  const [sched, places, ideasL, pack, exp] = await Promise.all(
    ['schedule', 'places', 'ideas', 'packing', 'expenses'].map((r) => api('GET', `/api/${r}`)));

  let countdown = 'Set your travel dates to start the countdown';
  const today = todayIso();
  if (t.start_date) {
    const d = daysBetween(today, t.start_date);
    if (d > 1) countdown = `✈️ ${d} days to go`;
    else if (d === 1) countdown = '✈️ Tomorrow! Pack your bags';
    else if (d === 0) countdown = '🎉 It starts today!';
    else if (t.end_date && today <= t.end_date) countdown = `📍 Day ${-d + 1} of ${daysBetween(t.start_date, t.end_date) + 1}`;
    else countdown = '📸 Trip complete — hope it was amazing';
  }
  const packed = pack.filter((p) => p.done).length;
  const spent = exp.reduce((s, e) => s + (e.amount || 0), 0);
  const upcoming = sched.filter((s) => s.date >= today).slice(0, 5);
  const topIdeas = [...ideasL].sort((a, b) => b.votes.length - a.votes.length).slice(0, 3);

  const stat = (href, num, lbl, extra) => h('a.card.stat', { href }, h('span.num', num), h('span.lbl', lbl), extra);
  return h('div',
    h('section.hero',
      editOnly(h('button.edit', { onclick: run(editTrip) }, '✏️ Edit trip')),
      h('h1', t.name || 'Our next trip'),
      h('div.dest', [t.destination && `📍 ${t.destination}`, t.start_date && `🗓 ${fmtDay(t.start_date)}${t.end_date ? ' – ' + fmtDay(t.end_date) : ''}`].filter(Boolean).join('   ·   ') || 'Where are we going?'),
      h('div.countdown', countdown)),
    h('div.grid.cols-4',
      stat('#/schedule', sched.length, 'things scheduled'),
      stat('#/food', places.length, `food spots (${places.filter((p) => p.status === 'been').length} tried)`),
      stat('#/ideas', ideasL.length, 'ideas floated'),
      stat('#/packing', `${packed}/${pack.length}`, 'packed', h('div.progress', h('div', { style: { width: `${pack.length ? (packed / pack.length) * 100 : 0}%` } }))),
      stat('#/budget', money(spent), 'spent so far')),
    h('div.grid', { style: { gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginTop: '1rem' } },
      h('div.card',
        h('h3', '⏭ Coming up'),
        upcoming.length ? h('ul', { style: { paddingLeft: '1.1rem', margin: 0 } },
          upcoming.map((s) => h('li', h('strong', fmtDay(s.date), s.time ? ` ${s.time}` : ''), ' — ', s.title)))
          : h('p.muted', 'Nothing upcoming yet. ', h('a', { href: '#/schedule' }, 'Plan a day →'))),
      h('div.card',
        h('h3', '🔥 Top ideas'),
        topIdeas.length ? h('ul', { style: { paddingLeft: '1.1rem', margin: 0 } },
          topIdeas.map((i) => h('li', i.text, ' ', h('span.chip', `👍 ${i.votes.length}`))))
          : h('p.muted', 'No ideas yet. ', h('a', { href: '#/ideas' }, 'Add one →'))),
      h('div.card',
        h('h3', '📝 Trip notes'),
        t.notes ? h('div.notes-text', t.notes) : h('p.muted', 'Flights, hotel confirmations, door codes… put the essentials here.'),
        h('p.small', { style: { marginTop: '1rem' } }, h('a', { href: '/api/schedule.ics' }, '📅 Export schedule to your calendar (.ics)')))));
}
async function editTrip() {
  const t = state.trip;
  const v = await formModal('Trip details', [
    { name: 'name', label: 'Trip name', required: true, full: true },
    { name: 'destination', label: 'Destination', full: true, placeholder: 'e.g. Lisbon, Portugal' },
    { name: 'start_date', label: 'Start date', type: 'date' },
    { name: 'end_date', label: 'End date', type: 'date' },
    { name: 'currency', label: 'Currency (ISO code)', placeholder: 'EUR' },
    { name: 'notes', label: 'Trip notes', type: 'textarea', placeholder: 'Flight numbers, hotel address, emergency contacts…' },
  ], t);
  if (!v) return;
  if (v.start_date && v.end_date && v.end_date < v.start_date) return toast('End date is before start date');
  await mutate('PUT', '/api/trip', v);
  refresh();
}

// ---------------- schedule ----------------
const CATS = {
  activity: '🎟', food: '🍽', travel: '🚆', flight: '✈️', stay: '🏨', sight: '🏛', nature: '🌲', shopping: '🛍', nightlife: '🍸', rest: '😴', other: '📌',
};
const scheduleFields = (dates) => [
  { name: 'title', label: 'What', required: true, full: true, placeholder: 'e.g. Sunset at the viewpoint' },
  dates.length ? { name: 'date', label: 'Day', type: 'select', options: dates.map((d) => [d, fmtDay(d)]) } : { name: 'date', label: 'Date', type: 'date', required: true },
  { name: 'category', label: 'Type', type: 'select', options: Object.entries(CATS).map(([k, e]) => [k, `${e} ${k}`]) },
  { name: 'time', label: 'Start', type: 'time' },
  { name: 'end_time', label: 'End', type: 'time' },
  { name: 'location', label: 'Where', full: true, placeholder: 'Address or place name' },
  { name: 'url', label: 'Link (tickets, booking…)', type: 'url', full: true, placeholder: 'https://' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];
async function schedule() {
  const t = state.trip;
  const [items, dayNotes] = await Promise.all([api('GET', '/api/schedule'), api('GET', '/api/days')]);
  const notesBy = Object.fromEntries(dayNotes.map((d) => [d.date, d]));
  const tripDates = dateRange(t.start_date, t.end_date);
  const dates = [...new Set([...tripDates, ...items.map((i) => i.date)])].sort();
  const pickDates = dates.length ? [...new Set([...tripDates.length ? tripDates : dates])] : [];
  const today = todayIso();

  const addItem = (date) => run(async () => {
    const v = await formModal('Add to schedule', scheduleFields(pickDates.includes(date) ? pickDates : []), { date, category: 'activity' });
    if (!v) return;
    await mutate('POST', '/api/schedule', v);
    refresh();
  });
  const editItem = (it) => run(async () => {
    const fieldDates = [...new Set([...pickDates, it.date])].sort();
    const v = await formModal('Edit', scheduleFields(fieldDates), it, {
      onDelete: run(async () => { await mutate('DELETE', `/api/schedule/${it.id}`); refresh(); }),
    });
    if (!v) return;
    await mutate('PUT', `/api/schedule/${it.id}`, v);
    refresh();
  });

  const dayCard = (date) => {
    const its = items.filter((i) => i.date === date);
    const n = tripDates.indexOf(date);
    const note = notesBy[date] || {};
    const titleEl = canEdit()
      ? h('input', {
        value: note.title || '', placeholder: 'Give this day a theme…', 'aria-label': 'Day title',
        onchange: run(async (e) => { await mutate('PUT', `/api/days/${date}`, { title: e.target.value, notes: note.notes || '' }); toast('Saved'); }),
      })
      : note.title || '';
    return h('section.card.day', { class: date === today ? 'today' : '', id: `d-${date}` },
      h('div.day-head',
        h('span.day-num', n >= 0 ? `Day ${n + 1}` : '✦'),
        h('div', { style: { flex: 1 } },
          h('div.small.muted', fmtLong(date), date === today ? ' · today' : ''),
          h('div.day-title', titleEl))),
      its.length
        ? h('ul.items', its.map((it) => h('li.item',
          h('div.time', it.time ? `${it.time}${it.end_time ? '–' + it.end_time : ''}` : 'Anytime'),
          h('div',
            h('div.title', `${CATS[it.category] || '📌'} `, it.title),
            (it.location || it.url) && h('div.meta',
              it.location && h('a', { href: mapsLink(it.location), target: '_blank', rel: 'noopener noreferrer' }, '📍 ', it.location),
              it.url && h('span', '🔗 ', extLink(it.url))),
            it.notes && h('div.notes', it.notes)),
          editOnly(h('div.actions', h('button.ghost', { title: 'Edit', onclick: editItem(it) }, '✏️'))))))
        : h('div.day-empty', 'Nothing planned yet — free day!'),
      editOnly(h('div.day-foot', h('button.ghost', { onclick: addItem(date) }, '＋ Add something'))));
  };

  const head = h('div.page-head',
    h('div', h('h1', '🗓 Daily schedule'), h('p.muted', t.start_date ? `${fmtLong(t.start_date)} → ${t.end_date ? fmtLong(t.end_date) : '?'}` : 'Set trip dates on the overview page to get one card per day.')),
    h('div.spacer'),
    h('a.btn', { href: '/api/schedule.ics' }, '📅 Export .ics'),
    editOnly(h('button.primary', { onclick: addItem(dates.includes(today) ? today : dates[0] || t.start_date || today) }, '＋ Add item')),
    !t.start_date ? editOnly(h('button', { onclick: run(editTrip) }, 'Set dates')) : null);

  const el = h('div', head, dates.length ? h('div.days', dates.map(dayCard)) : h('div.empty', 'No days yet. Set your trip dates, or add a first item.'));
  el._mounted = () => { if (dates.includes(today)) $(`#d-${today}`)?.scrollIntoView({ block: 'start' }); };
  return el;
}

// ---------------- mood board ----------------
async function moodBoard() {
  const items = await api('GET', '/api/mood');
  const uploadFiles = run(async (files) => {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    const fd = new FormData();
    imgs.forEach((f) => fd.append('images', f));
    toast(`Uploading ${imgs.length} image${imgs.length > 1 ? 's' : ''}…`, 10000);
    await mutate('POST', '/api/mood/upload', fd);
    toast('Added to the board ✨');
    refresh();
  });
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => uploadFiles(e.target.files) });

  const addNote = run(async () => {
    const v = await formModal('Add a note', [
      { name: 'text', label: 'Note', type: 'textarea', required: true, placeholder: 'Vibes, quotes, must-dos…' },
      { name: 'color', label: 'Colour', type: 'color', default: '#fde68a' },
    ]);
    if (!v) return;
    await mutate('POST', '/api/mood', { kind: 'note', ...v });
    refresh();
  });
  const addUrl = run(async () => {
    const v = await formModal('Add from a link', [
      { name: 'url', label: 'Image or web link', type: 'url', required: true, full: true, placeholder: 'https://…' },
      { name: 'text', label: 'Caption', full: true },
    ]);
    if (!v) return;
    const isImg = /\.(jpe?g|png|gif|webp|avif)(\?|$)/i.test(v.url) || /images\.unsplash\.com|pinimg\.com|googleusercontent/.test(v.url);
    await mutate('POST', '/api/mood', { kind: isImg ? 'imageurl' : 'link', ...v });
    refresh();
  });
  const edit = (m) => run(async () => {
    const fields = m.kind === 'note'
      ? [{ name: 'text', label: 'Note', type: 'textarea', required: true }, { name: 'color', label: 'Colour', type: 'color' }]
      : [{ name: 'text', label: 'Caption', type: 'textarea' }];
    const v = await formModal('Edit', fields, m, { onDelete: run(async () => { await mutate('DELETE', `/api/mood/${m.id}`); refresh(); }) });
    if (!v) return;
    await mutate('PUT', `/api/mood/${m.id}`, v);
    refresh();
  });
  const del = (m) => run(async () => { if (!confirm('Remove from board?')) return; await mutate('DELETE', `/api/mood/${m.id}`); refresh(); });
  const lightbox = (src) => { const lb = h('div.lightbox', { onclick: () => lb.remove() }, h('img', { src })); document.body.append(lb); };

  const tile = (m) => {
    const tools = editOnly(h('div.tools', h('button.ghost', { onclick: edit(m), title: 'Edit' }, '✏️'), h('button.ghost', { onclick: del(m), title: 'Remove' }, '🗑')));
    const by = h('span.by', m.created_by || '');
    if (m.kind === 'image' || m.kind === 'imageurl') {
      const src = m.kind === 'image' ? `/uploads/${encodeURIComponent(m.image)}` : safeUrl(m.url);
      if (!src) return null;
      return h('div.mood', tools, h('img', { src, loading: 'lazy', alt: m.text || '', onclick: () => lightbox(src), referrerpolicy: 'no-referrer' }), m.text && h('div.cap', m.text));
    }
    if (m.kind === 'link') return h('div.mood.link', tools, extLink(m.url, `🔗 ${hostOf(m.url)}`), m.text && h('div.cap', m.text), by);
    return h('div.mood.note', { style: { background: m.color } }, tools, m.text, by);
  };

  const el = h('div',
    h('div.page-head',
      h('div', h('h1', '🎨 Mood board'), h('p.muted', canEdit() ? 'Drop or paste images anywhere on this page. Notes and links welcome too.' : 'The vibe we\'re going for.')),
      h('div.spacer'),
      editOnly(h('div.row',
        fileInput,
        h('button.primary', { onclick: () => fileInput.click() }, '📷 Upload images'),
        h('button', { onclick: addUrl }, '🔗 Add link'),
        h('button', { onclick: addNote }, '📝 Add note')))),
    items.length ? h('div.masonry', items.map(tile)) : h('div.empty', 'Nothing here yet. Start pinning inspiration!'));

  el._mounted = () => {
    if (!canEdit()) return null;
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
const FOOD_CATS = { restaurant: '🍽', cafe: '☕', bar: '🍷', 'street food': '🌮', bakery: '🥐', dessert: '🍦', market: '🧺', 'fine dining': '🥂', other: '📍' };
const STATUS = { want: ['Want to try', '#f59e0b'], booked: ['Booked', '#3b82f6'], been: ['Been there', '#16a34a'], skip: ['Not for us', '#9ca3af'] };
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
  let places = await api('GET', '/api/places');
  const filters = { status: new Set(Object.keys(STATUS)), cat: '' };
  let picking = false;
  let selected = null;
  let map; let layer;

  const banner = h('div.pick-banner', { hidden: true });
  const list = h('div.place-list');
  const mapEl = h('div#map');

  const fields = [
    { name: 'name', label: 'Name', required: true, full: true },
    { name: 'category', label: 'Type', type: 'select', options: Object.entries(FOOD_CATS).map(([k, e]) => [k, `${e} ${k}`]) },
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
    const p = id ? await mutate('PUT', `/api/places/${id}`, values) : await mutate('POST', '/api/places', values);
    places = await api('GET', '/api/places');
    selected = p.id;
    draw();
  };
  const openEditor = run(async (prefill, id) => {
    const v = await formModal(id ? 'Edit place' : 'Add food spot', fields, prefill, {
      onDelete: id ? run(async () => { await mutate('DELETE', `/api/places/${id}`); places = await api('GET', '/api/places'); selected = null; draw(); }) : null,
    });
    if (v) await save(v, id);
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
      // prefer results near what's on screen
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
      h('div.row', h('strong', '📍 Click the map where it is, or search:'), h('div.spacer'), h('button.ghost', { onclick: stopPicking }, '✕ Cancel')),
      h('div.row', { style: { marginTop: '.5rem', flexWrap: 'nowrap' } }, q, h('button', { onclick: go }, 'Search')),
      results);
    banner.hidden = false;
    q.focus();
  };

  const visible = () => places.filter((p) => filters.status.has(p.status) && (!filters.cat || p.category === filters.cat));
  const popup = (p) => h('div',
    h('div.pn', `${FOOD_CATS[p.category] || '📍'} `, p.name),
    h('div.small.muted', STATUS[p.status]?.[0] || p.status, p.price ? ` · ${p.price}` : ''),
    p.rating ? h('div.stars', '★'.repeat(p.rating) + '☆'.repeat(5 - p.rating)) : null,
    p.notes && h('div', { style: { margin: '.3rem 0', whiteSpace: 'pre-wrap' } }, p.notes),
    h('div.row', { style: { gap: '.6rem' } },
      h('a', { href: `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, target: '_blank', rel: 'noopener noreferrer' }, 'Directions ↗'),
      extLink(p.url, 'Link ↗'),
      editOnly(h('a', { href: '#', onclick: (e) => { e.preventDefault(); openEditor(p, p.id); } }, 'Edit'))));

  function draw() {
    const vis = visible();
    layer.clearLayers();
    const markers = {};
    for (const p of vis) {
      const color = STATUS[p.status]?.[1] || '#6b7280';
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
      h('span.name', `${FOOD_CATS[p.category] || '📍'} `, p.name),
      h('div.spacer'),
      p.price && h('span.chip', p.price)),
    p.rating ? h('div.stars.small', '★'.repeat(p.rating)) : null,
    p.notes && h('div.small.muted', { style: { marginTop: '.2rem' } }, p.notes.length > 110 ? p.notes.slice(0, 110) + '…' : p.notes),
    h('div.small.muted', { style: { marginTop: '.25rem' } }, `added by ${p.created_by || '?'}`)))
      : [h('div.empty', places.length ? 'No places match the filters.' : canEdit() ? 'No food spots yet. Hit “Add place”!' : 'No food spots yet.')]));
    draw.markers = markers;
  }
  function highlight() {
    for (const c of list.children) c.classList.toggle('sel', Number(c.dataset.id) === selected);
    for (const [id, m] of Object.entries(draw.markers || {})) m.setRadius(Number(id) === selected ? 11 : 8);
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  const statusChecks = Object.entries(STATUS).map(([k, [l, c]]) => h('label.row', { style: { gap: '.3rem', fontWeight: 500, color: 'var(--ink)', margin: 0 } },
    h('input', { type: 'checkbox', checked: true, onchange: (e) => { e.target.checked ? filters.status.add(k) : filters.status.delete(k); draw(); } }),
    h('span.dot', { style: { background: c } }), l));
  const catSel = h('select', { style: { width: 'auto' }, onchange: (e) => { filters.cat = e.target.value; draw(); } },
    h('option', { value: '' }, 'All types'), Object.entries(FOOD_CATS).map(([k, e]) => h('option', { value: k }, `${e} ${k}`)));

  const el = h('div',
    h('div.page-head',
      h('div', h('h1', '🍜 Food map'), h('p.muted', 'Everywhere we want to eat, and how it went.')),
      h('div.spacer'),
      editOnly(h('button.primary', { onclick: () => (picking ? stopPicking() : startPicking()) }, '＋ Add place'))),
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
      if (!picking || !canEdit()) return;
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
    foodMap.refresh = run(async () => { places = await api('GET', '/api/places'); draw(); });
    return () => { map.remove(); foodMap.refresh = null; };
  };
  return el;
}

// ---------------- ideas ----------------
async function ideas() {
  const list = (await api('GET', '/api/ideas')).sort((a, b) => b.votes.length - a.votes.length || b.id - a.id);
  const me = state.me?.user?.name;
  const fields = [
    { name: 'text', label: 'Idea', required: true, full: true, placeholder: 'e.g. Day trip to the coast' },
    { name: 'url', label: 'Link', type: 'url', full: true, placeholder: 'https://' },
    { name: 'notes', label: 'Details', type: 'textarea' },
  ];
  const add = run(async () => { const v = await formModal('New idea', fields); if (!v) return; await mutate('POST', '/api/ideas', v); refresh(); });
  const edit = (i) => run(async () => {
    const v = await formModal('Edit idea', fields, i, { onDelete: run(async () => { await mutate('DELETE', `/api/ideas/${i.id}`); refresh(); }) });
    if (!v) return; await mutate('PUT', `/api/ideas/${i.id}`, v); refresh();
  });
  const vote = (i) => run(async () => { await mutate('POST', `/api/ideas/${i.id}/vote`); refresh(); });
  const schedule = (i) => run(async () => {
    const dates = dateRange(state.trip.start_date, state.trip.end_date);
    const v = await formModal(`Schedule “${i.text}”`, scheduleFields(dates), { title: i.text, notes: i.notes, url: i.url, category: 'activity', date: dates[0] || '' }, { submitLabel: 'Add to schedule' });
    if (!v) return;
    await mutate('POST', '/api/schedule', v);
    toast('Added to the schedule 🗓');
  });

  return h('div',
    h('div.page-head',
      h('div', h('h1', '💡 Ideas'), h('p.muted', 'Throw ideas in, vote on them, and promote the winners to the schedule.')),
      h('div.spacer'),
      editOnly(h('button.primary', { onclick: add }, '＋ New idea'))),
    list.length ? h('div.ideas', list.map((i) => h('div.card.idea',
      h('button.vote', { class: i.votes.includes(me) ? 'on' : '', disabled: !canEdit(), onclick: vote(i), title: i.votes.join(', ') || 'No votes yet' },
        h('span', '👍'), h('span.n', i.votes.length)),
      h('div',
        h('div', { style: { fontWeight: 600 } }, i.text),
        i.notes && h('div.small', { style: { whiteSpace: 'pre-wrap', marginTop: '.2rem' } }, i.notes),
        h('div.small.muted', { style: { marginTop: '.25rem' } },
          `by ${i.created_by || '?'}`, i.votes.length ? ` · liked by ${i.votes.join(', ')}` : '', i.url ? ' · ' : '', extLink(i.url))),
      editOnly(h('div.row', { style: { gap: '.1rem' } },
        h('button.ghost', { onclick: schedule(i), title: 'Add to schedule' }, '🗓'),
        h('button.ghost', { onclick: edit(i), title: 'Edit' }, '✏️'))))))
      : h('div.empty', 'No ideas yet. What would make this trip unforgettable?'));
}

// ---------------- packing ----------------
async function packing() {
  const items = await api('GET', '/api/packing');
  const travellers = state.me.travellers;
  const groups = ['', ...travellers];
  for (const i of items) if (!groups.includes(i.who)) groups.push(i.who);

  const toggle = (i) => run(async (e) => { await mutate('PUT', `/api/packing/${i.id}`, { done: e.target.checked }); refresh(); });
  const del = (i) => run(async () => { await mutate('DELETE', `/api/packing/${i.id}`); refresh(); });
  const group = (who) => {
    const its = items.filter((i) => i.who === who);
    const input = h('input', { placeholder: 'Add item…' });
    const add = run(async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      await mutate('POST', '/api/packing', { text, who });
      refresh();
    });
    const done = its.filter((i) => i.done).length;
    return h('div.card',
      h('div.row', h('h3', { style: { margin: 0 } }, who ? `🎒 ${who}` : '🧳 Shared'), h('div.spacer'), h('span.chip', `${done}/${its.length}`)),
      h('div.progress', { style: { margin: '.5rem 0 .6rem' } }, h('div', { style: { width: `${its.length ? (done / its.length) * 100 : 0}%` } })),
      its.length ? its.map((i) => h('label.pack-item', { class: i.done ? 'done' : '' },
        h('input', { type: 'checkbox', checked: !!i.done, disabled: !canEdit(), onchange: toggle(i) }),
        h('span', i.text),
        editOnly(h('button.ghost', { type: 'button', onclick: del(i), title: 'Remove' }, '✕'))))
        : h('div.small.muted', 'Nothing yet.'),
      editOnly(h('form.row', { style: { marginTop: '.6rem', flexWrap: 'nowrap' }, onsubmit: add }, input, h('button', { type: 'submit' }, 'Add'))));
  };
  const starter = run(async () => {
    const basics = ['Passports / ID', 'Phone chargers', 'Travel adapter', 'Medication', 'Sunscreen', 'Toiletries', 'Travel insurance docs', 'Cash / cards', 'Headphones', 'Reusable water bottle'];
    for (const text of basics) await mutate('POST', '/api/packing', { text, who: '' });
    refresh();
  });
  return h('div',
    h('div.page-head',
      h('div', h('h1', '🧳 Packing list'), h('p.muted', 'Shared stuff (bring one for the group) plus everyone\'s own list.')),
      h('div.spacer'),
      !items.length ? editOnly(h('button', { onclick: starter }, '✨ Add the basics')) : null),
    h('div.pack-groups', groups.map(group)));
}

// ---------------- budget ----------------
async function budget() {
  const exp = await api('GET', '/api/expenses');
  const travellers = state.me.travellers;
  const ECATS = ['food', 'stay', 'transport', 'activities', 'shopping', 'other'];
  const fields = [
    { name: 'description', label: 'What', required: true, full: true },
    { name: 'amount', label: `Amount (${state.trip.currency || 'EUR'})`, type: 'number', step: '0.01', required: true },
    { name: 'date', label: 'Date', type: 'date' },
    { name: 'paid_by', label: 'Paid by', type: 'select', options: travellers },
    { name: 'category', label: 'Category', type: 'select', options: ECATS },
    { name: 'split_between', label: 'Split between', type: 'checks', options: travellers },
  ];
  const add = run(async () => {
    const v = await formModal('Add expense', fields, { date: todayIso(), paid_by: state.me.user?.name, split_between: travellers, category: 'food' });
    if (!v) return; await mutate('POST', '/api/expenses', v); refresh();
  });
  const edit = (e) => run(async () => {
    const v = await formModal('Edit expense', fields, e, { onDelete: run(async () => { await mutate('DELETE', `/api/expenses/${e.id}`); refresh(); }) });
    if (!v) return; await mutate('PUT', `/api/expenses/${e.id}`, v); refresh();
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
      h('div', h('h1', '💸 Budget'), h('p.muted', 'Track shared costs and see who owes whom.')),
      h('div.spacer'),
      editOnly(h('button.primary', { onclick: add }, '＋ Add expense'))),
    h('div.two-col',
      h('div.card', exp.length ? h('table',
        h('thead', h('tr', h('th', 'Date'), h('th', 'What'), h('th', 'Paid by'), h('th', 'Split'), h('th.num', 'Amount'), editOnly(h('th')))),
        h('tbody', exp.map((e) => h('tr',
          h('td', e.date ? fmtDay(e.date) : ''),
          h('td', e.description, ' ', h('span.chip', e.category)),
          h('td', e.paid_by),
          h('td.small.muted', e.split_between?.length === travellers.length ? 'everyone' : (e.split_between || []).join(', ')),
          h('td.num', money(e.amount)),
          editOnly(h('td', h('button.ghost', { onclick: edit(e) }, '✏️'))))))) : h('div.empty', 'No expenses yet.')),
      h('div.grid',
        h('div.card', h('h3', 'Total'), h('div', { style: { fontSize: '1.8rem', fontWeight: 700 } }, money(total)),
          travellers.length ? h('div.small.muted', `${money(total / travellers.length)} per person`) : null,
          Object.keys(byCat).length ? h('table', { style: { marginTop: '.6rem' } }, h('tbody',
            Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => h('tr', h('td', c), h('td.num', money(v)))))) : null),
        h('div.card', h('h3', 'Balances'), h('table', h('tbody', Object.entries(bal).map(([n, v]) => h('tr',
          h('td', n), h('td.num.small.muted', `paid ${money(paid[n] || 0)}`), h('td.num', { class: v > 0.005 ? 'pos' : v < -0.005 ? 'neg' : '' }, money(v))))))),
        h('div.card', h('h3', '🤝 Settle up'), settle.length ? h('ul', { style: { paddingLeft: '1.1rem', margin: 0 } }, settle.map((s) => h('li', s))) : h('p.muted', 'All square!')))));
}

// ---------------- boot ----------------
async function boot() {
  state.me = await api('GET', '/api/me');
  renderAuth();
  await render();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
boot().catch((e) => { $('#view').replaceChildren(h('div.empty', '⚠️ Could not load: ', e.message)); });
