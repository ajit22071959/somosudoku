/* Keystream page: passage, typing, live stats, saved scores and the heatmap. */
/* global KeystreamLogic, KeystreamPassages */
(function () {
  "use strict";
  var K = KeystreamLogic, PASSAGES = KeystreamPassages;
  // Storage is namespaced by game, not by site name.
  var NS = "somo.type.";
  var $ = function (id) { return document.getElementById(id); };

  function load(key, fallback) {
    try { var raw = localStorage.getItem(NS + key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch (e) { /* full or blocked */ } }

  var store = K.sanitizeStore(load("store", null));
  var settings = load("settings", {});
  var mode = settings.mode === "practice" ? "practice" : "daily";
  var duration = K.DURATIONS.indexOf(settings.duration) >= 0 ? settings.duration : 30;
  var heatView = store.last ? "last" : "all";

  var run = null, passage = null, spans = [], painted = 0, timer = null, runDateKey = "", lastResult = null;
  var input = $("ks-input"), textEl = $("ks-text");

  var MAX_INSERT = 24;
  var KEY_ROWS = ["qwertyuiop", "asdfghjkl;'", "zxcvbnm,./"];

  // ---------- passage and run ----------
  function newPassage() {
    runDateKey = K.dateKey();
    var seed = mode === "daily" ? K.dailySeed(runDateKey) : "keystream:practice:" + Date.now() + ":" + Math.random();
    passage = K.buildText(PASSAGES, seed, duration);
    startRun();
  }
  function startRun() {
    stopTimer();
    runDateKey = mode === "daily" ? K.dateKey() : runDateKey || K.dateKey();
    run = K.newRun(passage.text, duration);
    input.value = "";
    input.disabled = false;
    buildText();
    $("ks-result").hidden = true;
    $("ks-stage").classList.remove("done");
    updateLive();
    renderMeta();
    setHint("Click here and start typing. The timer starts with your first key.");
    focusInput();
  }
  function focusInput() { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }

  // ---------- text display ----------
  function buildText() {
    textEl.textContent = "";
    spans = []; painted = 0;
    var words = passage.text.split(" "), idx = 0;
    var frag = document.createDocumentFragment();
    words.forEach(function (w, wi) {
      var wEl = document.createElement("span");
      wEl.className = "w";
      var chars = w + (wi < words.length - 1 ? " " : "");
      for (var i = 0; i < chars.length; i++) {
        var c = document.createElement("span");
        c.className = "c" + (chars.charAt(i) === " " ? " sp" : "");
        c.textContent = chars.charAt(i);
        wEl.appendChild(c); spans[idx++] = c;
      }
      frag.appendChild(wEl);
    });
    textEl.appendChild(frag);
    textEl.scrollTop = 0;
    paint(0, 1);
  }
  /** Repaint the characters between two typed lengths (and the caret). */
  function paint(a, b) {
    var typed = run.typed, from = Math.max(0, Math.min(a, b) - 1), to = Math.min(spans.length - 1, Math.max(a, b) + 1);
    for (var i = from; i <= to; i++) {
      var cls = "c" + (passage.text.charAt(i) === " " ? " sp" : "");
      if (i < typed.length) cls += typed.charAt(i) === passage.text.charAt(i) ? " ok" : " bad";
      else if (i === typed.length && !K.isFinished(run)) cls += " cur";
      spans[i].className = cls;
    }
    painted = typed.length;
    // Keep the caret on the middle line, scrolling by whole lines so no half line peeks out.
    var cur = spans[Math.min(typed.length, spans.length - 1)];
    if (cur) {
      var lh = parseFloat(getComputedStyle(textEl).lineHeight) || 40;
      var line = Math.round((cur.offsetTop - spans[0].offsetTop) / lh);
      textEl.scrollTop = Math.max(0, line - 1) * lh;
    }
  }

  // ---------- input ----------
  // The hidden input mirrors what has been typed, so phone keyboards (which don't send useful
  // key codes) work: on every change we compare the box with the typed text and apply the difference.
  function onInput() {
    if (!run || K.isFinished(run)) { input.value = run ? run.typed : ""; return; }
    var now = Date.now(), v = input.value, typed = run.typed, p = 0;
    var max = Math.min(v.length, typed.length);
    while (p < max && v.charAt(p) === typed.charAt(p)) p++;
    var before = typed.length;
    if (typed.length > p) K.backspace(run, typed.length - p);
    var added = v.slice(p);
    // Keyboards insert a word or two at most; a big block is a paste or autofill, which doesn't count.
    if (added.length > MAX_INSERT) { input.value = run.typed; return; }
    if (added) K.typeChars(run, added, now);
    input.value = run.typed;
    try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* not supported */ }
    if (run.start !== null && !timer && !K.isFinished(run)) startTimer();
    paint(before, run.typed.length);
    setHint(null);
    updateLive();
    if (K.isFinished(run)) complete();
  }
  function onKeyDown(e) {
    if (e.key === "Tab" || e.key === "Escape") { e.preventDefault(); restart(); return; }
    if (e.key === "Enter") e.preventDefault();
  }
  function restart() {
    stopTimer();
    startRun();
  }

  function startTimer() {
    timer = setInterval(function () {
      if (!run || run.start === null) return;
      var now = Date.now();
      if (now - run.start >= duration * 1000) { K.finish(run, now); paint(run.typed.length, run.typed.length); updateLive(); complete(); return; }
      updateLive();
    }, 100);
  }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function setHint(text) {
    var h = $("ks-hint");
    if (text === null) { h.hidden = true; return; }
    h.hidden = false; h.textContent = text;
  }

  // ---------- live numbers ----------
  function fmtTime(sec) { var s = Math.ceil(sec); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }
  function updateLive() {
    var now = Date.now(), m = K.metrics(run, now);
    var left = Math.max(0, duration - m.elapsed / 1000);
    $("ks-time").textContent = fmtTime(run.start === null ? duration : left);
    $("ks-wpm").textContent = m.elapsed >= 2000 || K.isFinished(run) ? Math.round(m.wpm) : (run.start === null ? "0" : "…");
    $("ks-acc").textContent = (run.strokes ? Math.floor(m.accuracy * 10) / 10 : 100).toFixed(run.strokes && m.accuracy < 100 ? 1 : 0) + "%";
  }

  // ---------- finishing ----------
  function complete() {
    stopTimer();
    if (!K.isFinished(run)) return;
    input.disabled = true;
    try { input.blur(); } catch (e) { /* ignore */ }
    $("ks-stage").classList.add("done");
    var m = K.metrics(run, run.end), kind = K.classify(store, mode, runDateKey, duration);
    if (run.strokes === 0) { startRun(); return; }
    var result = {
      kind: kind, dateKey: runDateKey, duration: duration, wpm: K.round1(m.wpm), accuracy: K.round1(m.accuracy),
      strokes: m.strokes, errors: m.errors, keys: run.keys, at: Date.now(),
    };
    var rec = K.recordRun(store, result);
    save("store", store);
    lastResult = { result: result, rec: rec, m: m };
    heatView = "last";
    showResult();
    renderAll();
    $("ks-result").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function showResult() {
    var r = lastResult.result, rec = lastResult.rec, m = lastResult.m;
    var labels = { daily: "Today's daily · counts as your score", retry: "Daily retry · counts as practice", practice: "Practice" };
    $("ks-result-kind").textContent = labels[r.kind] + " · " + r.duration + " s";
    var title = rec.isBest ? (rec.first ? "First score saved" : "New best!") : r.accuracy >= 98 ? "Clean and steady" : r.wpm >= 50 ? "Quick fingers" : "Nicely done";
    $("ks-result-title").textContent = title;
    $("r-wpm").textContent = Math.round(r.wpm);
    $("r-acc").textContent = r.accuracy.toFixed(1) + "%";
    $("r-correct").textContent = m.correct;
    $("r-errors").textContent = r.errors;
    var note = "";
    if (r.kind === "retry") note = "Today's scored daily for " + r.duration + " s is still " + Math.round(store.daily[K.dailyKey(r.dateKey, r.duration)].wpm) + " WPM.";
    else if (r.kind === "daily") note = "This is your scored attempt for today. Retrying the same passage counts as practice.";
    else if (rec.previousBest && !rec.isBest) note = "Your best practice time for " + r.duration + " s is " + Math.round(rec.previousBest.wpm) + " WPM.";
    else if (rec.isBest && !rec.first) note = "Up from " + Math.round(rec.previousBest.wpm) + " WPM.";
    $("ks-result-note").textContent = note;
    $("ks-next").hidden = mode === "daily";
    $("ks-result").hidden = false;
  }

  // ---------- meta, scores, history ----------
  function longDate(key) {
    var p = key.split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }
  function renderMeta() {
    var el = $("ks-meta"), html;
    if (mode === "daily") {
      var done = store.daily[K.dailyKey(runDateKey, duration)];
      html = "<strong>Daily " + duration + " s</strong> · " + longDate(runDateKey) + " · the same passage for everyone today";
      html += done ? ' · <span class="done">Scored: ' + Math.round(done.wpm) + " WPM at " + done.accuracy.toFixed(1) + "%</span> · more attempts count as practice"
        : " · your first finished attempt is the scored one";
    } else html = "<strong>Practice " + duration + " s</strong> · a random passage · every run counts as practice";
    el.innerHTML = html;
    $("ks-new").hidden = mode === "daily";
    document.querySelectorAll("#ks-mode button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.mode === mode)); });
    document.querySelectorAll("#ks-len button").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.dataset.len === duration)); });
  }

  function renderBest() {
    var rows = '<thead><tr><th scope="col">Length</th><th scope="col">Daily</th><th scope="col">Practice</th></tr></thead><tbody>';
    K.DURATIONS.forEach(function (d) {
      rows += '<tr><th scope="row">' + d + " s</th>";
      ["daily", "practice"].forEach(function (k) {
        var b = store.best[K.bestKey(k, d)];
        rows += "<td>" + (b ? "<strong>" + Math.round(b.wpm) + "</strong> WPM<small>" + b.accuracy.toFixed(1) + "% · " + longDate(b.dateKey) + "</small>" : '<span class="none">—</span>') + "</td>";
      });
      rows += "</tr>";
    });
    $("ks-best").innerHTML = rows + "</tbody>";
  }
  function renderHistory() {
    var tags = { daily: "Daily", retry: "Retry", practice: "Practice" };
    var html = store.history.slice(0, 10).map(function (h) {
      return '<li><span class="tag ' + h.kind + '">' + tags[h.kind] + "</span> <strong>" + Math.round(h.wpm) + "</strong> WPM · " + h.accuracy.toFixed(1) + "% · " + h.duration + " s<span class=\"when\">" + longDate(h.dateKey) + "</span></li>";
    }).join("");
    $("ks-hist").innerHTML = html || '<li class="muted">No runs yet. Finish a test and it shows up here.</li>';
  }

  // ---------- heatmap ----------
  function buildKeyboard() {
    var html = "";
    KEY_ROWS.forEach(function (row, ri) {
      html += '<div class="krow r' + ri + '">';
      row.split("").forEach(function (k) { html += '<span class="key l-1" data-k="' + k + '"><b>' + k.toUpperCase() + "</b><small></small></span>"; });
      html += "</div>";
    });
    html += '<div class="krow r3"><span class="key space l-1" data-k=" "><b>space</b><small></small></span></div>';
    $("ks-kbd").innerHTML = html;
  }
  function renderHeat() {
    var keys = heatView === "last" ? (store.last ? store.last.keys : {}) : store.keys;
    document.querySelectorAll("#ks-heat-seg button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.view === heatView)); });
    document.querySelectorAll("#ks-kbd .key").forEach(function (el) {
      var k = el.dataset.k, s = keys[k], rate = K.keyRate(s), lv = K.level(rate);
      el.className = "key" + (k === " " ? " space" : "") + " l" + lv;
      el.querySelector("small").textContent = rate === null ? "" : Math.round(rate * 100) + "%";
      var name = k === " " ? "Space" : k.toUpperCase();
      var label = !s ? name + ": not typed yet" : rate === null ? name + ": " + s[0] + " attempt" + (s[0] === 1 ? "" : "s") + ", not enough data" : name + ": " + s[1] + " miss" + (s[1] === 1 ? "" : "es") + " in " + s[0] + " (" + (rate * 100).toFixed(1) + "%)";
      el.setAttribute("title", label); el.setAttribute("aria-label", label);
    });
    var note = $("ks-heat-note"), top = K.mostMissed(keys, 3);
    var total = Object.keys(keys).reduce(function (a, k) { return a + keys[k][0]; }, 0);
    if (heatView === "last" && !store.last) note.textContent = "Finish a test to see which keys you missed on that run.";
    else if (!total) note.textContent = "Nothing typed yet.";
    else if (!top.length) note.textContent = heatView === "last" ? "No clear trouble keys in that run. Clean typing!" : "No clear trouble keys so far. Keys need at least " + K.MIN_ATTEMPTS + " tries to be coloured.";
    else note.innerHTML = "Most missed " + (heatView === "last" ? "this run" : "all time") + ": " + top.map(function (t) {
      return "<strong>" + (t.key === " " ? "space" : t.key.toUpperCase()) + "</strong> (" + Math.round(t.rate * 100) + "%, " + t.misses + " of " + t.attempts + ")";
    }).join(", ") + ".";
  }

  function renderAll() { renderMeta(); renderBest(); renderHistory(); renderHeat(); }

  // ---------- wiring ----------
  function saveSettings() { save("settings", { mode: mode, duration: duration }); }
  function wire() {
    input.addEventListener("input", onInput);
    input.addEventListener("keydown", onKeyDown);
    ["paste", "drop", "cut"].forEach(function (ev) { input.addEventListener(ev, function (e) { e.preventDefault(); }); });
    input.addEventListener("focus", function () { $("ks-stage").classList.add("focus"); if (!K.isFinished(run) && run.start === null) setHint("Start typing. The timer starts with your first key."); });
    input.addEventListener("blur", function () { $("ks-stage").classList.remove("focus"); if (run && run.start !== null && !K.isFinished(run)) setHint("Paused typing? Click here to carry on. The clock is still running."); });
    $("ks-stage").addEventListener("pointerdown", function (e) {
      if (e.target.closest("button")) return;
      if (!K.isFinished(run)) { e.preventDefault(); focusInput(); }
    });
    $("ks-restart").onclick = restart;
    $("ks-again").onclick = restart;
    $("ks-next").onclick = function () { newPassage(); };
    $("ks-new").onclick = function () { newPassage(); };
    $("ks-mode").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b || b.dataset.mode === mode) return; mode = b.dataset.mode; saveSettings(); newPassage(); });
    $("ks-len").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b || +b.dataset.len === duration) return; duration = +b.dataset.len; saveSettings(); newPassage(); });
    $("ks-heat-seg").addEventListener("click", function (e) { var b = e.target.closest("button"); if (!b) return; heatView = b.dataset.view; renderHeat(); });
    document.addEventListener("keydown", function (e) {
      if (e.target === input || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.key === "Escape") restart();
    });
    document.addEventListener("visibilitychange", function () { updateLive(); });
  }

  buildKeyboard();
  wire();
  newPassage();
  renderAll();
  // Exposed for automated checks.
  window.Keystream = { get run() { return run; }, get store() { return store; }, get passage() { return passage; }, get mode() { return mode; } };
})();
