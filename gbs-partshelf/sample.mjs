// Made-up parts, so the app can be tried before real ones are entered.
import { emptyState, savePart, saveLocation, record } from './core.mjs';

export function sampleState(now = Date.now()) {
  let s = { ...emptyState(), sample: true };
  const shelves = [['Main warehouse', 'A-01', 'Refrigeration'], ['Main warehouse', 'A-02', 'Refrigeration'], ['Main warehouse', 'B-01', 'Cooking'], ['Main warehouse', 'B-02', 'Cooking'], ['Main warehouse', 'C-01', 'Warewashing'], ['Main warehouse', 'C-02', 'Ice and water'], ['Van 1', 'Bin 1', ''], ['Van 1', 'Bin 2', ''], ['Van 2', 'Bin 1', '']];
  shelves.forEach(([site, code, note], i) => { s = saveLocation(s, { id: 'l' + i, site, code, note }); });
  // number, name, category, fits, cost, price, reorder at, order up to, [shelf, quantity]...
  const parts = [
    ['RF-1040', 'Door gasket, 24 x 60 in', 'Refrigeration', 'Two-door reach-in coolers', 38, 79, 4, 12, [0, 6], [6, 2]],
    ['RF-1105', 'Evaporator fan motor, 115 V', 'Refrigeration', 'Reach-in coolers and freezers', 46, 98, 3, 8, [0, 3], [8, 1]],
    ['RF-1220', 'Digital temperature control', 'Refrigeration', 'Reach-ins, prep tables', 62, 135, 3, 8, [1, 2]],
    ['RF-1301', 'Door hinge kit, right hand', 'Refrigeration', 'Undercounter coolers', 21, 48, 2, 6, [1, 5]],
    ['CK-2010', 'Thermocouple, 36 in', 'Cooking', 'Gas fryers, ranges, griddles', 7, 19, 10, 30, [2, 22], [6, 4], [8, 3]],
    ['CK-2044', 'Fryer high-limit switch', 'Cooking', 'Gas and electric fryers', 29, 68, 4, 10, [2, 3]],
    ['CK-2107', 'Hot surface igniter', 'Cooking', 'Convection ovens', 34, 82, 4, 12, [3, 9], [7, 1]],
    ['CK-2150', 'Oven door spring', 'Cooking', 'Range ovens', 11, 27, 4, 10, [3, 7]],
    ['CK-2208', 'Gas safety valve, 1/2 in', 'Cooking', 'Fryers and ranges', 88, 176, 2, 5],
    ['WW-3015', 'Wash arm end cap', 'Warewashing', 'Door-type dishwashers', 4, 12, 6, 20, [4, 14]],
    ['WW-3062', 'Rinse solenoid valve', 'Warewashing', 'Door-type dishwashers', 52, 118, 2, 6, [4, 4], [7, 1]],
    ['IC-4008', 'Water inlet valve', 'Ice and water', 'Cube ice machines', 41, 92, 3, 8, [5, 6]],
    ['IC-4031', 'Water filter cartridge', 'Ice and water', 'Ice machines, coffee brewers', 48, 95, 8, 24, [5, 8], [8, 2]],
  ];
  const lines = [];
  parts.forEach(([sku, name, category, fits, cost, price, min, target, ...at], i) => {
    s = savePart(s, { id: 'p' + i, sku, name, category, fits, cost, price, min, target });
    at.forEach(([l, qty]) => lines.push({ part: 'p' + i, loc: 'l' + l, qty }));
  });
  const ago = (h) => now - h * 3600e3;
  s = record(s, { type: 'count', lines, note: 'Opening stock', ts: ago(120) });
  s = record(s, { type: 'receive', ref: 'PO-1188', party: 'Sample Parts Supply', lines: [{ part: 'p4', loc: 'l2', qty: 12 }, { part: 'p11', loc: 'l5', qty: 4 }], ts: ago(50) });
  s = record(s, { type: 'sale', ref: 'INV-3051', party: 'Sample Diner', lines: [{ part: 'p0', loc: 'l0', qty: 2 }, { part: 'p3', loc: 'l1', qty: 1 }], ts: ago(26) });
  s = record(s, { type: 'job', ref: 'WO-772', party: 'Sample School Kitchen', lines: [{ part: 'p6', loc: 'l7', qty: 1 }], ts: ago(5) });
  return s;
}
