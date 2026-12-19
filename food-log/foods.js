/* Common foods, per typical serving: [kcal, protein g, carbs g, fat g, serving].
   Rough averages, used when a meal is typed without calories. */
(function (root) {
  'use strict';

  var FOODS = {
    'egg':            [72, 6.3, 0.4, 4.8, '1 large'],
    'egg white':      [17, 3.6, 0.2, 0, '1 large'],
    'bread':          [80, 3, 14, 1, '1 slice'],
    'toast':          [80, 3, 14, 1, '1 slice'],
    'bagel':          [280, 11, 55, 1.5, '1 bagel'],
    'croissant':      [230, 5, 26, 12, '1 croissant'],
    'muffin':         [400, 6, 55, 17, '1 muffin'],
    'pancake':        [90, 2.5, 11, 4, '1 pancake'],
    'tortilla':       [140, 4, 24, 3.5, '1 tortilla'],
    'cereal':         [150, 3, 33, 1, '1 cup'],
    'oatmeal':        [158, 6, 27, 3, '1 cup cooked'],
    'rice':           [205, 4.3, 45, 0.4, '1 cup cooked'],
    'pasta':          [220, 8, 43, 1.3, '1 cup cooked'],
    'potato':         [160, 4, 37, 0.2, '1 medium'],
    'fries':          [365, 4, 48, 17, '1 medium serving'],
    'beans':          [225, 15, 40, 1, '1 cup'],
    'banana':         [105, 1.3, 27, 0.4, '1 medium'],
    'apple':          [95, 0.5, 25, 0.3, '1 medium'],
    'orange':         [62, 1.2, 15, 0.2, '1 medium'],
    'avocado':        [240, 3, 13, 22, '1 avocado'],
    'chicken breast': [280, 53, 0, 6, '1 breast'],
    'chicken':        [280, 53, 0, 6, '1 breast'],
    'salmon':         [310, 34, 0, 18, '1 fillet'],
    'tuna':           [120, 26, 0, 1, '1 can'],
    'steak':          [480, 56, 0, 28, '1 steak'],
    'bacon':          [43, 3, 0, 3.3, '1 slice'],
    'sausage':        [170, 7, 1, 15, '1 link'],
    'cheese':         [110, 7, 0, 9, '1 slice'],
    'butter':         [102, 0, 0, 11.5, '1 tbsp'],
    'peanut butter':  [95, 4, 3, 8, '1 tbsp'],
    'almonds':        [165, 6, 6, 14, '1 handful'],
    'milk':           [122, 8, 12, 5, '1 cup'],
    'yogurt':         [150, 8.5, 17, 4, '1 cup'],
    'greek yogurt':   [100, 17, 6, 0.7, '1 cup'],
    'protein shake':  [160, 25, 6, 3, '1 shake'],
    'coffee':         [2, 0, 0, 0, '1 cup'],
    'latte':          [190, 10, 19, 7, '1 medium'],
    'orange juice':   [110, 2, 26, 0.5, '1 glass'],
    'soda':           [140, 0, 39, 0, '1 can'],
    'beer':           [150, 2, 13, 0, '1 bottle'],
    'wine':           [125, 0, 4, 0, '1 glass'],
    'pizza':          [285, 12, 36, 10, '1 slice'],
    'burger':         [540, 25, 40, 29, '1 burger'],
    'sandwich':       [400, 20, 40, 15, '1 sandwich'],
    'cookie':         [80, 1, 10, 4, '1 cookie'],
    'chocolate':      [230, 3, 25, 13, '1 bar']
  };

  var api = { FOODS: FOODS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FoodTable = api;
})(typeof window !== 'undefined' ? window : globalThis);
