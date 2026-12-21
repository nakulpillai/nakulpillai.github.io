(function () {
  'use strict';

  var P = window.FoodParse;
  var S = window.FoodStats;
  var TG = window.FoodTargets;
  var KEY = 'foodlog.v1';
  var DEFAULTS = {
    settings: { max: 2000, warnAt: 90, protein: 120, carbs: 230, fat: 65, maint: 0 },
    entries: [],
    chat: [],
    days: {},
    status: {},
    setup: false,
    profile: {
      units: 'metric', sex: 'male', age: '', h1: '', h2: '', w: '', gw: '', bf: '',
      goal: 'lose', activity: 'moderate', training: '3-4', style: 'resistance', pace: 'moderate'
    }
  };
  var STEP = { max: 50, warnAt: 5, protein: 5, carbs: 5, fat: 5, maint: 50 };
  var MIN = { max: 500, warnAt: 50, protein: 0, carbs: 0, fat: 0, maint: 0 };
  var MAX = { max: 6000, warnAt: 100, protein: 400, carbs: 600, fat: 200, maint: 6000 };
  var TITLES = { chat: 'Chat', dash: 'Today', trends: 'Trends', settings: 'Settings', assess: 'Targets' };
  var LABEL = { kcal: 'Calories', p: 'Protein', c: 'Carbs', f: 'Fat' };
  var SHORT = { kcal: 'kcal', p: 'P', c: 'C', f: 'F' };
  var UNIT = { kcal: ' kcal', p: ' g', c: ' g', f: ' g' };
  // Metric colours for progress bars and summaries; charts use CHART for fat.
  var MC = { kcal: '#C0C0C0', p: '#16A34A', c: '#3B82F6', f: '#EAB308' };
  var FAT_CHART = '#A855F7';
  var PERIODS = [[7, '7D'], [14, '14D'], [30, '30D'], [60, '60D'], [90, '90D'], [0, 'All Time']];
  var MEAL_LABEL = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };
  var SRC_LABEL = { chat: 'Chat', voice: 'Voice', photo: 'Photo', manual: 'Manual' };

  var state = load();
  var pendingPhoto = null;
  var selectedDate = ymd(new Date());
  var editingId = null;
  var listening = false;
  var rec = null;
  var trend = { n: 7, metric: 'all', ma14: false, ma30: false, month: ymd(new Date()).slice(0, 7), sel: null };

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    title: $('title'), gear: $('gear'), back: $('back'),
    viewChat: $('view-chat'), viewDash: $('view-dash'), viewTrends: $('view-trends'), viewSettings: $('view-settings'),
    viewAssess: $('view-assess'), assess: $('assess-body'),
    trends: $('trends-body'),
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
  function today() { return ymd(new Date()); }
  function signed(v, unit) {
    var r = Math.round(v);
    return (r > 0 ? '+' : r < 0 ? '−' : '') + fmt(Math.abs(r)) + (unit || '');
  }
  function signedPct(v) {
    var r = Math.round(v * 10) / 10;
    return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(1) + '%';
  }
  function shortDate(s) {
    var d = ymdToDate(s);
    var o = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = '2-digit';
    return d.toLocaleDateString('en-US', o);
  }
  function targets() {
    var s = state.settings;
    return { kcal: s.max, p: s.protein, c: s.carbs, f: s.fat };
  }
  function allRecords() { return S.records(state, today()); }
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
          chat: s.chat || [],
          days: s.days || {},
          status: s.status || {},
          setup: !!s.setup,
          profile: Object.assign({}, DEFAULTS.profile, s.profile)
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
    var setup = state.setup ? '' :
      '<div class="b bot">Before tracking, set your daily targets: calories, protein, carbs, fat, and maintenance calories (optional).' +
      '<div class="pills"><a class="pill" href="#assess">Calculate targets</a><a class="pill" href="#settings">Set targets</a></div></div>';
    if (!state.chat.length) {
      el.messages.innerHTML = setup + '<div class="b bot">Type what you ate, e.g. 3 eggs and toast, or add calories: Chicken bowl 620 kcal.' +
        ' Paste daily records as Date kcal P C F Status, e.g. 2026-12-18 2350 180 250 70 Complete. Say dashboard for trends.</div>';
      return;
    }
    el.messages.innerHTML = setup + state.chat.map(function (m) {
      if (m.card) return '<div class="b bot card">' + recordCard(m) + '</div>';
      var img = m.photo ? '<img class="thumb" src="' + m.photo + '" alt="Meal photo">' : '';
      var txt = m.text ? '<div>' + esc(m.text) + '</div>' : '';
      return '<div class="b ' + (m.role === 'user' ? 'me' : 'bot') + '">' + img + txt + '</div>';
    }).join('');
    el.messages.scrollTop = el.messages.scrollHeight;
  }

  function meter(k, val, target) {
    var pct = target ? val / target * 100 : 0;
    return '<div class="mbar"><div class="mhead"><span><i class="dot" style="background:' + MC[k] + '"></i>' + LABEL[k] + '</span>' +
      '<span><b>' + fmt(val) + '</b> / ' + fmt(target) + UNIT[k] + ' · ' + Math.round(pct) + '%</span></div>' +
      '<div class="track"><i style="width:' + Math.min(100, pct) + '%;background:' + MC[k] + '"></i></div></div>';
  }

  // Snapshot of one day and the averages at the moment a record was pasted.
  function recordSnapshot(date) {
    var t = today();
    var recs = allRecords();
    var r = recs[date];
    var avgs = [[7, '7D'], [14, '14D'], [0, 'All']].map(function (x) {
      var sum = S.summary(S.period(recs, t, x[0]).done, state.settings);
      return { label: x[1], n: sum.n, avg: sum.avg };
    });
    return { date: date, status: r.status, day: { kcal: r.kcal, p: r.p, c: r.c, f: r.f }, target: targets(), avgs: avgs };
  }

  function recordCard(m) {
    var c = m.card;
    var html = '<div>' + esc(m.text) + '</div>' +
      '<div class="ctitle">' + esc(dateLabel(c.date)) + ' · ' + (c.status === 'complete' ? 'Complete' : 'Incomplete, not in averages') + '</div>' +
      S.METRICS.map(function (k) { return meter(k, c.day[k], c.target[k]); }).join('') +
      '<table class="mini"><tr><th></th><th>kcal</th><th>P</th><th>C</th><th>F</th></tr>' +
      c.avgs.map(function (a) {
        return '<tr><th>' + a.label + ' <small>' + a.n + 'd</small></th>' +
          (a.n ? S.METRICS.map(function (k) { return '<td>' + fmt(a.avg[k]) + '</td>'; }).join('')
               : '<td colspan="4" class="muted">No completed days</td>') + '</tr>';
      }).join('') + '</table>' +
      '<a class="pill" href="#trends">Full dashboard</a>';
    return html;
  }

  function submitRecords(text) {
    var lines = text.split(/\n/);
    say('user', lines.length > 4 ? lines.slice(0, 3).join('\n') + '\n… ' + (lines.length - 3) + ' more lines' : text);
    var t = today();
    var added = [], updated = [], bad = [];
    S.parseRecords(text).forEach(function (r) {
      if (!r.valid) { bad.push(r.date + ' is not a real date'); return; }
      if (r.date > t) { bad.push(r.date + ' is in the future'); return; }
      (state.days[r.date] ? updated : added).push(r.date);
      state.days[r.date] = { kcal: r.kcal, p: r.p, c: r.c, f: r.f, status: r.status };
    });
    if (!added.length && !updated.length) {
      say('bot', bad.length ? 'Not saved: ' + bad.join('; ') + '.' :
        'Could not read that. Use: Date kcal P C F Status, e.g. 2026-12-18 2350 180 250 70 Complete.');
      return false;
    }
    var parts = [];
    if (added.length) parts.push((added.length === 1 ? 'Added ' + added[0] : 'Added ' + added.length + ' days'));
    if (updated.length) parts.push((updated.length === 1 ? 'Updated ' + updated[0] : 'Updated ' + updated.length + ' days'));
    var msg = parts.join(', ') + '.' + (bad.length ? ' Skipped: ' + bad.join('; ') + '.' : '');
    var last = added.concat(updated).sort().pop();
    persist();
    state.chat.push({ role: 'bot', text: msg, card: recordSnapshot(last) });
    if (state.chat.length > 60) state.chat = state.chat.slice(-60);
    persist();
    renderChat();
    return true;
  }

  function setStatus(date, status) {
    if (state.days[date]) state.days[date].status = status;
    else {
      var dflt = date < today() ? 'complete' : 'open';
      if (status === dflt) delete state.status[date];
      else state.status[date] = status;
    }
    persist();
  }

  function exportCsv() {
    var blob = new Blob([S.csv(allRecords())], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'food-log-' + today() + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // Chat commands; returns true when the text was one.
  function command(text) {
    var cmd = text.toLowerCase().replace(/[.!]+$/, '').trim();
    if (/^(full |new |refresh )?dashboard$/.test(cmd)) {
      say('user', text);
      say('bot', 'Opening the dashboard.');
      location.hash = '#trends';
      return true;
    }
    if (/^(done|complete|day complete|close day|close today|mark (today|day) complete)$/.test(cmd)) {
      say('user', text);
      var r = allRecords()[today()];
      if (!r) { say('bot', 'Nothing logged today yet.'); return true; }
      setStatus(today(), 'complete');
      state.chat.push({ role: 'bot', text: 'Today marked complete.', card: recordSnapshot(today()) });
      persist();
      renderChat();
      return true;
    }
    if (/^export( csv)?$/.test(cmd)) {
      say('user', text);
      exportCsv();
      say('bot', 'Exported ' + Object.keys(allRecords()).length + ' days as CSV.');
      return true;
    }
    return false;
  }

  // Returns true when the meal was logged.
  function submit(raw, source) {
    var text = String(raw || '').trim();
    if (!text) {
      if (pendingPhoto) say('bot', 'Now add the name and calories.');
      return false;
    }
    if (command(text)) return true;
    if (S.looksLikeRecords(text)) return submitRecords(text);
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
    if (state.days[today]) say('bot', 'Note: a pasted record for today replaces logged meals in totals.');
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

  function grow() {
    el.text.style.height = 'auto';
    el.text.style.height = Math.min(140, el.text.scrollHeight) + 'px';
  }
  el.composer.addEventListener('submit', function (e) {
    e.preventDefault();
    if (submit(el.text.value, 'chat')) { el.text.value = ''; grow(); }
  });
  el.text.addEventListener('input', grow);
  el.text.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      el.composer.requestSubmit ? el.composer.requestSubmit() : el.composer.dispatchEvent(new Event('submit', { cancelable: true }));
    }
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
    var recs = allRecords();
    var r = recs[selectedDate];
    var t = r || { kcal: 0, p: 0, c: 0, f: 0 };
    el.title.textContent = selectedDate === today ? 'Today' : dateLabel(selectedDate);

    var left = max - t.kcal;
    var statusHtml;
    if (t.kcal > max) statusHtml = '<div class="status over">Over by ' + fmt(-left) + '</div>';
    else if (t.kcal >= max * s.warnAt / 100) statusHtml = '<div class="status">' + fmt(left) + ' left, close to max</div>';
    else statusHtml = '<div class="status">' + fmt(left) + ' left</div>';

    var days = [];
    for (var i = 6; i >= 0; i--) days.push(addDays(selectedDate, -i));
    var vals = days.map(function (d) { return recs[d] ? recs[d].kcal : 0; });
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
      statusHtml + dayState(r) +
      '<div class="macros">' +
        '<div><b>' + fmt(t.p) + ' g</b><span>Protein / ' + fmt(s.protein) + '</span></div>' +
        '<div><b>' + fmt(t.c) + ' g</b><span>Carbs / ' + fmt(s.carbs) + '</span></div>' +
        '<div><b>' + fmt(t.f) + ' g</b><span>Fat / ' + fmt(s.fat) + '</span></div>' +
      '</div>' +
      '<div class="week">' + week +
        '<div class="limit" style="bottom:' + limitBottom + 'px"></div></div>' +
      '<div class="list">' + rows + '</div>';
  }

  function dayState(r) {
    if (!r || selectedDate > today()) return '';
    var label = r.status === 'complete' ? 'Complete' : r.status === 'open' ? 'Open, not in trends yet' : 'Incomplete, not in trends';
    var btn = r.status === 'complete'
      ? '<button data-status="' + (selectedDate === today() ? 'open' : 'incomplete') + '">Reopen</button>'
      : '<button data-status="complete">Mark complete</button>';
    var pasted = r.source === 'import'
      ? '<div class="daystate"><span>Pasted record' + (state.entries.some(function (e) { return e.date === selectedDate; }) ? ', replaces logged meals' : '') +
        '</span><button data-remove="1">Remove</button></div>'
      : '';
    return '<div class="daystate"><span>' + label + '</span>' + btn + '</div>' + pasted;
  }

  el.dash.addEventListener('click', function (e) {
    var st = e.target.closest('[data-status]');
    if (st) { setStatus(selectedDate, st.dataset.status); renderDash(); return; }
    if (e.target.closest('[data-remove]')) {
      if (confirm('Remove the pasted record for ' + dateLabel(selectedDate) + '?')) {
        delete state.days[selectedDate];
        persist();
        renderDash();
      }
      return;
    }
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
    if (!state.setup) { state.setup = true; persist(); }
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* unknown */ }
    el.settings.innerHTML =
      settingRow('max', 'Calories per day', fmt(s.max)) +
      settingRow('warnAt', 'Warn at', s.warnAt + '%') +
      settingRow('protein', 'Protein (minimum)', s.protein + ' g') +
      settingRow('carbs', 'Carbs', s.carbs + ' g') +
      settingRow('fat', 'Fat', s.fat + ' g') +
      settingRow('maint', 'Maintenance', s.maint ? fmt(s.maint) : 'Off') +
      '<div class="set"><div>Time zone</div><div class="muted">' + esc(tz || 'Device time') + '</div></div>' +
      '<div class="set"><div>Suggested targets</div><a class="pill" href="#assess">Calculate</a></div>' +
      '<div class="set"><div>Daily records</div><button class="pill" data-export="1">Export CSV</button></div>';
  }

  el.settings.addEventListener('click', function (e) {
    if (e.target.closest('[data-export]')) { exportCsv(); return; }
    var b = e.target.closest('[data-key]');
    if (!b) return;
    var k = b.dataset.key;
    var v = state.settings[k] + (+b.dataset.dir) * STEP[k];
    // Maintenance starts from the calorie target when turned on.
    if (k === 'maint' && state.settings.maint === 0 && +b.dataset.dir > 0) v = state.settings.max;
    if (k === 'maint' && v > 0 && v < MIN.max) v = 0;
    state.settings[k] = Math.min(MAX[k], Math.max(MIN[k], v));
    persist();
    renderSettings();
  });

  /* ---------- trends ---------- */

  function chips(attr, items, active) {
    return '<div class="chips">' + items.map(function (x) {
      return '<button data-' + attr + '="' + x[0] + '" class="chip' + (x[0] === active || x[2] ? ' on' : '') + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }

  function sec(title, body) {
    return '<section class="sec"><h2>' + title + '</h2>' + body + '</section>';
  }

  function barColor(k, v) {
    var s = state.settings;
    if (k === 'kcal') return S.CATS[S.category(v, s.max)].color;
    if (k === 'p') return v >= s.protein ? MC.p : MC.kcal;
    if (k === 'c') return MC.c;
    return FAT_CHART;
  }

  function niceMax(v) {
    if (v <= 0) return 10;
    var m = Math.pow(10, Math.floor(Math.log10(v)));
    var steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) if (steps[i] * m >= v) return steps[i] * m;
    return 10 * m;
  }

  function axisNum(v) { return v >= 1000 ? (Math.round(v / 100) / 10) + 'k' : String(Math.round(v)); }

  function linePath(pts) {
    var d = '', pen = false;
    pts.forEach(function (p) {
      if (p == null) { pen = false; return; }
      d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
      pen = true;
    });
    return d;
  }

  function chart(k, per, recs, sum, W) {
    var H = 180, L = 34, R = 6, T = 14, B = 22;
    var pw = W - L - R, ph = H - T - B;
    var days = per.days, n = days.length, slot = pw / n;
    var bw = Math.max(1, Math.min(slot * 0.72, 30));
    var target = sum.target[k];
    var vals = days.map(function (d) { var r = recs[d]; return r && r.status === 'complete' ? r[k] : null; });
    var lines = [[7, 'ma7']];
    if (trend.ma14) lines.push([14, 'ma14']);
    if (trend.ma30) lines.push([30, 'ma30']);
    var mas = lines.map(function (l) { return days.map(function (d) { return S.movingAvg(recs, d, l[0], k); }); });
    var peak = target;
    vals.concat.apply(vals, mas).forEach(function (v) { if (v != null && v > peak) peak = v; });
    var yMax = niceMax(peak * 1.08);
    var y = function (v) { return T + ph - v / yMax * ph; };
    var x = function (i) { return L + i * slot + slot / 2; };

    var g = '';
    [0, yMax / 2, yMax].forEach(function (v) {
      g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/>' +
        '<text class="ax" x="' + (L - 5) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + axisNum(v) + '</text>';
    });
    vals.forEach(function (v, i) {
      if (v == null) {
        if (per.first && days[i] >= per.first) {
          g += '<rect x="' + (x(i) - bw / 2) + '" y="' + (y(0) - 2) + '" width="' + bw + '" height="2" fill="' + S.MISSING + '"><title>' + days[i] + ': missing</title></rect>';
        }
        return;
      }
      var top = y(v);
      g += '<rect x="' + (x(i) - bw / 2).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0.5, y(0) - top).toFixed(1) +
        '" rx="' + Math.min(3, bw / 4) + '" fill="' + barColor(k, v) + '"><title>' + days[i] + ': ' + fmt(v) + UNIT[k] + '</title></rect>';
      if (slot >= 24) g += '<text class="val" x="' + x(i) + '" y="' + (top - 3) + '" text-anchor="middle">' + Math.round(v) + '</text>';
    });
    g += '<line class="tgt" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(target) + '" y2="' + y(target) + '"/>';
    mas.forEach(function (arr, li) {
      g += '<path class="ma ' + lines[li][1] + '" d="' + linePath(arr.map(function (v, i) { return v == null ? null : [x(i), y(v)]; })) + '"/>';
    });
    var step = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 46))));
    for (var i = n - 1; i >= 0; i -= step) {
      g += '<text class="ax" x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(shortDate(days[i])) + '</text>';
    }

    var last = function (arr) { for (var j = arr.length - 1; j >= 0; j--) if (arr[j] != null) return arr[j]; return null; };
    var stats = ['Avg ' + (sum.n ? fmt(sum.avg[k]) : '—')].concat(lines.map(function (l, li) {
      var v = last(mas[li]);
      return l[0] + 'D ' + (v == null ? '—' : fmt(v));
    }));
    var swatch = k === 'kcal' ? S.CATS[1].color : k === 'p' ? MC.p : k === 'c' ? MC.c : FAT_CHART;
    var legend = '<div class="legend">' +
      '<span><i class="sw" style="background:' + swatch + '"></i>Daily' + (k === 'p' ? ' (grey below min)' : k === 'kcal' ? ' (by category)' : '') + '</span>' +
      '<span><i class="ln tgt"></i>Target ' + fmt(target) + '</span>' +
      lines.map(function (l) { return '<span><i class="ln ' + l[1] + '"></i>' + l[0] + 'D avg</span>'; }).join('') + '</div>';
    return '<div class="chart"><div class="chead"><b>' + LABEL[k] + '</b><span>' + stats.join(' · ') + UNIT[k] + '</span></div>' +
      '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + LABEL[k] + ' per day">' + g + '</svg>' +
      legend + '</div>';
  }

  function calendar(recs, per) {
    var s = state.settings, t = today();
    var first = S.toDate(trend.month + '-01');
    var offset = (first.getDay() + 6) % 7;
    var dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    var cells = '';
    for (var i = 0; i < offset; i++) cells += '<span></span>';
    for (var dd = 1; dd <= dim; dd++) {
      var d = trend.month + '-' + (dd < 10 ? '0' : '') + dd;
      var r = recs[d];
      var neutral = d > t || !per.first || d < per.first;
      var color = '', kc = '', ck = '';
      if (!neutral) {
        if (r && r.status === 'complete') {
          color = S.CATS[S.category(r.kcal, s.max)].color;
          if (r.p >= s.protein) ck = '<span class="ck">✓</span>';
        } else color = S.MISSING;
        if (r) kc = '<span class="kc">' + Math.round(r.kcal) + '</span>';
      }
      cells += '<button class="tile' + (neutral ? ' neutral' : '') + (d === trend.sel ? ' sel' : '') + '" data-day="' + d + '"' +
        (color ? ' style="--c:' + color + '"' : '') + '><span class="dn">' + dd + '</span>' + kc + ck + '</button>';
    }
    var title = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    var legend = '<div class="legend">' + S.CATS.map(function (c) {
      return '<span><i class="sw" style="background:' + c.color + '"></i>' + c.label + ' ' + c.range + '</span>';
    }).join('') + '<span><i class="sw" style="background:' + S.MISSING + '"></i>Missing or incomplete</span>' +
      '<span><b class="ck">✓</b> Protein minimum met</span></div>';
    return '<div class="calnav"><button data-cal="-1" aria-label="Previous month">‹</button><span>' + title + '</span>' +
      '<button data-cal="1" aria-label="Next month">›</button></div>' +
      '<div class="cal">' + ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(function (w) { return '<span class="wd">' + w + '</span>'; }).join('') + cells + '</div>' +
      legend + dayDetail(recs);
  }

  function dayDetail(recs) {
    if (!trend.sel) return '';
    var d = trend.sel, r = recs[d], tg = targets();
    var status = !r ? (d > today() ? 'Future' : 'No record') : r.status === 'complete' ? 'Complete' : r.status === 'open' ? 'Open' : 'Incomplete';
    var rows = r ? S.METRICS.map(function (k) {
      return '<div class="drow"><span><i class="dot" style="background:' + MC[k] + '"></i>' + LABEL[k] + '</span>' +
        '<b>' + fmt(r[k]) + ' / ' + fmt(tg[k]) + UNIT[k] + '</b><span class="muted">' + signed(r[k] - tg[k]) + '</span></div>';
    }).join('') : '';
    return '<div class="detail"><div class="dhead"><b>' + esc(dateLabel(d)) + '</b><span class="muted">' + status + '</span></div>' + rows +
      (d <= today() ? '<button class="pill" data-open="' + d + '">Open day</button>' : '') + '</div>';
  }

  function diffs(sum) {
    var rows = [
      ['kcal', 'Calories, daily avg', sum.diff.kcal, ' kcal', sum.diffPct.kcal],
      ['kcal', 'Calories, cumulative', sum.cumDiff, ' kcal', sum.cumDiffPct],
      ['p', 'Protein, daily avg', sum.diff.p, ' g', sum.diffPct.p],
      ['c', 'Carbs, daily avg', sum.diff.c, ' g', sum.diffPct.c],
      ['f', 'Fat, daily avg', sum.diff.f, ' g', sum.diffPct.f]
    ];
    return rows.map(function (x) {
      return '<div class="drow"><span><i class="dot" style="background:' + MC[x[0]] + '"></i>' + x[1] + '</span>' +
        '<b>' + signed(x[2], x[3]) + '</b><span class="muted">' + signedPct(x[4]) + '</span></div>';
    }).join('');
  }

  function distribution(sum) {
    var bar = '<div class="stack">' + S.CATS.map(function (c, i) {
      return sum.cats[i] ? '<i style="flex:' + sum.cats[i] + ';background:' + c.color + '"></i>' : '';
    }).join('') + '</div>';
    return bar + S.CATS.map(function (c, i) {
      return '<div class="drow"><span><i class="dot" style="background:' + c.color + '"></i>' + c.label + ' <span class="muted">' + c.range + '</span></span>' +
        '<b>' + sum.cats[i] + ' d</b><span class="muted">' + (sum.n ? (sum.cats[i] / sum.n * 100).toFixed(1) : '0.0') + '%</span></div>';
    }).join('');
  }

  function table(recs, per, sum) {
    var cell = function (k, v) { return '<td><i class="dot" style="background:' + barColor(k, v) + '"></i>' + fmt(v) + '</td>'; };
    var body = per.days.filter(function (d) { return per.first && d >= per.first; }).map(function (d) {
      var r = recs[d];
      if (r && r.status === 'complete') {
        return '<tr><th>' + esc(shortDate(d)) + '</th>' + S.METRICS.map(function (k) { return cell(k, r[k]); }).join('') + '</tr>';
      }
      var why = !r ? 'Missing' : r.status === 'open' ? 'Open' : 'Incomplete';
      return '<tr class="miss"><th>' + esc(shortDate(d)) + '</th><td colspan="4">' + why + '</td></tr>';
    }).join('');
    var foot = sum.n ? [
      ['Average', S.METRICS.map(function (k) { return '<td>' + fmt(sum.avg[k]) + '</td>'; })],
      ['Target', S.METRICS.map(function (k) { return '<td>' + fmt(sum.target[k]) + '</td>'; })],
      ['Difference', S.METRICS.map(function (k) { return '<td>' + signed(sum.diff[k]) + '</td>'; })],
      ['% of target', S.METRICS.map(function (k) { return '<td>' + Math.round(sum.pct[k]) + '%</td>'; })]
    ].map(function (r) { return '<tr><th>' + r[0] + '</th>' + r[1].join('') + '</tr>'; }).join('') : '';
    return '<table class="tbl"><thead><tr><th>Date</th><th>kcal</th><th>P</th><th>C</th><th>F</th></tr></thead>' +
      '<tbody>' + (body || '<tr class="miss"><td colspan="5">No records</td></tr>') + '</tbody><tfoot>' + foot + '</tfoot></table>';
  }

  function renderTrends() {
    var t = today(), s = state.settings;
    var recs = allRecords();
    var per = S.period(recs, t, trend.n);
    var sum = S.summary(per.done, s);
    var W = Math.max(260, (el.trends.clientWidth || 382) - 48);
    var shownStart = per.first && per.start < per.first ? per.first : per.start;
    var html = chips('n', PERIODS, trend.n) +
      '<div class="range">' + esc(shortDate(shownStart)) + ' – ' + esc(shortDate(t)) + ' · ' + sum.n + ' completed day' + (sum.n === 1 ? '' : 's') + '</div>';
    if (!per.first) {
      el.trends.innerHTML = html + '<div class="empty">No records yet. Log meals or paste daily records in Chat.</div>';
      return;
    }
    var none = '<div class="empty">No completed days in this period.</div>';
    html += sec('Average daily intake', sum.n ? S.METRICS.map(function (k) { return meter(k, sum.avg[k], sum.target[k]); }).join('') : none);
    if (s.maint > 0 && sum.n) {
      var card = function (label, v, unit) {
        var r = Math.round(v);
        return '<div class="stat"><span>' + label + ' ' + (r < 0 ? 'surplus' : 'deficit') + '</span><b>' + fmt(Math.abs(r)) + '</b><small>' + unit + '</small></div>';
      };
      html += sec('Estimated calorie deficit', '<div class="stats">' + card('Daily', sum.deficit, 'kcal / day vs ' + fmt(s.maint)) +
        card('Cumulative', sum.cumDeficit, 'kcal over ' + sum.n + ' days') + '</div>');
    }
    html += sec('Calorie calendar', calendar(recs, per));
    var metrics = trend.metric === 'all' ? S.METRICS : [trend.metric];
    html += sec('Daily charts',
      chips('metric', [['all', 'All'], ['kcal', 'Calories'], ['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']], trend.metric) +
      '<div class="chips"><button class="chip on" disabled>7D</button>' +
      '<button class="chip' + (trend.ma14 ? ' on' : '') + '" data-ma="ma14">+14D</button>' +
      '<button class="chip' + (trend.ma30 ? ' on' : '') + '" data-ma="ma30">+30D</button></div>' +
      metrics.map(function (k) { return chart(k, per, recs, sum, W); }).join(''));
    html += sec('Target differences', sum.n ? diffs(sum) : none);
    html += sec('Calorie distribution', sum.n ? distribution(sum) : none);
    html += sec('Daily records', table(recs, per, sum));
    el.trends.innerHTML = html;
  }

  el.trends.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b || b.disabled) return;
    var d = b.dataset;
    if (d.n != null) trend.n = +d.n;
    else if (d.metric) trend.metric = d.metric;
    else if (d.ma) trend[d.ma] = !trend[d.ma];
    else if (d.cal) {
      var m = S.toDate(trend.month + '-01');
      m.setMonth(m.getMonth() + +d.cal);
      trend.month = ymd(m).slice(0, 7);
    } else if (d.day) trend.sel = trend.sel === d.day ? null : d.day;
    else if (d.open) { selectedDate = d.open; location.hash = '#dash'; return; }
    else return;
    var y = el.viewTrends.scrollTop;
    renderTrends();
    el.viewTrends.scrollTop = y;
  });

  /* ---------- target assessment ---------- */

  var ASSESS_OPTS = {
    sex: [['male', 'Male'], ['female', 'Female']],
    goal: [['lose', 'Lose fat, keep muscle'], ['maintain', 'Maintain'], ['gain', 'Build muscle']],
    activity: [['sedentary', 'Sedentary'], ['light', 'Lightly active'], ['moderate', 'Moderately active'], ['very', 'Very active']],
    training: [['0', 'None'], ['1-2', '1–2 days'], ['3-4', '3–4 days'], ['5+', '5+ days']],
    style: [['resistance', 'Resistance'], ['mixed', 'Mixed'], ['cardio', 'Cardio'], ['none', 'None']],
    pace: [['gentle', 'Gentle'], ['moderate', 'Moderate'], ['aggressive', 'Aggressive']],
    units: [['metric', 'kg, cm'], ['imperial', 'lb, ft in']]
  };

  function profileMetric(pr) {
    var imp = pr.units === 'imperial';
    return {
      sex: pr.sex, age: +pr.age, goal: pr.goal, activity: pr.activity, training: pr.training,
      style: pr.style, pace: pr.pace, bodyFat: +pr.bf || 0,
      heightCm: imp ? ((+pr.h1 || 0) * 12 + (+pr.h2 || 0)) * 2.54 : +pr.h1,
      weightKg: imp ? +pr.w * 0.45359237 : +pr.w,
      goalKg: imp ? +pr.gw * 0.45359237 : +pr.gw
    };
  }

  function assessResult() {
    var res = TG.suggest(profileMetric(state.profile));
    if (res.error) return '<div class="empty">' + res.error + '</div>';
    var imp = state.profile.units === 'imperial';
    var wk = imp ? res.weeklyKg / 0.45359237 : res.weeklyKg;
    var rate = res.weeklyKg === 0 ? 'Maintain weight' :
      'About ' + (wk > 0 ? '+' : '−') + Math.abs(Math.round(wk * 10) / 10).toFixed(1) + (imp ? ' lb' : ' kg') + ' a week';
    var s = state.settings;
    var row = function (label, val, cur, unit) {
      return '<div class="drow"><span>' + label + '</span><b>' + fmt(val) + unit + '</b><span class="muted">now ' + (cur ? fmt(cur) + unit : 'Off') + '</span></div>';
    };
    return '<div class="detail">' +
      row('Calories', res.kcal, s.max, ' kcal') +
      row('Protein (min)', res.protein, s.protein, ' g') +
      row('Carbs', res.carbs, s.carbs, ' g') +
      row('Fat', res.fat, s.fat, ' g') +
      row('Maintenance', res.maint, s.maint, ' kcal') +
      '<div class="note">' + rate + '. Resting ' + fmt(res.bmr) + ' kcal (' + res.method + '). Estimates: adjust after 2–3 weeks of records.</div>' +
      '<button class="pill primary" data-apply="1">Use these targets</button></div>';
  }

  function renderAssess() {
    var pr = state.profile, imp = pr.units === 'imperial';
    var sel = function (k, label) {
      return '<label>' + label + '<select data-f="' + k + '">' + ASSESS_OPTS[k].map(function (o) {
        return '<option value="' + o[0] + '"' + (pr[k] === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>';
    };
    var num = function (k, label, ph) {
      return '<label>' + label + '<input data-f="' + k + '" type="number" inputmode="decimal" min="0" value="' + esc(pr[k]) + '" placeholder="' + (ph || '') + '"></label>';
    };
    el.assess.innerHTML = '<div class="form">' +
      '<div class="row2">' + sel('units', 'Units') + sel('sex', 'Sex') + '</div>' +
      '<div class="row2">' + num('age', 'Age') +
        (imp ? num('h1', 'Height ft') + num('h2', 'in') : num('h1', 'Height cm')) + '</div>' +
      '<div class="row2">' + num('w', 'Weight ' + (imp ? 'lb' : 'kg')) + num('gw', 'Goal ' + (imp ? 'lb' : 'kg')) + num('bf', 'Body fat %', 'optional') + '</div>' +
      sel('goal', 'Goal') +
      '<div class="row2">' + sel('activity', 'Daily activity') + sel('training', 'Training') + '</div>' +
      '<div class="row2">' + sel('style', 'Training style') + sel('pace', 'Pace') + '</div>' +
      '</div><div id="assess-result">' + assessResult() + '</div>';
  }

  function onAssessInput(e) {
    var f = e.target.dataset && e.target.dataset.f;
    if (!f) return;
    var pr = state.profile;
    if (f === 'units' && e.target.value !== pr.units) {
      // Convert what is already typed so switching units keeps the numbers.
      var m = profileMetric(pr), toImp = e.target.value === 'imperial', r1 = function (n) { return n ? String(Math.round(n * 10) / 10) : ''; };
      if (toImp) {
        var inch = m.heightCm / 2.54;
        pr.h1 = m.heightCm ? String(Math.floor(inch / 12)) : ''; pr.h2 = m.heightCm ? String(Math.round(inch % 12)) : '';
        pr.w = r1(m.weightKg / 0.45359237); pr.gw = r1(m.goalKg / 0.45359237);
      } else {
        pr.h1 = r1(m.heightCm); pr.h2 = ''; pr.w = r1(m.weightKg); pr.gw = r1(m.goalKg);
      }
      pr.units = e.target.value;
      persist();
      renderAssess();
      return;
    }
    pr[f] = e.target.value;
    persist();
    $('assess-result').innerHTML = assessResult();
  }
  el.assess.addEventListener('input', onAssessInput);
  el.assess.addEventListener('change', onAssessInput);

  el.assess.addEventListener('click', function (e) {
    if (!e.target.closest('[data-apply]')) return;
    var res = TG.suggest(profileMetric(state.profile));
    if (res.error) return;
    var s = state.settings;
    var clamp = function (k, v) { return Math.min(MAX[k], Math.max(MIN[k], v)); };
    s.max = clamp('max', res.kcal);
    s.protein = clamp('protein', res.protein);
    s.carbs = clamp('carbs', res.carbs);
    s.fat = clamp('fat', res.fat);
    s.maint = clamp('maint', res.maint);
    state.setup = true;
    persist();
    say('bot', 'Targets set: ' + fmt(s.max) + ' kcal / P ' + s.protein + ' g / C ' + s.carbs + ' g / F ' + s.fat + ' g. Maintenance ' + fmt(s.maint) + ' kcal.');
    location.hash = '#settings';
  });

  /* ---------- routing ---------- */

  function route() {
    var name = (location.hash || '#chat').slice(1);
    if (!TITLES[name]) name = 'chat';
    el.viewChat.hidden = name !== 'chat';
    el.viewDash.hidden = name !== 'dash';
    el.viewTrends.hidden = name !== 'trends';
    el.viewSettings.hidden = name !== 'settings';
    el.viewAssess.hidden = name !== 'assess';
    el.fab.hidden = name !== 'dash';
    el.gear.hidden = name === 'settings' || name === 'assess';
    el.back.hidden = name !== 'settings' && name !== 'assess';
    el.back.setAttribute('href', name === 'assess' ? '#settings' : '#chat');
    document.querySelectorAll('.tab').forEach(function (a) {
      a.classList.toggle('active', a.dataset.tab === name);
    });
    if (name === 'chat') { el.title.textContent = 'Chat'; renderChat(); }
    if (name === 'dash') renderDash();
    if (name === 'trends') { el.title.textContent = 'Trends'; renderTrends(); }
    if (name === 'settings') { el.title.textContent = 'Settings'; renderSettings(); }
    if (name === 'assess') { el.title.textContent = 'Targets'; renderAssess(); }
  }

  window.addEventListener('hashchange', route);
  // Charts are drawn to the screen width; redraw only when the width changes
  // (scrolling on phones resizes the height as toolbars hide).
  var resizeT, lastW = window.innerWidth;
  window.addEventListener('resize', function () {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    clearTimeout(resizeT);
    resizeT = setTimeout(function () {
      if (el.viewTrends.hidden) return;
      var y = el.viewTrends.scrollTop;
      renderTrends();
      el.viewTrends.scrollTop = y;
    }, 150);
  });

  route();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* offline install is optional */ });
  }
})();
