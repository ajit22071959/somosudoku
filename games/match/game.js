/* Twinleaf page: board, flips, timer, saved bests. */
/* global TwinleafLogic */
(function () {
  "use strict";
  var L = TwinleafLogic;
  // Storage is namespaced by game, not by site name.
  var NS = "somo.match.";
  var $ = function (id) { return document.getElementById(id); };

  function load(key, fallback) {
    try { var raw = localStorage.getItem(NS + key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch (e) { /* full or blocked */ } }

  var store = L.sanitizeStore(load("store", null));
  var settings = load("settings", {});
  var mode = settings.mode === "practice" ? "practice" : "daily";
  var sizeId = L.sizeById(settings.size).id === settings.size ? settings.size : "medium";

  var deal = null, runDateKey = "", lastResult = null, timer = null, pendingTimer = null, focused = 0;
  var reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    var onMq = function () { reducedMotion = mq.matches; };
    if (mq.addEventListener) mq.addEventListener("change", onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  // Original marks, drawn as simple strokes in the page's palette. No trademarked art.
  var FACE_SVG = {
    leaf: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8c14 10 22 24 22 38-14 0-22-4-22-4S24 46 10 46C10 32 18 18 32 8z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/><path d="M32 14v34" fill="none" stroke="#14301c" stroke-width="2.4" stroke-linecap="round"/><path d="M32 26c6 3 10 8 12 14M32 30c-6 3-10 8-12 14" fill="none" stroke="#14301c" stroke-width="2" stroke-linecap="round"/></svg>',
    moon: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M40 12a22 22 0 1 0 8 40 22 22 0 0 1-8-40z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/></svg>',
    sun: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="11" fill="none" stroke="#14301c" stroke-width="3"/><path d="M32 8v8M32 48v8M8 32h8M48 32h8M14.5 14.5l5.6 5.6M43.9 43.9l5.6 5.6M14.5 49.5l5.6-5.6M43.9 20.1l5.6-5.6" fill="none" stroke="#14301c" stroke-width="3" stroke-linecap="round"/></svg>',
    drop: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8c0 0 18 22 18 34a18 18 0 0 1-36 0C14 30 32 8 32 8z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/><path d="M24 40c2 6 8 10 14 8" fill="none" stroke="#14301c" stroke-width="2.2" stroke-linecap="round"/></svg>',
    star: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8l6.2 16.6H56l-14.2 10.4 5.4 16.8L32 42.2 16.8 51.8l5.4-16.8L8 24.6h17.8z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/></svg>',
    seed: '<svg viewBox="0 0 64 64" aria-hidden="true"><ellipse cx="32" cy="36" rx="14" ry="18" fill="none" stroke="#14301c" stroke-width="3"/><path d="M32 18v36M32 30c6 4 8 10 8 16" fill="none" stroke="#14301c" stroke-width="2.2" stroke-linecap="round"/></svg>',
    wave: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 28c6-10 12-10 18 0s12 10 18 0 12-10 18 0" fill="none" stroke="#14301c" stroke-width="3" stroke-linecap="round"/><path d="M8 42c6-10 12-10 18 0s12 10 18 0 12-10 18 0" fill="none" stroke="#14301c" stroke-width="3" stroke-linecap="round"/></svg>',
    stone: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 36c0-12 8-22 20-22 14 0 22 10 24 20 2 10-6 18-18 18H26c-8 0-12-8-12-16z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/><path d="M22 36h22" fill="none" stroke="#14301c" stroke-width="2" stroke-linecap="round"/></svg>',
    bloom: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="7" fill="none" stroke="#14301c" stroke-width="3"/><ellipse cx="32" cy="15" rx="7" ry="10" fill="none" stroke="#14301c" stroke-width="2.6"/><ellipse cx="32" cy="49" rx="7" ry="10" fill="none" stroke="#14301c" stroke-width="2.6"/><ellipse cx="15" cy="32" rx="10" ry="7" fill="none" stroke="#14301c" stroke-width="2.6"/><ellipse cx="49" cy="32" rx="10" ry="7" fill="none" stroke="#14301c" stroke-width="2.6"/></svg>',
    fern: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 52c10-6 18-16 22-36" fill="none" stroke="#14301c" stroke-width="3" stroke-linecap="round"/><path d="M22 46c6-2 10 2 14 6M24 38c6-3 12 0 16 4M26 30c6-4 12-2 16 2M28 22c5-4 10-3 14 0" fill="none" stroke="#14301c" stroke-width="2.4" stroke-linecap="round"/></svg>',
    pine: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 8l16 16H40l12 12H42l14 14H8l14-14H12l12-12H16z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/><path d="M32 50v8" fill="none" stroke="#14301c" stroke-width="3" stroke-linecap="round"/></svg>',
    shell: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 12c16 8 22 22 22 34H10C10 34 16 20 32 12z" fill="none" stroke="#14301c" stroke-width="3" stroke-linejoin="round"/><path d="M32 14v32M20 22v24M44 22v24M14 32v18M50 32v18" fill="none" stroke="#14301c" stroke-width="2" stroke-linecap="round"/></svg>',
  };
  var BACK_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M18 12h28l6 10v30H12V22z" fill="none" stroke="#b0d6af" stroke-width="3" stroke-linejoin="round"/><path d="M18 12l14 20L46 12" fill="none" stroke="#b0d6af" stroke-width="3" stroke-linejoin="round"/></svg>';

  function persistSettings() {
    save("settings", { mode: mode, size: sizeId });
  }

  function newDeal(forceSeed) {
    clearPending();
    stopTimer();
    runDateKey = L.dateKey();
    var seed = forceSeed || (mode === "daily" ? L.dailySeed(runDateKey, sizeId) : "twinleaf:practice:" + Date.now() + ":" + Math.random());
    deal = L.deal(sizeId, seed);
    lastResult = null;
    focused = 0;
    $("tl-result").hidden = true;
    renderBoard();
    updateLive();
    renderMeta();
    setHint("Flip a card to start the timer. Arrow keys move, Enter or Space turns a card.");
    focusCard(0);
  }

  function setHint(text) { $("tl-hint").textContent = text; }

  function renderBoard() {
    var board = $("tl-board");
    board.style.setProperty("--cols", String(deal.cols));
    board.dataset.size = deal.size;
    board.setAttribute("role", "grid");
    board.setAttribute("aria-label", L.sizeById(deal.size).label + " board, " + deal.cols + " by " + deal.rows);
    board.textContent = "";
    var frag = document.createDocumentFragment();
    deal.cards.forEach(function (c, i) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "card";
      btn.dataset.i = String(i);
      btn.setAttribute("role", "gridcell");
      var inner = document.createElement("span");
      inner.className = "card-inner";
      inner.innerHTML = '<span class="card-face card-back">' + BACK_SVG + '</span><span class="card-face card-front">' + (FACE_SVG[c.face] || "") + "</span>";
      btn.appendChild(inner);
      paintCard(btn, c);
      frag.appendChild(btn);
    });
    board.appendChild(frag);
  }

  function paintCard(btn, c) {
    btn.classList.toggle("is-up", c.state === "up" || c.state === "matched");
    btn.classList.toggle("is-matched", c.state === "matched");
    var face = L.faceById(c.face);
    var title = face ? face.title : "card";
    if (c.state === "down") btn.setAttribute("aria-label", "Face-down card");
    else if (c.state === "matched") btn.setAttribute("aria-label", title + ", matched");
    else btn.setAttribute("aria-label", title);
    btn.setAttribute("aria-pressed", c.state === "down" ? "false" : "true");
  }

  function paintAll() {
    var buttons = $("tl-board").querySelectorAll(".card");
    deal.cards.forEach(function (c, i) { if (buttons[i]) paintCard(buttons[i], c); });
  }

  function focusCard(i) {
    if (!deal || i < 0 || i >= deal.cards.length) return;
    focused = i;
    var btn = $("tl-board").querySelector('.card[data-i="' + i + '"]');
    if (btn) try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
  }

  function clearPending() {
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
  }

  function onFlip(i) {
    if (!deal) return;
    if (deal.pending) {
      clearPending();
      L.resolve(deal);
      paintAll();
    }
    var ev = L.flip(deal, i, Date.now());
    if (ev.event === "ignored") return;
    paintAll();
    if (ev.event === "opened" && deal.start && !timer) startTimer();
    updateLive();
    if (ev.event === "mismatch") {
      var delay = reducedMotion ? 280 : 750;
      var a = ev.a, b = ev.b;
      var ba = $("tl-board").querySelector('.card[data-i="' + a + '"]');
      var bb = $("tl-board").querySelector('.card[data-i="' + b + '"]');
      if (ba) ba.classList.add("is-mismatch");
      if (bb) bb.classList.add("is-mismatch");
      pendingTimer = setTimeout(function () {
        pendingTimer = null;
        L.resolve(deal);
        if (ba) ba.classList.remove("is-mismatch");
        if (bb) bb.classList.remove("is-mismatch");
        paintAll();
      }, delay);
    }
    if (ev.event === "win") onWin();
  }

  function startTimer() {
    stopTimer();
    timer = setInterval(updateLive, 80);
  }
  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function updateLive() {
    if (!deal) return;
    $("tl-time").textContent = L.formatTime(L.elapsedMs(deal, Date.now()));
    $("tl-moves").textContent = String(deal.moves);
    $("tl-pairs").textContent = deal.matched + "/" + deal.pairs;
  }

  function onWin() {
    stopTimer();
    var timeMs = L.elapsedMs(deal, deal.end);
    var kind = L.classify(store, mode, runDateKey, deal.size);
    var result = { kind: kind, dateKey: runDateKey, size: deal.size, timeMs: timeMs, moves: deal.moves, at: deal.end };
    var rec = L.recordRun(store, result);
    save("store", store);
    lastResult = { result: result, rec: rec };
    var sizeLabel = L.sizeById(deal.size).label;
    $("tl-result").hidden = false;
    $("tl-result-kind").textContent = kind === "daily" ? "Daily result" : kind === "retry" ? "Retry" : "Practice result";
    $("tl-result-title").textContent = rec.isBest && rec.first ? "A first best time" : rec.isBest ? "A new best time" : "All pairs found";
    $("r-time").textContent = L.formatTime(timeMs);
    $("r-moves").textContent = String(deal.moves);
    var note = "";
    if (kind === "retry") {
      var scored = store.daily[L.dailyKey(result.dateKey, result.size)];
      note = "Today's scored daily for " + sizeLabel + " is still " + L.formatTime(scored.timeMs) + " in " + scored.moves + " moves.";
    } else if (rec.isBest && rec.first) {
      note = "Saved as your best " + (kind === "daily" ? "daily " : "") + sizeLabel + " time.";
    } else if (rec.isBest) {
      note = "That beats your previous best of " + L.formatTime(rec.previousBest.timeMs) + " in " + rec.previousBest.moves + " moves.";
    } else if (rec.previousBest) {
      note = "Your best " + (kind === "daily" ? "daily " : "") + sizeLabel + " is still " + L.formatTime(rec.previousBest.timeMs) + " in " + rec.previousBest.moves + " moves.";
    }
    $("tl-result-note").textContent = note;
    $("tl-next").hidden = mode === "daily";
    $("tl-next").textContent = "New layout";
    setHint("Every pair is matched.");
    renderMeta();
    renderBest();
    renderHistory();
    try { $("tl-again").focus({ preventScroll: true }); } catch (e) { $("tl-again").focus(); }
  }

  function renderMeta() {
    var size = L.sizeById(sizeId);
    var bits = [];
    if (mode === "daily") {
      bits.push("Daily · " + runDateKey);
      var done = store.daily[L.dailyKey(runDateKey, sizeId)];
      if (done) bits.push('<span class="done">Scored today · ' + L.formatTime(done.timeMs) + " · " + done.moves + " moves</span>");
      else bits.push(size.label + " · " + size.pairs + " pairs, the same for everyone today");
    } else {
      bits.push("Practice · " + size.label + " · " + size.pairs + " pairs");
    }
    $("tl-meta").innerHTML = bits.join(" · ");
    document.querySelectorAll("#tl-mode button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
    });
    document.querySelectorAll("#tl-size button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.size === sizeId));
    });
    $("tl-new").textContent = mode === "daily" ? "Restart" : "New layout";
  }

  function renderBest() {
    var table = $("tl-best");
    var head = "<thead><tr><th></th><th>Daily</th><th>Practice</th></tr></thead>";
    var body = L.SIZES.map(function (s) {
      function cell(kind) {
        var b = store.best[L.bestKey(kind, s.id)];
        if (!b) return '<td class="none">—</td>';
        return "<td><strong>" + L.formatTime(b.timeMs) + "</strong><small>" + b.moves + " moves" + (b.dateKey ? " · " + b.dateKey : "") + "</small></td>";
      }
      return "<tr><th>" + s.label + "</th>" + cell("daily") + cell("practice") + "</tr>";
    }).join("");
    table.innerHTML = head + "<tbody>" + body + "</tbody>";
  }

  function renderHistory() {
    var el = $("tl-hist");
    if (!store.history.length) {
      el.innerHTML = '<li class="none">No games yet.</li>';
      return;
    }
    el.innerHTML = store.history.slice(0, 10).map(function (h) {
      var tag = h.kind === "daily" ? "Daily" : h.kind === "retry" ? "Retry" : "Practice";
      var cls = h.kind === "daily" ? "tag" : h.kind === "retry" ? "tag retry" : "tag practice";
      var size = L.sizeById(h.size).label;
      return "<li><span class=\"" + cls + "\">" + tag + "</span> <strong>" + L.formatTime(h.timeMs) + "</strong> · " + h.moves + " moves · " + size + "<span class=\"when\">" + (h.dateKey || "") + "</span></li>";
    }).join("");
  }

  function restartSame() {
    if (mode === "daily") newDeal(L.dailySeed(L.dateKey(), sizeId));
    else if (deal) newDeal(deal.seed);
    else newDeal();
  }

  // ---------- events ----------
  document.querySelectorAll("#tl-mode button").forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.dataset.mode === mode) return;
      mode = b.dataset.mode;
      persistSettings();
      newDeal();
    });
  });
  document.querySelectorAll("#tl-size button").forEach(function (b) {
    b.addEventListener("click", function () {
      if (b.dataset.size === sizeId) return;
      sizeId = b.dataset.size;
      persistSettings();
      newDeal();
    });
  });
  $("tl-new").addEventListener("click", function () {
    if (mode === "daily") restartSame();
    else newDeal();
  });
  $("tl-again").addEventListener("click", restartSame);
  $("tl-next").addEventListener("click", function () { newDeal(); });

  $("tl-board").addEventListener("click", function (e) {
    var btn = e.target.closest(".card");
    if (!btn || !$("tl-board").contains(btn)) return;
    var i = Number(btn.dataset.i);
    focused = i;
    onFlip(i);
  });

  document.addEventListener("keydown", function (e) {
    if (!deal) return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    var boardHasFocus = $("tl-board").contains(document.activeElement) || document.activeElement === document.body;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (!boardHasFocus && document.activeElement && document.activeElement.closest && !document.activeElement.closest(".tl")) return;
      e.preventDefault();
      var dir = e.key.replace("Arrow", "").toLowerCase();
      focusCard(L.neighbor(focused, dir, deal.cols, deal.cards.length));
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && $("tl-board").contains(document.activeElement)) {
      e.preventDefault();
      onFlip(focused);
    }
  });

  // ---------- boot ----------
  newDeal();
  renderBest();
  renderHistory();

  window.Twinleaf = {
    get deal() { return deal; },
    get store() { return store; },
    get mode() { return mode; },
    get sizeId() { return sizeId; },
    flip: function (i) { onFlip(i); return deal; },
    resolve: function () { clearPending(); L.resolve(deal); paintAll(); return deal; },
    newDeal: newDeal,
    restart: restartSame,
    /** Flip remaining pairs in order, instantly, for screenshots and tests. */
    solve: function () {
      if (!deal || L.isFinished(deal)) return deal;
      clearPending();
      if (deal.pending) { L.resolve(deal); paintAll(); }
      var map = {};
      deal.cards.forEach(function (c) {
        if (c.state === "matched") return;
        (map[c.face] || (map[c.face] = [])).push(c.i);
      });
      // If one card is already open, match it first.
      if (deal.open.length === 1) {
        var openFace = deal.cards[deal.open[0]].face;
        var other = map[openFace].filter(function (i) { return i !== deal.open[0]; })[0];
        onFlip(other);
        delete map[openFace];
      }
      Object.keys(map).forEach(function (face) {
        if (L.isFinished(deal)) return;
        var pair = map[face];
        if (!pair || pair.length < 2) return;
        onFlip(pair[0]);
        onFlip(pair[1]);
      });
      return deal;
    },
  };
})();
