// Shared stock: sign-in, and keeping this device in step with the database in shared/setup.sql.
import { emptyState } from './core.mjs';

const SESSION = 'partshelf:session', CACHE = 'partshelf:shared';
class Problem extends Error { constructor(message, kind) { super(message); this.kind = kind; } }

// The database does not keep the order of fields, so compare them sorted.
const sorted = (o) => JSON.stringify(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const equal = (a, b) => sorted(a) === sorted(b);

/** What changed between two states, in the form the database takes. */
export function diff(old, next) {
  const changed = (a, b) => { const was = new Map(a.map((x) => [x.id, x])); return b.filter((x) => was.get(x.id) !== x && !equal(was.get(x.id), x)); };
  const known = new Set(old.txns.map((t) => t.id));
  return { parts: changed(old.parts, next.parts), locations: changed(old.locations, next.locations), txns: next.txns.filter((t) => !known.has(t.id)) };
}
export function merge(state, got) {
  const put = (list, more) => { const m = new Map(list.map((x) => [x.id, x])); for (const x of more) m.set(x.id, x); return [...m.values()]; };
  return { ...state, parts: put(state.parts, got.parts), locations: put(state.locations, got.locations), txns: put(state.txns, got.txns) };
}

export function createShared({ url, key, storage = localStorage, fetch: send = (...a) => fetch(...a) }) {
  const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } };
  const me = { state: emptyState(), rev: 0, person: null, synced: 0, online: true };
  const cached = read(SESSION) && read(CACHE);
  if (cached) Object.assign(me, cached);

  const cache = () => {
    // Only a copy, to open quickly and to read without a signal. If it does not fit, carry on.
    try { storage.setItem(CACHE, JSON.stringify({ state: me.state, rev: me.rev, person: me.person, synced: me.synced })); } catch { storage.removeItem(CACHE); }
  };
  const forget = () => { storage.removeItem(SESSION); storage.removeItem(CACHE); Object.assign(me, { state: emptyState(), rev: 0, person: null, synced: 0 }); };

  async function call(path, body, { token, method = 'POST' } = {}) {
    let res, data;
    try {
      res = await send(url.replace(/\/+$/, '') + path, { method, headers: { apikey: key, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      data = await res.json();
    } catch { me.online = false; throw new Problem('No connection to the shared stock.', 'offline'); }
    if (res.status >= 500) { me.online = false; throw new Problem('The shared stock is not answering. Try again shortly.', 'offline'); }
    me.online = true;
    if (!res.ok) throw new Problem(data.message || data.msg || data.error_description || 'The request was refused.', data.code === '42501' ? 'access' : res.status === 401 ? 'auth' : 'refused');
    return data;
  }
  const keep = (s) => storage.setItem(SESSION, JSON.stringify({ access: s.access_token, refresh: s.refresh_token, until: Date.now() + s.expires_in * 1000 }));

  // One tab at a time, because a refresh token works only once.
  const locked = (fn) => (globalThis.navigator?.locks ? navigator.locks.request('partshelf-session', fn) : fn());
  async function token(old) {
    const ok = (s) => s && s.access !== old && s.until > Date.now() + 60000;
    if (ok(read(SESSION))) return read(SESSION).access;
    return locked(async () => {
      const s = read(SESSION);
      if (!s) throw new Problem('Please sign in.', 'auth');
      if (ok(s)) return s.access;
      try { keep(await call('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh })); } catch (e) {
        if (e.kind === 'offline') throw e;
        forget(); throw new Problem('Please sign in again.', 'auth');
      }
      return read(SESSION).access;
    });
  }
  async function rpc(name, args) {
    const t = await token(), go = (x) => call('/rest/v1/rpc/' + name, args, { token: x });
    try {
      try { return await go(t); } catch (e) { if (e.kind !== 'auth') throw e; return await go(await token(t)); }
    } catch (e) { if (e.kind === 'access') forget(); throw e; }
  }

  // Pulls and saves take turns, so a slow answer cannot replace a newer one.
  let line = Promise.resolve();
  const inTurn = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };
  function take(got, from) {
    const fresh = got.rev !== me.rev || JSON.stringify(me.person) !== JSON.stringify(got.me);
    // A lower number means the database was reset, so the old copy is no use.
    if (got.rev < from) { me.state = emptyState(); me.rev = 0; return null; }
    Object.assign(me, { state: merge(me.state, got), rev: got.rev, person: got.me, synced: Date.now() });
    if (fresh) cache();
    return fresh;
  }
  async function pullNow() {
    const fresh = take(await rpc('ps_pull', { since: me.rev }), me.rev);
    if (fresh === null) { take(await rpc('ps_pull', { since: 0 }), 0); return true; }
    return fresh;
  }

  return Object.assign(me, {
    signedIn: () => !!read(SESSION),
    async signIn(email, password) {
      if (!email.trim() || !password) throw new Error('Enter your email and password.');
      const s = await call('/auth/v1/token?grant_type=password', { email: email.trim(), password });
      forget(); keep(s); await inTurn(pullNow);
    },
    signOut() { const s = read(SESSION); forget(); if (s) call('/auth/v1/logout?scope=local', {}, { token: s.access }).catch(() => {}); },
    async setPassword(password) {
      if (password.length < 8) throw new Error('Use at least 8 characters.');
      await call('/auth/v1/user', { password }, { method: 'PUT', token: await token() });
    },
    /** True when something new arrived. */
    pull: () => inTurn(pullNow),
    /** Work out a change from the newest stock and save it. If someone else saved first, work it out again. */
    change: (fn) => inTurn(async () => {
      for (let i = 0; i < 6; i++) {
        const from = me.rev, changes = diff(me.state, fn(me.state));
        if (!Object.values(changes).some((x) => x.length)) return;
        let got;
        try { got = await rpc('ps_apply', { base: from, changes }); } catch (e) {
          if (e.kind !== 'offline') throw e;
          // The answer was lost, so the change may or may not be saved. Look before saying it failed.
          try { await pullNow(); } catch { throw new Problem('The connection dropped. When it is back, check History before entering this again.', 'offline'); }
          const saved = (k) => changes[k].every((x) => me.state[k].some((y) => y.id === x.id && (k === 'txns' || equal(x, y))));
          if (['parts', 'locations', 'txns'].every(saved)) return;
          throw new Problem('Not saved: the connection dropped. Try again.', 'offline');
        }
        if (take(got, from) === null) { await pullNow(); continue; }
        if (!got.conflict) return;
      }
      throw new Error('Stock is changing very quickly right now. Try again.');
    }),
    people: () => rpc('ps_list_people', {}),
    savePerson: (p) => rpc('ps_save_person', p),
    removePerson: (email) => rpc('ps_remove_person', { email }),
  });
}
