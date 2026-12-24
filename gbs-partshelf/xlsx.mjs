// Reads the cell values of an Excel file (.xlsx) in the browser. Formulas give their last saved result.

async function unzip(buffer) {
  const d = new DataView(buffer), files = new Map(), name = new TextDecoder();
  let end = d.byteLength - 22;
  while (end >= 0 && d.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  for (let n = d.getUint16(end + 10, true), at = d.getUint32(end + 16, true); n; n--) {
    if (d.getUint32(at, true) !== 0x02014b50) throw new Error('bad zip');
    const size = d.getUint32(at + 20, true), len = d.getUint16(at + 28, true), start = d.getUint32(at + 42, true), packed = d.getUint16(at + 10, true);
    files.set(name.decode(new Uint8Array(buffer, at + 46, len)), { start, size, packed });
    at += 46 + len + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
  }
  return async (path) => {
    const f = files.get(path); if (!f) return null;
    const from = f.start + 30 + d.getUint16(f.start + 26, true) + d.getUint16(f.start + 28, true);
    let stream = new Blob([new Uint8Array(buffer, from, f.size)]).stream();
    if (f.packed === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    return new DOMParser().parseFromString(await new Response(stream).text(), 'application/xml');
  };
}
const all = (el, tag) => [...(el?.getElementsByTagNameNS('*', tag) || [])];
// Leaves out the reading guides that Japanese files carry beside the text.
const words = (el) => all(el, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
const column = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Every tab that is not hidden, as rows of text. */
export async function readXlsx(buffer) {
  try {
    const open = await unzip(buffer), book = await open('xl/workbook.xml'), links = await open('xl/_rels/workbook.xml.rels');
    const shared = all(await open('xl/sharedStrings.xml'), 'si').map(words), tabs = [];
    for (const s of all(book, 'sheet')) {
      if (s.getAttribute('state')?.toLowerCase().includes('hidden')) continue;
      const id = [...s.attributes].find((a) => a.localName === 'id' && a.name !== 'sheetId')?.value;
      const target = all(links, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target');
      const doc = target && await open(target.startsWith('/') ? target.slice(1) : 'xl/' + target); if (!doc) continue;
      const rows = [];
      for (const r of all(doc, 'row')) {
        const cells = [];
        for (const cell of all(r, 'c')) {
          const type = cell.getAttribute('t'), v = all(cell, 'v')[0]?.textContent ?? '';
          const at = cell.getAttribute('r') ? column(cell.getAttribute('r')) : cells.length;
          cells[at] = type === 's' ? shared[v] ?? '' : type === 'inlineStr' ? words(cell) : type === 'e' ? '' : type || v === '' ? v : String(Number(v));
        }
        rows[(Number(r.getAttribute('r')) || rows.length + 1) - 1] = Array.from(cells, (x) => x ?? '');
      }
      tabs.push(Array.from(rows, (x) => x ?? []));
    }
    return tabs;
  } catch { throw new Error('This Excel file could not be read. If it has a password, remove it, or save the file as CSV and try again.'); }
}
