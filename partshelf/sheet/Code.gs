// PartShelf for Google Sheets. Paste all of this into Extensions > Apps Script, then follow README.md.
//
// The hidden "_data" tab is the real record. It only ever grows: each save adds rows with the next
// revision number, and the newest row for an id wins. The other tabs are written from it, to be read.

const DATA = '_data', CHUNK = 45000; // A cell holds at most 50,000 characters.
const TYPE_NAMES = { receive: 'Received', return: 'Customer return', sale: 'Sold', job: 'Used on service job', scrap: 'Damaged or lost', move: 'Moved', count: 'Count corrected', undo: 'Undone' };
const TABS = {
  Stock: ['Part number', 'Name', 'Warehouse', 'Shelf', 'Quantity', 'Unit'],
  Parts: ['Part number', 'Name', 'Brand', 'Category', 'Fits', 'Supplier', 'Barcode', 'Unit', 'Cost', 'Price', 'Reorder point', 'Order up to', 'Total on hand', 'To order', 'Archived'],
  Shelves: ['Warehouse', 'Shelf', 'Note', 'Archived'],
  History: ['Date', 'Change', 'Reference', 'Customer or supplier', 'Part number', 'Name', 'Quantity', 'From', 'To', 'Cost each', 'Price each', 'Note', 'By'],
  People: ['Name', 'Access code'],
};

function onOpen() {
  SpreadsheetApp.getUi().createMenu('PartShelf').addItem('Add a person', 'addPerson').addToUi();
}

/** Run this once from the script editor. Running it again changes nothing that is already there. */
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  props_().setProperty('book', book.getId());
  if (!props_().getProperty('rev')) props_().setProperty('rev', '0');
  Object.keys(TABS).forEach((name) => {
    if (book.getSheetByName(name)) return;
    const s = book.insertSheet(name);
    s.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold').setBackground('#ffd84a');
    s.setFrozenRows(1);
    if (name !== 'People') s.protect().setDescription('PartShelf writes this tab. Make changes in the app.').setWarningOnly(true);
  });
  if (!book.getSheetByName(DATA)) { const s = book.insertSheet(DATA); s.hideSheet(); s.protect().setDescription('PartShelf data. Do not edit.').setWarningOnly(true); }
}

function addPerson() {
  const ui = SpreadsheetApp.getUi(), r = ui.prompt('Add a person', 'Name, as it should appear in the history:', ui.ButtonSet.OK_CANCEL);
  const name = r.getResponseText().trim();
  if (r.getSelectedButton() !== ui.Button.OK || !name) return;
  // Two random UUIDs hashed, then written with letters and digits that are hard to mix up.
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  const code = bytes.slice(0, 15).map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[(b + 256) % 31]).join('').replace(/(.{5})(?=.)/g, '$1-');
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName('People').appendRow([text_(name), text_(code)]);
  ui.alert(name + ' can now sign in with this access code:\n\n' + code + '\n\nTo end their access, delete their row on the People tab.');
}

