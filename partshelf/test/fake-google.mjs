// A small imitation of the parts of Google Drive and Sheets that PartShelf uses. Tokens are "email|scopes".
export function fakeGoogle() {
  const g = { files: new Map(), drop: null, invites: [], n: 0 };
  g.fetch = async (url, { method = 'GET', headers, body } = {}) => {
    const u = new URL(url), [email, scope] = headers.Authorization.slice(7).split('|'), b = body && JSON.parse(body), path = u.pathname;
    const reply = (d, status = 200) => ({ ok: status < 300, status, text: async () => (d ? JSON.stringify(d) : '') });
    const no = (status) => reply({ error: { code: status, message: 'no' } }, status);
    const write = path.endsWith(':batchUpdate');
    if (g.drop === 'all' || (write && g.drop === 'request')) { if (g.drop === 'request') g.drop = null; throw new Error('net'); }
    if (email === 'old') return no(401);
    if (path.endsWith('/about')) return reply({ user: { displayName: email.split('@')[0], emailAddress: email } });
    if (path === '/drive/v3/files') {
      if (method === 'GET') return reply({ files: [...g.files].filter(([, f]) => f.owner === email && f.props?.partshelf === 'stock').map(([id]) => ({ id })) });
      const id = 'file-0123456789-abcdef-' + ++g.n; g.files.set(id, { owner: email, props: b.appProperties, perms: new Map([['p0', { id: 'p0', emailAddress: email, role: 'owner' }]]), log: null, cols: 0 }); return reply({ id });
    }
    const id = path.match(/\/(?:files|spreadsheets)\/([\w-]+)/)[1], f = g.files.get(id);
    // Without the Sheets permission an app sees only the files it made for this person.
    if (!f || ![...f.perms.values()].some((p) => p.emailAddress === email) || (f.owner !== email && !/spreadsheets/.test(scope))) return no(f ? 403 : 404);
    if (path.includes('/permissions')) {
      if (method === 'POST') { const pid = 'p' + ++g.n; f.perms.set(pid, { id: pid, ...b }); g.invites.push(u.searchParams.get('emailMessage')); return reply({ id: pid }); }
      if (method === 'DELETE') { f.perms.delete(path.split('/').pop()); return reply(null, 204); }
      return reply({ permissions: [...f.perms.values()] });
    }
    if (write) {
      for (const q of b.requests) {
        if (q.addSheet) { f.log = []; f.cols = q.addSheet.properties.gridProperties.columnCount; }
        if (q.appendCells) for (const r of q.appendCells.rows) {
          const cells = r.values.map((v) => v.userEnteredValue.stringValue ?? v.userEnteredValue.numberValue);
          if (cells.length > f.cols || cells.some((c) => String(c).length > 50000)) return no(400);
          f.log.push(cells);
        }
      }
      if (g.drop === 'answer') { g.drop = null; throw new Error('net'); }
      return reply({});
    }
    if (path.includes('/values/')) { const from = Number(path.match(/!A(\d+)/)[1]); return from > f.log.length ? no(400) : reply({ values: f.log.slice(from - 1) }); }
    return reply({ sheets: [{ properties: { title: 'Sheet1' } }, ...(f.log ? [{ properties: { title: 'log' } }] : [])] });
  };
  return g;
}
