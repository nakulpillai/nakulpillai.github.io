/* Food & Recipe Library: saved foods, chat matching, and the Consumption Index.
   Saved values are kept exactly as entered; nothing here recalculates them. */
(function (root) {
  'use strict';

  /* ---------- starting library ---------- */

  function ing(name, qty, kcal, p, c, f) { return { name: name, qty: qty, kcal: kcal, p: p, c: c, f: f }; }

  var SEED_ITEMS = [
    { id: 'FR-001', name: 'Pasta', category: 'recipe', serving: { type: 'fixed', label: '1 recipe' },
      kcal: 814, p: 81, c: 95, f: 17,
      ingredients: [
        ing('Catelli Protein+ Rotini', '113.3 g dry (⅓ box)', 400, 22.7, 77.3, 2.7),
        ing('Pressed cottage cheese 0.8%', '166.7 g (⅓ package)', 173.3, 36, 4, 1.3),
        ing('Oikos Greek yogurt 0%', '50 g', 30.4, 5.7, 1.7, 0),
        ing('Pasta sauce', '125 mL', 60, 2, 12, 1.5),
        ing('Parmesan', '5 tbsp (37.5 g)', 150, 15, 0, 11.3)
      ],
      source: 'Supplied nutrition labels.',
      notes: 'Pasta box assumed to be 340 g.\nCottage cheese package is 500 g.\nPasta measured dry.\nNo additional cooking oil included.\nFinal cooked weight unknown.\nPreserve the saved nutritional total without recalculating.',
      photos: 'November 29, 2026 — five original ingredient photographs.' },
    { id: 'FR-002', name: 'Chicken', category: 'packaged', product: 'President’s Choice Chicken Breast Strips (375 g package)',
      serving: { type: 'scale', amount: 100, unit: 'g', label: '100 g cooked' },
      kcal: 130, p: 25, c: 2, f: 2,
      source: 'Supplied nutrition label.',
      notes: 'Measured in grams. Scale proportionally before rounding. Example: Chicken 150g.',
      photos: 'November 30, 2026 — product and nutrition label.' },
    { id: 'FR-003', name: 'Honey', category: 'packaged', product: '100% Canadian honey',
      serving: { type: 'scale', amount: 1, unit: 'tbsp', label: '1 tbsp (20 g)' },
      kcal: 60, p: 0, c: 17, f: 0,
      source: 'Supplied nutrition label.',
      notes: 'Measured in tablespoons. Scale proportionally. Example: Honey 2 tbsp.',
      photos: 'November 30, 2026.' },
    { id: 'FR-004', name: 'Zentein Cups', group: 'Zentein', category: 'packaged', product: 'Zentein Peanut Butter Cup Protein Bar',
      serving: { type: 'fixed', label: '1 package (65 g)' },
      kcal: 270, p: 25, c: 22, f: 12,
      source: 'Supplied nutrition label.', photos: 'November 30, 2026.' },
    { id: 'FR-005', name: 'Zentein Cacao', group: 'Zentein', category: 'packaged', product: 'Zentein Elite Square — Salted Double Cacao',
      serving: { type: 'fixed', label: '1 square (35 g)' },
      kcal: 150, p: 10, c: 15, f: 7,
      source: 'Supplied nutrition label.', photos: 'December 1, 2026.' },
    { id: 'FR-006', name: 'Syrup', category: 'packaged', product: 'Shady Maple Farms Organic Maple Syrup — Very Dark',
      serving: { type: 'scale', amount: 1, unit: 'tbsp', label: '1 tbsp (15 mL)' },
      kcal: 55, p: 0, c: 13.5, f: 0,
      source: 'Supplied nutrition label.',
      notes: 'Measured in tablespoons. Retain 13.5 g carbohydrates per tablespoon for calculations; display 14 g when rounded. Example: Syrup 2 tbsp.',
      photos: 'December 1, 2026.' },
    { id: 'FR-007', name: 'Koha Bowl', category: 'restaurant', product: 'Koha Kitchen — Build Your Own Bowl',
      serving: { type: 'fixed', label: '1 bowl' },
      kcal: 661, p: 41, c: 65, f: 25,
      ingredients: [
        ing('Sweet potato noodles', '100 g', 123, 0.5, 27.5, 0.7),
        ing('Zucchini noodles', '82.5 g', 14, 1, 2.6, 0.3),
        ing('Korean BBQ chicken (2×)', '230 g', 331, 36.6, 15.2, 12.2),
        ing('Carrot & daikon', '45 g', 24, 1, 8, 0),
        ing('Cucumber (2×)', '100 g', 45, 2, 11, 0),
        ing('Pickled ginger', '10 g', 2, 0, 0.3, 0),
        ing('Nori seaweed', '1 g', 10, 0, 0, 0),
        ing('Green onion', '4 g', 1, 0.1, 0.3, 0),
        ing('Spicy mayo', '20 g', 112, 0.1, 0, 12.3)
      ],
      source: 'Previously recorded Koha Kitchen official nutritional information and estimated standard portion weights.',
      notes: 'Base: half sweet potato noodles, half zucchini noodles. Toppings: carrot, double cucumber. Garnish: ginger, seaweed, green onion. Protein: double chicken. Sauce: spicy mayo. Total 593 g.\nPortion uncertainty: actual spicy mayo quantity may be higher than the standard 20 g serving.\nPreserve the saved profile unless a permanent correction is requested; portion adjustments apply only to that day’s entry.',
      photos: 'December 3, 2026 — original custom bowl photograph.' },
    { id: 'FR-008', name: 'Eggs', category: 'recipe', serving: { type: 'fixed', label: '1 recipe' },
      kcal: 326, p: 43, c: 4, f: 15,
      ingredients: [
        ing('Large eggs', '2 (105.4 g)', 151, 13, 1, 10),
        ing('Liquid egg whites', '1 cup (300 g)', 135, 30, 3, 0),
        ing('Olive oil', '1 tsp (5 mL)', 40, 0, 0, 5)
      ],
      source: 'Whole egg label (2 medium eggs, 91 g: 130 kcal / 11 P / 1 C / 9 F) scaled to large eggs at Health Canada’s 52.7 g per large raw egg. Liquid egg whites label (⅓ cup, 100 g: 45 kcal / 10 P / 1 C / 0 F). Olive oil from Health Canada data.',
      notes: 'One cup of egg whites equals 300 g using the supplied label conversion.\nEntire teaspoon of olive oil included.\nFinal cooked weight unknown.',
      photos: 'December 6, 2026 — liquid egg whites and whole egg nutrition labels.' },
    { id: 'FR-009', name: 'Zentein PB&J', group: 'Zentein', category: 'packaged', product: 'Zentein Elite Square — Peanut Butter & Jelly',
      serving: { type: 'fixed', label: '1 square (35 g)' },
      kcal: 140, p: 10, c: 16, f: 6,
      extra: 'Fibre 1 g · Sugars 10 g · Saturated fat 1.5 g · Sodium 65 mg',
      source: 'Verified user-supplied nutrition label.',
      notes: 'Complete. Supersedes the initial partially verified profile.',
      photos: 'December 9, 2026 — clearer PB&J nutrition label.' },
    { id: 'FR-010', name: 'Zentein Honey Peanut', group: 'Zentein', category: 'packaged', product: 'Zentein Elite Square — Honey Peanut Crispy',
      serving: { type: 'fixed', label: '1 square (35 g)' },
      kcal: 150, p: 10, c: 17, f: 5,
      source: 'Supplied nutrition label and official Zentein product information.',
      photos: 'December 9, 2026 — Honey Peanut and Cappuccino combined product photograph.' },
    { id: 'FR-011', name: 'Zentein Cappuccino', group: 'Zentein', category: 'packaged', product: 'Zentein Elite Square — Cappuccino Crisp',
      serving: { type: 'fixed', label: '1 square (35 g)' },
      kcal: 130, p: 10, c: 12, f: 6, prov: { c: true, f: true },
      source: 'Supplied nutrition label and official Zentein product information.',
      notes: 'Calories, protein and serving size confirmed. Carbohydrates and fat are provisional readings of a slightly blurry label. Use the saved values until a clearer label is supplied.',
      photos: 'December 9, 2026 — Honey Peanut and Cappuccino combined product photograph.' },
    { id: 'FR-012', name: 'Oikos Chocolate Banana', category: 'packaged',
      serving: { type: 'fixed', label: '1 container (95 g)' },
      kcal: 100, p: 7, c: 11, f: 3,
      extra: 'Fibre 0 g · Sugars 9 g · Saturated fat 2 g · Sodium 25 mg',
      source: 'Verified nutrition label values supplied by user.',
      photos: 'December 13, 2026 — original nutrition label in Daily Food Log.' },
    { id: 'FR-013', name: 'Cereal', category: 'recipe', serving: { type: 'fixed', label: '1 bowl' },
      kcal: 256, p: 20, c: 30, f: 8,
      ingredients: [
        ing('Protein cereal', '1 cup (40 g)', 170, 18, 11, 7),
        ing('Milk', '50 mL', 26, 1.8, 2.4, 1),
        ing('Honey (FR-003)', '1 tbsp (20 g)', 60, 0, 17, 0)
      ],
      source: 'User-supplied nutrition label values and saved honey profile FR-003.',
      notes: 'Unrounded total 256 / 19.8 / 30.4 / 8. Cereal brand and milk type not recorded.\nCount the complete bowl as one Cereal occurrence; do not separately count Honey.',
      photos: 'December 13, 2026 — original ingredient photographs in Daily Food Log.' }
  ];

  var SEED_HISTORY = [
    ['2026-11-30', 'FR-001', 1], ['2026-11-30', 'FR-002', 1], ['2026-11-30', 'FR-003', 2], ['2026-11-30', 'FR-004', 1],
    ['2026-12-01', 'FR-002', 2], ['2026-12-01', 'FR-005', 1], ['2026-12-01', 'FR-006', 1],
    ['2026-12-02', 'FR-001', 1], ['2026-12-02', 'FR-002', 1], ['2026-12-02', 'FR-003', 1],
    ['2026-12-03', 'FR-001', 1], ['2026-12-03', 'FR-002', 1], ['2026-12-03', 'FR-004', 1], ['2026-12-03', 'FR-007', 1],
    ['2026-12-04', 'FR-001', 1], ['2026-12-04', 'FR-003', 1],
    ['2026-12-05', 'FR-001', 1], ['2026-12-05', 'FR-003', 1],
    ['2026-12-06', 'FR-001', 1], ['2026-12-06', 'FR-002', 1], ['2026-12-06', 'FR-003', 1], ['2026-12-06', 'FR-004', 1], ['2026-12-06', 'FR-008', 1],
    ['2026-12-07', 'FR-001', 1], ['2026-12-07', 'FR-004', 1],
    ['2026-12-08', 'FR-001', 1], ['2026-12-08', 'FR-002', 1], ['2026-12-08', 'FR-005', 1],
    ['2026-12-09', 'FR-001', 1], ['2026-12-09', 'FR-002', 1], ['2026-12-09', 'FR-007', 1],
    ['2026-12-12', 'FR-001', 1], ['2026-12-12', 'FR-002', 1], ['2026-12-12', 'FR-004', 1],
    ['2026-12-13', 'FR-001', 1], ['2026-12-13', 'FR-002', 1], ['2026-12-13', 'FR-004', 1], ['2026-12-13', 'FR-012', 1], ['2026-12-13', 'FR-013', 1],
    ['2026-12-14', 'FR-001', 1], ['2026-12-14', 'FR-004', 1],
    ['2026-12-15', 'FR-001', 1], ['2026-12-15', 'FR-002', 1], ['2026-12-15', 'FR-007', 1],
    ['2026-12-16', 'FR-001', 1], ['2026-12-16', 'FR-002', 1]
  ];

  function seed() {
    var history = {};
    SEED_HISTORY.forEach(function (h) { history[h[0] + '|' + h[1]] = h[2]; });
    return { items: JSON.parse(JSON.stringify(SEED_ITEMS)), nextId: 14, history: history };
  }

  /* ---------- helpers ---------- */

  var CATEGORY = { recipe: 'Homemade recipe', packaged: 'Packaged food', restaurant: 'Restaurant', meal: 'Saved meal' };

  function pad3(n) { return (n < 10 ? '00' : n < 100 ? '0' : '') + n; }
  function newId(lib) { return 'FR-' + pad3(lib.nextId++); }
  function proteinPct(x) { return x.kcal > 0 ? x.p * 4 / x.kcal * 100 : 0; }
  function byId(lib, id) {
    id = String(id).toUpperCase();
    for (var i = 0; i < lib.items.length; i++) if (lib.items[i].id === id) return lib.items[i];
    return null;
  }
  function ingredientTotal(item) {
    return (item.ingredients || []).reduce(function (a, x) {
      return { kcal: a.kcal + (+x.kcal || 0), p: a.p + (+x.p || 0), c: a.c + (+x.c || 0), f: a.f + (+x.f || 0) };
    }, { kcal: 0, p: 0, c: 0, f: 0 });
  }

  /* ---------- matching typed text ---------- */

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  var EDGE_L = '(^|[^a-z0-9])', EDGE_R = '(?=$|[^a-z0-9])';

  // Find a saved food by name (any capitalization) or ID.
  function find(lib, text) {
    var t = String(text).trim();
    var byid = /^fr-?\d{1,4}$/i.test(t) ? byId(lib, 'FR-' + pad3(+t.replace(/\D/g, ''))) : null;
    if (byid) return byid;
    var low = t.toLowerCase().replace(/[’]/g, "'");
    var hit = null;
    lib.items.forEach(function (it) {
      var n = it.name.toLowerCase();
      if (n === low || n + 's' === low || n === low + 's') hit = it;
    });
    if (hit) return hit;
    // Otherwise the longest name contained in the text.
    var best = null;
    lib.items.forEach(function (it) {
      var re = new RegExp(EDGE_L + escRe(it.name.toLowerCase()) + '(?:e?s)?' + EDGE_R);
      if (re.test(low) && (!best || it.name.length > best.name.length)) best = it;
    });
    if (best) return best;
    // Finally a partial name, e.g. "koha" for Koha Bowl: the shortest name that contains it.
    if (low.length >= 3) {
      lib.items.forEach(function (it) {
        if (it.name.toLowerCase().indexOf(low) >= 0 && (!best || it.name.length < best.name.length)) best = it;
      });
    }
    return best;
  }

  var WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, couple: 2 };
  var UNIT = {
    g: ['g', 1], gr: ['g', 1], gram: ['g', 1], grams: ['g', 1], kg: ['g', 1000],
    ml: ['ml', 1], l: ['ml', 1000],
    tbsp: ['tbsp', 1], tablespoon: ['tbsp', 1], tablespoons: ['tbsp', 1], tsp: ['tbsp', 1 / 3], teaspoon: ['tbsp', 1 / 3], teaspoons: ['tbsp', 1 / 3]
  };

  // How many reference servings a segment asks for.
  function quantity(item, rest) {
    var s = rest.toLowerCase();
    var mult = s.match(/(?:^|\s)[x×*]\s*(\d+(?:\.\d+)?)/) || s.match(/(\d+(?:\.\d+)?)\s*[x×*](?=\s|$)/);
    var withUnit = s.match(/(\d+(?:\.\d+)?)\s*(kg|grams?|gr|g|ml|l|tablespoons?|tbsp|teaspoons?|tsp)(?![a-z])/);
    var plain = s.match(/(\d+(?:\.\d+)?)/);
    var word = s.match(/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten|half|couple)\b/);
    var sv = item.serving || { type: 'fixed' };
    if (sv.type === 'scale') {
      if (withUnit) {
        var u = UNIT[withUnit[2]];
        if (u && u[0] === sv.unit) return { factor: +withUnit[1] * u[1] / sv.amount, amount: +withUnit[1] * u[1] };
      }
      if (mult) return { factor: +mult[1], amount: +mult[1] * sv.amount };
      if (plain) {
        var n = +plain[1];
        if ((sv.unit === 'g' || sv.unit === 'ml') && n >= 10) return { factor: n / sv.amount, amount: n };
        return { factor: n, amount: n * sv.amount };
      }
      if (word) return { factor: WORD_NUM[word[1]], amount: WORD_NUM[word[1]] * sv.amount };
      return { factor: 1, amount: sv.amount };
    }
    if (mult) return { factor: +mult[1] };
    if (plain && !withUnit) return { factor: +plain[1] };
    if (word) return { factor: WORD_NUM[word[1]] };
    return { factor: 1 };
  }

  function fmtAmt(n) { return String(Math.round(n * 10) / 10); }

  // Splits a typed meal into library foods and leftover text.
  // Returns { foods: [...], rest: [segments without a saved food] }.
  function parse(lib, text) {
    var low = String(text).toLowerCase().replace(/[’]/g, "'");
    var names = lib.items.slice().sort(function (a, b) { return b.name.length - a.name.length; });
    var marks = [];
    var masked = low;
    names.forEach(function (it) {
      var re = new RegExp(EDGE_L + escRe(it.name.toLowerCase()) + '(?:e?s)?' + EDGE_R, 'g');
      masked = masked.replace(re, function (m, lead) {
        marks.push(it);
        return lead + ' \u0001' + (marks.length - 1) + '\u0001 ';
      });
    });
    if (!marks.length) return { foods: [], rest: [text] };
    var segs = masked.split(/\s*(?:,|\+|;|\band\b|\bwith\b|\bplus\b)\s*/);
    var foods = [], rest = [];
    segs.forEach(function (seg) {
      var m = seg.match(/\u0001(\d+)\u0001/g);
      if (!m) { if (seg.replace(/[^a-z]/g, '')) rest.push(seg.trim()); return; }
      var others = seg.replace(/\u0001\d+\u0001/g, ' ');
      m.forEach(function (tok) {
        var it = marks[+tok.replace(/\D/g, '')];
        var q = quantity(it, others);
        var sv = it.serving || {};
        var label = it.name + (sv.type === 'scale'
          ? ' ' + fmtAmt(q.amount) + ' ' + sv.unit
          : (q.factor !== 1 ? ' × ' + fmtAmt(q.factor) : ''));
        foods.push({
          lib: it.id, name: label,
          kcal: it.kcal * q.factor, p: it.p * q.factor, c: it.c * q.factor, f: it.f * q.factor,
          occ: sv.type === 'scale' ? 1 : q.factor,
          prov: !!(it.prov && (it.prov.kcal || it.prov.p || it.prov.c || it.prov.f))
        });
      });
    });
    return { foods: foods, rest: rest };
  }

  /* ---------- consumption index ---------- */

  function daysBetween(a, b) {
    var pa = a.split('-'), pb = b.split('-');
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 864e5);
  }
  function weight(age) { return age < 0 ? 0 : age < 30 ? 1 : age < 60 ? 0.75 : age < 90 ? 0.5 : 0; }

  // Occurrences per date|ID. Imported counts and logged meals share the key,
  // so the same day is never counted twice: the larger count wins.
  function occurrences(lib, entries) {
    var logged = {};
    (entries || []).forEach(function (e) {
      if (!e.lib) return;
      var k = e.date + '|' + e.lib;
      logged[k] = (logged[k] || 0) + (e.occ || 1);
    });
    var out = {};
    Object.keys(lib.history).forEach(function (k) { out[k] = { n: lib.history[k], src: 'Imported' }; });
    Object.keys(logged).forEach(function (k) {
      if (!out[k] || logged[k] > out[k].n) out[k] = { n: logged[k], src: 'Logged' };
    });
    return out;
  }

  function indexStats(lib, entries, today) {
    var occ = occurrences(lib, entries);
    var st = {};
    lib.items.forEach(function (it) { st[it.id] = { b1: 0, b2: 0, b3: 0, index: 0, last: null }; });
    Object.keys(occ).forEach(function (k) {
      var parts = k.split('|'), d = parts[0], id = parts[1];
      var s = st[id];
      if (!s) return;
      var age = daysBetween(d, today), n = occ[k].n;
      if (age < 0) return;
      if (age < 30) s.b1 += n; else if (age < 60) s.b2 += n; else if (age < 90) s.b3 += n;
      s.index += n * weight(age);
      if (!s.last || d > s.last) s.last = d;
    });
    return st;
  }

  // Highest index first; ties go to the most recent, then the lower ID.
  // Items sharing a group stay together, placed by their best member.
  function sorted(lib, st) {
    var cmp = function (a, b) {
      var x = st[a.id], y = st[b.id];
      if (y.index !== x.index) return y.index - x.index;
      if ((x.last || '') !== (y.last || '')) return (y.last || '') > (x.last || '') ? 1 : -1;
      return a.id < b.id ? -1 : 1;
    };
    var groups = {};
    lib.items.forEach(function (it) {
      var g = it.group ? 'g:' + it.group.toLowerCase() : 'i:' + it.id;
      (groups[g] = groups[g] || []).push(it);
    });
    var list = Object.keys(groups).map(function (g) { return groups[g].sort(cmp); });
    list.sort(function (a, b) { return cmp(a[0], b[0]); });
    return [].concat.apply([], list);
  }

  // "2026-12-17  FR-001  Pasta  1" lines; the name is optional.
  function parseHistory(text) {
    var out = [], re = /(\d{4}-\d{2}-\d{2})[\t ,;]+(FR-?\d{1,4})(?:[\t ,;]+[^\t\n\d][^\t\n]*?)?[\t ,;]+(\d+(?:\.\d+)?)(?=\s|$)/gi, m;
    while ((m = re.exec(text))) out.push({ date: m[1], id: 'FR-' + pad3(+m[2].replace(/\D/g, '')), n: +m[3] });
    return out;
  }

  /* ---------- export ---------- */

  function csvCell(v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }

  function csv(lib, st) {
    var rows = [['ID', 'Food', 'Category', 'Serving', 'kcal', 'P', 'P %', 'C', 'F', 'Index', 'Provisional', 'Source']];
    sorted(lib, st).forEach(function (it) {
      var pv = it.prov ? Object.keys(it.prov).filter(function (k) { return it.prov[k]; }).map(function (k) { return k.toUpperCase(); }).join(' ') : '';
      rows.push([it.id, it.name, CATEGORY[it.category] || '', (it.serving || {}).label || '', it.kcal, it.p, Math.round(proteinPct(it)),
        it.c, it.f, st[it.id].index.toFixed(2), pv, it.source || '']);
    });
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
  }

  function text(lib, st) {
    var r = function (n) { return Math.round(n); };
    var lines = ['Food & Recipe Library — Master Reference', '', 'ID\tFood / Recipe\tServing\tkcal\tP (%)\tC\tF\tIndex'];
    sorted(lib, st).forEach(function (it) {
      var pv = it.prov || {};
      lines.push([it.id, it.name, (it.serving || {}).label, r(it.kcal), r(it.p) + ' (' + r(proteinPct(it)) + '%)',
        r(it.c) + (pv.c ? '*' : ''), r(it.f) + (pv.f ? '*' : ''), st[it.id].index.toFixed(2)].join('\t'));
    });
    lines.push('', '* provisional');
    sorted(lib, st).forEach(function (it) {
      lines.push('', '⸻', '', it.id + ' — ' + it.name, '', 'Category: ' + (CATEGORY[it.category] || ''));
      if (it.product) lines.push('Product: ' + it.product);
      lines.push('Serving: ' + (it.serving || {}).label,
        'kcal ' + it.kcal + ' / P ' + it.p + ' (' + r(proteinPct(it)) + '%) / C ' + it.c + ' / F ' + it.f);
      if (it.ingredients && it.ingredients.length) {
        lines.push('', 'Ingredient\tQuantity\tkcal\tP\tC\tF');
        it.ingredients.forEach(function (x) { lines.push([x.name, x.qty, x.kcal, x.p, x.c, x.f].join('\t')); });
        lines.push(['Saved total', '', it.kcal, it.p, it.c, it.f].join('\t'));
      }
      if (it.extra) lines.push('Also: ' + it.extra);
      if (it.source) lines.push('Source: ' + it.source);
      if (it.notes) lines.push('Notes: ' + it.notes.replace(/\n/g, ' '));
      if (it.photos) lines.push('Photo references: ' + it.photos);
    });
    return lines.join('\n') + '\n';
  }

  var api = {
    CATEGORY: CATEGORY, seed: seed, newId: newId, byId: byId, find: find, parse: parse, quantity: quantity,
    proteinPct: proteinPct, ingredientTotal: ingredientTotal, daysBetween: daysBetween, weight: weight,
    occurrences: occurrences, indexStats: indexStats, sorted: sorted, parseHistory: parseHistory, csv: csv, text: text
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FoodLibrary = api;
})(typeof window !== 'undefined' ? window : globalThis);
