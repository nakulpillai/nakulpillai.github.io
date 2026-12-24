// Stock rules, with no screen code. Stock is never stored: it is always added up from the
// list of transactions, so the numbers and the history cannot disagree.

export const TYPES = {
  receive: { label: 'Received', dir: 'in' },
  return: { label: 'Customer return', dir: 'in' },
  sale: { label: 'Sold', dir: 'out' },
  job: { label: 'Used on service job', dir: 'out' },
  scrap: { label: 'Damaged or lost', dir: 'out' },
  move: { label: 'Moved', dir: 'move' },
  count: { label: 'Count corrected', dir: 'count' },
  undo: { label: 'Undone', dir: 'undo' },
};

export const emptyState = () => ({ v: 1, sample: false, parts: [], locations: [], txns: [] });
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const round = (n) => Math.round(n * 1000) / 1000;
const text = (v) => String(v ?? '').trim();
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();

export function amount(v, label, { min = 0, blank = 0 } = {}) {
  if (text(v) === '') return blank;
  const n = Number(text(v).replace(/[$,]/g, ''));
  if (!Number.isFinite(n) || n < min) throw new Error(`${label} must be a number, ${min} or more.`);
  return round(n);
}
function quantity(v) {
  const n = amount(v, 'Quantity');
  if (!(n > 0)) throw new Error('Quantity must be more than 0.');
  return n;
}

/** Map of part id -> Map of location id -> quantity. Zero entries are left out. */
export function stockOf(state) {
  const stock = new Map();
  const add = (part, loc, n) => {
    if (!loc) return;
    if (!stock.has(part)) stock.set(part, new Map());
    const at = stock.get(part);
    const q = round((at.get(loc) || 0) + n);
    if (q) at.set(loc, q); else at.delete(loc);
  };
  for (const t of state.txns) for (const l of t.lines) { add(l.part, l.from, -l.qty); add(l.part, l.to, l.qty); }
  return stock;
}
export const total = (stock, part) => round([...(stock.get(part)?.values() || [])].reduce((a, b) => a + b, 0));

/** ok, low (at or under the reorder point) or out. */
export function level(part, qty) {
  if (qty <= 0) return 'out';
  return part.min > 0 && qty <= part.min ? 'low' : 'ok';
}
export const needsOrder = (part, qty) => part.min > 0 && qty <= part.min;
/** Without an "order up to" level, order enough to get to twice the reorder point. */
export const orderQty = (part, qty) => needsOrder(part, qty) ? round(Math.max(part.target || part.min * 2, part.min) - qty) : 0;

export const locName = (state, id) => {
  const l = state.locations.find((x) => x.id === id);
  return l ? `${l.site} ${l.code}` : 'Unknown shelf';
};

export function savePart(state, input) {
  const p = {
    id: input.id || newId(), sku: text(input.sku), name: text(input.name), brand: text(input.brand),
    category: text(input.category), fits: text(input.fits), barcode: text(input.barcode), supplier: text(input.supplier),
    unit: text(input.unit) || 'each', cost: amount(input.cost, 'Cost'), price: amount(input.price, 'Price'),
    min: amount(input.min, 'Reorder point'), target: amount(input.target, 'Order up to'), archived: !!input.archived,
    // The shelf a part was given while it had no stock.
    ...(input.home && { home: text(input.home) }),
    // The warehouse chosen when the part was added, shown until it is on a shelf.
    ...(input.site && { site: text(input.site) }),
  };
  if (!p.sku) throw new Error('Enter a part number.');
  if (!p.name) throw new Error('Enter a part name.');
  if (p.target && p.target <= p.min) throw new Error('"Order up to" must be higher than the reorder point.');
  for (const o of state.parts) {
    if (o.id === p.id) continue;
    if (same(o.sku, p.sku)) throw new Error(`Part number ${p.sku} already exists${o.archived ? ' in archived parts' : ''}: ${o.name}.`);
    if (p.barcode && same(o.barcode, p.barcode)) throw new Error(`That barcode already belongs to ${o.sku}.`);
  }
  const known = state.parts.some((o) => o.id === p.id);
  return { ...state, parts: known ? state.parts.map((o) => (o.id === p.id ? p : o)) : [...state.parts, p] };
}

export function saveLocation(state, input) {
  const l = { id: input.id || newId(), site: text(input.site), code: text(input.code), note: text(input.note), archived: !!input.archived };
  if (!l.site) throw new Error('Enter a warehouse, room or van.');
  if (!l.code) throw new Error('Enter a shelf code.');
  const clash = state.locations.find((o) => o.id !== l.id && same(o.site, l.site) && same(o.code, l.code));
  if (clash) throw new Error(`${l.site} ${l.code} already exists${clash.archived ? ' in archived shelves' : ''}.`);
  const known = state.locations.some((o) => o.id === l.id);
  return { ...state, locations: known ? state.locations.map((o) => (o.id === l.id ? l : o)) : [...state.locations, l] };
}

