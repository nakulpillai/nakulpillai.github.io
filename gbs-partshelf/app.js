import * as c from './core.mjs';
import { sampleState } from './sample.mjs';
import { createShared } from './shared.mjs';
import { readXlsx } from './xlsx.mjs';
import { getToken, dropToken, prepare } from './google.mjs';

const KEY = 'partshelf:v1', OWN = 'partshelf:own', WHO = 'partshelf:by';
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const num = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });
const money = (n) => '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const view = $('#view'), dialog = $('#form-dialog'), shelfDialog = $('#shelf-dialog');

// ---- Saving ----
// With a Google Sheet chosen in Settings, stock is shared. Otherwise it stays in this browser.
const drive = createShared({ getToken });
const shared = drive.connected() ? drive : null;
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

/** The person's own parts. While test data is showing, they wait under another key. */
function ownStock() {
  const s = load(); if (!s.sample) return s;
  const kept = localStorage.getItem(OWN); return kept ? JSON.parse(kept) : c.emptyState();
}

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
  if (shared) { if (e.key === 'partshelf:file' && !e.newValue !== !e.oldValue) location.reload(); return; }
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
  const pages = { parts: partsPage, part: partPage, add: () => '<div id="add-part"></div>', settings: settingsPage };
  const name = pages[page] ? page : 'parts';
  if (shared && !shared.connected()) { lostPage(); return; }
  // Redrawing would wipe what is being typed into the new part form.
  if (name === 'add' && !broken && $('#add-part')) return;
  // The same goes for choosing a Google Sheet.
  if (name === 'settings' && $('#sheets')) return;
  if (broken) view.innerHTML = `<div class="empty"><h1>Saved data could not be read</h1><p>Nothing has been deleted. Restore your latest backup to carry on.</p><div class="btns"><button class="btn main" data-act="restore">Restore a backup</button></div></div>`;
  else view.innerHTML = (shared && (shared.expired || !shared.online) ? `<div class="notice" role="status"><span>${shared.expired ? 'Your Google sign-in has run out.' : 'No connection.'} ${shared.synced ? `Showing stock from ${esc(new Date(shared.synced).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}.` : 'Stock has not loaded yet.'}</span><button class="btn plain" data-act="sync">${shared.expired ? 'Continue with Google' : 'Try again'}</button></div>` : shared?.behind ? '<div class="notice" role="status"><span>Your changes are saved, but the parts list in the Google Sheet is not up to date yet.</span><button class="btn plain" data-act="sync">Update it now</button></div>' : '') + (state.sample && name !== 'settings' ? `<div class="notice"><span>Test data: these parts are made up, and saved only on this device.</span><button class="btn plain" data-act="clear-sample">Clear and start with my own</button></div>` : '') + pages[name](id);
  const live = state.parts.filter((p) => !p.archived), opts = (a) => [...new Set(a)].filter(Boolean).sort().map((v) => `<option value="${esc(v)}">`).join('');
  $('#part-options').innerHTML = opts(live.map(c.partLabel));
  $('#site-options').innerHTML = opts(state.locations.map((l) => l.site));
  $('#category-options').innerHTML = opts(live.map((p) => p.category));
  if (name === 'parts' && !broken) drawParts();
  if (name === 'history' && !broken) drawHistory();
  if (name === 'add' && !broken) partForm();
}

function lostPage() {
  view.innerHTML = `<div class="empty"><h1>This device lost access to the shared stock</h1><p>The Google account it used can no longer change the Google Sheet, or the sheet was deleted. Ask its owner to share it with you again as an Editor.</p><div class="btns"><button class="btn main" data-act="reload">Go to the parts on this device</button></div></div>`;
}

/** Stock entered on this device before sharing was turned on. */
function localStock() { try { const s = ownStock(); return s.parts.length ? s : null; } catch { return null; } }
const copyButton = () => { const s = shared && !shared.rev && shared.synced && localStock(); return s ? `<button class="btn main" data-act="copy-local">Share the ${num(s.parts.length)} parts on this device</button>` : ''; };

