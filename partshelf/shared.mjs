// Shared stock in Google Drive.
//
// The Drive file is a list of changes that only grows. Google adds each row whole and in one order for
// everybody. A row counts only if it was worked out from everything before it: its "base" must equal the
// number of rows that count so far. So when two people save at once, every device agrees that the first
// row counts and the second does not, and the second device checks its change again and retries.
import { emptyState } from './core.mjs';

const SESSION = 'partshelf:drive', CACHE = 'partshelf:shared', CHUNK = 45000, COLUMNS = 104, HEAD = 'partshelf-log';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/', DRIVE = 'https://www.googleapis.com/drive/v3/';
class Problem extends Error { constructor(message, kind) { super(message); this.kind = kind; } }
export const fileId = (v) => (/^[\w-]{20,}$/.test(v || '') ? v : null);

/** What changed between two states. */
export function diff(old, next) {
  const sorted = (o) => JSON.stringify(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
  const changed = (a, b) => { const was = new Map(a.map((x) => [x.id, x])); return b.filter((x) => was.get(x.id) !== x && sorted(was.get(x.id)) !== sorted(x)); };
  const known = new Set(old.txns.map((t) => t.id));
  return { parts: changed(old.parts, next.parts), locations: changed(old.locations, next.locations), txns: next.txns.filter((t) => !known.has(t.id)) };
}
export function merge(state, got) {
  const put = (list, more) => { const m = new Map(list.map((x) => [x.id, x])); for (const x of more || []) m.set(x.id, x); return [...m.values()]; };
  return { ...state, parts: put(state.parts, got.parts), locations: put(state.locations, got.locations), txns: put(state.txns, got.txns) };
}

export function createShared({ getToken, storage = localStorage, fetch: send = (...a) => fetch(...a) }) {
  const read = (k) => { try { return JSON.parse(storage.getItem(k)); } catch { return null; } };
  const blank = () => ({ state: emptyState(), rev: 0, row: 1, last: HEAD, synced: 0 });
  const me = { ...blank(), file: null, owner: false, person: null, online: true, expired: false };
  const session = read(SESSION);
  if (session) { Object.assign(me, session); const c = read(CACHE); if (c?.file === me.file) Object.assign(me, c); }

  const cache = () => {
    // Only a copy, to open quickly and to read without a signal. If it does not fit, carry on.
    try { storage.setItem(CACHE, JSON.stringify({ file: me.file, state: me.state, rev: me.rev, row: me.row, last: me.last, synced: me.synced })); } catch { storage.removeItem(CACHE); }
  };
  const forget = () => { storage.removeItem(SESSION); storage.removeItem(CACHE); Object.assign(me, blank(), { file: null, owner: false, person: null }); };

  async function call(url, { method = 'GET', body, ask, join = !me.owner, not } = {}) {
    let token;
    try { token = await getToken({ ask, join, hint: me.person?.email, not }); } catch (e) { me.expired = e.kind === 'expired'; if (e.kind === 'offline') me.online = false; throw e; }
    let res, data;
    try {
      res = await send(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(45000) });
      const t = await res.text(); data = t ? JSON.parse(t) : {};
    } catch { me.online = false; throw new Problem('No connection to Google Drive.', 'offline'); }
    me.online = true;
    if (res.ok) { me.expired = false; return data; }
    if (res.status === 401 && !not) return call(url, { method, body, ask, join, not: token });
    if (res.status === 401) { me.expired = true; throw new Problem('Please sign in to Google again.', 'expired'); }
    if (res.status === 429 || res.status >= 500) throw new Problem('Google Drive is busy. Try again in a minute.', 'busy');
    const reasons = JSON.stringify([data.error?.details, data.error?.errors]);
    if (/SERVICE_DISABLED|accessNotConfigured/.test(reasons)) throw new Problem('Google Drive or Sheets is not turned on for this Google project.', 'refused');
    if (/rateLimit/i.test(reasons)) throw new Problem('Google Drive is busy. Try again in a minute.', 'busy');
    if (res.status === 403 || res.status === 404) throw new Problem('This Google account cannot open the shared stock. Ask the owner to invite it.', 'access');
    throw new Problem(data.error?.message || 'Google Drive refused the request.', 'refused');
  }
  const edit = (file, requests, more) => call(`${SHEETS}${file}:batchUpdate`, { method: 'POST', body: { requests }, ...more });
  const row = (cells) => ({ appendCells: { sheetId: 1, fields: 'userEnteredValue', rows: [{ values: cells.map((v) => ({ userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: v } })) }] } });

  // Pulls and saves take turns, so a slow answer cannot replace a newer one.
  let line = Promise.resolve();
  const inTurn = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };

  /** Read the new rows. Returns the ids of the rows that count. */
  async function pullNow(ask) {
    // Start at the last row already read, which must still be the same row.
    const range = (from) => call(`${SHEETS}${me.file}/values/log!A${from}:CZ?valueRenderOption=UNFORMATTED_VALUE`, { ask });
    let rows;
    try {
      rows = (await range(me.row)).values || [];
      if (rows[0]?.[0] !== me.last && me.row > 1) { Object.assign(me, blank()); rows = (await range(1)).values || []; }
    } catch (e) { if (e.kind === 'access') forget(); throw e; }
    if (rows[0]?.[0] !== me.last) throw new Problem('The PartShelf file in Google Drive has been changed by hand and cannot be read. Restore an earlier version of it in Drive.', 'refused');
    const counted = new Set();
    for (const r of rows.slice(1)) {
      me.row++; me.last = r[0];
      if (r[1] !== me.rev) continue;
      let got; try { got = JSON.parse(r.slice(2).join('')); } catch { continue; }
      me.state = merge(me.state, got); me.rev++; counted.add(r[0]);
    }
    me.synced = Date.now();
    if (rows.length > 1 || !read(CACHE)) cache();
    return counted;
  }

  return Object.assign(me, {
    connected: () => !!read(SESSION),
    /** Sign in, then open the invited file, this account's own file, or a new one. */
    async connect(invited) {
      const join = !!invited, opt = { ask: true, join };
      const { user } = await call(`${DRIVE}about?fields=user(displayName,emailAddress)`, opt);
      let file = invited;
      if (!file) {
        const q = encodeURIComponent("appProperties has { key='partshelf' and value='stock' } and trashed=false and 'me' in owners");
        file = (await call(`${DRIVE}files?q=${q}&orderBy=createdTime&fields=files(id)`, opt)).files[0]?.id
          || (await call(`${DRIVE}files?fields=id`, { ...opt, method: 'POST', body: { name: 'PartShelf stock (do not edit)', mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { partshelf: 'stock' } } })).id;
      }
      const { sheets } = await call(`${SHEETS}${file}?fields=sheets.properties(sheetId,title)`, opt);
      if (!sheets.some((s) => s.properties.title === 'log')) {
        if (join) throw new Problem('That invitation does not lead to a PartShelf file.', 'refused');
        await edit(file, [{ addSheet: { properties: { sheetId: 1, title: 'log', gridProperties: { rowCount: 1, columnCount: COLUMNS } } } }, row([HEAD, 'PartShelf keeps its stock here. Changing this by hand breaks it.'])], opt);
      }
      forget();
      const s = { file, owner: !join, person: { name: user.displayName || user.emailAddress, email: user.emailAddress } };
      Object.assign(me, s); storage.setItem(SESSION, JSON.stringify(s));
      try { await inTurn(() => pullNow(true)); } catch (e) { forget(); throw e; }
    },
    disconnect: forget,
    /** True when something new arrived. With `ask`, may open the Google window. */
    pull: (ask) => inTurn(async () => { const was = me.rev; return (await pullNow(ask)).size > 0 || me.rev !== was; }),
    /** Work out a change from the newest stock and save it. If someone else saved first, work it out again. */
    change: (fn) => inTurn(async () => {
      for (let i = 0; i < 6; i++) {
        const changes = diff(me.state, fn(me.state));
        if (!Object.values(changes).some((x) => x.length)) return;
        // Only the very first upload keeps the names in its old history.
        if (me.rev) changes.txns = changes.txns.map((t) => ({ ...t, by: me.person.name }));
        const id = crypto.randomUUID(), json = JSON.stringify(changes), cells = [id, me.rev];
        for (let n = 0; n < json.length; n += CHUNK) cells.push(json.slice(n, n + CHUNK));
        if (cells.length > COLUMNS) throw new Error('That is too much to save at once. Import the file in smaller parts.');
        let lost = null;
        try { await edit(me.file, [row(cells)], { ask: true }); } catch (e) {
          if (e.kind === 'access') forget();
          if (e.kind !== 'offline' && e.kind !== 'busy') throw e;
          lost = e; // It may or may not be saved. Look before saying it failed.
        }
        let counted;
        try { counted = await pullNow(true); } catch (e) {
          if (e.kind === 'access') throw e;
          throw new Problem('The connection dropped. When it is back, check the part before entering this again.', 'offline');
        }
        if (counted.has(id)) return;
        if (lost) throw new Problem(`Not saved. ${lost.message}`, lost.kind);
      }
      throw new Error('Stock is changing very quickly right now. Try again.');
    }),
    people: async () => (await call(`${DRIVE}files/${me.file}/permissions?fields=permissions(id,displayName,emailAddress,role)&pageSize=100`, { ask: true })).permissions,
    invite: (email, link) => call(`${DRIVE}files/${me.file}/permissions?sendNotificationEmail=true&emailMessage=${encodeURIComponent(`Open PartShelf with this link, not the file itself: ${link}`)}`, { method: 'POST', body: { type: 'user', role: 'writer', emailAddress: email }, ask: true }),
    uninvite: (id) => call(`${DRIVE}files/${me.file}/permissions/${encodeURIComponent(id)}`, { method: 'DELETE', ask: true }),
  });
}