export function archivePart(state, id, archived = true) {
  if (archived && total(stockOf(state), id)) throw new Error('This part still has stock. Remove the stock first.');
  return { ...state, parts: state.parts.map((p) => (p.id === id ? { ...p, archived } : p)) };
}
export function archiveLocation(state, id, archived = true) {
  if (archived && [...stockOf(state).values()].some((m) => m.has(id))) throw new Error('This shelf still holds parts. Move them first.');
  return { ...state, locations: state.locations.map((l) => (l.id === id ? { ...l, archived } : l)) };
}

function commit(state, txn) {
  const next = { ...state, txns: [...state.txns, txn] };
  const stock = stockOf(next);
  for (const l of txn.lines) {
    if (l.from && (stock.get(l.part)?.get(l.from) || 0) < 0) {
      const have = stockOf(state).get(l.part)?.get(l.from) || 0;
      const part = state.parts.find((p) => p.id === l.part);
      throw new Error(`Not enough ${part.sku} on ${locName(state, l.from)}: ${have} there.`);
    }
  }
  return next;
}

/**
 * Record stock coming in, going out, moving or being counted. All lines go through, or none do.
 * Lines are { part, loc, qty, to?, price? }. For a count, qty is the number found on the shelf.
 */
export function record(state, { type, lines, ref, party, note, by, ts = Date.now() }) {
  const dir = TYPES[type]?.dir;
  if (!dir || dir === 'undo') throw new Error('Unknown stock change.');
  if (!lines?.length) throw new Error('Add at least one part.');
  const stock = stockOf(state);
  const counted = new Set();
  const out = [];
  for (const l of lines) {
    const part = state.parts.find((p) => p.id === l.part && !p.archived);
    if (!part) throw new Error('Choose a part from the list on every line.');
    const open = (id) => state.locations.some((x) => x.id === id && !x.archived);
    if (!open(l.loc)) throw new Error(`Choose a shelf for ${part.sku}.`);
    if (dir === 'count') {
      if (text(l.qty) === '') throw new Error(`Enter the counted quantity for ${part.sku}.`);
      const key = l.part + '|' + l.loc;
      if (counted.has(key)) throw new Error(`${part.sku} is listed twice for ${locName(state, l.loc)}.`);
      counted.add(key);
      const diff = round(amount(l.qty, 'Quantity') - (stock.get(l.part)?.get(l.loc) || 0));
      if (diff > 0) out.push({ part: l.part, qty: diff, to: l.loc });
      if (diff < 0) out.push({ part: l.part, qty: -diff, from: l.loc });
      continue;
    }
    const line = { part: l.part, qty: quantity(l.qty) };
    if (dir !== 'in') line.from = l.loc; else line.to = l.loc;
    if (dir === 'move') {
      if (!open(l.to)) throw new Error(`Choose where ${part.sku} is going.`);
      if (l.to === l.loc) throw new Error('Choose two different shelves.');
      line.to = l.to;
    }
    if (type === 'sale' || type === 'job') line.price = amount(l.price, 'Price', { blank: part.price });
    if (type === 'receive') line.cost = amount(l.price, 'Cost', { blank: part.cost });
    out.push(line);
  }
  if (!out.length) throw new Error('The count matches. Nothing to change.');
  return commit(state, { id: newId(), ts, type, ref: text(ref), party: text(party), note: text(note), by: text(by), lines: out });
}

export const undoneBy = (state, id) => state.txns.find((t) => t.undoes === id);

/** History is never erased. Undo adds the opposite transaction. */
export function undo(state, id, { by, ts = Date.now() } = {}) {
  const t = state.txns.find((x) => x.id === id);
  if (!t || t.type === 'undo') throw new Error('This entry cannot be undone.');
  if (undoneBy(state, id)) throw new Error('This entry is already undone.');
  for (const l of t.lines) if (l.from && state.locations.find((x) => x.id === l.from)?.archived) {
    throw new Error(`${locName(state, l.from)} is archived. Restore that shelf first.`);
  }
  for (const l of t.lines) {
    const part = state.parts.find((p) => p.id === l.part);
    if (part?.archived) throw new Error(`${part.sku} is archived. Restore that part first.`);
  }
  const lines = t.lines.map(({ from, to, ...rest }) => ({ ...rest, ...(to && { from: to }), ...(from && { to: from }) }));
  return commit(state, { id: newId(), ts, type: 'undo', undoes: id, ref: t.ref, party: t.party, note: '', by: text(by), lines });
}