// ---- Keeping up with other people ----
let behind = false;
/** Show new stock without disturbing an open form or a search being typed. */
function catchUp() {
  if (dialog.open || shelfDialog.open) { behind = true; return; }
  behind = false;
  const typing = view.contains(document.activeElement) && document.activeElement.matches('input, select');
  if (typing) { drawParts(); if ($('#events')) drawHistory(); return; }
  const y = scrollY; render(); scrollTo(0, y);
}
async function sync(ask) {
  if (!shared?.connected()) return;
  const was = [shared.online, shared.expired].join(), had = shared.synced;
  let fresh = false, failed;
  try { fresh = await shared.pull(ask); } catch (e) { failed = e; }
  state = shared.state;
  if (!shared.connected()) { dialog.close(); shelfDialog.close(); render(); return; }
  if (fresh || !had || was !== [shared.online, shared.expired].join()) catchUp();
  if (ask && failed) throw failed;
}
if (shared) {
  setInterval(() => { if (!document.hidden) sync(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  addEventListener('online', () => sync());
  prepare().catch(() => {});
}
for (const d of [dialog, shelfDialog]) d.addEventListener('close', () => { if (behind) catchUp(); });

const status = (p, q) => ({ out: '<span class="low out">Out of stock</span>', low: '<span class="low">Low</span>', ok: `<span class="soft">${esc(p.unit)}</span>` })[c.level(p, q)];

const boxes = () => `<div class="boxes"><button data-act="part-form">Add a part</button><button data-act="count-part">Count a part</button><button data-act="find-part">Find a part</button></div>`;
function partsPage() {
  if (shared && !state.parts.length) return !shared.synced ? '<p class="none">Loading the shared stock…</p>' : `<div class="empty"><h1>What's on your shelves?</h1>
    <p>Nothing has been added to the shared stock yet. Everyone who uses the same Google Sheet will see what you add here.</p>
    ${boxes()}${copyButton() && `<div class="btns">${copyButton()}</div>`}</div>`;
  if (!state.parts.length) return `<div class="empty"><h1>What's on your shelves?</h1>
    
    ${boxes()}
    <p class="small">Everything is saved in this browser, on this device only.</p></div>`;
  return `<h1 class="unseen">Parts</h1>
    ${boxes()}
    <div class="find"><input type="search" id="q" aria-label="Search parts" placeholder="Search or scan a part, model or shelf" value="${esc(ui.q)}" autocomplete="off"></div>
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
  // Same fields, names and order as the Add a part form.
  const show = (label, value, cls = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value === '' || value == null ? '<span class="soft">Not entered</span>' : esc(value)}</dd></div>`;
  const places = at.length ? at : [{ site: p.site, ...loc(p.home), n: 0 }];
  // Shelf A, row 01 is saved as A-01.
  const place = (l) => {
    const code = l.code || '', cut = code.lastIndexOf('-'), split = cut > 0 && cut < code.length - 1;
    return show('Shelf number', split ? code.slice(0, cut) : code) + show('Row number', split ? code.slice(cut + 1) : '') + show('Count', num(l.n) + unit(p), 'wide') + show('Warehouse, room or van', l.site, 'wide');
  };
  const act = (type, label, cls = '') => `<button class="btn ${cls}" data-act="txn" data-type="${type}" data-part="${esc(id)}">${label}</button>`;
  return `<a class="back" href="#parts">All parts</a><div class="top sheet"><div>${p.archived ? '<p class="soft">Archived</p>' : ''}<h1>Part details</h1></div>
      <div class="btns">${p.archived ? `<button class="btn main" data-act="unarchive-part" data-id="${esc(id)}">Restore part</button>` : act('count', 'Count this part', 'main')}</div></div>
    <div class="sheet"><dl class="grid">${show('Name', p.name, 'wide')}${show('Number', p.sku, 'wide')}${places.map(place).join('')}${at.length > 1 ? show('Total count', num(q) + unit(p), 'wide') : ''}</dl>
      ${order ? `<p style="margin-top:14px"><span class="low ${q <= 0 ? 'out' : ''}" style="margin:0">Order ${num(order)}</span></p>` : ''}
      <details class="extra"><summary><span class="show">Show more details</span><span class="hide">Hide details</span></summary><dl class="grid">${show('Fits which equipment or models', p.fits, 'wide')}${show('Brand', p.brand)}${show('Category', p.category)}${show('Supplier', p.supplier)}${show('Barcode', p.barcode)}${show('Cost', p.cost ? money(p.cost) : '')}${show('Price', p.price ? money(p.price) : '')}${show('Reorder point', p.min ? num(p.min) : '')}${show('Order up to', p.target ? num(p.target) : '')}${show('Counted in', p.unit)}</dl></details>
      ${p.archived ? '' : `<div class="btns" style="margin-top:20px"><button class="btn" data-act="part-form" data-id="${esc(id)}">Edit details</button><button class="btn plain danger" data-act="archive-part" data-id="${esc(id)}">Archive</button></div>`}</div>`;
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
    <section><h2>Your account</h2><p>Signed in as ${esc(shared.person?.name)}. Your name goes on every change you make.</p></section>
    <section><h2>Spreadsheet</h2><p>Import a CSV file with one row per part per shelf. Known part numbers are updated, and quantities replace what is on that shelf, for everyone.</p><div class="btns"><button class="btn main" data-act="import">Import CSV</button><button class="btn" data-act="template">Download a blank template</button></div></section>
    <section><h2>Backup</h2><p>Save a copy of the shared stock and its history. A backup can be restored only while the shared stock is still empty.</p><div class="btns"><button class="btn" data-act="backup">Download backup</button>${shared.rev || !shared.synced ? '' : '<button class="btn" data-act="restore">Restore a backup</button>'}${copyButton()}</div></section></div>`;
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
    try { await submit(Object.fromEntries(new FormData(form)), form, e.submitter); if ($('form', box) === form) { behind = false; box.close?.(); } render(); } catch (err) {
      if (shared && !shared.connected()) { dialog.close(); shelfDialog.close(); render(); } else { const box = $('.error', form); box.textContent = err.message; box.scrollIntoView({ block: 'nearest' }); }
    }
    b.disabled = false;
  });
  form.addEventListener('input', () => { $('.error', form).textContent = ''; });
  box.showModal?.();
  return form;
}
const end = (label) => `<div class="end"><p class="error" role="alert"></p><button type="button" class="btn plain" data-act="close">Cancel</button><button class="btn main">${label}</button></div>`;
const field = (name, label, value = '', attrs = '', cls = '') => `<label class="${cls}">${label}<input name="${name}" value="${esc(value)}" ${attrs} autocomplete="off"></label>`;
const decimal = 'inputmode="decimal"';

function partForm(id) {
  const p = part(id) || {}, n = (v) => v || '';
  const lastSite = state.locations.at(-1)?.site || 'Main warehouse';
  const sites = [...new Set([lastSite, ...state.locations.map((l) => l.site), ...state.parts.map((x) => x.site).filter(Boolean)])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  // A new part is filled in on its own page. Editing opens over the part.
  const form = openForm(id ? dialog : $('#add-part'), `${id ? '<h2 id="form-title">Edit part</h2><div class="grid">' : `<div class="form-top"><h1>Add a part</h1><button type="button" class="btn plain x" data-act="close" aria-label="Close without saving"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>
    <div class="grid">${field('name', 'Name', '', '', 'wide')}${field('sku', 'Number', '', '', 'wide')}${field('shelf', 'Shelf number')}${field('row', 'Row number')}${field('count', 'Count', '', decimal, 'wide')}<label class="wide">Warehouse, room or van<select name="site" required><option value="">Choose a warehouse, room or van</option>${sites.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}<option value="+">New warehouse, room or van…</option></select></label><label class="wide" id="new-site" hidden>Name of the new warehouse, room or van<input name="newSite" autocomplete="off"></label></div><details class="extra"><summary><span class="show">Show more details</span><span class="hide">Hide details</span></summary><div class="grid">`}
    ${id ? field('sku', 'Part number', p.sku) + field('name', 'Name', p.name) : ''}
    ${field('fits', 'Fits which equipment or models', p.fits, '', 'wide')}
    ${field('brand', 'Brand', p.brand)}${field('category', 'Category', p.category, 'list="category-options"')}
    ${field('supplier', 'Supplier', p.supplier)}${field('barcode', 'Barcode', p.barcode)}
    ${field('cost', 'Cost', n(p.cost), decimal)}${field('price', 'Price', n(p.price), decimal)}
    ${field('min', 'Reorder point', n(p.min), decimal)}${field('target', 'Order up to', n(p.target), decimal)}
    ${field('unit', 'Counted in (each, foot, pack)', p.unit || 'each')}</div>${id ? end('Save') : '</details><div class="end"><p class="error" role="alert"></p><button class="btn main">Save</button><button class="btn again" name="again" value="1">Save and create new</button></div>'}`, async (d, old, pressed) => {
    const nid = id || c.newId();
    const lid = c.newId();
    await change((s) => {
      if (id) return c.savePart(s, { ...d, id, home: p.home, site: p.site });
      const typed = d.newSite.trim();
      const site = d.site === '+' ? sites.find((x) => x.toLowerCase() === typed.toLowerCase()) || typed : d.site;
      let next = c.savePart(s, { ...d, id: nid, site });
      if (!site) throw new Error(d.site === '+' ? 'Enter a name for the new warehouse, room or van.' : 'Choose a warehouse, room or van.');
      const shelf = d.shelf.trim(), row = d.row.trim(), qty = c.amount(d.count, 'Count');
      if (!shelf && !row && !qty) return next;
      if (!shelf) throw new Error('Enter a shelf number.');
      // Shelf A, row 01 is the shelf A-01. Use it if it is already there.
      const code = [shelf, row].filter(Boolean).join('-');
      const find = (st) => st.locations.find((l) => !l.archived && l.site.toLowerCase() === site.toLowerCase() && l.code.toLowerCase() === code.toLowerCase());
      if (!find(next)) next = c.saveLocation(next, { id: lid, site, code });
      // With none in stock there is nothing to count in, so remember the shelf on the part.
      if (!qty) return c.savePart(next, { ...d, id: nid, site, home: find(next).id });
      return c.record(next, { type: 'count', lines: [{ part: nid, loc: find(next).id, qty }], note: 'Opening stock', by: localStorage.getItem(WHO) });
    });
    if (!id && pressed?.name === 'again') {
      // Start a blank form in the same warehouse, ready to type the next name.
      const site = (d.site === '+' ? d.newSite.trim() : d.site).toLowerCase(), open = $('.extra', old).open;
      partForm();
      const next = $('#add-part form'), same = [...next.elements.site.options].find((o) => o.value.toLowerCase() === site);
      if (same) next.elements.site.value = same.value;
      $('.extra', next).open = open;
      toast(`${d.name.trim()} added`); scrollTo(0, 0); next.elements.name.focus({ preventScroll: true });
      return;
    }
    toast(id ? 'Part saved' : 'Part added'); location.hash = 'part/' + nid;
  });
  if (!id) form.elements.site.addEventListener('change', (e) => {
    const box = $('#new-site', form); box.hidden = e.target.value !== '+';
    if (!box.hidden) $('input', box).focus();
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
    <div id="lines"></div>${dir === 'count' ? '' : '<div><button type="button" class="btn" id="add-line">Add another part</button></div>'}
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
    const most = [...at].sort((a, b) => b[1] - a[1])[0]?.[0] ?? p?.home;
    const pick = ls.some((l) => l.id === sel) ? sel : target ? '' : ls.some((l) => l.id === most) ? most : ls.length === 1 ? ls[0].id : '';
    const none = only && !ls.length ? (p ? 'None in stock' : 'Choose a part first') : 'Choose a shelf';
    el.innerHTML = `<option value="">${none}</option>` + ls.map((l) => `<option value="${esc(l.id)}" ${l.id === pick ? 'selected' : ''}>${esc(l.site)} ${esc(l.code)}${at.has(l.id) ? ` (${num(at.get(l.id))} here)` : ''}</option>`).join('') + (only ? '' : '<option value="+">New shelf…</option>');
    el.dataset.was = el.value;
  };
  /** When counting, show what is recorded for the chosen part on the chosen shelf. */
  const existing = (el) => {
    const h = $('.h', el); if (!h) return;
    const p = c.findPart(state, $('.p', el).value), l = $('.l', el).value;
    h.value = p && l ? num(c.stockOf(state).get(p.id)?.get(l) || 0) : '';
  };
  /** When counting, list the parts to tap until one is chosen. */
  const drawPicks = (el, p) => {
    const list = $('.picks', el); if (!list) return;
    const stock = c.stockOf(state), max = 200;
    // The dot is part of a chosen part's label, so it should not stop a match.
    const found = p ? [] : state.parts.filter((x) => !x.archived && c.matches(x, $('.p', el).value, '·')).sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
    list.hidden = !found.length;
    list.innerHTML = found.slice(0, max).map((x) => `<button type="button" class="pick" data-pick="${esc(x.id)}"><span><strong>${esc(x.name)}</strong><span class="soft small">${esc(x.sku)}</span></span><b class="num">${num(c.total(stock, x.id))}</b></button>`).join('') + (found.length > max ? `<p class="soft small">${num(found.length - max)} more. Type to narrow the list.</p>` : '');
    list.scrollTop = 0;
  };
  const refresh = (el, sel) => {
    const p = c.findPart(state, $('.p', el).value), l = $('.l', el), t = $('.t', el), m = $('.m', el), k = kind();
    shelfOptions(l, p, sel ?? l.value);
    existing(el);
    drawPicks(el, p);
    if (t) shelfOptions(t, p, t.value, true);
    if (m) { m.closest('label').hidden = k === 'return' || k === 'scrap'; $('span', m.closest('label')).textContent = k === 'receive' ? 'Cost each' : 'Price each'; m.placeholder = p ? (k === 'receive' ? p.cost : p.price) : ''; }
    $('.hint', el).textContent = (dir === 'count' && countHint(el)) || (p ? `${num(c.total(c.stockOf(state), p.id))}${unit(p)} in stock altogether` : $('.p', el).value.trim() ? 'No such part. Add it from the Parts page.' : '');
  };
  /** When counting, say which shelf is being counted, or how many parts match so far. */
  const countHint = (el) => {
    const v = $('.p', el).value, p = c.findPart(state, v), l = $('.l', el).value;
    if (p) return l ? `Counting ${c.locName(state, l)}` : 'Choose a shelf to count';
    const n = v.trim() ? state.parts.filter((x) => !x.archived && c.matches(x, v, '·')).length : 0;
    return n ? `${num(n)} part${n > 1 ? 's match' : ' matches'}. Choose from the list.` : '';
  };
  const add = ({ part: pid, loc: lid, focus } = {}) => {
    const el = document.createElement('div'); el.className = dir === 'count' ? 'item count' : 'item';
    const p = part(pid);
    el.innerHTML = `<label>${dir === 'count' ? 'Search for a part' : 'Part'}<input class="p" ${dir === 'count' ? '' : 'list="part-options"'} placeholder="${dir === 'count' ? 'Name or part number' : 'Type or scan a part number'}" value="${p ? esc(c.partLabel(p)) : ''}" autocomplete="off"></label>
      ${dir === 'count' ? '<div class="picks" role="group" aria-label="Parts"></div>' : ''}<label class="where">${dir === 'move' ? 'From' : 'Shelf'}<select class="l"></select></label>${dir === 'move' ? '<label>To<select class="t"></select></label>' : ''}
      ${dir === 'count' ? '<label class="third">Existing Count<input class="h num" readonly placeholder="Pick a part" autocomplete="off"></label>' : ''}
      <label class="third">${dir === 'count' ? 'Count' : 'Quantity'}<input class="n" ${decimal} autocomplete="off"></label>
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
    if (s.value !== '+') { s.dataset.was = s.value; refresh(s.closest('.item')); return; }
    s.value = s.dataset.was;
    shelfForm(null, (id) => { for (const el of box.children) refresh(el); s.value = id; s.dataset.was = id; refresh(s.closest('.item')); });
  });
  // Barcode scanners press Enter after the number. Go to the quantity instead of saving.
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.p')) { e.preventDefault(); if (c.findPart(state, e.target.value)) $('.n', e.target.closest('.item')).focus(); } });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('.pick'); if (!b) return;
    const el = b.closest('.item');
    $('.p', el).value = c.partLabel(part(b.dataset.pick)); refresh(el, ''); $('.n', el).focus();
  });
  box.addEventListener('click', (e) => { if (e.target.matches('.rm')) { e.target.closest('.item').remove(); tidy(); } });
  $('#add-line', form)?.addEventListener('click', () => add({ focus: true }));
  form.addEventListener('change', (e) => { if (e.target.name === 'type') labels(); });
  preset.forEach((x, i) => add({ ...x, focus: i === 0 })); labels();
}

