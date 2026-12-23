import * as c from './core.mjs';
import { sampleState } from './sample.mjs';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { createShared } from './shared.mjs';

const KEY = 'partshelf:v1', WHO = 'partshelf:by';
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const num = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });
const money = (n) => '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const view = $('#view'), dialog = $('#form-dialog'), shelfDialog = $('#shelf-dialog');

// ---- Saving ----
// With config.js filled in, stock is shared and people sign in. Otherwise it stays in this browser.
const shared = SUPABASE_URL && SUPABASE_KEY ? createShared({ url: SUPABASE_URL, key: SUPABASE_KEY }) : null;
let state = c.emptyState(), broken = false;
function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return c.emptyState();
  return JSON.parse(raw);
}
if (shared) state = shared.state; else try {
  // First visit: start with dummy parts. Clearing them saves an empty list, so they do not come back.
  if (localStorage.getItem(KEY) === null) localStorage.setItem(KEY, JSON.stringify(sampleState()));
  state = load();
} catch { broken = true; }

/** Start from the latest saved copy, so two open tabs cannot overwrite each other. */
async function change(fn) {
  if (shared) { try { await shared.change(fn); } finally { state = shared.state; } return; }
  if (broken) throw new Error('Saved data could not be read. Restore a backup first.');
  const next = fn(load());
  put(next);
}
function put(next) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { throw new Error('Not saved: this browser is out of storage space. Download a backup now.'); }
  state = next;
  navigator.storage?.persist?.();
}
addEventListener('storage', (e) => {
  if (shared) { if (e.key === 'partshelf:session' && !e.newValue !== !e.oldValue) location.reload(); return; }
  if (e.key === KEY || e.key === null) { try { state = load(); broken = false; } catch { broken = true; } render(); }
});

let toastTimer;
function toast(msg) { $('#toast').textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4000); }

// ---- Pages ----
const ui = { q: '', cat: '', low: false, archived: false, limit: 150, hq: '', htype: '', hlimit: 60 };
const part = (id) => state.parts.find((p) => p.id === id);
const loc = (id) => state.locations.find((l) => l.id === id);
const byShelf = (a, b) => a.site.localeCompare(b.site) || a.code.localeCompare(b.code, undefined, { numeric: true });
const unit = (p, n) => (p.unit === 'each' ? '' : ' ' + p.unit);

function render() {
  const [page, id] = location.hash.slice(1).split('/');
  const pages = { parts: partsPage, part: partPage, shelves: shelvesPage, shelf: shelfPage, history: historyPage, data: dataPage };
  const name = pages[page] ? page : 'parts';
  if (shared && !shared.signedIn()) { signInPage(); return; }
  document.body.classList.remove('signed-out');
  if (broken) view.innerHTML = `<div class="empty"><h1>Saved data could not be read</h1><p>Nothing has been deleted. Restore your latest backup to carry on.</p><div class="btns"><button class="btn main" data-act="restore">Restore a backup</button></div></div>`;
  else view.innerHTML = (shared && !shared.online ? `<div class="notice" role="status"><span>No connection. ${shared.synced ? `Showing stock from ${esc(new Date(shared.synced).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}. Changes cannot be saved.` : 'Stock has not loaded yet.'}</span><button class="btn plain" data-act="sync">Try again</button></div>` : '') + (state.sample ? `<div class="notice"><span>Test data: these parts are made up, and saved only on this device.</span><button class="btn plain" data-act="clear-sample">Clear and start with my own</button></div>` : '') + pages[name](id);
  const tab = { part: 'parts', shelf: 'shelves' }[name] || name;
  for (const a of document.querySelectorAll('nav a')) a.getAttribute('href') === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  // A part page has its own stock buttons, already filled in with that part.
  $('#quick').hidden = broken || name === 'part' || !state.parts.some((p) => !p.archived);
  const live = state.parts.filter((p) => !p.archived), opts = (a) => [...new Set(a)].filter(Boolean).sort().map((v) => `<option value="${esc(v)}">`).join('');
  $('#part-options').innerHTML = opts(live.map(c.partLabel));
  $('#site-options').innerHTML = opts(state.locations.map((l) => l.site));
  $('#category-options').innerHTML = opts(live.map((p) => p.category));
  if (name === 'parts' && !broken) drawParts();
  if (name === 'history' && !broken) drawHistory();
  if (name === 'data' && shared?.person?.role === 'admin') drawPeople();
}

function signInPage() {
  document.body.classList.add('signed-out');
  view.innerHTML = `<form id="sign-in" class="empty" novalidate><h1>Sign in to see the stock</h1>
    <label>Email<input name="email" type="email" autocomplete="username"></label><label>Password<input name="password" type="password" autocomplete="current-password"></label>
    <p class="error" role="alert"></p><div><button class="btn main">Sign in</button></div><p class="small">No account, or forgot your password? Ask your PartShelf admin.</p></form>`;
  $('#sign-in').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, d = new FormData(f), b = $('button', f); b.disabled = true; $('.error', f).textContent = '';
    try { await shared.signIn(d.get('email'), d.get('password')); state = shared.state; render(); } catch (err) { $('.error', f).textContent = err.message; b.disabled = false; }
  });
}

