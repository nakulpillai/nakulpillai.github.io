/* Suggested daily targets from a short assessment.
   Estimates only: standard formulas, rounded for everyday use. */
(function (root) {
  'use strict';

  var ACTIVITY = { sedentary: 1.2, light: 1.3, moderate: 1.4, very: 1.5 };
  var TRAINING = { '0': 0, '1-2': 0.05, '3-4': 0.1, '5+': 0.15 };
  var PACE = { gentle: 0.10, moderate: 0.20, aggressive: 0.25 };
  var GAIN = { gentle: 0.05, moderate: 0.10, aggressive: 0.15 };
  var KCAL_PER_KG = 7700;

  function r(n, step) { return Math.round(n / step) * step; }

  // p: { sex, age, heightCm, weightKg, goalKg, bodyFat, goal, activity, training, style, pace }
  // goal: 'lose' | 'maintain' | 'gain'
  function suggest(p) {
    var w = +p.weightKg, h = +p.heightCm, a = +p.age, bf = +p.bodyFat || 0;
    if (!(w > 0 && h > 0 && a > 0)) return { error: 'Add age, height and weight.' };
    var lbm = bf > 0 && bf < 70 ? w * (1 - bf / 100) : null;
    var bmr = lbm
      ? 370 + 21.6 * lbm
      : 10 * w + 6.25 * h - 5 * a + (p.sex === 'female' ? -161 : 5);
    var factor = (ACTIVITY[p.activity] || 1.4) + (TRAINING[p.training] || 0);
    var maint = bmr * factor;

    var kcal = maint, change = 0;
    if (p.goal === 'lose') {
      var deficit = maint * (PACE[p.pace] || PACE.moderate);
      // No faster than about 1% of body weight a week.
      deficit = Math.min(deficit, w * 0.01 * KCAL_PER_KG / 7);
      kcal = Math.max(maint - deficit, bmr);
    } else if (p.goal === 'gain') {
      kcal = maint * (1 + (GAIN[p.pace] || GAIN.moderate));
    }
    change = (kcal - maint) * 7 / KCAL_PER_KG;

    var lifts = p.style === 'resistance' || p.style === 'mixed';
    var protein;
    if (lbm) protein = lbm * (p.goal === 'lose' ? 2.6 : 2.2);
    else {
      // Without body fat, base it on goal weight when that is lower (less fat to feed).
      var base = p.goal === 'lose' && +p.goalKg > 0 ? Math.min(w, Math.max(+p.goalKg, w * 0.85)) : w;
      protein = base * (p.goal === 'lose' ? 2.0 : 1.8);
    }
    if (!lifts) protein *= 0.85;

    var fat = Math.max(kcal * 0.25 / 9, w * 0.6);
    var carbs = Math.max(0, (kcal - protein * 4 - fat * 9) / 4);

    var out = {
      kcal: r(kcal, 50), protein: r(protein, 5), carbs: r(carbs, 5), fat: r(fat, 5),
      maint: r(maint, 50), bmr: Math.round(bmr), weeklyKg: Math.round(change * 100) / 100,
      method: lbm ? 'Katch-McArdle (lean mass)' : 'Mifflin-St Jeor'
    };
    return out;
  }

  var api = { suggest: suggest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FoodTargets = api;
})(typeof window !== 'undefined' ? window : globalThis);
