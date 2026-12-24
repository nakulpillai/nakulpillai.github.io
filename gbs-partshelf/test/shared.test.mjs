import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.mjs';
import { sampleState } from '../sample.mjs';
import { createShared, diff, merge } from '../shared.mjs';
import { fakeGoogle } from './fake-google.mjs';

function device(g, email) {
  const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const auth = { stale: false, asked: 0 };
  const getToken = async ({ ask, not }) => {
    if (auth.stale || not) { if (!ask) throw Object.assign(new Error('run out'), { kind: 'expired' }); auth.stale = false; auth.asked++; }
    return `${email}|spreadsheets drive.metadata.readonly`;
  };
  return Object.assign(createShared({ getToken, storage, fetch: g.fetch }), { auth, again: () => createShared({ getToken, storage, fetch: g.fetch }) });
}
const FILE = 'sheet-1', LOG = 'PartShelf log';
const setup = async () => {
  const g = fakeGoogle(), a = device(g, 'ana@x.test'), b = device(g, 'ben@x.test');
  g.add(FILE, 'Our parts', 'ana@x.test'); g.files.get(FILE).editors.add('ben@x.test');
  await a.connect(FILE);
  await a.change((s) => c.saveLocation(c.savePart(s, { id: 'p', sku: 'P', name: 'P' }), { id: 'l', site: 'M', code: '1' }));
  await a.change((s) => c.record(s, { type: 'receive', lines: [{ part: 'p', loc: 'l', qty: 3 }] }));
  await b.connect(FILE);
  return { g, a, b, rows: (t) => g.tab(FILE, t).rows };
};
const sell = (n) => (s) => c.record(s, { type: 'sale', lines: [{ part: 'p', loc: 'l', qty: n }] });
const left = (x) => c.total(c.stockOf(x.state), 'p');

