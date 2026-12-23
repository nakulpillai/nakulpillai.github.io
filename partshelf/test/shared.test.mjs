import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as c from '../core.mjs';
import { sampleState } from '../sample.mjs';
import { createShared, diff, merge } from '../shared.mjs';

// Runs the real sheet/Code.gs against a small imitation of Google Sheets.
function google() {
  class Sheet {
    constructor(name) { this.name = name; this.d = []; this.rows = 5; this.cols = 5; }
    getLastRow() { for (let i = this.d.length; i; i--) if (this.d[i - 1]?.some((c) => c !== '' && c !== undefined)) return i; return 0; }
    getLastColumn() { return Math.max(0, ...this.d.map((r) => (r || []).findLastIndex((c) => c !== '' && c !== undefined) + 1)); }
    getMaxRows() { return this.rows; } getMaxColumns() { return this.cols; }
    insertRowsAfter(_, n) { this.rows += n; } insertColumnsAfter(_, n) { this.cols += n; }
    setFrozenRows() {} hideSheet() {} protect() { return { setDescription: () => ({ setWarningOnly() {} }) }; }
    appendRow(r) { this.getRange(this.getLastRow() + 1, 1, 1, r.length).setValues([r]); }
    getRange(r, c, h, w) {
      if (!(h > 0 && w > 0) || (this.name === '_data' && (r + h - 1 > this.rows || c + w - 1 > this.cols))) throw new Error('Range is outside the sheet');
      const each = (f) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(r - 1 + y, c - 1 + x, y, x)));
      const range = {
        getValues: () => each((y, x) => this.d[y]?.[x] ?? ''), clearContent: () => each((y, x) => { if (this.d[y]) this.d[y][x] = ''; }),
        setValues: (v) => { if (v.length !== h || v.some((q) => q.length !== w)) throw new Error('Wrong size'); each((y, x, i, j) => { const n = v[i][j]; if (String(n).length > 50000) throw new Error('Cell too long'); if (typeof n === 'string' && n[0] === '=') throw new Error('Formula'); (this.d[y] ??= [])[x] = typeof n === 'string' && n[0] === "'" ? n.slice(1) : n; }); return range; },
        setFontWeight: () => range, setBackground: () => range,
      };
      return range;
    }
  }
  const tabs = {}, props = {}, book = { getId: () => 'b', getSheetByName: (n) => tabs[n] || null, insertSheet: (n) => (tabs[n] = new Sheet(n)) };
  const ctx = vm.createContext({
    console, SpreadsheetApp: { getActiveSpreadsheet: () => book, openById: () => book, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ContentService: { MimeType: {}, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) },
  });
  vm.runInContext(readFileSync(new URL('../sheet/Code.gs', import.meta.url), 'utf8'), ctx);
  ctx.setup(); ctx.setup();
  tabs.People.appendRow(['Ana', 'ana-code-1']); tabs.People.appendRow(['Ben', 'ben-code-1']);
  return { tabs, props, ctx, post: (body) => ctx.doPost({ postData: { contents: body } }).t };
}
function fake() {
  const db = { ...google(), drop: null };
  db.fetch = async (url, { body }) => {
    const apply = JSON.parse(body).fn === 'apply';
    if (db.drop === 'all' || (apply && db.drop === 'request')) { if (db.drop !== 'all') db.drop = null; throw new Error('net'); }
    const t = db.post(body);
    if (apply && db.drop === 'answer') { db.drop = null; throw new Error('net'); }
    return { json: async () => JSON.parse(t) };
  };
  db.device = async (code = 'ana-code-1') => {
    const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
    const s = createShared({ url: 'https://x', storage, fetch: db.fetch }); await s.signIn(code); return s;
  };
  return db;
}
const setup = async () => {
  const db = fake(), a = await db.device();
  await a.change((s) => c.saveLocation(c.savePart(s, { id: 'p', sku: 'P', name: 'P' }), { id: 'l', site: 'M', code: '1' }));
  await a.change((s) => c.record(s, { type: 'receive', lines: [{ part: 'p', loc: 'l', qty: 3 }] }));
  return { db, a, b: await db.device('ben-code-1') };
};
const sell = (n) => (s) => c.record(s, { type: 'sale', lines: [{ part: 'p', loc: 'l', qty: n }] });
const left = (x) => c.total(c.stockOf(x.state), 'p');

