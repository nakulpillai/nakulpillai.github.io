// A small imitation of the parts of Google Drive and Sheets that PartShelf uses. Tokens are "email|scopes".
export function fakeGoogle() {
  const g = { files: new Map(), drop: null, made: 0, failTable: false };
  g.add = (id, name, owner, tabs = [{ sheetId: 0, title: 'Sheet1', rows: [['my notes']] }]) => { g.files.set(id, { name, owner, editors: new Set([owner]), viewers: new Set(), tabs, changed: Date.now() }); return id; };
  g.tab = (id, title) => g.files.get(id).tabs.find((t) => t.title === title);
  g.fetch = async (url, { method = 'GET', headers, body } = {}) => {
    const u = new URL(url), [email, scope] = headers.Authorization.slice(7).split('|'), b = body && JSON.parse(body), path = decodeURIComponent(u.pathname);
    const reply = (d, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(d) });
    const no = (status) => reply({ error: { code: status, message: 'no' } }, status);
    const write = path.endsWith(':batchUpdate'), saving = write && b.requests.length === 1;
    if (g.drop === 'all' || (saving && g.drop === 'request')) { if (g.drop === 'request') g.drop = null; throw new Error('net'); }
    if (email === 'old') return no(401);
    if (path.endsWith('/about')) return reply({ user: { displayName: email.split('@')[0], emailAddress: email } });
    if (path === '/drive/v3/files') {
      if (method !== 'GET') { g.made++; return no(403); }
      if (!/drive\.metadata/.test(scope)) return no(403);
      const name = u.searchParams.get('q').match(/name contains '(.*)'/)?.[1].replace(/\\(.)/g, '$1').toLowerCase() ?? '';
      return reply({ files: [...g.files].filter(([, f]) => (f.editors.has(email) || f.viewers.has(email)) && f.name.toLowerCase().includes(name)).map(([id, f]) => ({ id, name: f.name, modifiedTime: new Date(f.changed).toISOString(), ownedByMe: f.owner === email, owners: [{ displayName: f.owner.split('@')[0] }], capabilities: { canEdit: f.editors.has(email) } })) });
    }
    const id = path.match(/\/spreadsheets\/([\w-]+)/)?.[1], f = g.files.get(id);
    if (!id) { g.made++; return no(403); }
    if (!f || !/spreadsheets/.test(scope)) return no(f ? 403 : 404);
    if (!f.editors.has(email) && (write || !f.viewers.has(email))) return no(403);
    if (write) {
      // All or nothing, like Google.
      const tabs = structuredClone(f.tabs), at = (n) => tabs.find((t) => t.sheetId === n);
      for (const q of b.requests) {
        const [kind, v] = Object.entries(q)[0];
        const cells = (r) => r.values.map((c) => c.userEnteredValue?.stringValue ?? c.userEnteredValue?.numberValue ?? '');
        if (kind === 'addSheet') {
          const p = v.properties;
          if (tabs.some((t) => t.sheetId === p.sheetId || t.title.toLowerCase() === p.title.toLowerCase())) return no(400);
          tabs.push({ sheetId: p.sheetId, title: p.title, hidden: p.hidden, rows: [], count: p.gridProperties.rowCount, cols: p.gridProperties.columnCount });
        } else if (kind === 'appendCells') {
          const t = at(v.sheetId); if (!t) return no(400);
          for (const r of v.rows) { const c = cells(r); if (c.length > (t.cols || 104) || c.some((x) => String(x).length > 50000)) return no(400); t.rows.push(c); }
        } else if (kind === 'updateSheetProperties') { const t = at(v.properties.sheetId); if (!t || g.failTable) return no(400); t.count = v.properties.gridProperties.rowCount; t.rows.length = Math.min(t.rows.length, t.count); }
        else if (kind === 'updateCells') { const t = at(v.range.sheetId); if (!t || v.rows.length > t.count || v.range.endColumnIndex > t.cols || v.rows.some((r) => r.values.length > v.range.endColumnIndex)) return no(400); t.rows = v.rows.map(cells); }
        else if (!['repeatCell', 'addProtectedRange'].includes(kind)) return no(400);
      }
      f.tabs = tabs; f.changed = Date.now();
      if (g.drop === 'answer' && saving) { g.drop = null; throw new Error('net'); }
      return reply({});
    }
    if (path.includes('/values/')) {
      const [, , title, from] = path.match(/\/values\/('?)(.+?)\1!A(\d+)/), t = f.tabs.find((x) => x.title === title);
      return !t || Number(from) > Math.max(1, t.rows.length) ? no(400) : reply({ values: t.rows.slice(from - 1) });
    }
    return reply({ properties: { title: f.name }, sheets: f.tabs.map((t) => ({ properties: { sheetId: t.sheetId, title: t.title } })) });
  };
  return g;
}
