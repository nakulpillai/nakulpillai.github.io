/* Parses a typed or spoken meal line, e.g. "Chicken bowl 620 kcal P42 C58 F18". */
(function (root) {
  'use strict';

  var NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
  function toNum(s) { return parseFloat(String(s).replace(/,/g, '')); }

  function parseEntry(input) {
    var text = String(input || '').trim();
    if (!text) return { error: 'Type a meal first.' };

    var out = { name: '', kcal: null, p: 0, c: 0, f: 0 };

    var kcalRe = new RegExp(NUM + '\\s*(?:kcal|cal|calories)\\b', 'i');
    var k = text.match(kcalRe);
    if (k) {
      out.kcal = Math.round(toNum(k[1]));
      text = text.replace(k[0], ' ');
    }

    var macros = [
      ['p', new RegExp('\\b(?:p|protein)\\s*:?\\s*' + NUM + '\\s*g?\\b', 'i')],
      ['c', new RegExp('\\b(?:c|carbs?|carbohydrates)\\s*:?\\s*' + NUM + '\\s*g?\\b', 'i')],
      ['f', new RegExp('\\b(?:f|fat)\\s*:?\\s*' + NUM + '\\s*g?\\b', 'i')]
    ];
    macros.forEach(function (pair) {
      var m = text.match(pair[1]);
      if (m) {
        out[pair[0]] = toNum(m[1]);
        text = text.replace(m[0], ' ');
      }
    });

    var name = text
      .replace(/\s+/g, ' ')
      .replace(/^[\s,·:\-–]+|[\s,·:\-–]+$/g, '')
      .trim();
    out.name = name || 'Meal';

    if (out.kcal === null) return estimate(out.name);
    return out;
  }

  /* ---------- estimates from the food table ---------- */

  var WORD_NUM = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
    seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, couple: 2
  };
  var FILLER = /\b(?:of|some|slices?|pieces?|cups?|bowls?|glass(?:es)?|cans?|servings?|handfuls?|tbsp|tablespoons?|scoops?|large|small|medium|big|plate|had|ate|i|my|for|on|in|the|side|breakfast|lunch|dinner|snack)\b/g;

  function table() {
    var t = (typeof window !== 'undefined' ? window : globalThis).FoodTable;
    if (!t && typeof require === 'function') t = require('./foods.js');
    return t.FOODS;
  }

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // Every food in a segment, in order. Longest names claim text first,
  // so "peanut butter" wins over "butter".
  function findFoods(seg, foods) {
    var names = Object.keys(foods).sort(function (a, b) { return b.length - a.length; });
    var masked = seg;
    var hits = [];
    names.forEach(function (name) {
      var re = new RegExp('\\b' + escRe(name) + '(?:e?s)?\\b', 'g');
      var m;
      while ((m = re.exec(masked))) {
        hits.push({ key: name, index: m.index, len: m[0].length });
        masked = masked.slice(0, m.index) + Array(m[0].length + 1).join('#') + masked.slice(m.index + m[0].length);
      }
    });
    return hits.sort(function (a, b) { return a.index - b.index; });
  }

  function qtyIn(seg) {
    var d = seg.match(/(\d+(?:\.\d+)?)/);
    if (d) return parseFloat(d[1]);
    var w = seg.match(/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten|half|couple)\b/);
    return w ? WORD_NUM[w[1]] : 1;
  }

  function estimate(text) {
    var foods = table();
    var segs = text.toLowerCase().split(/\s*(?:,|\+|&|\band\b|\bwith\b|\bplus\b)\s*/);
    var items = [];
    var unknown = [];
    segs.forEach(function (seg) {
      seg = seg.trim();
      if (!seg) return;
      var hits = findFoods(seg, foods);
      var leftover = seg;
      hits.forEach(function (hit, i) {
        // The quantity is whatever sits between the previous food and this one.
        var from = i ? hits[i - 1].index + hits[i - 1].len : 0;
        var q = qtyIn(seg.slice(from, hit.index));
        var f = foods[hit.key];
        items.push({ food: hit.key, qty: q, kcal: f[0] * q, p: f[1] * q, c: f[2] * q, f: f[3] * q });
      });
      hits.slice().reverse().forEach(function (hit) {
        leftover = leftover.slice(0, hit.index) + ' ' + leftover.slice(hit.index + hit.len);
      });
      leftover = leftover.replace(FILLER, ' ')
        .replace(/\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|half|couple)\b/g, ' ')
        .replace(/\d+(?:\.\d+)?/g, ' ')
        .replace(/[^a-z\s]/g, ' ')
        .replace(/\s+/g, ' ').trim();
      // Extra words next to a known food ("scrambled eggs") are fine;
      // a part with no known food at all needs calories.
      if (leftover && !hits.length) unknown.push(leftover);
    });

    if (unknown.length) {
      return {
        error: 'I don\'t know ' + unknown.join(', ') + '. Add calories, e.g. ' +
          text + ' 300 kcal.'
      };
    }
    if (!items.length) {
      return { error: 'Add calories, e.g. Chicken bowl 620 kcal P42 C58 F18.' };
    }
    var r1 = function (n) { return Math.round(n * 10) / 10; };
    var sum = items.reduce(function (a, x) {
      return { kcal: a.kcal + x.kcal, p: a.p + x.p, c: a.c + x.c, f: a.f + x.f };
    }, { kcal: 0, p: 0, c: 0, f: 0 });
    return {
      name: text,
      kcal: Math.round(sum.kcal),
      p: r1(sum.p), c: r1(sum.c), f: r1(sum.f),
      est: true,
      items: items
    };
  }

  var api = { parseEntry: parseEntry };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FoodParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
