import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.mjs';
import { createShared, diff, merge } from '../shared.mjs';

// A small stand-in for the database: revisions and conflicts, but none of its own stock rules.
function fake() {
  const db = { rev: 0, rows: [], drop: null, calls: 0 };
  const since = (r) => { const o = { rev: db.rev, me: { email: 'a@b.c', name: 'Ana', role: 'admin' }, parts: [], locations: [], txns: [] }; for (const x of db.rows) if (x.rev > r) o[x.kind].push(x.data); return structuredClone(o); };
  db.fetch = async (url, { body }) => {
    const b = JSON.parse(body), ok = (d, status = 200) => ({ ok: status < 300, status, json: async () => d });
    if (url.includes('/auth/')) return ok({ access_token: 't', refresh_token: 'r', expires_in: 3600 });
    if (db.drop === 'all') throw new Error('net');
    if (url.endsWith('ps_pull')) return ok(since(b.since));
    db.calls++;
    if (b.base !== db.rev) return ok({ ...since(b.base), conflict: true });
    if (db.drop === 'request') { db.drop = null; throw new Error('net'); }
    db.rev++;
    for (const kind of ['parts', 'locations', 'txns']) for (const data of b.changes[kind]) { db.rows = db.rows.filter((x) => x.data.id !== data.id); db.rows.push({ kind, data, rev: db.rev }); }
    if (db.drop === 'answer') { db.drop = null; throw new Error('net'); }
    return ok(since(b.base));
  };
  db.device = async () => {
    const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
    const s = createShared({ url: 'https://x', key: 'k', storage, fetch: db.fetch }); await s.signIn('a@b.c', 'pw'); return s;
  };
  return db;
}
const setup = async () => {
  const db = fake(), a = await db.device();
  await a.change((s) => c.saveLocation(c.savePart(s, { id: 'p', sku: 'P', name: 'P' }), { id: 'l', site: 'M', code: '1' }));
  await a.change((s) => c.record(s, { type: 'receive', lines: [{ part: 'p', loc: 'l', qty: 3 }] }));
  return { db, a, b: await db.device() };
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
test('a reset database replaces the old copy', async () => {
  const { db, a } = await setup();
  db.rev = 0; db.rows = []; await a.pull(); assert.equal(a.state.parts.length, 0);
});