/** Stock entered on this device before sharing was turned on. */
function localStock() { try { const s = load(); return s.sample || !s.parts.length ? null : s; } catch { return null; } }
const copyButton = () => { const s = shared && !shared.rev && shared.synced && localStock(); return s ? `<button class="btn main" data-act="copy-local">Share the ${num(s.parts.length)} parts on this device</button>` : ''; };

let people = [];
async function drawPeople(list) {
  try { people = list || await shared.people(); } catch (e) { if ($('#people')) $('#people').textContent = e.message; return; }
  const box = $('#people'); if (!box) return;
  box.innerHTML = people.map((p) => `<div class="line"><div><strong>${esc(p.name)}</strong>${p.role === 'admin' ? ' · Admin' : ''}<br><span class="soft small">${esc(p.email)}${p.login ? '' : ' · no sign-in created yet'}</span></div>
    ${p.email === shared.person.email ? '<span class="soft small">You</span>' : `<span class="btns"><button class="btn plain" data-act="person-form" data-email="${esc(p.email)}">Edit</button><button class="btn plain danger" data-act="remove-person" data-email="${esc(p.email)}">Remove</button></span>`}</div>`).join('');
}
function personForm(email) {
  const p = people.find((x) => x.email === email) || { role: 'staff' };
  openForm(shelfDialog, `<h2 id="shelf-title">${email ? 'Edit person' : 'Add a person'}</h2>${field('name', 'Name', p.name)}${field('email', 'Email', p.email, `type="email" ${email ? 'readonly' : ''}`)}
    <label>Role<select name="role"><option value="staff">Staff: everything to do with stock</option><option value="admin" ${p.role === 'admin' ? 'selected' : ''}>Admin: also adds and removes people</option></select></label>
    ${email ? '' : '<p class="small">Then create their sign-in in Supabase: Authentication, Users, Add user, with this same email.</p>'}${end(email ? 'Save' : 'Add person')}`, async (d) => { await shared.savePerson(d); toast('Saved'); });
}
function passwordForm() {
  openForm(shelfDialog, `<h2 id="shelf-title">Change password</h2>${field('password', 'New password', '', 'type="password"').replace('autocomplete="off"', 'autocomplete="new-password"')}${end('Change password')}`, async (d) => { await shared.setPassword(d.password); toast('Password changed'); });
}