function doGet() { return ContentService.createTextOutput('PartShelf is connected.'); }

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents), me = person_(q.code);
    if (q.fn === 'pull') out = pull_(me, Number(q.since) || 0);
    else if (q.fn === 'apply') out = apply_(me, q.base, q.changes);
    else fail_('Unknown request.');
  } catch (err) {
    out = { error: err.kind ? err.message : 'The Google Sheet had a problem: ' + err.message, kind: err.kind || 'server' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function props_() { return PropertiesService.getScriptProperties(); }
function rev_() { return Number(props_().getProperty('rev')) || 0; }
function book_() { return SpreadsheetApp.openById(props_().getProperty('book')); }
function fail_(message, kind) { const e = new Error(message); e.kind = kind || 'refused'; throw e; }
// The apostrophe keeps text as text: part number 00123 stays whole, and nothing runs as a formula.
function text_(v) { return v === undefined || v === null || v === '' ? '' : "'" + v; }

function plain_(v) { return String(v).replace(/^'/, '').trim(); }

function person_(code) {
  code = String(code || '').trim();
  const s = book_().getSheetByName('People'), n = s.getLastRow() - 1;
  const row = code.length >= 8 && n > 0 && s.getRange(2, 1, n, 2).getValues().find((r) => plain_(r[1]) === code && plain_(r[0]));
  if (!row) fail_('That access code does not work. Ask your PartShelf admin for one.', 'access');
  return { name: plain_(row[0]) };
}

function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) fail_('The Google Sheet is busy. Try again in a moment.', 'busy');
  try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

/** Every saved row up to the current revision: { rev, kind, data }, oldest first. */
function read_() {
  const s = book_().getSheetByName(DATA), n = s.getLastRow(), rev = rev_();
  if (!n) return [];
  return s.getRange(1, 1, n, s.getLastColumn()).getValues().filter((r) => r[0] && Number(r[0]) <= rev)
    .map((r) => ({ rev: Number(r[0]), kind: r[1], data: JSON.parse(r.slice(2).map((c) => String(c).slice(1)).join('')) }));
}

function changes_(me, rows, since) {
  const got = { parts: new Map(), locations: new Map(), txns: new Map() };
  rows.forEach((r) => { if (r.rev > since) got[r.kind].set(r.data.id, r.data); });
  return { rev: rev_(), me: me, parts: [...got.parts.values()], locations: [...got.locations.values()], txns: [...got.txns.values()] };
}

function pull_(me, since) {
  if (since === rev_()) return { rev: since, me: me, parts: [], locations: [], txns: [] };
  return locked_(() => changes_(me, read_(), since));
}

/** Save a change worked out from revision `base`. If someone saved first, nothing is written and the newer data goes back. */
function apply_(me, base, changes) {
  return locked_(() => {
    const cur = rev_(), next = cur + 1;
    let rows = read_();
    if (base !== cur) return Object.assign(changes_(me, rows, base), { conflict: true });
    const add = [];
    ['parts', 'locations', 'txns'].forEach((kind) => (changes[kind] || []).forEach((data) => {
      if (!data || typeof data.id !== 'string' || !data.id) fail_('That change is not valid.');
      // Who and when come from here. Only the very first upload keeps its old history.
      if (kind === 'txns' && cur > 0) data = Object.assign({}, data, { by: me.name, ts: Date.now() });
      add.push({ rev: next, kind: kind, data: data });
    }));
    if (!add.length) return changes_(me, rows, base);
    const seen = new Set(rows.filter((r) => r.kind === 'txns').map((r) => r.data.id));
    add.forEach((r) => { if (r.kind === 'txns') { if (seen.has(r.data.id)) fail_('That entry already exists.'); seen.add(r.data.id); } });
    rows = rows.concat(add);
    const now = check_(rows);

    const s = book_().getSheetByName(DATA);
    // Rows above the current revision are left from a save that never finished.
    const last = s.getLastRow();
    let keep = last;
    if (last) { const revs = s.getRange(1, 1, last, 1).getValues(); while (keep && Number(revs[keep - 1][0]) > cur) keep--; }
    if (keep < last) s.getRange(keep + 1, 1, last - keep, s.getLastColumn()).clearContent();
    write_(s, keep + 1, add.map((r) => {
      const json = JSON.stringify(r.data), cells = [r.rev, r.kind];
      for (let i = 0; i < json.length; i += CHUNK) cells.push('|' + json.slice(i, i + CHUNK));
      return cells;
    }));
    SpreadsheetApp.flush();
    props_().setProperty('rev', String(next)); // The save counts from this line on.
    try { show_(rows, now); } catch (e) { console.error('Could not refresh the tabs: ' + e.message); }
    return changes_(me, rows, base);
  });
}

/** The last guard, whatever a device sends: stock adds up, and no shelf is below zero. */
function check_(rows) {
  const by = { parts: new Map(), locations: new Map() }, stock = new Map(), undone = new Set();
  rows.forEach((r) => { if (r.kind !== 'txns') by[r.kind].set(r.data.id, r.data); });
  const unique = (list, key, what) => { const s = new Set(); list.forEach((x) => { const k = key(x); if (k && s.has(k)) fail_(what + ' already exists.'); s.add(k); }); };
  unique([...by.parts.values()], (p) => String(p.sku).toLowerCase(), 'That part number');
  unique([...by.locations.values()], (l) => JSON.stringify([l.site, l.code]).toLowerCase(), 'That shelf');
  rows.forEach((r) => {
    if (r.kind !== 'txns') return;
    const t = r.data;
    if (!TYPE_NAMES[t.type] || !Array.isArray(t.lines) || !t.lines.length) fail_('That stock change is not valid.');
    if (t.undoes) { if (undone.has(t.undoes)) fail_('This entry is already undone.'); undone.add(t.undoes); }
    t.lines.forEach((l) => {
      if (!(typeof l.qty === 'number' && isFinite(l.qty) && l.qty > 0) || !by.parts.has(l.part) || !(l.from || l.to) || [l.from, l.to].some((x) => x && !by.locations.has(x))) fail_('That stock change is not valid.');
      [[l.from, -1], [l.to, 1]].forEach(([loc, sign]) => {
        if (!loc) return;
        const k = l.part + '\n' + loc;
        stock.set(k, Math.round(((stock.get(k) || 0) + sign * l.qty) * 1000) / 1000);
      });
    });
  });
  stock.forEach((q, k) => {
    const [part, loc] = k.split('\n');
    if (q < 0) fail_('There is not enough stock on that shelf.');
    if (q > 0 && (by.parts.get(part).archived || by.locations.get(loc).archived)) fail_('An archived part or shelf cannot hold stock.');
  });
  return { parts: by.parts, locations: by.locations, stock: stock };
}

function write_(sheet, at, rows) {
  if (!rows.length) return;
  const width = Math.max(...rows.map((r) => r.length)), need = at + rows.length - 1;
  if (need > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), need - sheet.getMaxRows() + 200);
  if (width > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
  sheet.getRange(at, 1, rows.length, width).setValues(rows.map((r) => r.concat(Array(width - r.length).fill(''))));
}

/** Write the tabs people read. */
function show_(rows, now) {
  const book = book_(), byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0), totals = new Map();
  const place = (id) => { const l = now.locations.get(id); return l ? l.site + ' ' + l.code : ''; };
  const replace = (name, list) => {
    const s = book.getSheetByName(name); if (!s) return;
    const old = s.getLastRow() - 1;
    write_(s, 2, list);
    if (old > list.length) s.getRange(2 + list.length, 1, old - list.length, TABS[name].length).clearContent();
  };
  const stock = [];
  now.stock.forEach((q, k) => {
    if (!q) return;
    const ids = k.split('\n'), p = now.parts.get(ids[0]), l = now.locations.get(ids[1]);
    totals.set(p.id, Math.round(((totals.get(p.id) || 0) + q) * 1000) / 1000);
    stock.push([p.sku, p.name, l.site, l.code, q, p.unit]);
  });
  replace('Stock', stock.sort((a, b) => byName(a[0], b[0]) || byName(a[2] + a[3], b[2] + b[3])).map((r) => r.map((v, i) => (i === 4 ? v : text_(v)))));
  replace('Parts', [...now.parts.values()].sort((a, b) => byName(a.sku, b.sku)).map((p) => {
    const q = totals.get(p.id) || 0, order = !p.archived && p.min > 0 && q <= p.min ? Math.round((Math.max(p.target || p.min * 2, p.min) - q) * 1000) / 1000 : '';
    return [p.sku, p.name, p.brand, p.category, p.fits, p.supplier, p.barcode, p.unit].map(text_).concat([p.cost, p.price, p.min || '', p.target || '', q, order, p.archived ? 'Yes' : '']);
  }));
  replace('Shelves', [...now.locations.values()].sort((a, b) => byName(a.site + a.code, b.site + b.code)).map((l) => [text_(l.site), text_(l.code), text_(l.note), l.archived ? 'Yes' : '']));

  const shown = Number(props_().getProperty('shown')) || 0, lines = [], h = book.getSheetByName('History');
  if (!h) return;
  rows.forEach((r) => {
    if (r.kind !== 'txns' || r.rev <= shown) return;
    r.data.lines.forEach((l) => {
      const p = now.parts.get(l.part), t = r.data;
      lines.push([new Date(t.ts), TYPE_NAMES[t.type], text_(t.ref), text_(t.party), text_(p.sku), text_(p.name), l.qty, text_(place(l.from)), text_(place(l.to)), l.cost === undefined ? '' : l.cost, l.price === undefined ? '' : l.price, text_(t.note), text_(t.by)]);
    });
  });
  write_(h, h.getLastRow() + 1, lines);
  props_().setProperty('shown', String(rev_()));
}
