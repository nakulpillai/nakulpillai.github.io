// Shared stock in one Google Sheet that the person chooses. PartShelf never makes a new file.
//
// It uses two tabs in that sheet and leaves the others alone:
// - "PartShelf" is the parts list, for people to read. It is written again after every change.
// - "PartShelf log", hidden, is the real record: a list of changes that only grows. Google adds each row
//   whole and in one order for everybody. A row counts only if it was worked out from everything before
//   it: its "base" must equal the number of rows that count so far. So when two people save at once, every
//   device agrees that the first row counts and the second does not, and the second device checks its
//   change again and retries.
import { emptyState, partRows } from './core.mjs';

const SESSION = 'partshelf:file', CACHE = 'partshelf:shared', CHUNK = 45000, COLUMNS = 104, HEAD = 'partshelf-log', TABLE = 'PartShelf', LOG = 'PartShelf log';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/', DRIVE = 'https://www.googleapis.com/drive/v3/';
class Problem extends Error { constructor(message, kind) { super(message); this.kind = kind; } }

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
  const me = { ...blank(), file: null, name: '', log: null, table: null, person: null, online: true, expired: false, behind: false };
  const session = read(SESSION);
  if (session) { Object.assign(me, session); const c = read(CACHE); if (c?.file === me.file) Object.assign(me, c); }

  const cache = () => {
    // Only a copy, to open quickly and to read without a signal. If it does not fit, carry on.
    try { storage.setItem(CACHE, JSON.stringify({ file: me.file, state: me.state, rev: me.rev, row: me.row, last: me.last, synced: me.synced })); } catch { storage.removeItem(CACHE); }
  };
  const forget = () => { storage.removeItem(SESSION); storage.removeItem(CACHE); Object.assign(me, blank(), { file: null, name: '', log: null, table: null, person: null, behind: false }); };

  async function call(url, { method = 'GET', body, ask, not } = {}) {
    let token;
    try { token = await getToken({ ask, hint: me.person?.email, not }); } catch (e) { me.expired = e.kind === 'expired'; if (e.kind === 'offline') me.online = false; throw e; }
    let res, data;
    try {
      res = await send(url, { method, headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(45000) });
      const t = await res.text(); data = t ? JSON.parse(t) : {};
    } catch { me.online = false; throw new Problem('No connection to Google Drive.', 'offline'); }
    me.online = true;
    if (res.ok) { me.expired = false; return data; }
    if (res.status === 401 && !not) return call(url, { method, body, ask, not: token });
    if (res.status === 401) { me.expired = true; throw new Problem('Please sign in to Google again.', 'expired'); }
    if (res.status === 429 || res.status >= 500) throw new Problem('Google Drive is busy. Try again in a minute.', 'busy');
    const reasons = JSON.stringify([data.error?.details, data.error?.errors]);
    if (/SERVICE_DISABLED|accessNotConfigured/.test(reasons)) throw new Problem('Google Drive or Sheets is not turned on for this Google project.', 'refused');
    if (/rateLimit/i.test(reasons)) throw new Problem('Google Drive is busy. Try again in a minute.', 'busy');
    if (res.status === 403 || res.status === 404) throw new Problem('This Google account cannot change that sheet. Ask its owner to share it with you as an Editor.', 'access');
    throw new Problem(data.error?.message || 'Google Drive refused the request.', 'refused');
  }
  const edit = (file, requests, ask) => call(`${SHEETS}${file}:batchUpdate`, { method: 'POST', body: { requests }, ask });
  const cells = (list) => ({ values: list.map((v) => (v === '' || v == null ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: String(v) } })) });
  const append = (sheetId, list) => ({ appendCells: { sheetId, fields: 'userEnteredValue', rows: [cells(list)] } });

  /** Find PartShelf's two tabs in a sheet, and add whichever is missing. */
  async function tabs(file, ask) {
    const look = async () => {
      const { sheets, properties } = await call(`${SHEETS}${file}?fields=properties.title,sheets.properties(sheetId,title)`, { ask });
      const id = (t) => sheets.find((s) => s.properties.title === t)?.properties.sheetId;
      // The first Google Drive version of PartShelf called its tab "log".
      const old = id(LOG) === undefined && id('log') !== undefined && (await call(`${SHEETS}${file}/values/log!A1?valueRenderOption=UNFORMATTED_VALUE`, { ask })).values?.[0]?.[0] === HEAD;
      // A tab with this name but no record beside it is not ours, so never write over it.
      if (!old && id(LOG) === undefined && sheets.some((s) => s.properties.title.toLowerCase() === TABLE.toLowerCase())) throw new Problem('That sheet already has its own tab called "PartShelf". Rename that tab, or choose another sheet.', 'taken');
      return { name: properties.title, log: old ? { id: id('log'), title: 'log' } : { id: id(LOG), title: LOG }, table: id(TABLE), used: new Set(sheets.map((s) => s.properties.sheetId)) };
    };
    let t = await look();
    const fresh = () => { let n; do n = 1 + Math.floor(Math.random() * 2e9); while (t.used.has(n)); t.used.add(n); return n; };
    for (let i = 0; i < 2 && (t.log.id === undefined || t.table === undefined); i++) {
      const add = [];
      if (t.table === undefined) {
        const sheetId = fresh();
        add.push({ addSheet: { properties: { sheetId, title: TABLE, gridProperties: { rowCount: 2, columnCount: 20, frozenRowCount: 1 } } } },
          { repeatCell: { range: { sheetId, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 1, green: 0.85, blue: 0.29 } } }, fields: 'userEnteredFormat(textFormat,backgroundColor)' } },
          { addProtectedRange: { protectedRange: { range: { sheetId }, warningOnly: true, description: 'PartShelf writes this tab. Make changes in the app.' } } });
      }
      if (t.log.id === undefined) {
        const sheetId = fresh();
        add.push({ addSheet: { properties: { sheetId, title: LOG, hidden: true, gridProperties: { rowCount: 1, columnCount: COLUMNS } } } }, append(sheetId, [HEAD, 'PartShelf keeps its record here. Changing this by hand breaks it.']));
      }
      // If someone else is connecting the same sheet right now, their tabs are there already: look again.
      try { await edit(file, add, ask); } catch (e) { if (e.kind !== 'refused' || i) throw e; }
      t = await look();
    }
    return t;
  }

  /** Write the parts list people read. The change itself is already saved, so a failure only marks it as behind. */
  async function showTable(ask) {
    try {
      for (let i = 0; i < 4; i++) {
        const rev = me.rev, rows = partRows(me.state, me.state.parts.filter((p) => !p.archived).sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true })));
        const write = () => edit(me.file, [
          { updateSheetProperties: { properties: { sheetId: me.table, gridProperties: { rowCount: Math.max(2, rows.length) } }, fields: 'gridProperties.rowCount' } },
          { updateCells: { range: { sheetId: me.table, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: rows[0].length }, rows: rows.map(cells), fields: 'userEnteredValue' } }], ask);
        try { await write(); } catch (e) {
          if (e.kind !== 'refused') throw e;
          // The tab was probably deleted. Put it back.
          me.table = (await tabs(me.file, ask)).table; storage.setItem(SESSION, JSON.stringify({ ...read(SESSION), table: me.table }));
          await write();
        }
        // If someone saved meanwhile, their list may have been replaced by this older one. Write it again.
        await pullNow(ask);
        if (me.rev === rev) { me.behind = false; return; }
      }
      me.behind = true;
    } catch (e) { me.behind = true; if (e.kind === 'access') forget(); }
  }

  // Pulls and saves take turns, so a slow answer cannot replace a newer one.
  let line = Promise.resolve();
  const inTurn = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };

  /** Read the new rows. Returns the ids of the rows that count. */
  async function pullNow(ask) {
    // Start at the last row already read, which must still be the same row.
    const range = (from) => call(`${SHEETS}${me.file}/values/${encodeURIComponent(`'${me.log.title}'!A${from}:CZ`)}?valueRenderOption=UNFORMATTED_VALUE`, { ask });
    let rows;
    try {
      rows = (await range(me.row)).values || [];
      if (rows[0]?.[0] !== me.last && me.row > 1) { Object.assign(me, blank()); rows = (await range(1)).values || []; }
    } catch (e) { if (e.kind === 'access') forget(); if (e.kind === 'refused') rows = []; else throw e; }
    if (rows[0]?.[0] !== me.last) throw new Problem('The hidden "PartShelf log" tab was changed or removed. In the Google Sheet, open File, Version history, and restore an earlier version.', 'refused');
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
    /** Google Sheets this account can change, newest first. */
    async sheets(search = '') {
      const name = search.trim().replace(/[\\']/g, '\\$&');
      const q = `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false${name && ` and name contains '${name}'`}`;
      const { files } = await call(`${DRIVE}files?q=${encodeURIComponent(q)}&orderBy=modifiedTime desc&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,modifiedTime,ownedByMe,owners(displayName),capabilities(canEdit))`, { ask: true });
      return files.filter((f) => f.capabilities?.canEdit !== false);
    },
    /** Use a sheet that already exists. */
    async connect(file) {
      const { user } = await call(`${DRIVE}about?fields=user(displayName,emailAddress)`, { ask: true });
      const t = await tabs(file, true);
      forget();
      const s = { file, name: t.name, log: t.log, table: t.table, person: { name: user.displayName || user.emailAddress, email: user.emailAddress } };
      Object.assign(me, s); storage.setItem(SESSION, JSON.stringify(s));
      try { await inTurn(async () => { await pullNow(true); await showTable(true); }); } catch (e) { forget(); throw e; }
    },
    disconnect: forget,
    /** True when something new arrived. With `ask`, may open the Google window. */
    pull: (ask) => inTurn(async () => { const was = me.rev, fresh = (await pullNow(ask)).size > 0 || me.rev !== was; if (ask && me.behind) await showTable(true); return fresh; }),
    /** Work out a change from the newest stock and save it. If someone else saved first, work it out again. */
    change: (fn) => inTurn(async () => {
      for (let i = 0; i < 6; i++) {
        const changes = diff(me.state, fn(me.state));
        if (!Object.values(changes).some((x) => x.length)) return;
        // Only the very first upload keeps the names in its old history.
        if (me.rev) changes.txns = changes.txns.map((t) => ({ ...t, by: me.person.name }));
        const id = crypto.randomUUID(), json = JSON.stringify(changes), list = [id, me.rev];
        for (let n = 0; n < json.length; n += CHUNK) list.push(json.slice(n, n + CHUNK));
        if (list.length > COLUMNS) throw new Error('That is too much to save at once. Import the file in smaller parts.');
        let lost = null;
        try { await edit(me.file, [append(me.log.id, list)], true); } catch (e) {
          if (e.kind === 'access') forget();
          if (e.kind !== 'offline' && e.kind !== 'busy') throw e;
          lost = e; // It may or may not be saved. Look before saying it failed.
        }
        let counted;
        try { counted = await pullNow(true); } catch (e) {
          if (e.kind === 'access') throw e;
          throw new Problem('The connection dropped. When it is back, check the part before entering this again.', 'offline');
        }
        if (counted.has(id)) { await showTable(true); return; }
        if (lost) throw new Problem(`Not saved. ${lost.message}`, lost.kind);
      }
      throw new Error('Stock is changing very quickly right now. Try again.');
    }),
  });
}