/** Count many parts at once: one row per part per shelf. Rows left blank are not counted. */
function countTable() {
  const stock = c.stockOf(state), last = new Map(), open = (id) => (loc(id) && !loc(id).archived ? id : '');
  for (const t of state.txns) for (const l of t.lines) last.set(l.part, l.to || l.from);
  const shelves = state.locations.filter((l) => !l.archived).sort(byShelf);
  const rows = state.parts.filter((p) => !p.archived).sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true })).flatMap((p) => {
    const at = [...(stock.get(p.id) || [])];
    // With none in stock, use the shelf it was given or was last on.
    return at.length ? at.map(([l, n]) => ({ p, l, n })) : [{ p, l: open(last.get(p.id)) || open(p.home), n: 0 }];
  });
  const form = openForm(dialog, `<h2 id="form-title">Count stock</h2>
    <input type="search" id="count-q" aria-label="Search for a part" placeholder="Search or scan a part" autocomplete="off">
    <table class="counts"><thead><tr><th scope="col">Part number</th><th scope="col">Existing count</th><th scope="col">Count</th></tr></thead><tbody>${rows.map(({ p, l, n }) => `<tr data-part="${esc(p.id)}" data-loc="${esc(l)}"><th scope="row"><strong>${esc(p.sku)}</strong><span class="soft small">${esc(p.name)}</span>${l ? `<span class="soft small">${esc(c.locName(state, l))}</span>` : `<select aria-label="Shelf for ${esc(p.sku)}"><option value="">Choose a shelf</option>${shelves.map((x) => `<option value="${esc(x.id)}">${esc(x.site)} ${esc(x.code)}</option>`).join('')}<option value="+">New shelf…</option></select>`}</th>
      <td class="num">${num(n)}${esc(unit(p))}</td><td><input class="n num" ${decimal} aria-label="Count for ${esc(p.sku)}${l ? ', ' + esc(c.locName(state, l)) : ''}" autocomplete="off"></td></tr>`).join('')}</tbody></table>
    <p class="none" id="count-none" hidden>No parts match.</p>
    <div class="grid">${field('note', 'Note (optional)', '', '', shared ? 'wide' : '')}${shared ? '' : field('by', 'Your name (optional)', localStorage.getItem(WHO) || '')}</div>${end('Save count')}`, async (d) => {
    const lines = trs.filter((r) => $('.n', r).value.trim()).map((r) => ({ part: r.dataset.part, loc: r.dataset.loc, qty: $('.n', r).value }));
    if (!lines.length) throw new Error('Enter a count for at least one part.');
    await change((s) => c.record(s, { ...d, type: 'count', lines }));
    try { if (!shared) localStorage.setItem(WHO, d.by.trim()); } catch { /* only a convenience */ }
    toast('Count saved');
  });
  const trs = [...form.querySelectorAll('.counts tbody tr')], q = $('#count-q', form);
  q.addEventListener('input', () => {
    for (const r of trs) r.hidden = !c.matches(part(r.dataset.part), q.value, r.dataset.loc ? c.locName(state, r.dataset.loc) : '');
    $('#count-none', form).hidden = trs.some((r) => !r.hidden);
  });
  form.addEventListener('change', (e) => {
    const s = e.target; if (!s.matches('.counts select')) return;
    const r = s.closest('tr');
    if (s.value !== '+') { r.dataset.loc = s.value; return; }
    s.value = r.dataset.loc;
    shelfForm(null, (id) => {
      for (const x of form.querySelectorAll('.counts select')) x.lastElementChild.before(new Option(`${loc(id).site} ${loc(id).code}`, id));
      s.value = id; r.dataset.loc = id;
    });
  });
  // Enter goes to the next count, so a scan or a typed number never saves early.
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target === q || e.target.matches('.n'))) return;
    e.preventDefault();
    const shown = trs.filter((r) => !r.hidden), next = shown[e.target === q ? 0 : shown.indexOf(e.target.closest('tr')) + 1];
    if (next) $('.n', next).focus(); else if (e.target !== q) $('.end .main', form).focus();
  });
}