test('a change made on old stock is checked again on the newest stock', async () => {
  const { a, b } = await setup();
  await a.change(sell(2));
  assert.equal(left(b), 3);
  await assert.rejects(b.change(sell(2)), /Not enough P on M 1: 1 there/);
  await b.change(sell(1)); await a.pull();
  assert.deepEqual([left(a), left(b)], [0, 0]);
});
test('a lost answer is not saved twice, and a lost request is reported', async () => {
  const { db, a } = await setup();
  db.drop = 'answer'; await a.change(sell(1)); assert.equal(left(a), 2); assert.equal(a.state.txns.length, 2);
  db.drop = 'request'; await assert.rejects(a.change(sell(1)), /Not saved/); assert.equal(left(a), 2);
  db.drop = 'all'; await assert.rejects(a.change(sell(1)), /check History/); assert.equal(a.online, false);
  db.drop = null; await a.pull(); assert.equal(left(a), 2); assert.equal(a.online, true);
});
test('only real differences are sent', () => {
  const s = c.savePart(c.emptyState(), { id: 'p', sku: 'P', name: 'P' });
  const mixed = { ...s, parts: [Object.fromEntries(Object.entries(s.parts[0]).reverse())] };
  assert.deepEqual(diff(mixed, s), { parts: [], locations: [], txns: [] });
  assert.deepEqual(merge(c.emptyState(), diff(c.emptyState(), s)), s);
});
test('a reset sheet replaces the old copy', async () => {
  const { db, a } = await setup();
  db.props.rev = '0'; db.tabs._data.d = []; await a.pull(); assert.equal(a.state.parts.length, 0);
});

const send = (db, changes, base = Number(db.props.rev), code = 'ben-code-1') => JSON.parse(db.post(JSON.stringify({ fn: 'apply', code, base, changes })));
const txn = (line, more) => ({ txns: [{ id: 'z' + Math.random(), type: 'sale', lines: [{ part: 'p', from: 'l', qty: 1, ...line }], ...more }] });
test('the sheet refuses bad codes and bad changes, and nothing is written', async () => {
  const { db } = await setup(), rows = db.tabs._data.getLastRow();
  for (const code of ['', 'x', 'wrong-code', 'Access code', undefined]) assert.equal(JSON.parse(db.post(JSON.stringify({ fn: 'pull', code, since: 0 }))).kind, 'access');
  assert.match(send(db, txn({ qty: 4 })).error, /not enough/);
  for (const bad of [{ qty: -1 }, { qty: '1' }, { part: 'no' }, { from: 'no' }]) assert.match(send(db, txn(bad)).error, /not valid/);
  assert.match(send(db, { parts: [{ id: 'q', sku: 'p' }] }).error, /already exists/);
  assert.match(send(db, { parts: [{ id: 'p', sku: 'P', archived: true }] }).error, /archived/);
  assert.equal(send(db, txn({}), 1).conflict, true);
  assert.equal(db.tabs._data.getLastRow(), rows); assert.equal(db.props.rev, '2');
});
test('names come from the sheet, and removing a row ends access', async () => {
  const { db, a, b } = await setup();
  send(db, txn({}, { by: 'Forged', ts: 1 })); await a.pull();
  assert.equal(a.state.txns.at(-1).by, 'Ben'); assert.ok(a.state.txns.at(-1).ts > 1e12);
  db.tabs.People.d.splice(2, 1);
  await assert.rejects(b.pull(), /does not work/); assert.equal(b.signedIn(), false); assert.equal(b.state.parts.length, 0);
});
test('the readable tabs match the app', async () => {
  const db = fake(), a = await db.device(), from = sampleState();
  await a.change(() => ({ ...from, sample: false }));
  assert.deepEqual(a.state.txns, from.txns);
  await a.change((s) => c.savePart(s, { sku: '=1+1', name: '00123' }));
  await a.change((s) => c.record(s, { type: 'sale', lines: [{ part: 'p1', loc: 'l0', qty: 3 }] }));
  const live = (n) => db.tabs[n].d.slice(1).filter((r) => r.some((x) => x !== ''));
  const stock = c.stockOf(a.state);
  assert.equal(live('Stock').length, [...stock.values()].reduce((n, m) => n + m.size, 0));
  for (const p of a.state.parts) { const r = live('Parts').find((x) => x[0] === p.sku), q = c.total(stock, p.id); assert.equal(r[12], q); assert.equal(r[13] || 0, c.orderQty(p, q)); }
  assert.equal(live('History').length, a.state.txns.reduce((n, t) => n + t.lines.length, 0));
});
test('large imports fit in cells, and an unfinished save is ignored', async () => {
  const db = fake(), a = await db.device();
  await a.change((s) => c.importCsv(s, 'sku,name,qty\n' + Array.from({ length: 1500 }, (_, i) => `S${i},Part ${i},2`).join('\n')).state);
  const b = await db.device('ben-code-1'); assert.deepEqual(b.state, a.state); assert.equal(b.state.parts.length, 1500);
  const d = db.tabs._data; d.appendRow([2, 'parts', '|{"id":"ghost"}']); d.appendRow([2, 'parts', '|{broken']);
  await b.change((s) => c.savePart(s, { sku: 'NEW', name: 'New' })); await a.pull();
  assert.deepEqual(a.state, b.state); assert.equal(a.state.parts.length, 1501);
});
