(function () {
  'use strict';

  var P = window.FoodParse;
  var KEY = 'foodlog.v1';
  var DEFAULTS = {
    settings: { max: 2000, warnAt: 90, protein: 120, carbs: 230, fat: 65 },
    entries: [],
    chat: []
  };
  var STEP = { max: 50, warnAt: 5, protein: 5, carbs: 5, fat: 5 };
  var MIN = { max: 500, warnAt: 50, protein: 0, carbs: 0, fat: 0 };
  var MAX = { max: 6000, warnAt: 100, protein: 400, carbs: 600, fat: 200 };
  var TITLES = { chat: 'Chat', dash: 'Today', settings: 'Settings' };
  var MEAL_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };
  var SRC_LABEL = { chat: 'Chat', voice: 'Voice', photo: 'Photo', manual: 'Manual' };

  var state = load();
  var pendingPhoto = null;
  var selectedDate = ymd(new Date());
  var editingId = null;
  var listening = false;
  var rec = null;

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    title: $('title'), gear: $('gear'), back: $('back'),
    viewChat: $('view-chat'), viewDash: $('view-dash'), viewSettings: $('view-settings'),
    messages: $('messages'), composer: $('composer'), text: $('text'), mic: $('mic'), photo: $('photo'),
    dash: $('dash-body'), fab: $('fab'), settings: $('settings-body'),
    tabs: $('tabs'), dlg: $('edit'), dlgTitle: $('edit-title'), form: $('edit-form'),
    fName: $('f-name'), fKcal: $('f-kcal'), fP: $('f-p'), fC: $('f-c'), fF: $('f-f'), fMeal: $('f-meal'),
    save: $('edit-save'), del: $('edit-del'), cancel: $('edit-cancel')
  };

  /* ---------- helpers ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function ymdToDate(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(s, n) { var d = ymdToDate(s); d.setDate(d.getDate() + n); return ymd(d); }
  function hm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmt(n) { return Math.round(n || 0).toLocaleString('en-US'); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function mealFor(d) {
    var h = d.getHours();
    return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : 'dinner';
  }
  function dateLabel(s) {
    return ymdToDate(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  /* ---------- storage ---------- */

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s) {
        return {
          settings: Object.assign({}, DEFAULTS.settings, s.settings),
          entries: s.entries || [],
          chat: s.chat || []
        };
      }
    } catch (e) { /* fall through to defaults */ }
    return JSON.parse(JSON.stringify(DEFAULTS));
  }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      // Storage is full: drop photos so the numbers still save.
      state.chat.forEach(function (m) { m.photo = null; });
      state.entries.forEach(function (x) { x.photo = null; });
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) { /* give up quietly */ }
    }
  }

  function totalsFor(date) {
    return state.entries
      .filter(function (e) { return e.date === date; })
      .reduce(function (a, e) {
        return { kcal: a.kcal + e.kcal, p: a.p + e.p, c: a.c + e.c, f: a.f + e.f };
      }, { kcal: 0, p: 0, c: 0, f: 0 });
  }

  function addEntry(d) {
    var now = new Date();
    var entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: d.date || ymd(now),
      time: d.time || hm(now),
      meal: d.meal || mealFor(now),
      name: d.name,
      kcal: d.kcal,
      p: d.p || 0,
      c: d.c || 0,
      f: d.f || 0,
      source: d.source || 'manual',
      est: !!d.est,
      edited: false,
      photo: d.photo || null
    };
    state.entries.push(entry);
    persist();
    return entry;
  }

  /* ---------- chat ---------- */

  function say(role, text, photo) {
    state.chat.push({ role: role, text: text || '', photo: photo || null });
    if (state.chat.length > 60) state.chat = state.chat.slice(-60);
    persist();
    renderChat();
  }

  function renderChat() {
    if (!state.chat.length) {
      el.messages.innerHTML = '<div class="b bot">Type what you ate, e.g. 3 eggs and toast, or add calories: Chicken bowl 620 kcal.</div>';
      return;
    }
    el.messages.innerHTML = state.chat.map(function (m) {
      var img = m.photo ? '<img class="thumb" src="' + m.photo + '" alt="Meal photo">' : '';
      var txt = m.text ? '<div>' + esc(m.text) + '</div>' : '';
      return '<div class="b ' + (m.role === 'user' ? 'me' : 'bot') + '">' + img + txt + '</div>';
    }).join('');
    el.messages.scrollTop = el.messages.scrollHeight;
  }

  // Returns true when the meal was logged.
  function submit(raw, source) {
    var text = String(raw || '').trim();
    if (!text) {
      if (pendingPhoto) say('bot', 'Now add the name and calories.');
      return false;
    }
    say('user', text);
    var res = P.parseEntry(text);
    if (res.error) {
      say('bot', res.error);
      return false;
    }
    var photo = pendingPhoto;
    pendingPhoto = null;
    var today = ymd(new Date());
    addEntry({
      name: res.name, kcal: res.kcal, p: res.p, c: res.c, f: res.f, est: res.est,
      source: photo ? 'photo' : source, photo: photo, date: today
    });

    var t = totalsFor(today).kcal;
    var max = state.settings.max;
    var status;
    if (t > max) status = 'Over by ' + fmt(t - max) + '.';
    else if (t >= max * state.settings.warnAt / 100) status = 'Close to max: ' + fmt(max - t) + ' left.';
    else status = fmt(max - t) + ' left today.';
    if (res.est) {
      var parts = res.items.map(function (x) {
        return (x.qty === 1 ? '' : x.qty + ' × ') + x.food + ' ' + fmt(x.kcal);
      }).join(', ');
      say('bot', 'Logged about ' + fmt(res.kcal) + ' kcal (' + parts + '). ' + status +
        ' Tap it in Today to adjust.');
    } else {
      say('bot', 'Logged ' + fmt(res.kcal) + ' kcal. ' + status);
    }
    return true;
  }

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var s = Math.min(1, 640 / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.round(img.width * s);
          c.height = Math.round(img.height * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.7));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  el.composer.addEventListener('submit', function (e) {
    e.preventDefault();
    if (submit(el.text.value, 'chat')) el.text.value = '';
  });

  el.photo.addEventListener('change', function () {
    var file = el.photo.files && el.photo.files[0];
    el.photo.value = '';
    if (!file) return;
    shrink(file).then(function (url) {
      pendingPhoto = url;
      say('user', '', url);
      say('bot', 'Name it and add calories, e.g. Chicken bowl 620 kcal P42 C58 F18.');
      el.text.focus();
    }).catch(function () {
      say('bot', 'Could not read that photo.');
    });
  });

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  el.mic.addEventListener('click', function () {
    if (!SR) {
      say('bot', 'Voice is not supported in this browser. Type instead.');
      return;
    }
    if (listening) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = function (ev) {
      var t = ev.results[0][0].transcript;
      el.text.value = t;
      if (submit(t, 'voice')) el.text.value = '';
    };
    rec.onend = rec.onerror = function () {
      listening = false;
      el.mic.classList.remove('on');
    };
    listening = true;
    el.mic.classList.add('on');
    rec.start();
  });

  /* ---------- dashboard ---------- */

  function renderDash() {
    var s = state.settings;
    var max = s.max;
    var today = ymd(new Date());
    var t = totalsFor(selectedDate);
    el.title.textContent = selectedDate === today ? 'Today' : dateLabel(selectedDate);

    var left = max - t.kcal;
    var statusHtml;
    if (t.kcal > max) statusHtml = '<div class="status over">Over by ' + fmt(-left) + '</div>';
    else if (t.kcal >= max * s.warnAt / 100) statusHtml = '<div class="status">' + fmt(left) + ' left, close to max</div>';
    else statusHtml = '<div class="status">' + fmt(left) + ' left</div>';

    var days = [];
    for (var i = 6; i >= 0; i--) days.push(addDays(selectedDate, -i));
    var vals = days.map(function (d) { return totalsFor(d).kcal; });
    var scale = Math.max(max, Math.max.apply(null, vals)) * 1.05;
    var week = days.map(function (d, idx) {
      var v = vals[idx];
      var cls = 'col' + (v > max ? ' over' : '') + (d === selectedDate ? ' sel' : '');
      var h = v / scale * 96;
      var letter = ymdToDate(d).toLocaleDateString('en-US', { weekday: 'narrow' });
      return '<button class="' + cls + '" data-date="' + d + '" aria-label="' + dateLabel(d) + ', ' + fmt(v) + ' kcal">' +
        '<div class="bar2" style="height:' + h + 'px"></div><span class="lbl">' + letter + '</span></button>';
    }).join('');
    var limitBottom = 24 + max / scale * 96;

    var list = state.entries
      .filter(function (e) { return e.date === selectedDate; })
      .sort(function (a, b) { return a.time < b.time ? -1 : 1; });
    var rows = list.map(function (e) {
      var src = e.edited ? 'Edited' : e.est ? 'Estimate' : SRC_LABEL[e.source];
      return '<button class="row" data-id="' + e.id + '"><div><div>' + esc(e.name) + '</div>' +
        '<small>' + MEAL_LABEL[e.meal] + ' · ' + e.time + ' · ' + src + '</small>' +
        '<small>P ' + fmt(e.p) + ' · C ' + fmt(e.c) + ' · F ' + fmt(e.f) + ' g</small></div>' +
        '<b>' + fmt(e.kcal) + '</b></button>';
    }).join('') || '<div class="empty">Nothing logged</div>';

    el.dash.innerHTML =
      '<div class="datenav">' +
        '<button data-step="-1" aria-label="Previous day">‹</button>' +
        '<span>' + (selectedDate === today ? 'Today' : dateLabel(selectedDate)) + '</span>' +
        '<button data-step="1" aria-label="Next day">›</button>' +
      '</div>' +
      '<div class="big">' + fmt(t.kcal) + '</div>' +
      '<div class="sub">of ' + fmt(max) + ' kcal</div>' +
      '<div class="bar' + (t.kcal > max ? ' over' : '') + '"><i style="width:' + Math.min(100, t.kcal / max * 100) + '%"></i></div>' +
      statusHtml +
      '<div class="macros">' +
        '<div><b>' + fmt(t.p) + ' g</b><span>Protein / ' + fmt(s.protein) + '</span></div>' +
        '<div><b>' + fmt(t.c) + ' g</b><span>Carbs / ' + fmt(s.carbs) + '</span></div>' +
        '<div><b>' + fmt(t.f) + ' g</b><span>Fat / ' + fmt(s.fat) + '</span></div>' +
      '</div>' +
      '<div class="week">' + week +
        '<div class="limit" style="bottom:' + limitBottom + 'px"></div></div>' +
      '<div class="list">' + rows + '</div>';
  }

  el.dash.addEventListener('click', function (e) {
    var step = e.target.closest('[data-step]');
    if (step) { selectedDate = addDays(selectedDate, +step.dataset.step); renderDash(); return; }
    var day = e.target.closest('[data-date]');
    if (day) { selectedDate = day.dataset.date; renderDash(); return; }
    var row = e.target.closest('[data-id]');
    if (row) openEdit(row.dataset.id);
  });

  el.fab.addEventListener('click', function () { openEdit(null); });

  /* ---------- edit dialog ---------- */

  function openEdit(id) {
    editingId = id;
    var e = id ? state.entries.find(function (x) { return x.id === id; }) : null;
    var d = e || { name: '', kcal: '', p: '', c: '', f: '', meal: mealFor(new Date()) };
    el.dlgTitle.textContent = e ? 'Edit meal' : 'New meal';
    el.fName.value = d.name;
    el.fKcal.value = d.kcal;
    el.fP.value = d.p;
    el.fC.value = d.c;
    el.fF.value = d.f;
    el.fMeal.value = d.meal;
    el.del.hidden = !e;
    el.dlg.showModal();
  }

  el.save.addEventListener('click', function () {
    var name = el.fName.value.trim();
    var kcal = parseFloat(el.fKcal.value);
    if (!name || isNaN(kcal) || kcal < 0) {
      var bad = name ? el.fKcal : el.fName;
      bad.setCustomValidity(name ? 'Add calories' : 'Add a name');
      bad.reportValidity();
      bad.addEventListener('input', function clear() {
        bad.setCustomValidity('');
        bad.removeEventListener('input', clear);
      });
      return;
    }
    var data = {
      name: name,
      kcal: Math.round(kcal),
      p: parseFloat(el.fP.value) || 0,
      c: parseFloat(el.fC.value) || 0,
      f: parseFloat(el.fF.value) || 0,
      meal: el.fMeal.value
    };
    var e = editingId && state.entries.find(function (x) { return x.id === editingId; });
    if (e) {
      Object.assign(e, data, { edited: true, est: false });
      persist();
    } else {
      addEntry(Object.assign({ source: 'manual', date: selectedDate, time: hm(new Date()) }, data));
    }
    el.dlg.close();
    renderDash();
  });

  el.del.addEventListener('click', function () {
    state.entries = state.entries.filter(function (x) { return x.id !== editingId; });
    persist();
    el.dlg.close();
    renderDash();
  });

  el.cancel.addEventListener('click', function () { el.dlg.close(); });

  /* ---------- settings ---------- */

  function settingRow(key, label, val) {
    return '<div class="set"><div>' + label + '</div><div class="stepper">' +
      '<button data-key="' + key + '" data-dir="-1" aria-label="Decrease ' + label + '">−</button>' +
      '<div class="val">' + val + '</div>' +
      '<button data-key="' + key + '" data-dir="1" aria-label="Increase ' + label + '">+</button>' +
      '</div></div>';
  }

  function renderSettings() {
    var s = state.settings;
    el.settings.innerHTML =
      settingRow('max', 'Max per day', fmt(s.max)) +
      settingRow('warnAt', 'Warn at', s.warnAt + '%') +
      settingRow('protein', 'Protein', s.protein + ' g') +
      settingRow('carbs', 'Carbs', s.carbs + ' g') +
      settingRow('fat', 'Fat', s.fat + ' g');
  }

  el.settings.addEventListener('click', function (e) {
    var b = e.target.closest('[data-key]');
    if (!b) return;
    var k = b.dataset.key;
    var v = state.settings[k] + (+b.dataset.dir) * STEP[k];
    state.settings[k] = Math.min(MAX[k], Math.max(MIN[k], v));
    persist();
    renderSettings();
  });

  /* ---------- routing ---------- */

  function route() {
    var name = (location.hash || '#chat').slice(1);
    if (!TITLES[name]) name = 'chat';
    el.viewChat.hidden = name !== 'chat';
    el.viewDash.hidden = name !== 'dash';
    el.viewSettings.hidden = name !== 'settings';
    el.fab.hidden = name !== 'dash';
    el.gear.hidden = name === 'settings';
    el.back.hidden = name !== 'settings';
    document.querySelectorAll('.tab').forEach(function (a) {
      a.classList.toggle('active', a.dataset.tab === name);
    });
    if (name === 'chat') { el.title.textContent = 'Chat'; renderChat(); }
    if (name === 'dash') renderDash();
    if (name === 'settings') { el.title.textContent = 'Settings'; renderSettings(); }
  }

  window.addEventListener('hashchange', route);

  route();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline install is optional */ });
  }
})();