// ---- Settings ----
// ---- Add to home screen ----
// Chrome and Edge offer this event, which allows a real button. Apple allows only its own Share menu.
let installer = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; drawInstall(); });
addEventListener('appinstalled', () => { installer = null; $('#install')?.remove(); toast('Added to your home screen'); });
function installSteps() {
  if (window.PREVIEW) return '<p class="soft">Open the live app to do this. This page is only a preview.</p>';
  if (installer) return '<p class="soft">Open it like any other app.</p><button type="button" class="btn" data-act="install">Add to home screen</button>';
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch)) return '<ol><li>Press the browser’s Share button. In Safari it may be under the ••• button.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>. You may need to scroll down.</li><li>Open GBS PartShelf from the new icon, press the gear and connect Google Drive there.</li></ol>';
  if (/Android/.test(ua)) return '<ol><li>Open the browser’s menu, usually ⋮ at the top right.</li><li>Choose <b>Add to Home screen</b> or <b>Install app</b>.</li></ol>';
  return '<p class="soft">On your phone, open this page and press the gear for the steps. On a computer, look for “Install” in the browser’s menu.</p>';
}
const installPart = () => (matchMedia('(display-mode: standalone)').matches || navigator.standalone ? '' : `<section id="install"><h2>Add to home screen</h2>${installSteps()}</section>`);
function drawInstall() { const b = $('#install'); if (b) b.outerHTML = installPart(); }
async function install() {
  const e = installer; if (!e) return;
  installer = null; // It can be used only once.
  await e.prompt(); await e.userChoice; drawInstall();
}

