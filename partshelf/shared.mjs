// Shared stock: sign-in, and keeping this device in step with the Google Sheet (sheet/Code.gs).
import { emptyState } from './core.mjs';

const SESSION = 'partshelf:session', CACHE = 'partshelf:shared';
class Problem extends Error { constructor(message, kind) { super(message); this.kind = kind; } }

// Compare without caring about the order of fields.
const sorted = (o) => JSON.stringify(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const equal = (a, b) => sorted(a) === sorted(b);

/** What changed between two states, in the form the sheet's script takes. */
export function diff(old, next) {
  const changed = (a, b) => { const was = new Map(a.map((x) => [x.id, x])); return b.filter((x) => was.get(x.id) !== x && !equal(was.get(x.id), x)); };
  const known = new Set(old.txns.map((t) => t.id));
  return { parts: changed(old.parts, next.parts), locations: changed(old.locations, next.locations), txns: next.txns.filter((t) => !known.has(t.id)) };
}
export function merge(state, got) {
  const put = (list, more) => { const m = new Map(list.map((x) => [x.id, x])); for (const x of more) m.set(x.id, x); return [...m.values()]; };
  return { ...state, parts: put(state.parts, got.parts), locations: put(state.locations, got.locations), txns: put(state.txns, got.txns) };
}

export function createShared({ url, storage = localStorage, fetch: send = (...a) => fetch(...a) }) {
  const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } };
  const me = { state: emptyState(), rev: 0, person: null, synced: 0, online: true };
  const cached = read(SESSION) && read(CACHE);
  if (cached) Object.assign(me, cached);

  const cache = () => {
    // Only a copy, to open quickly and to read without a signal. If it does not fit, carry on.
    try { storage.setItem(CACHE, JSON.stringify({ state: me.state, rev: me.rev, person: me.person, synced: me.synced })); } catch { storage.removeItem(CACHE); }
  };
  const forget = () => { storage.removeItem(SESSION); storage.removeItem(CACHE); Object.assign(me, { state: emptyState(), rev: 0, person: null, synced: 0 }); };

  async function call(fn, args, code = read(SESSION)?.code) {
    if (!code) throw new Problem('Please sign in.', 'access');
    let data;
    try {
      // text/plain, because Apps Script cannot answer the extra check browsers make before sending JSON.
      const res = await send(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn, code, ...args }), signal: AbortSignal.timeout(60000) });
      data = await res.json();
    } catch { me.online = false; throw new Problem('No connection to the Google Sheet.', 'offline'); }
    me.online = true;
    if (data.error) { if (data.kind === 'access') forget(); throw new Problem(data.error, data.kind); }
    return data;
  }

  // Pulls and saves take turns, so a slow answer cannot replace a newer one.
  let line = Promise.resolve();
  const inTurn = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };
  function take(got, from) {
    const fresh = got.rev !== me.rev || JSON.stringify(me.person) !== JSON.stringify(got.me);
    // A lower number means the sheet was reset, so the old copy is no use.
    if (got.rev < from) { me.state = emptyState(); me.rev = 0; return null; }
    Object.assign(me, { state: merge(me.state, got), rev: got.rev, person: got.me, synced: Date.now() });
    if (fresh) cache();
    return fresh;
  }
  async function pullNow() {
    const fresh = take(await call('pull', { since: me.rev }), me.rev);
    if (fresh === null) { take(await call('pull', { since: 0 }), 0); return true; }
    return fresh;
  }

  return Object.assign(me, {
    signedIn: () => !!read(SESSION),
    async signIn(code) {
      code = code.trim();
      if (!code) throw new Error('Enter your access code.');
      const got = await call('pull', { since: 0 }, code);
      forget(); storage.setItem(SESSION, JSON.stringify({ code })); take(got, 0);
    },
    signOut: forget,
    /** True when something new arrived. */
    pull: () => inTurn(pullNow),
    /** Work out a change from the newest stock and save it. If someone else saved first, work it out again. */
    change: (fn) => inTurn(async () => {
      for (let i = 0; i < 6; i++) {
        const from = me.rev, changes = diff(me.state, fn(me.state));
        if (!Object.values(changes).some((x) => x.length)) return;
        let got;
        try { got = await call('apply', { base: from, changes }); } catch (e) {
          if (e.kind !== 'offline' && e.kind !== 'server') throw e;
          // The answer was lost, so the change may or may not be saved. Look before saying it failed.
          try { await pullNow(); } catch { throw new Problem('The connection dropped. When it is back, check History before entering this again.', 'offline'); }
          const saved = (k) => changes[k].every((x) => me.state[k].some((y) => y.id === x.id && (k === 'txns' || equal(x, y))));
          if (['parts', 'locations', 'txns'].every(saved)) return;
          throw new Problem(e.kind === 'server' ? `Not saved. ${e.message}` : 'Not saved: the connection dropped. Try again.', e.kind);
        }
        if (take(got, from) === null) { await pullNow(); continue; }
        if (!got.conflict) return;
      }
      throw new Error('Stock is changing very quickly right now. Try again.');
    }),
  });
}
