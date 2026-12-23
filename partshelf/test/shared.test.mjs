import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.mjs';
import { sampleState } from '../sample.mjs';
import { createShared, diff, merge } from '../shared.mjs';
import { fakeGoogle } from './fake-google.mjs';

function device(g, email) {
  const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const auth = { stale: false, asked: 0 };
  const getToken = async ({ ask, join, not }) => {
    if (auth.stale || not) { if (!ask) throw Object.assign(new Error('run out'), { kind: 'expired' }); auth.stale = false; auth.asked++; }
    return `${email}|drive.file${join ? ' spreadsheets' : ''}`;
  };
  return Object.assign(createShared({ getToken, storage, fetch: g.fetch }), { auth, again: () => createShared({ getToken, storage, fetch: g.fetch }) });
}
const setup = async () => {
  const g = fakeGoogle(), a = device(g, 'ana@x.test'), b = device(g, 'ben@x.test');
  await a.connect();
  await a.change((s) => c.saveLocation(c.savePart(s, { id: 'p', sku: 'P', name: 'P' }), { id: 'l', site: 'M', code: '1' }));
  await a.change((s) => c.record(s, { type: 'receive', lines: [{ part: 'p', loc: 'l', qty: 3 }] }));
  await a.invite('ben@x.test', 'https://app/#join-' + a.file); await b.connect(a.file);
  return { g, a, b, log: g.files.get(a.file).log };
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
  for (const d of all.slice(2)) await d.connect();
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
test('a second device of the owner finds the same file, and reopening uses the saved copy', async () => {
  const { g, a } = await setup(), d = device(g, 'ana@x.test');
  await d.connect(); assert.equal(d.file, a.file); assert.equal(g.files.size, 1); assert.deepEqual(d.state, a.state);
  const r = d.again(); assert.equal(r.connected(), true); assert.equal(left(r), 3); await a.change(sell(1)); assert.equal(await r.pull(), true); assert.equal(left(r), 2); assert.equal(await r.pull(), false);
});
test('strangers cannot join, and removed people lose the copy too', async () => {
  const { g, a, b } = await setup(), x = device(g, 'eve@x.test');
  await assert.rejects(x.connect(a.file), /cannot open/); assert.equal(x.connected(), false);
  await a.uninvite((await a.people()).find((p) => p.role === 'writer').id);
  await assert.rejects(b.pull(), /cannot open/); assert.equal(b.connected(), false); assert.equal(b.state.parts.length, 0);
});
test('a sign-in that ran out never opens a window by itself', async () => {
  const { a } = await setup();
  a.auth.stale = true; await assert.rejects(a.pull(), { kind: 'expired' }); assert.equal(a.expired, true); assert.equal(a.auth.asked, 0); assert.equal(left(a), 3);
  await a.change(sell(1)); assert.equal(a.auth.asked, 1); assert.equal(a.expired, false); assert.equal(left(a), 2);
});
test('rows that do not follow are skipped, and an emptied file is noticed', async () => {
  const { a, b, log } = await setup();
  log.push(['junk', 2, '{broken'], ['late', 0, JSON.stringify({ parts: [{ id: 'ghost' }] })]);
  await a.change(sell(1)); await b.pull(); assert.equal(left(b), 2); assert.equal(b.state.parts.length, 1);
  log.length = 0; await assert.rejects(b.pull());
});
test('an existing stock moves over with its history, and large imports fit', async () => {
  const g = fakeGoogle(), a = device(g, 'ana@x.test'), from = { ...sampleState(), sample: false };
  await a.connect(); await a.change(() => from); assert.deepEqual(a.state, from);
  await a.change((s) => c.importCsv(s, 'sku,name,qty\n' + Array.from({ length: 1500 }, (_, i) => `S${i},Part ${i},2`).join('\n')).state);
  const d = device(g, 'ana@x.test'); await d.connect(); assert.deepEqual(d.state, a.state); assert.equal(d.state.parts.length, from.parts.length + 1500);
});
test('only real differences are sent', () => {
  const s = c.savePart(c.emptyState(), { id: 'p', sku: 'P', name: 'P' });
  assert.deepEqual(diff({ ...s, parts: [Object.fromEntries(Object.entries(s.parts[0]).reverse())] }, s), { parts: [], locations: [], txns: [] });
  assert.deepEqual(merge(c.emptyState(), diff(c.emptyState(), s)), s);
});