export function findPart(state, value) {
  const v = text(value);
  if (!v) return undefined;
  const live = state.parts.filter((p) => !p.archived);
  return live.find((p) => same(p.sku, v)) || live.find((p) => p.barcode && same(p.barcode, v)) || live.find((p) => same(partLabel(p), v));
}
export const partLabel = (p) => `${p.sku} · ${p.name}`;

/** Every word must appear somewhere in the part. */
export function matches(part, query, extra = '') {
  const hay = [part.sku, part.name, part.brand, part.category, part.fits, part.barcode, part.supplier, extra].join(' ').toLowerCase();
  return text(query).toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

// ---- CSV ----
export function parseCsv(src) {
  const rows = []; let row = [], cell = '', quoted = false;
  const s = src.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (quoted) throw new Error('The file has a quote that never closes.');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// A leading apostrophe stops spreadsheets from running a cell as a formula.
const guard = (v) => (typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : String(v ?? ''));
export const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map((v) => { const s = guard(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n');

export const COLUMNS = {
  sku: ['Part number', 'part no', 'part num', 'part #', 'part', 'sku', 'number', 'item', 'item number', 'item no', 'item #'],
  name: ['Name', 'part name', 'description', 'part description', 'item name', 'item description'],
  brand: ['Brand', 'manufacturer', 'make'], category: ['Category', 'type'],
  fits: ['Fits', 'fits equipment', 'fits which equipment or models', 'model', 'models', 'equipment'],
  supplier: ['Supplier', 'vendor'], barcode: ['Barcode', 'upc'], unit: ['Unit', 'uom', 'counted in'],
  cost: ['Cost', 'unit cost'], price: ['Price', 'sell price', 'list price'],
  min: ['Reorder point', 'reorder at', 'min', 'minimum'], target: ['Order up to', 'max', 'maximum'],
  site: ['Warehouse', 'site', 'warehouse or van', 'warehouse, room or van'], code: ['Shelf', 'shelf number', 'shelf no', 'shelf #', 'location', 'bin', 'shelf code'],
  qty: ['Quantity', 'qty', 'count', 'on hand', 'qty on hand', 'quantity on hand', 'stock', 'in stock'],
};
const ROW = ['row', 'row number', 'row no', 'row #'];

function columnsOf(cells) {
  const head = Array.from(cells, (h) => text(h).toLowerCase().replace(/\s+/g, ' ').replace(/[.:*]+$/, '')), col = {};
  for (const [k, names] of Object.entries({ ...COLUMNS, row: ROW })) {
    // The first name in the list wins, so "Part number" is used before "Item".
    col[k] = names.map((n) => head.indexOf(n.toLowerCase())).find((i) => i >= 0) ?? -1;
  }
  return col;
}
/** Where the headings are: titles or notes may come before them. -1 if there are none. */
export const headingRow = (rows) => rows.slice(0, 20).findIndex((r) => { const col = columnsOf(r); return col.sku >= 0 && (col.name >= 0 || col.qty >= 0); });

export const importCsv = (state, src, more) => importRows(state, parseCsv(src), more);

/**
 * One row per part per shelf. Quantities replace what is on that shelf, so importing twice is harmless.
 * Blank cells change nothing, and parts that are not in the file are left alone.
 */
export function importRows(state, rows, { by, ts = Date.now() } = {}) {
  const top = headingRow(rows);
  if (top < 0) throw new Error('No headings found. The file needs a row with "Part number", and "Name" or "Quantity".');
  const col = columnsOf(rows[top]), before = stockOf(state);
  let next = state, added = 0; const updated = new Set(), fresh = new Set(), lines = [], seen = new Set();
  rows.slice(top + 1).forEach((r, i) => {
    if (r.every((c) => !text(c))) return;
    try {
      const get = (k) => (col[k] < 0 ? '' : text(r[col[k]]).replace(/^'(?=[=+\-@])/, ''));
      const old = next.parts.find((p) => same(p.sku, get('sku')));
      if (old?.archived) throw new Error(`${old.sku} is archived. Restore it first.`);
      const input = { ...old };
      for (const k of ['sku', 'name', 'brand', 'category', 'fits', 'supplier', 'barcode', 'unit', 'cost', 'price', 'min', 'target']) if (get(k)) input[k] = get(k);
      if (!old && get('sku') && !get('name')) throw new Error(`${get('sku')} is a new part, so it needs a name.`);
      let site = get('site'), code = get('code');
      // Shelf A, row 01 is saved as A-01.
      if (code && get('row')) code += '-' + get('row');
      const qty = get('qty');
      if (qty !== '' && !code && old) {
        // No shelf in the file: use the one the part is on, so its stock is not counted twice.
        const at = [...(before.get(old.id)?.keys() || [])].map((id) => next.locations.find((l) => l.id === id)).filter((l) => !site || same(l.site, site));
        if (at.length > 1) throw new Error(`${old.sku} is on more than one shelf. Add a "Shelf" column to say which one was counted.`);
        const l = at[0] || next.locations.find((x) => x.id === old.home && !x.archived && (!site || same(x.site, site)));
        if (l) { site = l.site; code = l.code; }
      }
      let place;
      if (code || qty !== '') {
        site ||= 'Main warehouse'; code ||= 'Unassigned';
        const find = () => next.locations.find((l) => same(l.site, site) && same(l.code, code));
        if (find()?.archived) throw new Error(`${site} ${code} is archived. Restore it first.`);
        if (!find()) next = saveLocation(next, { site, code });
        place = find();
        input.home ||= place.id;
      }
      if (site) input.site ||= site;
      next = savePart(next, input);
      const part = next.parts.find((p) => same(p.sku, input.sku));
      if (!old) { added++; fresh.add(part.id); } else if (!fresh.has(part.id)) updated.add(part.id);
      if (qty !== '') {
        const key = part.id + '|' + place.id;
        if (seen.has(key)) throw new Error(`${part.sku} is listed twice for ${site} ${code}.`);
        seen.add(key);
        lines.push({ part: part.id, loc: place.id, qty: amount(qty, 'Quantity') });
      }
    } catch (e) { throw new Error(`Row ${top + i + 2}: ${e.message}`); }
  });
  if (!added && !updated.size) throw new Error('The file has no parts in it.');
  const counted = lines.filter((l) => l.qty !== (before.get(l.part)?.get(l.loc) || 0));
  if (counted.length) next = record(next, { type: 'count', lines: counted, note: 'Imported from file', by, ts });
  return { state: next, added, updated: updated.size, counted: counted.length };
}

export const exportParts = (state, parts) => toCsv(partRows(state, parts));

/** Headings, then one row per part per shelf. The same headings work for importing. */
export function partRows(state, parts) {
  const stock = stockOf(state);
  const rows = [[...Object.values(COLUMNS).map((n) => n[0]), 'Total on hand', 'Suggested order']];
  for (const p of parts) {
    const q = total(stock, p.id), places = [...(stock.get(p.id) || [])];
    const base = [p.sku, p.name, p.brand, p.category, p.fits, p.supplier, p.barcode, p.unit, p.cost, p.price, p.min, p.target];
    const home = !places.length && state.locations.find((l) => l.id === p.home);
    if (!places.length) rows.push([...base, home?.site || p.site || '', home?.code || '', home ? 0 : '', q, orderQty(p, q)]);
    places.forEach(([id, n], i) => {
      const l = state.locations.find((x) => x.id === id);
      // Totals only on a part's first row, so a column sum in a spreadsheet is right.
      rows.push([...base, l.site, l.code, n, i ? '' : q, i ? '' : orderQty(p, q)]);
    });
  }
  return rows;
}

/** Check a backup fully before it is allowed to replace anything. */
export function readBackup(src) {
  const bad = () => new Error('This is not a complete GBS PartShelf backup.');
  let d; try { d = JSON.parse(src); } catch { throw bad(); }
  if (d?.v !== 1 || ![d.parts, d.locations, d.txns].every(Array.isArray)) throw bad();
  let s = emptyState();
  try {
    for (const p of d.parts) { if (!text(p.id)) throw bad(); s = savePart(s, p); }
    for (const l of d.locations) { if (!text(l.id)) throw bad(); s = saveLocation(s, l); }
    const parts = new Set(s.parts.map((p) => p.id)), locs = new Set(s.locations.map((l) => l.id));
    if (parts.size !== d.parts.length || locs.size !== d.locations.length) throw bad();
    for (const t of d.txns) {
      if (!t.id || !TYPES[t.type] || !Number.isFinite(t.ts) || !Array.isArray(t.lines)) throw bad();
      for (const l of t.lines) if (!parts.has(l.part) || !(l.from || l.to) || (l.from && !locs.has(l.from)) || (l.to && !locs.has(l.to)) || !(Number.isFinite(l.qty) && l.qty > 0)) throw bad();
    }
  } catch { throw bad(); }
  s = { ...s, sample: !!d.sample, txns: d.txns };
  for (const m of stockOf(s).values()) for (const q of m.values()) if (q < 0) throw bad();
  return s;
}