test('a change made on old stock is checked again on the newest stock', async () => {
  const { a, b } = await setup();
  assert.equal(left(b), 3);
  await a.change(sell(2));
  await assert.rejects(b.change(sell(2)), /Not enough P on M 1: 1 there/);
  await b.change(sell(1)); await a.pull();
  assert.deepEqual([left(a), left(b)], [0, 0]); assert.deepEqual(a.state, b.state);
  assert.equal(b.state.txns.at(-1).by, 'ben');
});
test('many saves at the same moment: every device ends up the same, and nothing is oversold', async () => {
  const { g, a, b } = await setup(), all = [a, b, device(g, 'ana@x.test'), device(g, 'ana@x.test'), device(g, 'ana@x.test')];
  for (const d of all.slice(2)) await d.connect(FILE);
  const done = await Promise.allSettled(all.map((d) => d.change(sell(1))));
  assert.equal(done.filter((r) => r.status === 'fulfilled').length, 3);
  for (const d of all) { await d.pull(); assert.equal(left(d), 0); assert.deepEqual(d.state, a.state); }
});
test('a lost answer is not saved twice, and a lost request is reported', async () => {
  const { g, a } = await setup();
  g.drop = 'answer'; await a.change(sell(1)); assert.equal(left(a), 2);
  g.drop = 'request'; await assert.rejects(a.change(sell(1)), /Not saved/); assert.equal(left(a), 2);
  g.drop = 'all'; await assert.rejects(a.change(sell(1)), /check the part/); assert.equal(a.online, false);
  g.drop = null; await a.pull(); assert.equal(left(a), 2); assert.equal(a.online, true);
});
test('no file is ever made: one chosen sheet is used, and its other tabs are left alone', async () => {
  const { g, a, rows } = await setup(), d = device(g, 'ana@x.test');
  await d.connect(FILE); await d.connect(FILE);
  assert.equal(g.made, 0); assert.equal(g.files.size, 1); assert.deepEqual(d.state, a.state);
  assert.deepEqual(g.files.get(FILE).tabs.map((t) => [t.title, !!t.hidden]), [['Sheet1', false], ['PartShelf', false], [LOG, true]]);
  assert.deepEqual(rows('Sheet1'), [['my notes']]);
  const r = d.again(); assert.equal(r.connected(), true); assert.equal(r.name, 'Our parts'); assert.equal(left(r), 3);
  await a.change(sell(1)); assert.equal(await r.pull(), true); assert.equal(left(r), 2); assert.equal(await r.pull(), false);
});
test('two people connecting the same new sheet at once share one set of tabs', async () => {
  const g = fakeGoogle(), all = [device(g, 'ana@x.test'), device(g, 'ana@x.test')]; g.add(FILE, 'New', 'ana@x.test');
  await Promise.all(all.map((d) => d.connect(FILE))); assert.equal(g.files.get(FILE).tabs.length, 3); assert.equal(all[0].log.id, all[1].log.id);
});
test('the list shows only sheets this account can change, and can be searched', async () => {
  const { g, a, b } = await setup(); g.add('sheet-2', "Ana's budget", 'ana@x.test'); g.files.get('sheet-2').viewers.add('ben@x.test');
  assert.deepEqual((await a.sheets()).map((f) => f.name), ['Our parts', "Ana's budget"]); assert.deepEqual((await b.sheets()).map((f) => f.name), ['Our parts']);
  assert.deepEqual((await a.sheets("ana's")).map((f) => f.id), ['sheet-2']);
});
test("a person's own tab called PartShelf is never written over", async () => {
  const g = fakeGoogle(), a = device(g, 'ana@x.test'); g.add(FILE, 'X', 'ana@x.test', [{ sheetId: 0, title: 'partshelf', rows: [['mine']] }]);
  await assert.rejects(a.connect(FILE), /already has its own tab/); assert.deepEqual(g.files.get(FILE).tabs, [{ sheetId: 0, title: 'partshelf', rows: [['mine']] }]); assert.equal(a.connected(), false);
});
test('the file made by the first Google Drive version can be chosen, with its stock', async () => {
  const { g, a, rows } = await setup(), d = device(g, 'ana@x.test');
  g.add('old', 'PartShelf stock (do not edit)', 'ana@x.test', [{ sheetId: 1, title: 'log', rows: structuredClone(rows(LOG)) }]);
  await d.connect('old'); assert.deepEqual(d.state, a.state); assert.deepEqual(g.files.get('old').tabs.map((t) => t.title), ['log', 'PartShelf']); await d.change(sell(1)); assert.equal(left(d), 2);
});
test('the parts list follows every change, returns if deleted, and catches up after a failure', async () => {
  const { g, a, rows } = await setup(), qty = () => rows('PartShelf')[1][14];
  assert.deepEqual(rows('PartShelf')[0].slice(0, 2), ['Part number', 'Name']); assert.equal(qty(), 3);
  await a.change(sell(1)); assert.equal(qty(), 2);
  g.files.get(FILE).tabs = g.files.get(FILE).tabs.filter((t) => t.title !== 'PartShelf'); await a.change(sell(1)); assert.equal(qty(), 1);
  g.failTable = true; await a.change(sell(1)); assert.equal(left(a), 0); assert.equal(a.behind, true); assert.equal(qty(), 1);
  g.failTable = false; await a.pull(true); assert.equal(a.behind, false); assert.equal(rows('PartShelf')[1].at(-2), 0);
});
test('an import updates the same sheet, and importing that list again changes nothing', async () => {
  const { g, a, b, rows } = await setup();
  await a.change((s) => c.importRows(s, [['Part number', 'Name', 'Warehouse', 'Shelf', 'Quantity'], ['P', '', 'M', '1', '8'], ['Q', 'New one', 'M', '2', '4']]).state);
  await b.pull(); assert.equal(left(b), 8); assert.deepEqual(rows('PartShelf').slice(1).map((r) => [r[0], r[13], r[14]]), [['P', '1', 8], ['Q', '2', 4]]);
  const n = rows(LOG).length; await a.change((s) => c.importRows(s, rows('PartShelf').map((r) => r.map(String))).state); assert.equal(rows(LOG).length, n); assert.equal(g.made, 0);
});
test('people who lose access to the sheet lose the copy too', async () => {
  const { g, b } = await setup(), x = device(g, 'eve@x.test');
  await assert.rejects(x.connect(FILE), /cannot change/); assert.equal(x.connected(), false);
  g.files.get(FILE).editors.delete('ben@x.test'); await assert.rejects(b.pull(), /cannot change/); assert.equal(b.connected(), false); assert.equal(b.state.parts.length, 0);
});
test('a sign-in that ran out never opens a window by itself', async () => {
  const { a } = await setup();
  a.auth.stale = true; await assert.rejects(a.pull(), { kind: 'expired' }); assert.equal(a.expired, true); assert.equal(a.auth.asked, 0); assert.equal(left(a), 3);
  await a.change(sell(1)); assert.equal(a.auth.asked, 1); assert.equal(a.expired, false); assert.equal(left(a), 2);
});
test('rows that do not follow are skipped, and a missing record is noticed', async () => {
  const { g, a, b, rows } = await setup();
  rows(LOG).push(['junk', 2, '{broken'], ['late', 0, JSON.stringify({ parts: [{ id: 'ghost' }] })]);
  await a.change(sell(1)); await b.pull(); assert.equal(left(b), 2); assert.equal(b.state.parts.length, 1);
  rows(LOG).length = 0; await assert.rejects(b.pull(), /Version history/);
  g.files.get(FILE).tabs.pop(); await assert.rejects(a.pull(), /Version history/);
});
test('an existing stock moves over with its history, and large imports fit', async () => {
  const g = fakeGoogle(), a = device(g, 'ana@x.test'), from = { ...sampleState(), sample: false }; g.add(FILE, 'S', 'ana@x.test');
  await a.connect(FILE); await a.change(() => from); assert.deepEqual(a.state, from);
  await a.change((s) => c.importCsv(s, 'sku,name,qty\n' + Array.from({ length: 1500 }, (_, i) => `S${i},Part ${i},2`).join('\n')).state);
  const d = device(g, 'ana@x.test'); await d.connect(FILE); assert.deepEqual(d.state, a.state); assert.equal(d.state.parts.length, from.parts.length + 1500);
});
test('only real differences are sent', () => {
  const s = c.savePart(c.emptyState(), { id: 'p', sku: 'P', name: 'P' });
  assert.deepEqual(diff({ ...s, parts: [Object.fromEntries(Object.entries(s.parts[0]).reverse())] }, s), { parts: [], locations: [], txns: [] });
  assert.deepEqual(merge(c.emptyState(), diff(c.emptyState(), s)), s);
});
