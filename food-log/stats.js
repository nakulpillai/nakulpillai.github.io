/* Daily records and the numbers behind the Trends view.
   Pure functions: everything is recomputed from the raw records each time. */
(function (root) {
  'use strict';

  // Calorie categories, relative to the daily calorie target.
  var CATS = [
    { label: '−', range: 'At or below target', color: '#3B82F6', upTo: 0 },
    { label: '+', range: 'Up to 150 above', color: '#16A34A', upTo: 150 },
    { label: '++', range: '151–400 above', color: '#EAB308', upTo: 400 },
    { label: '+++', range: '401–650 above', color: '#F97316', upTo: 650 },
    { label: '++++', range: 'Over 650 above', color: '#DC2626', upTo: Infinity }
  ];
  var MISSING = '#94A3B8';
  var METRICS = ['kcal', 'p', 'c', 'f'];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); }
  function isDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return ymd(toDate(s)) === s;
  }

  function category(kcal, target) {
    var over = Math.round(kcal - target);
    for (var i = 0; i < CATS.length; i++) if (over <= CATS[i].upTo) return i;
    return CATS.length - 1;
  }

  // Every day with data: pasted records win over logged meals for the same date.
  // status: 'complete' | 'incomplete' | 'open'
  function records(state, today) {
    var out = {};
    state.entries.forEach(function (e) {
      var r = out[e.date] || (out[e.date] = { date: e.date, kcal: 0, p: 0, c: 0, f: 0, source: 'log' });
      r.kcal += e.kcal || 0; r.p += e.p || 0; r.c += e.c || 0; r.f += e.f || 0;
    });
    Object.keys(out).forEach(function (d) {
      var r = out[d];
      r.status = (state.status && state.status[d]) || (d < today ? 'complete' : 'open');
    });
    Object.keys(state.days || {}).forEach(function (d) {
      var x = state.days[d];
      out[d] = { date: d, kcal: x.kcal, p: x.p, c: x.c, f: x.f, status: x.status, source: 'import' };
    });
    return out;
  }

  function firstDate(recs) {
    var keys = Object.keys(recs).sort();
    return keys[0] || null;
  }

  // n = number of days ending today, or 0 for all time.
  function period(recs, today, n) {
    var first = firstDate(recs);
    var start = n ? addDays(today, -(n - 1)) : (first && first < today ? first : today);
    var days = [];
    for (var d = start; d <= today; d = addDays(d, 1)) days.push(d);
    var done = days.map(function (d) { return recs[d]; })
      .filter(function (r) { return r && r.status === 'complete'; });
    return { start: start, end: today, days: days, done: done, first: first };
  }

  function summary(done, s) {
    var n = done.length;
    var tot = { kcal: 0, p: 0, c: 0, f: 0 };
    done.forEach(function (r) { METRICS.forEach(function (k) { tot[k] += r[k]; }); });
    var target = { kcal: s.max, p: s.protein, c: s.carbs, f: s.fat };
    var avg = {}, diff = {}, diffPct = {}, pct = {};
    METRICS.forEach(function (k) {
      avg[k] = n ? tot[k] / n : 0;
      diff[k] = avg[k] - target[k];
      diffPct[k] = target[k] ? diff[k] / target[k] * 100 : 0;
      pct[k] = target[k] ? avg[k] / target[k] * 100 : 0;
    });
    var cumTarget = target.kcal * n;
    var cats = CATS.map(function () { return 0; });
    done.forEach(function (r) { cats[category(r.kcal, s.max)]++; });
    var out = {
      n: n, total: tot, target: target, avg: avg, pct: pct, diff: diff, diffPct: diffPct,
      cumDiff: tot.kcal - cumTarget,
      cumDiffPct: cumTarget ? (tot.kcal - cumTarget) / cumTarget * 100 : 0,
      cats: cats
    };
    if (s.maint > 0) {
      out.deficit = n ? s.maint - avg.kcal : 0;
      out.cumDeficit = s.maint * n - tot.kcal;
    }
    return out;
  }

  // Average of completed days in the `win` days ending on `date`.
  // Uses history before any reporting period; missing days are skipped, not zero.
  function movingAvg(recs, date, win, key) {
    var sum = 0, n = 0;
    for (var i = 0; i < win; i++) {
      var r = recs[addDays(date, -i)];
      if (r && r.status === 'complete') { sum += r[key]; n++; }
    }
    return n ? sum / n : null;
  }

  // Lines like "2026-12-18  2350  180  250  70  Complete", tab- or space-separated.
  // Several can come at once, even if line breaks were lost.
  var RECORD_RE = /(\d{4}-\d{2}-\d{2})[\t ,;]+(\d+(?:\.\d+)?)[\t ,;]+(\d+(?:\.\d+)?)[\t ,;]+(\d+(?:\.\d+)?)[\t ,;]+(\d+(?:\.\d+)?)(?:[\t ,;]+(complete|incomplete|open|partial)\b)?/gi;

  function parseRecords(text) {
    var out = [], m;
    RECORD_RE.lastIndex = 0;
    while ((m = RECORD_RE.exec(text))) {
      var st = (m[6] || 'complete').toLowerCase();
      out.push({
        date: m[1], kcal: +m[2], p: +m[3], c: +m[4], f: +m[5],
        status: st === 'complete' ? 'complete' : 'incomplete',
        valid: isDate(m[1])
      });
    }
    return out;
  }

  function looksLikeRecords(text) {
    return /^\s*(date\b[^\d]*)?\d{4}-\d{2}-\d{2}[\t ,;]+\d/i.test(text);
  }

  function csv(recs) {
    var rows = ['Date,kcal,P,C,F,Status'];
    Object.keys(recs).sort().forEach(function (d) {
      var r = recs[d];
      rows.push([d, Math.round(r.kcal), Math.round(r.p), Math.round(r.c), Math.round(r.f),
        r.status.charAt(0).toUpperCase() + r.status.slice(1)].join(','));
    });
    return rows.join('\n') + '\n';
  }

  var api = {
    CATS: CATS, MISSING: MISSING, METRICS: METRICS,
    ymd: ymd, toDate: toDate, addDays: addDays, isDate: isDate,
    category: category, records: records, firstDate: firstDate, period: period,
    summary: summary, movingAvg: movingAvg,
    parseRecords: parseRecords, looksLikeRecords: looksLikeRecords, csv: csv
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FoodStats = api;
})(typeof window !== 'undefined' ? window : globalThis);