function settingsPage() {
  const connection = shared ? `<section><h2>Google Sheet</h2><p><b>Connected to “${esc(shared.name)}”</b></p>
      <p class="soft">Signed in as ${esc(shared.person?.name)} (${esc(shared.person?.email)}). The parts list is on the PartShelf tab of that sheet. Make changes here, not there: GBS PartShelf writes that tab again after every change.</p>
      <div class="btns"><a class="btn" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(shared.file)}/edit#gid=${Number(shared.table)}" target="_blank" rel="noopener">Open the Google Sheet</a><button class="btn plain danger" data-act="disconnect">Use a different sheet</button></div></section>
    <section><h2>Add people</h2><p class="soft">Press Share in the Google Sheet and add them as an Editor. They open GBS PartShelf, press the gear and choose the same sheet.</p></section>`
    : `<section><h2>Google Drive</h2><p class="soft">Sign in, then choose the Google Sheet to keep your stock in. GBS PartShelf does not make new files. Google will ask to let it use your Google Sheets and see the names of your Drive files.</p>
      ${window.PREVIEW ? '<p class="soft">This preview page is not allowed to reach Google, so connecting works only in the live app.</p>' : ''}
      <button class="btn main" data-act="connect">Connect Google Drive</button><p class="error" id="connect-error" role="alert"></p></section>`;
  const kept = state.sample && localStock();
  const test = shared ? '<p class="soft">Test data is off while a Google Sheet is connected, so made-up parts never end up in it.</p>'
    : state.sample ? `<p class="soft">Made-up parts are showing now. ${kept ? `Your own ${num(kept.parts.length)} ${kept.parts.length === 1 ? 'part is' : 'parts are'} kept safe, and ${kept.parts.length === 1 ? 'comes' : 'come'} back when you clear the test data.` : 'Clear them to start with your own.'}</p><button class="btn" data-act="clear-sample">Clear test data</button>`
    : '<p class="soft">Fill the app with made-up parts to try it out. Your own parts are put aside, and come back when you clear the test data.</p><button class="btn" data-act="use-sample">Use test data</button>';
  return `<div id="settings"><a class="back" href="#parts">All parts</a><h1>Settings</h1>${connection}
    <section><h2>Import spreadsheet</h2><p class="soft">Add or update many parts from an Excel or CSV file. It needs a “Part number” column, and “Name” or “Quantity”.</p><button class="btn" data-act="import">Choose a file</button></section>
    <section><h2>Test data</h2>${test}</section>
    ${installPart()}</div>`;
}
async function connect() {
  const say = (m) => { const el = $('#connect-error'); if (el) el.textContent = m; };
  say('');
  try {
    if (window.PREVIEW) throw new Error('The preview cannot reach Google. Connect in the live app.');
    const list = await drive.sheets();
    if ($('#settings')) chooseSheet(list);
  } catch (e) { say(e.message); throw new Error(''); } // Already shown beside the button.
}
/** The second step of connecting: pick the one sheet to use. */
function chooseSheet(list) {
  const page = $('#settings'), say = (m) => { $('.error', page).textContent = m; };
  page.innerHTML = `<form novalidate><h1>Choose your Google Sheet</h1>
    <span class="add"><input type="search" id="sheet-q" aria-label="Search your Google Sheets" placeholder="Search by name" autocomplete="off"><button class="btn">Search</button></span>
    <div class="picks" id="sheets" role="group" aria-label="Your Google Sheets"></div>
    <p class="soft small">Not here? <a href="https://sheets.new" target="_blank" rel="noopener">Make a blank sheet in Google</a>, give it a name, then press Search.</p>
    <p class="error" role="alert"></p><div class="btns"><button type="button" class="btn" data-act="not-now">Cancel</button></div></form>`;
  scrollTo(0, 0);
  const box = $('#sheets', page), form = $('form', page);
  const draw = (files) => {
    box.innerHTML = files.map((f) => `<button type="button" class="pick" data-id="${esc(f.id)}" data-name="${esc(f.name)}"><span><strong>${esc(f.name)}</strong><span class="soft small">${f.ownedByMe ? 'Yours' : esc(f.owners?.[0]?.displayName ? 'From ' + f.owners[0].displayName : 'Shared')}, changed ${esc(new Date(f.modifiedTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))}</span></span></button>`).join('') || '<p class="soft">No Google Sheets found.</p>';
  };
  draw(list);
  const busy = async (fn) => {
    const all = [...form.querySelectorAll('button')]; say(''); for (const b of all) b.disabled = true;
    try { await fn(); } catch (e) { say(e.message); }
    for (const b of all) b.disabled = false;
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); busy(async () => draw(await drive.sheets($('#sheet-q', form).value))); });
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('.pick'); if (!b) return;
    if (!await ask(`Keep your stock in “${b.dataset.name}”? GBS PartShelf adds its own tab for the parts list and a hidden one for its record. It does not change your other tabs.`, 'Use this sheet')) return;
    busy(async () => { await drive.connect(b.dataset.id); location.hash = 'parts'; location.reload(); await new Promise(() => {}); });
  });
}
async function disconnect() {
  if (!await ask('Stop using this sheet on this device? The stock stays in the Google Sheet. This device goes back to the parts saved on it before.', 'Disconnect')) return;
  shared.disconnect(); dropToken(); location.hash = 'parts'; location.reload();
}

