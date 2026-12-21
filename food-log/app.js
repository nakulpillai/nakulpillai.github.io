(function () {
  'use strict';

  var P = window.FoodParse;
  var S = window.FoodStats;
  var TG = window.FoodTargets;
  var L = window.FoodLibrary;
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
  var TITLES = {
    chat: 'Chat', dash: 'Today', trends: 'Trends', settings: 'Settings', assess: 'Targets',
    library: 'Library', lib: 'Library', libedit: 'Library', libhist: 'Index history'
  };
  var TAB_OF = { lib: 'library', libedit: 'library', libhist: 'library' };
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
    viewLibrary: $('view-library'), library: $('library-body'), restore: $('lib-restore'),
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
          profile: Object.assign({}, DEFAULTS.profile, s.profile),
          library: s.library || L.seed()
        };
      }
    } catch (e) { /* fall through to defaults */ }
    var fresh = JSON.parse(JSON.stringify(DEFAULTS));
    fresh.library = L.seed();
    return fresh;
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
      photo: d.photo || null,
      lib: d.lib || null,
      occ: d.lib ? (d.occ == null ? 1 : d.occ) : 0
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
    if (/^(library|refresh|index|refresh library|show library)$/.test(cmd)) {
      say('user', text); say('bot', 'Opening the library.'); location.hash = '#library'; return true;
    }
    if (cmd === 'expand') { say('user', text); location.hash = '#library/all'; return true; }
    var ex = cmd.match(/^expand\s+(.+)$/);
    if (ex) {
      say('user', text);
      var it = L.find(state.library, ex[1]);
      if (!it) { say('bot', ex[1] + ' is not in the library.'); return true; }
      location.hash = '#lib/' + it.id;
      return true;
    }
    if (/^(show )?index history$/.test(cmd)) { say('user', text); location.hash = '#libhist'; return true; }
    if (cmd === 'copy library') { say('user', text); copyLibrary(); return true; }
    if (/^export library$/.test(cmd)) { say('user', text); exportLibrary(); say('bot', 'Exported the library as CSV.'); return true; }
    if (/^(migrate|backup) library$/.test(cmd)) { say('user', text); backupLibrary(); say('bot', 'Saved a library backup file.'); return true; }
    var un = cmd.match(/^undo\s+(.+)$/);
    if (un) {
      say('user', text);
      var item = L.find(state.library, un[1]);
      var idx = -1;
      state.entries.forEach(function (e, i) { if (item && e.lib === item.id) idx = i; });
      if (idx < 0) { say('bot', 'No logged ' + un[1] + ' to undo.'); return true; }
      var gone = state.entries.splice(idx, 1)[0];
      persist();
      say('bot', 'Removed ' + gone.name + ' (' + fmt(gone.kcal) + ' kcal) from ' + dateLabel(gone.date) + '.');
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

  function leftLine(date) {
    if (state.days[date]) say('bot', 'Note: a pasted record for today replaces logged meals in totals.');
    var t = totalsFor(date).kcal;
    var max = state.settings.max;
    if (t > max) return 'Over by ' + fmt(t - max) + '.';
    if (t >= max * state.settings.warnAt / 100) return 'Close to max: ' + fmt(max - t) + ' left.';
    return fmt(max - t) + ' left today.';
  }

  // Meals that name saved library foods; other parts fall back to estimates.
  function submitLibrary(text, lp, source) {
    say('user', text);
    var items = lp.foods.slice();
    var unknown = [];
    lp.rest.forEach(function (seg) {
      var r = P.parseEntry(seg);
      if (r.error) unknown.push(seg);
      else items.push({ name: r.name, kcal: r.kcal, p: r.p, c: r.c, f: r.f, est: r.est });
    });
    if (unknown.length) {
      say('bot', 'I don\'t know ' + unknown.join(', ') + '. Add calories, e.g. ' + unknown[0] + ' 300 kcal, or add it to the Library.');
      return false;
    }
    var photo = pendingPhoto;
    pendingPhoto = null;
    var today = ymd(new Date());
    items.forEach(function (x, i) {
      addEntry({
        name: x.name, kcal: x.kcal, p: x.p, c: x.c, f: x.f, est: !!x.est, lib: x.lib, occ: x.occ,
        source: photo ? 'photo' : source, photo: i === 0 ? photo : null, date: today
      });
    });
    var total = items.reduce(function (a, x) { return a + x.kcal; }, 0);
    var parts = items.map(function (x) {
      return x.name + ' ' + fmt(x.kcal) + (x.lib ? ' (' + x.lib + (x.prov ? ', provisional' : '') + ')' : ' (estimate)');
    }).join(', ');
    say('bot', 'Logged ' + fmt(total) + ' kcal: ' + parts + '. ' + leftLine(today));
    return true;
  }

  function submitHistory(text) {
    say('user', text.split(/\n/).length > 4 ? text.split(/\n/).slice(0, 3).join('\n') + '\n…' : text);
    var added = 0, updated = 0, same = 0, bad = [];
    L.parseHistory(text).forEach(function (h) {
      if (!S.isDate(h.date) || h.date > today()) { bad.push(h.date); return; }
      if (!L.byId(state.library, h.id)) { bad.push(h.id + ' not in library'); return; }
      var k = h.date + '|' + h.id, cur = state.library.history[k];
      if (cur === h.n) same++;
      else { if (cur == null) added++; else updated++; state.library.history[k] = h.n; }
    });
    persist();
    say('bot', 'Index history: ' + added + ' added, ' + updated + ' corrected, ' + same + ' already recorded.' +
      (bad.length ? ' Skipped: ' + bad.join(', ') + '.' : ''));
    return true;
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
    if (/^\s*\d{4}-\d{2}-\d{2}[\t ,;]+fr-?\d/i.test(text)) return submitHistory(text);
    var explicit = /\d\s*(?:kcal|cal|calories)\b/i.test(text);
    if (!explicit) {
      var lp = L.parse(state.library, text);
      if (lp.foods.length) return submitLibrary(text, lp, source);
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

    var status = leftLine(today);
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
      var src = e.edited ? 'Edited' : e.lib ? 'Library ' + e.lib : e.est ? 'Estimate' : SRC_LABEL[e.source];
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

  /* ---------- library ---------- */

  var libQuery = '';

  function libStats() { return L.indexStats(state.library, state.entries, today()); }
  function n1(v) { return String(Math.round(v * 10) / 10); }
  function provMark(it, k) { return it.prov && it.prov[k] ? '*' : ''; }

  function macroLine(it) {
    return '<span><i class="dot" style="background:' + MC.p + '"></i>P ' + fmt(it.p) + ' (' + Math.round(L.proteinPct(it)) + '%)' + provMark(it, 'p') + '</span>' +
      '<span><i class="dot" style="background:' + MC.c + '"></i>C ' + fmt(it.c) + provMark(it, 'c') + '</span>' +
      '<span><i class="dot" style="background:' + MC.f + '"></i>F ' + fmt(it.f) + provMark(it, 'f') + '</span>';
  }

  function ingredientsTable(it) {
    if (!it.ingredients || !it.ingredients.length) return '';
    var rows = it.ingredients.map(function (x) {
      return '<tr><th>' + esc(x.name) + '<small>' + esc(x.qty || '') + '</small></th><td>' + n1(x.kcal) + '</td><td>' + n1(x.p) + '</td><td>' + n1(x.c) + '</td><td>' + n1(x.f) + '</td></tr>';
    }).join('');
    return '<table class="tbl ing"><thead><tr><th>Ingredient</th><th>kcal</th><th>P</th><th>C</th><th>F</th></tr></thead><tbody>' + rows +
      '</tbody><tfoot><tr><th>Saved total</th><td>' + n1(it.kcal) + '</td><td>' + n1(it.p) + '</td><td>' + n1(it.c) + '</td><td>' + n1(it.f) + '</td></tr></tfoot></table>';
  }

  function renderLibrary(expandAll) {
    var lib = state.library, st = libStats();
    var items = L.sorted(lib, st);
    var q = libQuery.trim().toLowerCase();
    var shown = q ? items.filter(function (it) { return (it.name + ' ' + it.id + ' ' + (it.group || '')).toLowerCase().indexOf(q) >= 0; }) : items;
    var count = function (c) { return lib.items.filter(function (it) { return it.category === c; }).length; };
    var prov = lib.items.filter(function (it) { return it.prov && (it.prov.kcal || it.prov.p || it.prov.c || it.prov.f); }).length;
    var rows = shown.map(function (it) {
      var s = st[it.id];
      return '<button class="row librow" data-lib="' + it.id + '"><div><div>' + esc(it.name) + '</div>' +
        '<small>' + it.id + ' · ' + esc((it.serving || {}).label || '') + (it.group ? ' · ' + esc(it.group) : '') + '</small>' +
        '<small class="macroline">' + macroLine(it) + '</small>' +
        (expandAll ? ingredientsTable(it) : '') + '</div>' +
        '<div class="right"><b>' + fmt(it.kcal) + provMark(it, 'kcal') + '</b><small>Index ' + s.index.toFixed(2) + '</small></div></button>';
    }).join('') || '<div class="empty">No foods match.</div>';
    el.library.innerHTML =
      '<input id="lib-search" class="search" type="search" placeholder="Search foods or IDs" value="' + esc(libQuery) + '" aria-label="Search library">' +
      '<div class="chips">' +
        '<a class="chip on" href="#libedit/new">+ Add food</a>' +
        '<a class="chip" href="#libhist">Index history</a>' +
        '<a class="chip" href="' + (expandAll ? '#library' : '#library/all') + '">' + (expandAll ? 'Collapse' : 'Expand all') + '</a>' +
        '<button class="chip" data-libact="csv">Export CSV</button>' +
        '<button class="chip" data-libact="copy">Copy</button>' +
        '<button class="chip" data-libact="backup">Backup</button>' +
        '<button class="chip" data-libact="restore">Restore</button>' +
      '</div>' +
      '<div class="range">' + lib.items.length + ' foods · ' + count('recipe') + ' recipes · ' + count('packaged') + ' packaged · ' +
        count('restaurant') + ' restaurant' + (count('meal') ? ' · ' + count('meal') + ' meals' : '') + ' · ' + prov + ' provisional · next ' + 'FR-' + ('00' + lib.nextId).slice(-3) + '</div>' +
      '<div class="list" id="lib-list">' + rows + '</div>' +
      '<div class="note">Type a food in Chat to log it, e.g. Pasta, Chicken 150g, Honey 2 tbsp, Zentein Cups x2. * provisional value.</div>';
    var inp = $('lib-search');
    inp.addEventListener('input', function () {
      libQuery = inp.value;
      var pos = inp.selectionStart;
      renderLibrary(expandAll);
      var again = $('lib-search');
      again.focus();
      again.setSelectionRange(pos, pos);
    });
  }

  function renderLibItem(id) {
    var it = L.byId(state.library, id);
    if (!it) { el.library.innerHTML = '<div class="empty">' + esc(id) + ' is not in the library.</div>'; return; }
    var s = libStats()[it.id], sv = it.serving || {};
    var sum = L.ingredientTotal(it);
    var differs = it.ingredients && it.ingredients.length &&
      ['kcal', 'p', 'c', 'f'].some(function (k) { return Math.abs(sum[k] - it[k]) >= 0.5; });
    var row = function (k, label, unit, extra) {
      return '<div class="drow"><span><i class="dot" style="background:' + MC[k] + '"></i>' + label + '</span><b>' + n1(it[k]) + unit + provMark(it, k) + '</b>' +
        '<span class="muted">' + (extra || '') + (it.prov && it.prov[k] ? 'provisional' : '') + '</span></div>';
    };
    el.library.innerHTML =
      '<div class="libhead"><div class="big2">' + esc(it.name) + '</div>' +
      '<div class="muted">' + it.id + ' · ' + esc(L.CATEGORY[it.category] || '') + '</div>' +
      (it.product ? '<div class="muted">' + esc(it.product) + '</div>' : '') +
      '<div class="muted">' + (sv.type === 'scale' ? 'Scales from ' : 'Fixed serving: ') + esc(sv.label || '') + '</div></div>' +
      '<div class="detail">' +
        row('kcal', 'Calories', ' kcal') + row('p', 'Protein', ' g', Math.round(L.proteinPct(it)) + '% of kcal ') +
        row('c', 'Carbs', ' g') + row('f', 'Fat', ' g') +
      '</div>' +
      (it.extra ? '<div class="note">' + esc(it.extra) + '</div>' : '') +
      '<div class="pills"><button class="pill primary" data-liblog="' + it.id + '">Log ' + esc(sv.type === 'scale' ? sv.amount + ' ' + sv.unit : '1 serving') + ' today</button>' +
        '<a class="pill" href="#libedit/' + it.id + '">Edit</a><button class="pill danger" data-libdel="' + it.id + '">Delete</button></div>' +
      (it.ingredients && it.ingredients.length ? sec('Ingredients', ingredientsTable(it) +
        (differs ? '<div class="note">Ingredients add up to ' + n1(sum.kcal) + ' kcal / P ' + n1(sum.p) + ' / C ' + n1(sum.c) + ' / F ' + n1(sum.f) +
          '. The saved total is kept.</div><button class="pill" data-libsum="' + it.id + '">Use ingredient total</button>' : '')) : '') +
      sec('Consumption Index', '<div class="drow"><span>Index</span><b>' + s.index.toFixed(2) + '</b><span class="muted">' + (s.last ? 'last ' + esc(shortDate(s.last)) : 'never') + '</span></div>' +
        '<div class="drow"><span>1–30 / 31–60 / 61–90 days</span><b>' + s.b1 + ' / ' + s.b2 + ' / ' + s.b3 + '</b><span></span></div>') +
      (it.source ? sec('Source', '<div class="prose">' + esc(it.source) + '</div>') : '') +
      (it.notes ? sec('Notes', '<div class="prose">' + esc(it.notes) + '</div>') : '') +
      (it.photos ? sec('Photo references', '<div class="prose">' + esc(it.photos) + '</div>') : '');
  }

  function renderLibEdit(id) {
    var it = id === 'new' ? null : L.byId(state.library, id);
    if (id !== 'new' && !it) { el.library.innerHTML = '<div class="empty">Not found.</div>'; return; }
    var d = it || { name: '', group: '', category: 'packaged', product: '', serving: { type: 'fixed', label: '1 serving' }, kcal: '', p: '', c: '', f: '', prov: {}, extra: '', ingredients: [], source: '', notes: '', photos: '' };
    var sv = d.serving || { type: 'fixed' }, pv = d.prov || {};
    var txt = function (k, label, v, ph) { return '<label>' + label + '<input data-e="' + k + '" value="' + esc(v == null ? '' : v) + '" placeholder="' + (ph || '') + '"></label>'; };
    var num = function (k, label, v) { return '<label>' + label + '<input data-e="' + k + '" type="number" inputmode="decimal" min="0" step="any" value="' + esc(v === '' || v == null ? '' : v) + '"></label>'; };
    var opt = function (v, label, cur) { return '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + label + '</option>'; };
    var ingText = (d.ingredients || []).map(function (x) { return [x.name, x.qty, x.kcal, x.p, x.c, x.f].join(' | '); }).join('\n');
    el.library.innerHTML = '<div class="form">' +
      (it ? '<div class="muted">' + it.id + ' (permanent)</div>' : '<div class="muted">Will be saved as FR-' + ('00' + state.library.nextId).slice(-3) + '</div>') +
      txt('name', 'Name', d.name, 'e.g. Greek yogurt') +
      '<div class="row2">' +
        '<label>Category<select data-e="category">' + Object.keys(L.CATEGORY).map(function (k) { return opt(k, L.CATEGORY[k], d.category); }).join('') + '</select></label>' +
        txt('group', 'Brand group', d.group, 'optional') + '</div>' +
      txt('product', 'Product', d.product, 'optional') +
      '<div class="row2"><label>Serving<select data-e="stype">' + opt('fixed', 'Fixed serving', sv.type) + opt('scale', 'Scales by amount', sv.type) + '</select></label>' +
        txt('slabel', 'Serving label', sv.label, '1 package (65 g)') + '</div>' +
      '<div class="row2" data-scale' + (sv.type === 'scale' ? '' : ' hidden') + '>' + num('samount', 'Per amount', sv.amount == null ? 100 : sv.amount) +
        '<label>Unit<select data-e="sunit">' + opt('g', 'g', sv.unit) + opt('ml', 'mL', sv.unit) + opt('tbsp', 'tbsp', sv.unit) + '</select></label></div>' +
      '<div class="row2">' + num('kcal', 'kcal', d.kcal) + num('p', 'P g', d.p) + num('c', 'C g', d.c) + num('f', 'F g', d.f) + '</div>' +
      '<div class="checks">Provisional: ' + ['kcal', 'p', 'c', 'f'].map(function (k) {
        return '<label><input type="checkbox" data-prov="' + k + '"' + (pv[k] ? ' checked' : '') + '> ' + SHORT[k] + '</label>';
      }).join('') + '</div>' +
      txt('extra', 'Other label info', d.extra, 'Fibre 1 g · Sugars 10 g') +
      '<label>Ingredients, one per line: name | quantity | kcal | P | C | F<textarea data-e="ingredients" rows="4" placeholder="Large eggs | 2 (105 g) | 151 | 13 | 1 | 10">' + esc(ingText) + '</textarea></label>' +
      txt('source', 'Source', d.source, 'Nutrition label') +
      '<label>Notes<textarea data-e="notes" rows="3">' + esc(d.notes || '') + '</textarea></label>' +
      txt('photos', 'Photo references', d.photos, 'optional') +
      '<div class="actions"><button type="button" data-libcancel="1">Cancel</button><button type="button" class="primary" data-libsave="' + (it ? it.id : 'new') + '">Save</button></div>' +
      '</div>';
  }

  function libFormValue(k) { var x = el.library.querySelector('[data-e="' + k + '"]'); return x ? x.value.trim() : ''; }

  function saveLibEdit(id) {
    var lib = state.library;
    var name = libFormValue('name');
    var kcal = parseFloat(libFormValue('kcal'));
    var problem = !name ? ['name', 'Add a name'] : isNaN(kcal) || kcal < 0 ? ['kcal', 'Add calories'] : null;
    var clash = name && lib.items.some(function (x) { return x.id !== id && x.name.toLowerCase() === name.toLowerCase(); });
    if (!problem && clash) problem = ['name', 'Already in the library'];
    if (problem) {
      var inp = el.library.querySelector('[data-e="' + problem[0] + '"]');
      inp.setCustomValidity(problem[1]); inp.reportValidity();
      inp.addEventListener('input', function clr() { inp.setCustomValidity(''); inp.removeEventListener('input', clr); });
      return;
    }
    var stype = libFormValue('stype');
    var prov = {};
    el.library.querySelectorAll('[data-prov]').forEach(function (c) { if (c.checked) prov[c.dataset.prov] = true; });
    var ingredients = libFormValue('ingredients').split('\n').map(function (line) {
      var p = line.split('|').map(function (x) { return x.trim(); });
      if (!p[0]) return null;
      return { name: p[0], qty: p[1] || '', kcal: +p[2] || 0, p: +p[3] || 0, c: +p[4] || 0, f: +p[5] || 0 };
    }).filter(Boolean);
    var data = {
      name: name, group: libFormValue('group'), category: libFormValue('category'), product: libFormValue('product'),
      serving: stype === 'scale'
        ? { type: 'scale', amount: parseFloat(libFormValue('samount')) || 100, unit: libFormValue('sunit'), label: libFormValue('slabel') || (libFormValue('samount') + ' ' + libFormValue('sunit')) }
        : { type: 'fixed', label: libFormValue('slabel') || '1 serving' },
      kcal: kcal, p: parseFloat(libFormValue('p')) || 0, c: parseFloat(libFormValue('c')) || 0, f: parseFloat(libFormValue('f')) || 0,
      prov: prov, extra: libFormValue('extra'), ingredients: ingredients,
      source: libFormValue('source'), notes: libFormValue('notes'), photos: libFormValue('photos')
    };
    var it = id === 'new' ? null : L.byId(lib, id);
    if (it) Object.assign(it, data);
    else { it = Object.assign({ id: L.newId(lib) }, data); lib.items.push(it); }
    persist();
    location.hash = '#lib/' + it.id;
  }

  function renderLibHistory() {
    var lib = state.library, st = libStats();
    var items = L.sorted(lib, st);
    var tot = { b1: 0, b2: 0, b3: 0, index: 0 };
    var sumRows = items.map(function (it) {
      var s = st[it.id];
      tot.b1 += s.b1; tot.b2 += s.b2; tot.b3 += s.b3; tot.index += s.index;
      return '<tr><th>' + it.id + ' ' + esc(it.name) + '</th><td>' + s.b1 + '</td><td>' + s.b2 + '</td><td>' + s.b3 + '</td><td>' + s.index.toFixed(2) + '</td></tr>';
    }).join('');
    var occ = L.occurrences(lib, state.entries);
    var keys = Object.keys(occ).sort().reverse();
    var recRows = keys.map(function (k) {
      var p = k.split('|'), it = L.byId(lib, p[1]);
      return '<tr><th>' + esc(shortDate(p[0])) + '</th><td class="l">' + p[1] + ' ' + esc(it ? it.name : '(deleted)') + '</td><td>' + n1(occ[k].n) + '</td><td class="l muted">' + occ[k].src + '</td></tr>';
    }).join('');
    el.library.innerHTML =
      '<div class="range">Weights: last 30 days 1.00 · 31–60 days 0.75 · 61–90 days 0.50 · older 0. Counts come from meals logged here and imported history; the same date and food never count twice.</div>' +
      sec('Summary', '<table class="tbl wrap"><thead><tr><th>Food</th><th>1–30d</th><th>–60d</th><th>–90d</th><th>Index</th></tr></thead><tbody>' + sumRows +
        '</tbody><tfoot><tr><th>Total</th><td>' + n1(tot.b1) + '</td><td>' + n1(tot.b2) + '</td><td>' + n1(tot.b3) + '</td><td>' + tot.index.toFixed(2) + '</td></tr></tfoot></table>') +
      sec('Dated records (' + keys.length + ')', '<table class="tbl wrap"><thead><tr><th>Date</th><th class="l">Food</th><th>#</th><th class="l">From</th></tr></thead><tbody>' +
        (recRows || '<tr class="miss"><td colspan="4">No records</td></tr>') + '</tbody></table>' +
        '<div class="note">To import history, paste lines like 2026-12-17 FR-001 Pasta 1 in Chat. Pasting the same lines again changes nothing; a different count replaces the old one.</div>');
  }

  function download(name, type, content) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportLibrary() { download('food-library-' + today() + '.csv', 'text/csv', L.csv(state.library, libStats())); }
  function backupLibrary() {
    download('food-library-backup-' + today() + '.json', 'application/json',
      JSON.stringify({ app: 'food-log-library', version: 1, saved: today(), library: state.library }, null, 2));
  }
  function copyLibrary() {
    var t = L.text(state.library, libStats());
    var done = function () { say('bot', 'Library copied. Paste it anywhere.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done, function () { download('food-library-' + today() + '.txt', 'text/plain', t); say('bot', 'Copy was blocked, so the library was saved as a text file.'); });
    } else { download('food-library-' + today() + '.txt', 'text/plain', t); say('bot', 'Saved the library as a text file.'); }
  }

  function logLibraryItem(id) {
    var it = L.byId(state.library, id);
    if (!it) return;
    var sv = it.serving || {};
    addEntry({ name: it.name + (sv.type === 'scale' ? ' ' + sv.amount + ' ' + sv.unit : ''), kcal: it.kcal, p: it.p, c: it.c, f: it.f,
      lib: it.id, occ: 1, source: 'manual', date: today() });
    say('bot', 'Logged ' + it.name + ' ' + fmt(it.kcal) + ' kcal (' + it.id + '). ' + leftLine(today()));
  }

  el.library.addEventListener('click', function (e) {
    var t = e.target.closest('[data-lib],[data-libact],[data-liblog],[data-libdel],[data-libsum],[data-libsave],[data-libcancel]');
    if (!t) return;
    var d = t.dataset;
    if (d.lib) { location.hash = '#lib/' + d.lib; return; }
    if (d.libact === 'csv') exportLibrary();
    if (d.libact === 'backup') backupLibrary();
    if (d.libact === 'copy') { copyLibrary(); t.textContent = 'Copied'; }
    if (d.libact === 'restore') el.restore.click();
    if (d.liblog) { logLibraryItem(d.liblog); t.textContent = 'Logged ✓'; t.disabled = true; }
    if (d.libdel) {
      var it = L.byId(state.library, d.libdel);
      if (it && confirm('Delete ' + it.id + ' ' + it.name + '? Its ID will not be reused. Logged meals stay in your history.')) {
        state.library.items = state.library.items.filter(function (x) { return x !== it; });
        Object.keys(state.library.history).forEach(function (k) { if (k.split('|')[1] === it.id) delete state.library.history[k]; });
        persist();
        location.hash = '#library';
      }
    }
    if (d.libsum) {
      var x = L.byId(state.library, d.libsum), s = L.ingredientTotal(x);
      if (confirm('Replace the saved total of ' + x.name + ' with the ingredient total (' + n1(s.kcal) + ' kcal / P ' + n1(s.p) + ' / C ' + n1(s.c) + ' / F ' + n1(s.f) + ')?')) {
        x.kcal = s.kcal; x.p = s.p; x.c = s.c; x.f = s.f;
        persist();
        renderLibItem(x.id);
      }
    }
    if (d.libsave) saveLibEdit(d.libsave);
    if (d.libcancel) history.back();
  });

  el.library.addEventListener('change', function (e) {
    if (e.target.dataset && e.target.dataset.e === 'stype') {
      el.library.querySelector('[data-scale]').hidden = e.target.value !== 'scale';
    }
  });

  el.restore.addEventListener('change', function () {
    var file = el.restore.files && el.restore.files[0];
    el.restore.value = '';
    if (!file) return;
    file.text().then(function (txt) {
      var data = JSON.parse(txt);
      var lib = data && data.library;
      if (!lib || !Array.isArray(lib.items) || typeof lib.history !== 'object') throw new Error('bad');
      if (!confirm('Replace the library (' + state.library.items.length + ' foods) with the backup (' + lib.items.length + ' foods)?')) return;
      lib.nextId = Math.max(lib.nextId || 1, 1 + lib.items.reduce(function (m, x) { return Math.max(m, +String(x.id).replace(/\D/g, '') || 0); }, 0));
      state.library = lib;
      persist();
      renderLibrary(false);
    }).catch(function () { alert('That file is not a library backup.'); });
  });

  /* ---------- routing ---------- */

  function route() {
    var parts = (location.hash || '#chat').slice(1).split('/');
    var name = parts[0], arg = decodeURIComponent(parts[1] || '');
    if (!TITLES[name]) name = 'chat';
    var sub = name === 'settings' || name === 'assess' || name === 'lib' || name === 'libedit' || name === 'libhist';
    el.viewChat.hidden = name !== 'chat';
    el.viewDash.hidden = name !== 'dash';
    el.viewTrends.hidden = name !== 'trends';
    el.viewSettings.hidden = name !== 'settings';
    el.viewAssess.hidden = name !== 'assess';
    el.viewLibrary.hidden = !(name === 'library' || TAB_OF[name]);
    el.fab.hidden = name !== 'dash';
    el.gear.hidden = sub;
    el.back.hidden = !sub;
    el.back.setAttribute('href', name === 'assess' ? '#settings'
      : name === 'libedit' && arg !== 'new' ? '#lib/' + arg
      : TAB_OF[name] ? '#library' : '#chat');
    var tab = TAB_OF[name] || name;
    document.querySelectorAll('.tab').forEach(function (a) {
      a.classList.toggle('active', a.dataset.tab === tab);
    });
    if (name === 'library') { el.title.textContent = 'Library'; renderLibrary(arg === 'all'); }
    if (name === 'lib') { el.title.textContent = 'Library'; renderLibItem(arg); }
    if (name === 'libedit') { el.title.textContent = arg === 'new' ? 'New food' : 'Edit food'; renderLibEdit(arg); }
    if (name === 'libhist') { el.title.textContent = 'Index history'; renderLibHistory(); }
    if (TAB_OF[name] || name === 'library') el.viewLibrary.scrollTop = 0;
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