// ---- Keeping up with other people ----
let behind = false;
/** Show new stock without disturbing an open form or a search being typed. */
function catchUp() {
  if (dialog.open || shelfDialog.open || document.activeElement?.closest('#sign-in')) { behind = true; return; }
  behind = false;
  const typing = view.contains(document.activeElement) && document.activeElement.matches('input, select');
  if (typing) { drawParts(); if ($('#events')) drawHistory(); return; }
  const y = scrollY; render(); scrollTo(0, y);
}
async function sync() {
  if (!shared?.signedIn()) return;
  const was = shared.online;
  let fresh = false;
  try { fresh = await shared.pull(); } catch (e) { if (!shared.signedIn()) { dialog.close(); shelfDialog.close(); render(); $('#sign-in .error').textContent = e.message; return; } }
  state = shared.state;
  if (fresh || was !== shared.online) catchUp();
}
if (shared) {
  setInterval(() => { if (!document.hidden) sync(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  addEventListener('online', sync);
}
for (const d of [dialog, shelfDialog]) d.addEventListener('close', () => { if (behind) catchUp(); });

const status = (p, q) => ({ out: '<span class="low out">Out of stock</span>', low: '<span class="low">Low</span>', ok: `<span class="soft">${esc(p.unit)}</span>` })[c.level(p, q)];

function partsPage() {
  if (shared && !state.parts.length) return !shared.synced ? '<p class="none">Loading the shared stock…</p>' : `<div class="empty"><h1>What's on your shelves?</h1>
    <p>Nothing has been added to the shared stock yet. Everyone who signs in will see what you add here.</p>
    <div class="btns">${copyButton()}<button class="btn" data-act="part-form">Add a part</button><button class="btn" data-act="import">Import a spreadsheet</button></div></div>`;
  if (!state.parts.length) return `<div class="empty"><h1>What's on your shelves?</h1>
    <p>Add parts one at a time, or bring in a spreadsheet with part numbers, shelves and quantities. To look around first, load the sample parts.</p>
    <div class="btns"><button class="btn main" data-act="part-form">Add a part</button><button class="btn" data-act="import">Import a spreadsheet</button><button class="btn" data-act="sample">Load sample parts</button></div>
    <p class="small">Everything is saved in this browser, on this device only.</p></div>`;
  const live = state.parts.filter((p) => !p.archived), stock = c.stockOf(state);
  const cats = [...new Set(live.map((p) => p.category))].filter(Boolean).sort();
  if (ui.cat && !cats.includes(ui.cat)) ui.cat = '';
  const low = live.filter((p) => c.needsOrder(p, c.total(stock, p.id))).length;
  const value = live.reduce((a, p) => a + p.cost * c.total(stock, p.id), 0);
  const shelves = new Set([...stock.values()].flatMap((m) => [...m.keys()])).size;
  return `<div class="top"><h1>Parts</h1><div class="btns"><button class="btn" data-act="export">Download list</button><button class="btn main" data-act="part-form">New part</button></div></div>
    <div class="figures"><button data-act="low" aria-pressed="${ui.low}"><b class="num">${low}</b>${ui.low ? 'to reorder, showing only these' : 'to reorder'}</button>
      <div><b class="num">${num(live.length)}</b>part numbers</div><div><b class="num">${num(shelves)}</b>shelves in use</div><div><b class="num">$${num(Math.round(value))}</b>stock at cost</div></div>
    <div class="filters"><input type="search" id="q" aria-label="Search parts" placeholder="Search or scan a part, model or shelf" value="${esc(ui.q)}" autocomplete="off">
      <select id="cat" aria-label="Category"><option value="">All categories</option>${cats.map((x) => `<option ${x === ui.cat ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select id="arch" aria-label="Show"><option value="">Active parts</option><option value="1" ${ui.archived ? 'selected' : ''}>Archived parts</option></select></div>
    <div id="results"></div>`;
}
function shownParts() {
  const stock = c.stockOf(state);
  return state.parts.filter((p) => p.archived === ui.archived && (!ui.cat || p.category === ui.cat)
    && (!ui.low || c.needsOrder(p, c.total(stock, p.id)))
    && c.matches(p, ui.q, [...(stock.get(p.id)?.keys() || [])].map((l) => c.locName(state, l)).join(' ')))
    .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
}
function drawParts() {
  const box = $('#results'); if (!box) return;
  const all = shownParts(), stock = c.stockOf(state);
  box.innerHTML = all.length ? `<ul class="list">${all.slice(0, ui.limit).map((p) => {
    const q = c.total(stock, p.id), order = c.orderQty(p, q);
    return `<li><a class="row" href="#part/${esc(p.id)}"><div><strong>${esc(p.name)}</strong><span class="soft small">${esc([p.sku, p.brand, p.fits].filter(Boolean).join(' · '))}</span></div>
      <div class="tags">${[...(stock.get(p.id) || [])].map(([l, n]) => `<span class="tag">${esc(c.locName(state, l))}<b class="num">${num(n)}</b></span>`).join('')}</div>
      <div class="qty"><b class="num">${num(q)}</b>${ui.low && order ? `<span class="low ${q <= 0 ? 'out' : ''}">Order ${num(order)}</span>` : status(p, q)}</div></a></li>`;
  }).join('')}</ul>${all.length > ui.limit ? `<p class="none"><button class="btn" data-act="more">Show more (${num(all.length - ui.limit)} left)</button></p>` : ''}`
    : `<p class="none">${ui.low && !ui.q && !ui.cat ? 'Nothing needs reordering.' : 'No parts match.'}</p>`;
}

function partPage(id) {
  const p = part(id); if (!p) return '<p class="none">That part is not here. <a href="#parts">See all parts</a></p>';
  const at = [...(c.stockOf(state).get(id) || [])].map(([l, n]) => ({ ...loc(l), n })).sort(byShelf);
  const q = at.reduce((a, l) => a + l.n, 0), order = c.orderQty(p, q);
  const rows = [['Fits', p.fits], ['Brand', p.brand], ['Category', p.category], ['Supplier', p.supplier], ['Barcode', p.barcode], ['Cost', money(p.cost)], ['Price', money(p.price)], ['Reorder point', p.min ? num(p.min) : 'Not set'], ['Order up to', p.target ? num(p.target) : '']].filter((r) => r[1]);
  const past = state.txns.filter((t) => t.lines.some((l) => l.part === id)).reverse();
  const act = (type, label, cls = '') => `<button class="btn ${cls}" data-act="txn" data-type="${type}" data-part="${esc(id)}">${label}</button>`;
  return `<div class="top"><div><p class="soft">${esc(p.sku)}${p.archived ? ' · Archived' : ''}</p><h1>${esc(p.name)}</h1></div>
      <div class="btns">${p.archived ? `<button class="btn main" data-act="unarchive-part" data-id="${esc(id)}">Restore part</button>` : act('receive', 'Add stock', 'main') + act('sale', 'Remove stock') + act('move', 'Move') + act('count', 'Count')}</div></div>
    <div class="split"><div>
      <section><div class="line"><h2>On the shelf</h2><b class="num">${num(q)}${esc(unit(p))}</b></div>
        ${at.map((l) => `<div class="line"><a href="#shelf/${esc(l.id)}">${esc(l.site)} ${esc(l.code)}</a><b class="num">${num(l.n)}</b></div>`).join('') || '<p class="none">None in stock.</p>'}
        ${order ? `<p style="margin-top:14px"><span class="low ${q <= 0 ? 'out' : ''}" style="margin:0">Order ${num(order)}</span></p>` : ''}</section>
      <section><h2>History</h2>${past.slice(0, 50).map((t) => event(t, id)).join('') || '<p class="none">No stock changes yet.</p>'}${past.length > 50 ? '<p class="none">Older entries are on the History page.</p>' : ''}</section>
    </div><section><h2>Details</h2><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${p.archived ? '' : `<div class="btns" style="margin-top:20px"><button class="btn" data-act="part-form" data-id="${esc(id)}">Edit details</button><button class="btn plain danger" data-act="archive-part" data-id="${esc(id)}">Archive</button></div>`}</section></div>`;
}

function shelvesPage() {
  const stock = c.stockOf(state), held = new Map();
  for (const m of stock.values()) for (const [l, n] of m) { const h = held.get(l) || [0, 0]; held.set(l, [h[0] + 1, h[1] + n]); }
  const live = state.locations.filter((l) => !l.archived).sort(byShelf), old = state.locations.filter((l) => l.archived).sort(byShelf);
  const sites = [...new Set(live.map((l) => l.site))];
  return `<div class="top"><h1>Shelves</h1><button class="btn main" data-act="shelf-form">New shelf</button></div>
    ${sites.map((s) => `<section class="site"><h2>${esc(s)}</h2><div class="rack">${live.filter((l) => l.site === s).map((l) => {
      const [n, u] = held.get(l.id) || [0, 0];
      return `<a class="shelf" href="#shelf/${esc(l.id)}"><div><strong>${esc(l.code)}</strong><span class="soft small">${esc(l.note)}</span></div><span class="small">${n ? `${num(n)} part${n > 1 ? 's' : ''}, ${num(u)} in total` : 'Empty'}</span></a>`;
    }).join('')}</div></section>`).join('') || '<p class="none">No shelves yet. Add a warehouse shelf, a stock room or a van bin.</p>'}
    ${old.length ? `<section class="site"><h2>Archived</h2>${old.map((l) => `<div class="line"><span>${esc(l.site)} ${esc(l.code)}</span><button class="btn plain" data-act="unarchive-shelf" data-id="${esc(l.id)}">Restore</button></div>`).join('')}</section>` : ''}`;
}
function shelfPage(id) {
  const l = loc(id); if (!l) return '<p class="none">That shelf is not here. <a href="#shelves">See all shelves</a></p>';
  const here = [...c.stockOf(state)].filter(([, m]) => m.has(id)).map(([p, m]) => ({ p: part(p), n: m.get(id) })).sort((a, b) => a.p.sku.localeCompare(b.p.sku));
  const act = (type, label, cls = '') => `<button class="btn ${cls}" data-act="txn" data-type="${type}" data-loc="${esc(id)}">${label}</button>`;
  return `<div class="top"><div><p class="soft">${esc([l.site, l.note].filter(Boolean).join(' · '))}</p><h1>${esc(l.code)}</h1></div>
      <div class="btns">${l.archived ? '' : (here.length ? `<button class="btn main" data-act="count-shelf" data-id="${esc(id)}">Count this shelf</button>` : '') + (state.parts.length ? act('receive', 'Add stock') : '') + `<button class="btn" data-act="shelf-form" data-id="${esc(id)}">Edit</button><button class="btn plain danger" data-act="archive-shelf" data-id="${esc(id)}">Archive</button>`}</div></div>
    ${here.map(({ p, n }) => `<div class="line"><div><a href="#part/${esc(p.id)}">${esc(p.name)}</a><br><span class="soft small">${esc(p.sku)}</span></div><b class="num">${num(n)}${esc(unit(p))}</b></div>`).join('') || '<p class="none">This shelf is empty.</p>'}`;
}

function event(t, only) {
  const undone = c.undoneBy(state, t.id), was = t.undoes && state.txns.find((x) => x.id === t.undoes);
  const lines = t.lines.filter((l) => !only || l.part === only);
  return `<div class="event ${undone ? 'gone' : ''}"><div><strong>${c.TYPES[t.type].label}${was ? ': ' + c.TYPES[was.type].label.toLowerCase() : ''}</strong><br><span class="soft small">${esc(new Date(t.ts).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span></div>
    <div><span>${esc([t.ref, t.party, t.note, t.by && 'by ' + t.by].filter(Boolean).join(' · '))}</span><ul>${lines.map((l) => {
      const p = part(l.part), sign = l.from && l.to ? '' : l.to ? '+' : '−';
      return `<li><b class="num">${sign}${num(l.qty)}</b><span>${only ? '' : `<a href="#part/${esc(p.id)}">${esc(p.sku)}</a> ${esc(p.name)}, `}${esc([l.from, l.to].filter(Boolean).map((x) => c.locName(state, x)).join(' → '))}${l.price ? ` at ${money(l.price)}` : ''}</span></li>`;
    }).join('')}</ul></div>
    ${undone ? '<span class="soft small">Undone</span>' : t.type === 'undo' ? '<span></span>' : `<button class="btn plain" data-act="undo" data-id="${esc(t.id)}">Undo</button>`}</div>`;
}
function historyPage() {
  return `<div class="top"><h1>History</h1><button class="btn" data-act="export-history">Download history</button></div>
    <div class="filters"><input type="search" id="hq" aria-label="Search history" placeholder="Search a part, customer, invoice or work order" value="${esc(ui.hq)}">
    <select id="htype" aria-label="Type of change"><option value="">All changes</option>${Object.entries(c.TYPES).map(([k, t]) => `<option value="${k}" ${k === ui.htype ? 'selected' : ''}>${t.label}</option>`).join('')}</select></div><div id="events"></div>`;
}
function shownHistory() {
  const words = ui.hq.trim().toLowerCase().split(/\s+/);
  return state.txns.filter((t) => {
    if (ui.htype && t.type !== ui.htype) return false;
    const hay = [t.ref, t.party, t.note, t.by, ...t.lines.flatMap((l) => [part(l.part).sku, part(l.part).name, ...[l.from, l.to].filter(Boolean).map((x) => c.locName(state, x))])].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  }).reverse();
}
function drawHistory() {
  const all = shownHistory();
  $('#events').innerHTML = all.slice(0, ui.hlimit).map((t) => event(t)).join('') + (all.length > ui.hlimit ? '<p class="none"><button class="btn" data-act="more-history">Show older</button></p>' : '') || `<p class="none">${state.txns.length ? 'Nothing matches.' : 'No stock changes yet.'}</p>`;
}

function dataPage() {
  if (shared) return `<h1>Data</h1><div class="cards">
    <section><h2>Your account</h2><p>Signed in as ${esc(shared.person?.name)}. Your name goes on every change you make.</p><div class="btns"><button class="btn" data-act="password">Change password</button><button class="btn" data-act="sign-out">Sign out</button></div></section>
    <section><h2>Spreadsheet</h2><p>Import a CSV file with one row per part per shelf. Known part numbers are updated, and quantities replace what is on that shelf, for everyone.</p><div class="btns"><button class="btn main" data-act="import">Import CSV</button><button class="btn" data-act="template">Download a blank template</button></div></section>
    <section><h2>Backup</h2><p>Save a copy of the shared stock and its history. A backup can be restored only while the shared stock is still empty.</p><div class="btns"><button class="btn" data-act="backup">Download backup</button>${shared.rev || !shared.synced ? '' : '<button class="btn" data-act="restore">Restore a backup</button>'}${copyButton()}</div></section>
    ${shared.person?.role === 'admin' ? '<section><h2>People</h2><div id="people" class="soft">Loading…</div><div><button class="btn main" data-act="person-form">Add a person</button></div></section>' : ''}</div>`;
  return `<h1>Data</h1><div class="cards">
    <section><h2>Backup</h2><p>Everything is saved in this browser, on this device only. Clearing browser data deletes it, so keep a backup somewhere else.</p><div class="btns"><button class="btn main" data-act="backup">Download backup</button><button class="btn" data-act="restore">Restore a backup</button></div></section>
    <section><h2>Spreadsheet</h2><p>Import a CSV file with one row per part per shelf. Known part numbers are updated, and quantities replace what is on that shelf.</p><div class="btns"><button class="btn main" data-act="import">Import CSV</button><button class="btn" data-act="template">Download a blank template</button></div></section>
    <section><h2>Start over</h2><p>Delete every part, shelf and history entry on this device.</p><div class="btns"><button class="btn danger" data-act="wipe">Delete everything</button></div></section></div>`;
}

// ---- Forms ----
function openForm(box, html, submit) {
  box.innerHTML = `<form novalidate>${html}</form>`;
  const form = $('form', box);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = $('.end .main', form); if (b.disabled) return;
    b.disabled = true;
    try { await submit(Object.fromEntries(new FormData(form)), form); if ($('form', box) === form) { behind = false; box.close(); } render(); } catch (err) {
      if (shared && !shared.signedIn()) { dialog.close(); shelfDialog.close(); render(); toast(err.message); } else $('.error', form).textContent = err.message;
    }
    b.disabled = false;
  });
  form.addEventListener('input', () => { $('.error', form).textContent = ''; });
  box.showModal();
  return form;
}
const end = (label) => `<div class="end"><p class="error" role="alert"></p><button type="button" class="btn plain" data-act="close">Cancel</button><button class="btn main">${label}</button></div>`;
const field = (name, label, value = '', attrs = '', cls = '') => `<label class="${cls}">${label}<input name="${name}" value="${esc(value)}" ${attrs} autocomplete="off"></label>`;
const decimal = 'inputmode="decimal"';

function partForm(id) {
  const p = part(id) || {}, n = (v) => v || '';
  openForm(dialog, `<h2 id="form-title">${id ? 'Edit part' : 'New part'}</h2><div class="grid">
    ${field('sku', 'Part number', p.sku, id ? '' : 'autofocus')}${field('name', 'Name', p.name)}
    ${field('fits', 'Fits which equipment or models', p.fits, '', 'wide')}
    ${field('brand', 'Brand', p.brand)}${field('category', 'Category', p.category, 'list="category-options"')}
    ${field('supplier', 'Supplier', p.supplier)}${field('barcode', 'Barcode', p.barcode)}
    ${field('cost', 'Cost', n(p.cost), decimal)}${field('price', 'Price', n(p.price), decimal)}
    ${field('min', 'Reorder point', n(p.min), decimal)}${field('target', 'Order up to', n(p.target), decimal)}
    ${field('unit', 'Counted in (each, foot, pack)', p.unit || 'each')}</div>${end(id ? 'Save' : 'Add part')}`, async (d) => {
    const nid = id || c.newId();
    await change((s) => c.savePart(s, { ...d, id: nid }));
    toast(id ? 'Part saved' : 'Part added'); location.hash = 'part/' + nid;
  });
}

function shelfForm(id, done) {
  const l = loc(id) || {}, last = state.locations.at(-1);
  openForm(shelfDialog, `<h2 id="shelf-title">${id ? 'Edit shelf' : 'New shelf'}</h2>
    ${field('site', 'Warehouse, room or van', l.site || last?.site || 'Main warehouse', 'list="site-options"')}${field('code', 'Shelf or bin code, such as A-03', l.code, 'autofocus')}${field('note', 'What goes here (optional)', l.note)}${end(id ? 'Save' : 'Add shelf')}`, async (d) => {
    const nid = id || c.newId();
    await change((s) => c.saveLocation(s, { ...d, id: nid }));
    toast(id ? 'Shelf saved' : 'Shelf added'); done?.(nid);
  });
}

const GROUPS = {
  in: { title: 'Add stock', types: { receive: 'Delivery', return: 'Customer return' }, save: 'Add to stock' },
  out: { title: 'Remove stock', types: { sale: 'Customer purchase', job: 'Service job', scrap: 'Damaged or lost' }, save: 'Remove from stock' },
  move: { title: 'Move stock', types: { move: '' }, save: 'Move' },
  count: { title: 'Count stock', types: { count: '' }, save: 'Save count' },
};
const REF = { receive: ['PO number', 'Supplier'], return: ['Invoice number', 'Customer'], sale: ['Invoice number', 'Customer'], job: ['Work order', 'Customer'] };

function txnForm(type, preset = [{}]) {
  const dir = c.TYPES[type].dir, g = GROUPS[dir], many = Object.keys(g.types).length > 1;
  const form = openForm(dialog, `<h2 id="form-title">${g.title}</h2>
    ${many ? `<fieldset class="types" aria-label="Reason">${Object.entries(g.types).map(([k, t]) => `<label><input type="radio" name="type" value="${k}" ${k === type ? 'checked' : ''}>${t}</label>`).join('')}</fieldset>` : ''}
    <div id="lines"></div><div><button type="button" class="btn" id="add-line">Add another part</button></div>
    <div class="grid"><label id="ref-label"><span></span><input name="ref" autocomplete="off"></label><label id="party-label"><span></span><input name="party" autocomplete="off"></label>
    ${field('note', 'Note (optional)', '', '', shared ? 'wide' : '')}${shared ? '' : field('by', 'Your name (optional)', localStorage.getItem(WHO) || '')}</div>${end(g.save)}`, async (d) => {
    const lines = [...box.children].map((el) => ({ part: c.findPart(state, $('.p', el).value)?.id, loc: $('.l', el).value, to: $('.t', el)?.value, qty: $('.n', el).value, price: $('.m', el)?.value }));
    const now = kind(), hasRef = REF[now];
    await change((s) => c.record(s, { ...d, type: now, ref: hasRef && d.ref, party: hasRef && d.party, lines }));
    try { if (!shared) localStorage.setItem(WHO, d.by.trim()); } catch { /* only a convenience */ }
    toast({ in: 'Stock added', out: 'Stock removed', move: 'Stock moved', count: 'Count saved' }[dir]);
  });
  const box = $('#lines', form), kind = () => (many ? new FormData(form).get('type') : type);

  const shelfOptions = (el, p, sel, target) => {
    const at = c.stockOf(state).get(p?.id) || new Map();
    let ls = state.locations.filter((l) => !l.archived).sort(byShelf);
    const only = (dir === 'out' || dir === 'move') && !target;
    if (only) ls = p ? ls.filter((l) => at.has(l.id)) : [];
    const most = [...at].sort((a, b) => b[1] - a[1])[0]?.[0];
    const pick = ls.some((l) => l.id === sel) ? sel : target ? '' : ls.some((l) => l.id === most) ? most : ls.length === 1 ? ls[0].id : '';
    const none = only && !ls.length ? (p ? 'None in stock' : 'Choose a part first') : 'Choose a shelf';
    el.innerHTML = `<option value="">${none}</option>` + ls.map((l) => `<option value="${esc(l.id)}" ${l.id === pick ? 'selected' : ''}>${esc(l.site)} ${esc(l.code)}${at.has(l.id) ? ` (${num(at.get(l.id))} here)` : ''}</option>`).join('') + (only ? '' : '<option value="+">New shelf…</option>');
    el.dataset.was = el.value;
  };
  const refresh = (el, sel) => {
    const p = c.findPart(state, $('.p', el).value), l = $('.l', el), t = $('.t', el), m = $('.m', el), k = kind();
    shelfOptions(l, p, sel ?? l.value);
    if (t) shelfOptions(t, p, t.value, true);
    if (m) { m.closest('label').hidden = k === 'return' || k === 'scrap'; $('span', m.closest('label')).textContent = k === 'receive' ? 'Cost each' : 'Price each'; m.placeholder = p ? (k === 'receive' ? p.cost : p.price) : ''; }
    $('.hint', el).textContent = p ? `${num(c.total(c.stockOf(state), p.id))}${unit(p)} in stock altogether` : $('.p', el).value.trim() ? 'No such part. Add it from the Parts page.' : '';
  };
  const add = ({ part: pid, loc: lid, focus } = {}) => {
    const el = document.createElement('div'); el.className = 'item';
    const p = part(pid);
    el.innerHTML = `<label>Part<input class="p" list="part-options" placeholder="Type or scan a part number" value="${p ? esc(c.partLabel(p)) : ''}" autocomplete="off"></label>
      <label>${dir === 'move' ? 'From' : 'Shelf'}<select class="l"></select></label>${dir === 'move' ? '<label>To<select class="t"></select></label>' : ''}
      <label class="third">${dir === 'count' ? 'Counted' : 'Quantity'}<input class="n" ${decimal} autocomplete="off"></label>
      ${dir === 'in' || dir === 'out' ? `<label class="third"><span></span><input class="m" ${decimal} autocomplete="off"></label>` : ''}
      <div class="foot"><span class="hint small soft"></span><button type="button" class="btn plain rm">Remove line</button></div>`;
    box.append(el); refresh(el, lid); tidy();
    if (focus) $(p ? '.n' : '.p', el).focus();
  };
  const tidy = () => { for (const b of box.querySelectorAll('.rm')) b.hidden = box.children.length < 2; };
  const labels = () => {
    const r = REF[kind()];
    for (const [i, id] of ['#ref-label', '#party-label'].entries()) { const el = $(id, form); el.hidden = !r; if (r) $('span', el).textContent = r[i]; }
    for (const el of box.children) refresh(el);
  };
  box.addEventListener('input', (e) => { if (e.target.matches('.p')) refresh(e.target.closest('.item'), ''); });
  box.addEventListener('change', (e) => {
    const s = e.target; if (!s.matches('select')) return;
    if (s.value !== '+') { s.dataset.was = s.value; return; }
    s.value = s.dataset.was;
    shelfForm(null, (id) => { for (const el of box.children) refresh(el); s.value = id; s.dataset.was = id; });
  });
  // Barcode scanners press Enter after the number. Go to the quantity instead of saving.
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.p')) { e.preventDefault(); if (c.findPart(state, e.target.value)) $('.n', e.target.closest('.item')).focus(); } });
  box.addEventListener('click', (e) => { if (e.target.matches('.rm')) { e.target.closest('.item').remove(); tidy(); } });
  $('#add-line', form).addEventListener('click', () => add({ focus: true }));
  form.addEventListener('change', (e) => { if (e.target.name === 'type') labels(); });
  preset.forEach((x, i) => add({ ...x, focus: i === 0 })); labels();
}

/** Resolves to true only when the action button is pressed. */
function ask(question, action) {
  const box = document.createElement('dialog');
  box.className = 'ask'; box.setAttribute('aria-labelledby', 'ask-text');
  box.innerHTML = `<form method="dialog"><p id="ask-text">${esc(question)}</p><div class="btns"><button class="btn" value="">Cancel</button><button class="btn main" value="yes">${esc(action)}</button></div></form>`;
  document.body.append(box); box.showModal();
  return new Promise((done) => box.addEventListener('close', () => { box.remove(); done(box.returnValue === 'yes'); }));
}

// ---- Files ----
function download(name, data, type) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([data], { type }));
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
const csv = (name, rows) => download(`${name}-${today()}.csv`, typeof rows === 'string' ? rows : c.toCsv(rows), 'text/csv');
function pickFile(accept, use) {
  const f = $('#file'); f.accept = accept; f.value = '';
  f.onchange = async () => { try { await use(await f.files[0].text()); render(); } catch (e) { toast(e.message); } };
  f.click();
}
function exportHistory() {
  const rows = [['Date', 'Change', 'Reference', 'Customer or supplier', 'Part number', 'Name', 'Quantity', 'From', 'To', 'Cost each', 'Price each', 'Note', 'By', 'Undone']];
  for (const t of shownHistory()) for (const l of t.lines) rows.push([new Date(t.ts).toLocaleString(), c.TYPES[t.type].label, t.ref, t.party, part(l.part).sku, part(l.part).name, l.qty, l.from ? c.locName(state, l.from) : '', l.to ? c.locName(state, l.to) : '', l.cost ?? '', l.price ?? '', t.note, t.by, c.undoneBy(state, t.id) ? 'Yes' : '']);
  csv('stock-history', rows);
}

// ---- Buttons ----
/** Start the shared stock from a full copy, with its history. Only works while it is empty. */
const upload = (from) => change((s) => { if (s.parts.length || s.locations.length || s.txns.length) throw new Error('The shared stock is no longer empty, so nothing was copied.'); return { ...from, sample: false }; });
const acts = {
  sync: () => sync(), 'sign-out': () => { shared.signOut(); state = shared.state; }, password: passwordForm, 'person-form': (d) => personForm(d.email),
  'remove-person': async (d) => { if (await ask(`Remove ${d.email}? They lose access straight away. Their past changes stay in the history.`, 'Remove')) people = await shared.removePerson(d.email); },
  'copy-local': async () => { await upload(localStock()); toast('Now shared with everyone who signs in'); },
  close: (d, el) => el.closest('dialog').close(),
  txn: (d) => txnForm(d.type, [{ part: d.part, loc: d.loc }]),
  'count-shelf': (d) => txnForm('count', [...c.stockOf(state)].filter(([, m]) => m.has(d.id)).map(([p]) => ({ part: p, loc: d.id }))),
  'part-form': (d) => partForm(d.id), 'shelf-form': (d) => shelfForm(d.id),
  'archive-part': async (d) => { await change((s) => c.archivePart(s, d.id)); toast('Part archived'); }, 'unarchive-part': (d) => change((s) => c.archivePart(s, d.id, false)),
  'archive-shelf': async (d) => { await change((s) => c.archiveLocation(s, d.id)); toast('Shelf archived'); location.hash = 'shelves'; }, 'unarchive-shelf': (d) => change((s) => c.archiveLocation(s, d.id, false)),
  undo: async (d) => { if (await ask('Undo this change? The stock goes back, and both entries stay in the history.', 'Undo change')) { await change((s) => c.undo(s, d.id, { by: localStorage.getItem(WHO) })); toast('Undone'); } },
  low: () => { ui.low = !ui.low; ui.limit = 150; }, more: () => { ui.limit += 150; }, 'more-history': () => { ui.hlimit += 60; },
  sample: () => change(() => sampleState()),
  'clear-sample': async () => { if (await ask('Clear the sample parts, and anything you added to them?', 'Clear')) { await change(() => c.emptyState()); location.hash = 'parts'; } },
  wipe: async () => { if (await ask('Delete every part, shelf and history entry on this device? This cannot be undone.', 'Delete everything')) { put(c.emptyState()); location.hash = 'parts'; } },
  export: () => csv(ui.low ? 'reorder-list' : 'parts', c.exportParts(state, shownParts())), 'export-history': exportHistory,
  template: () => csv('parts-template', [Object.values(c.COLUMNS).map((n) => n[0])]),
  backup: () => download(`partshelf-backup-${today()}.json`, JSON.stringify(state), 'application/json'),
  import: () => pickFile('.csv,text/csv', async (t) => { let r; await change((s) => (r = c.importCsv(s, t, { by: localStorage.getItem(WHO) })).state); toast(`${r.added} parts added, ${r.updated} updated`); location.hash = 'parts'; }),
  restore: () => pickFile('.json,application/json', async (t) => { const next = c.readBackup(t); if (shared) { await upload(next); toast('Backup restored'); return; } if (await ask(`Replace everything on this device with this backup? It has ${next.parts.length} parts and ${next.txns.length} history entries.`, 'Replace')) { put(next); broken = false; toast('Backup restored'); } }),
};
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const y = scrollY, inDialog = el.closest('dialog');
  if (shared) el.disabled = true;
  try { await acts[el.dataset.act](el.dataset, el); if (!inDialog && !dialog.open && !shelfDialog.open) { render(); scrollTo(0, y); } } catch (err) { if (shared && !shared.signedIn()) render(); toast(err.message); }
  el.disabled = false;
});
view.addEventListener('input', (e) => {
  const { id, value } = e.target;
  if (id === 'q') { ui.q = value; ui.limit = 150; drawParts(); }
  if (id === 'cat') { ui.cat = value; drawParts(); }
  if (id === 'arch') { ui.archived = !!value; drawParts(); }
  if (id === 'hq') { ui.hq = value; drawHistory(); }
  if (id === 'htype') { ui.htype = value; drawHistory(); }
});
view.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.id !== 'q') return;
  const p = c.findPart(state, e.target.value); if (p) { ui.q = ''; location.hash = 'part/' + p.id; }
});
addEventListener('hashchange', () => { render(); scrollTo(0, 0); view.focus({ preventScroll: true }); });
render();
if (shared) sync();
navigator.serviceWorker?.register('sw.js').catch(() => {});