/** Resolves to true only when the action button is pressed. */
function ask(question, action, only) {
  const box = document.createElement('dialog');
  box.className = 'ask'; box.setAttribute('aria-labelledby', 'ask-text');
  box.innerHTML = `<form method="dialog"><p id="ask-text">${esc(question)}</p><div class="btns">${only ? '' : '<button class="btn" value="">Cancel</button>'}<button class="btn main" value="yes">${esc(action)}</button></div></form>`;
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
  f.onchange = async () => { try { await use(f.files[0]); render(); } catch (e) { toast(e.message); } };
  f.click();
}
/** Show what a spreadsheet would change, then save it all or nothing. */
async function importFile(file) {
  if (file.size > 20e6) throw new Error('That file is too big. Split it into smaller files.');
  const old = /\.xls$/i.test(file.name), excel = /\.xls[xm]$/i.test(file.name);
  if (old) throw new Error('That is an old Excel file. Save it as .xlsx or .csv and try again.');
  const tabs = excel ? await readXlsx(await file.arrayBuffer()) : [c.parseCsv(await file.text())];
  const rows = tabs.find((t) => c.headingRow(t) >= 0) || tabs[0] || [];
  // Real parts never mix with the test data.
  const run = (s) => c.importRows(s.sample ? ownStock() : s, rows, { by: localStorage.getItem(WHO) });
  let r; try { r = run(state); } catch (e) { await ask(`Nothing was imported. ${e.message}`, 'OK', true); return; }
  const n = (x, one, many) => `${num(x)} ${x === 1 ? one : many}`;
  if (!await ask(`Import “${file.name}”? ${n(r.added, 'new part', 'new parts')}, ${n(r.updated, 'part', 'parts')} already here, ${n(r.counted, 'count changes', 'counts change')}. Quantities in the file replace what is on each shelf. Parts not in the file stay as they are.${state.sample ? ' The test data will be cleared.' : ''} ${shared ? `This updates “${shared.name}”.` : 'No Google Sheet is connected, so this is saved only on this device.'}`, 'Import')) return;
  toast('Importing…');
  await change((s) => (r = run(s)).state);
  if (!shared) localStorage.removeItem(OWN);
  toast(`${n(r.added, 'part', 'parts')} added, ${num(r.updated)} updated${shared && !shared.behind ? ' in the Google Sheet' : ''}`); location.hash = 'parts';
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
  sync: () => sync(true), reload: () => location.reload(), settings: () => { location.hash = 'settings'; }, connect, install, disconnect,
  'not-now': () => { $('#sheets').remove(); },
  'copy-local': async () => { await upload(localStock()); toast('Now saved in the Google Sheet'); },
  close: (d, el) => { const box = el.closest('dialog'); if (box) box.close(); else location.hash = 'parts'; },
  txn: (d) => txnForm(d.type, [{ part: d.part, loc: d.loc }]),
  'count-shelf': (d) => txnForm('count', [...c.stockOf(state)].filter(([, m]) => m.has(d.id)).map(([p]) => ({ part: p, loc: d.id }))),
  'part-form': (d) => { if (d.id) partForm(d.id); else location.hash = 'add'; }, 'shelf-form': (d) => shelfForm(d.id),
  'archive-part': async (d) => { await change((s) => c.archivePart(s, d.id)); toast('Part archived'); }, 'unarchive-part': (d) => change((s) => c.archivePart(s, d.id, false)),
  'archive-shelf': async (d) => { await change((s) => c.archiveLocation(s, d.id)); toast('Shelf archived'); location.hash = 'shelves'; }, 'unarchive-shelf': (d) => change((s) => c.archiveLocation(s, d.id, false)),
  undo: async (d) => { if (await ask('Undo this change? The stock goes back, and both entries stay in the history.', 'Undo change')) { await change((s) => c.undo(s, d.id, { by: localStorage.getItem(WHO) })); toast('Undone'); } },
  'count-part': () => { if (!state.parts.some((p) => !p.archived)) throw new Error('Add a part first, then you can count it.'); countTable(); },
  'find-part': () => {
    if (!state.parts.length) throw new Error('Add a part first, then you can find it here.');
    // The page is redrawn after every button press, so wait for the new search box.
    setTimeout(() => { const q = $('#q'); q?.scrollIntoView({ block: 'center' }); q?.focus({ preventScroll: true }); });
  },
  low: () => { ui.low = !ui.low; ui.limit = 150; }, more: () => { ui.limit += 150; }, 'more-history': () => { ui.hlimit += 60; },
  'clear-sample': async () => { if (await ask(`Clear the test parts, and anything you added to them?${localStock() ? ' Your own parts come back.' : ''}`, 'Clear')) { put(ownStock()); localStorage.removeItem(OWN); toast('Test data cleared'); location.hash = 'parts'; } },
  'use-sample': () => {
    const s = load();
    if (s.sample) return;
    if (s.parts.length || s.locations.length || s.txns.length) localStorage.setItem(OWN, JSON.stringify(s)); else localStorage.removeItem(OWN);
    put(sampleState()); toast('Showing test data'); location.hash = 'parts';
  },
  wipe: async () => { if (await ask('Delete every part, shelf and history entry on this device? This cannot be undone.', 'Delete everything')) { put(c.emptyState()); location.hash = 'parts'; } },
  export: () => csv(ui.low ? 'reorder-list' : 'parts', c.exportParts(state, shownParts())), 'export-history': exportHistory,
  template: () => csv('parts-template', [Object.values(c.COLUMNS).map((n) => n[0])]),
  backup: () => download(`partshelf-backup-${today()}.json`, JSON.stringify(state), 'application/json'),
  import: () => pickFile('.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', importFile),
  restore: () => pickFile('.json,application/json', async (f) => { const next = c.readBackup(await f.text()); if (shared) { await upload(next); toast('Backup restored'); return; } if (await ask(`Replace everything on this device with this backup? It has ${next.parts.length} parts and ${next.txns.length} history entries.`, 'Replace')) { put(next); localStorage.removeItem(OWN); broken = false; toast('Backup restored'); } }),
};
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const y = scrollY, inDialog = el.closest('dialog');
  if (shared) el.disabled = true;
  try { await acts[el.dataset.act](el.dataset, el); if (!inDialog && !dialog.open && !shelfDialog.open) { render(); scrollTo(0, y); } } catch (err) { if (shared && !shared.connected()) render(); toast(err.message); }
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
addEventListener('hashchange', () => { render(); scrollTo(0, 0); ($('#add-part input') || view).focus({ preventScroll: true }); });
render();
if (shared) sync();
navigator.serviceWorker?.register('sw.js').catch(() => {});
