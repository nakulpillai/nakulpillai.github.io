import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.mjs';
import { sampleState } from '../sample.mjs';

function base() {
  let s = c.emptyState();
  s = c.savePart(s, { id: 'p', sku: 'G-1', name: 'Gasket', cost: 5, price: 9, min: 3, target: 10 });
  s = c.saveLocation(s, { id: 'a', site: 'Main', code: 'A-1' });
  return c.saveLocation(s, { id: 'b', site: 'Main', code: 'B-1' });
}
const go = (s, type, qty, more = {}) => c.record(s, { type, lines: [{ part: 'p', loc: 'a', qty, ...more }] });
const at = (s, l) => c.stockOf(s).get('p')?.get(l) || 0;

test('receive, sell, use and move change the right shelf', () => {
  let s = go(base(), 'receive', 10);
  s = go(s, 'sale', 2); s = go(s, 'job', 1); s = go(s, 'move', 3, { to: 'b' });
  assert.equal(at(s, 'a'), 4); assert.equal(at(s, 'b'), 3);
  assert.equal(c.total(c.stockOf(s), 'p'), 7);
  assert.equal(s.txns[1].lines[0].price, 9);
});
test('a shelf can never go below zero, even across lines', () => {
  const s = go(base(), 'receive', 3);
  assert.throws(() => go(s, 'sale', 4), /Not enough G-1 on Main A-1: 3 there/);
  assert.throws(() => c.record(s, { type: 'sale', lines: [{ part: 'p', loc: 'a', qty: 2 }, { part: 'p', loc: 'a', qty: 2 }] }), /Not enough/);
  assert.equal(at(s, 'a'), 3);
});
test('bad quantities are refused', () => {
  for (const q of ['', 0, -1, 'x', Infinity]) assert.throws(() => go(base(), 'receive', q));
});
test('decimals do not drift', () => {
  let s = go(base(), 'receive', 0.3); s = go(s, 'sale', 0.1); s = go(s, 'sale', 0.2);
  assert.equal(at(s, 'a'), 0);
});
test('count sets the shelf quantity, including zero', () => {
  let s = go(go(base(), 'receive', 5), 'count', 8); assert.equal(at(s, 'a'), 8);
  assert.throws(() => go(s, 'count', 8), /matches/);
  assert.throws(() => go(s, 'count', ''), /counted/);
  s = go(s, 'count', 0); assert.equal(at(s, 'a'), 0);
});
test('undo restores stock once and keeps history', () => {
  let s = go(base(), 'receive', 5); s = go(s, 'sale', 2);
  assert.throws(() => c.undo(s, s.txns[0].id), /Not enough/);
  s = c.undo(s, s.txns[1].id);
  assert.equal(at(s, 'a'), 5); assert.equal(s.txns.length, 3);
  assert.throws(() => c.undo(s, s.txns[1].id), /already/);
});
test('duplicates and archiving stock are refused', () => {
  const s = go(base(), 'receive', 1);
  assert.throws(() => c.savePart(s, { sku: 'g-1', name: 'x' }), /already exists/);
  assert.throws(() => c.saveLocation(s, { site: 'main', code: 'a-1' }), /already exists/);
  assert.throws(() => c.archivePart(s, 'p'), /still has stock/);
  assert.throws(() => c.archiveLocation(s, 'a'), /still holds/);
});
test('reorder levels', () => {
  const p = base().parts[0];
  assert.deepEqual([0, 3, 4].map((q) => c.level(p, q)), ['out', 'low', 'ok']);
  assert.equal(c.orderQty(p, 3), 7); assert.equal(c.orderQty(p, 4), 0);
  assert.equal(c.orderQty({ ...p, target: 0 }, 1), 5);
});
test('CSV import adds, updates, is safe to repeat, and is all or nothing', () => {
  const csv = 'SKU,Description,Location,Qty,Cost\nG-1,"Gasket, 24""",A-1,4,"$1,200"\nN-2,New,,2,\n';
  const r = c.importCsv(base(), csv);
  assert.deepEqual([r.added, r.updated], [1, 1]);
  const g = r.state.parts[0]; assert.equal(g.name, 'Gasket, 24"'); assert.equal(g.cost, 1200); assert.equal(g.min, 3);
  assert.equal(c.importCsv(r.state, csv).state.txns.length, r.state.txns.length);
  assert.throws(() => c.importCsv(base(), 'sku,name,qty\nA,a,1\nB,b,oops'), /Row 3/);
  assert.throws(() => c.importCsv(base(), 'foo\n1'), /Part number/);
});
test('export can be imported again with the same stock, and formulas are neutralised', () => {
  let s = c.savePart(sampleState(), { sku: '=1+1', name: '-x' });
  const csv = c.exportParts(s, s.parts); assert.match(csv, /'=1\+1/);
  const r = c.importCsv(c.emptyState(), csv).state;
  const sums = (x) => Object.fromEntries(x.parts.map((p) => [p.sku, c.total(c.stockOf(x), p.id)]));
  assert.deepEqual(sums(r), sums(s));
});
test('backup round trip, and damaged backups are refused', () => {
  const s = sampleState();
  assert.deepEqual(c.readBackup(JSON.stringify(s)), s);
  for (const bad of ['', '{}', JSON.stringify({ ...s, parts: s.parts.slice(1) }), JSON.stringify({ ...s, txns: s.txns.slice(1) })]) assert.throws(() => c.readBackup(bad), /backup/);
});
test('scanning a part number or barcode finds the part', () => {
  const s = c.savePart(base(), { sku: 'Z', name: 'z', barcode: '0123' });
  assert.equal(c.findPart(s, ' g-1 ').id, 'p'); assert.equal(c.findPart(s, '0123').sku, 'Z'); assert.equal(c.findPart(s, ''), undefined);
});

test('import finds the headings under a title, and joins a shelf and row', () => {
  const r = c.importRows(c.emptyState(), [['Stock list 2026'], [], ['Item #', 'Description', 'Bin', 'Row', 'Qty on hand:'], ['A1', 'Knob', 'B', '02', '5']]);
  assert.equal(r.added, 1); assert.equal(r.counted, 1); assert.equal(r.state.locations[0].code, 'B-02'); assert.equal(c.total(c.stockOf(r.state), r.state.parts[0].id), 5);
  assert.throws(() => c.importRows(c.emptyState(), [['Title'], ['sku', 'name', 'qty'], ['A', 'a', 'x']]), /Row 3/);
});
test('a file without shelves updates the shelf a part is on, and never counts it twice', () => {
  const one = c.importCsv(c.emptyState(), 'sku,name,site,shelf,qty\nA,a,M,1,5\nB,b,M,1,1\nB,b,M,2,1').state;
  const r = c.importCsv(one, 'sku,qty\nA,9'); assert.equal(c.total(c.stockOf(r.state), r.state.parts[0].id), 9); assert.equal(r.state.locations.length, 2);
  assert.throws(() => c.importCsv(one, 'sku,qty\nB,9'), /more than one shelf/);
  assert.throws(() => c.importCsv(one, 'sku,qty\nC,9'), /needs a name/);
});
