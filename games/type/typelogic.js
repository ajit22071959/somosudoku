/**
 * Keystream logic: pure functions used by the page and by Node tests.
 *
 * A run is {text, duration, typed, strokes, errors, keys, start, end}.
 *  - typed: what the player has in the box now (backspace shortens it).
 *  - strokes / errors: every character typed, judged against the character expected at that
 *    position at that moment, so a mistake still counts after it is corrected.
 *  - keys: {key: [attempts, misses]} per expected key, which feeds the accuracy heatmap.
 * Times are milliseconds from any clock; the page passes Date.now().
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KeystreamLogic = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var DURATIONS = [15, 30, 60];
  var HISTORY_CAP = 40;       // same cap as saved sudoku games
  var CHARS_PER_SECOND = 15;  // passage length per second of the test (about 180 WPM of headroom)
  var MIN_ATTEMPTS = 3;       // a key needs this many attempts before it gets a colour

  // ---------- seeding ----------
  function hashString(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function makeRng(seed) {
    var a = typeof seed === "number" ? seed >>> 0 : hashString(String(seed));
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  /** The visitor's local date as YYYY-MM-DD. */
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  /** Same seed for every visitor on a given local date; all three lengths share their opening text. */
  function dailySeed(key) { return "keystream:daily:" + key; }

  // ---------- passages ----------
  /** Build the text for a test: whole passages in a seeded order until it is long enough. */
  function buildText(passages, seed, duration) {
    var need = Math.max(160, duration * CHARS_PER_SECOND);
    var order = shuffle(passages.map(function (p, i) { return i; }), makeRng(seed));
    var parts = [], text = "";
    for (var k = 0; k < order.length && text.length < need; k++) {
      parts.push(order[k]);
      text += (text ? " " : "") + passages[order[k]];
    }
    return { text: text, parts: parts, seed: String(seed), duration: duration };
  }

  // ---------- typing ----------
  /** Map a typed or expected character to the keyboard key that produces it. */
  function keyOf(ch) {
    var c = String(ch).toLowerCase();
    if (c === "?") return "/";
    return c;
  }

  function newRun(text, duration) {
    return { text: text, duration: duration, typed: "", strokes: 0, errors: 0, keys: {}, start: null, end: null };
  }
  function isFinished(run) { return run.end !== null; }

  /** Type characters (mutates the run). Characters past the end of the text are ignored. */
  function typeChars(run, chars, now) {
    for (var i = 0; i < chars.length; i++) {
      if (run.end !== null || run.typed.length >= run.text.length) break;
      if (run.start === null) run.start = now;
      var expected = run.text.charAt(run.typed.length), ch = chars.charAt(i);
      var k = keyOf(expected), stat = run.keys[k] || (run.keys[k] = [0, 0]);
      run.strokes++; stat[0]++;
      if (ch !== expected) { run.errors++; stat[1]++; }
      run.typed += ch;
      if (run.typed.length >= run.text.length) run.end = now;
    }
    return run;
  }
  /** Delete n characters from the end (never goes below empty). Doesn't change the stroke counts. */
  function backspace(run, n) {
    if (run.end !== null) return run;
    run.typed = run.typed.slice(0, Math.max(0, run.typed.length - (n === undefined ? 1 : n)));
    return run;
  }
  /** Stop the run when the time is up. */
  function finish(run, now) {
    if (run.end === null && run.start !== null) run.end = Math.min(now, run.start + run.duration * 1000);
    return run;
  }
  function elapsedMs(run, now) {
    if (run.start === null) return 0;
    var end = run.end !== null ? run.end : now;
    return Math.max(0, Math.min(end - run.start, run.duration * 1000));
  }
  function correctChars(run) {
    var n = 0;
    for (var i = 0; i < run.typed.length; i++) if (run.typed.charAt(i) === run.text.charAt(i)) n++;
    return n;
  }
  /**
   * Net WPM counts only correct characters still in the box, 5 characters to a word, over the
   * time elapsed. Gross WPM counts everything typed. Accuracy is the share of keystrokes that
   * matched, including ones that were later corrected.
   */
  function metrics(run, now) {
    var ms = elapsedMs(run, now), minutes = ms / 60000;
    var correct = correctChars(run), typed = run.typed.length;
    return {
      elapsed: ms,
      correct: correct,
      typed: typed,
      uncorrected: typed - correct,
      strokes: run.strokes,
      errors: run.errors,
      wpm: minutes > 0 ? correct / 5 / minutes : 0,
      grossWpm: minutes > 0 ? typed / 5 / minutes : 0,
      accuracy: run.strokes > 0 ? (run.strokes - run.errors) / run.strokes * 100 : 100,
    };
  }
  function round1(x) { return Math.round(x * 10) / 10; }

  // ---------- heatmap ----------
  function mergeKeys(a, b) {
    var out = {};
    [a, b].forEach(function (m) {
      Object.keys(m || {}).forEach(function (k) {
        var v = m[k];
        if (!Array.isArray(v) || !(v[0] >= 0) || !(v[1] >= 0)) return;
        var o = out[k] || (out[k] = [0, 0]);
        o[0] += v[0]; o[1] += v[1];
      });
    });
    return out;
  }
  /** Error rate for one key, or null when there isn't enough data. */
  function keyRate(stat, minAttempts) {
    if (!stat || stat[0] < (minAttempts === undefined ? MIN_ATTEMPTS : minAttempts)) return null;
    return stat[1] / stat[0];
  }
  /** Colour band: 0 clean, 1 under 5%, 2 under 10%, 3 under 20%, 4 20% or more. -1 = not enough data. */
  function level(rate) {
    if (rate === null || rate === undefined) return -1;
    if (rate === 0) return 0;
    if (rate < 0.05) return 1;
    if (rate < 0.10) return 2;
    if (rate < 0.20) return 3;
    return 4;
  }
  /** Keys with the highest error rates (ties: more misses first). Only keys with enough attempts and a miss. */
  function mostMissed(keys, n, minAttempts) {
    var list = [];
    Object.keys(keys || {}).forEach(function (k) {
      var s = keys[k], r = keyRate(s, minAttempts);
      if (r !== null && s[1] > 0) list.push({ key: k, attempts: s[0], misses: s[1], rate: r });
    });
    list.sort(function (a, b) { return b.rate - a.rate || b.misses - a.misses || (a.key < b.key ? -1 : 1); });
    return list.slice(0, n || 3);
  }

  // ---------- saved scores ----------
  function emptyStore() { return { v: 1, best: {}, daily: {}, history: [], keys: {}, last: null }; }

  function isNum(x) { return typeof x === "number" && isFinite(x); }
  /** Make anything read from storage safe to use (bad JSON, old shapes, over-long lists). */
  function sanitizeStore(raw, cap) {
    var s = emptyStore();
    if (!raw || typeof raw !== "object") return s;
    cap = cap || HISTORY_CAP;
    if (raw.best && typeof raw.best === "object") {
      Object.keys(raw.best).forEach(function (k) {
        var b = raw.best[k];
        if (b && isNum(b.wpm) && isNum(b.accuracy)) s.best[k] = { wpm: b.wpm, accuracy: b.accuracy, dateKey: String(b.dateKey || ""), at: isNum(b.at) ? b.at : 0 };
      });
    }
    if (raw.daily && typeof raw.daily === "object") {
      Object.keys(raw.daily).forEach(function (k) {
        var d = raw.daily[k];
        if (d && isNum(d.wpm) && isNum(d.accuracy)) s.daily[k] = { wpm: d.wpm, accuracy: d.accuracy, at: isNum(d.at) ? d.at : 0 };
      });
      s.daily = capDaily(s.daily, cap);
    }
    if (Array.isArray(raw.history)) {
      s.history = raw.history.filter(function (h) { return h && isNum(h.wpm) && isNum(h.accuracy) && isNum(h.duration); }).slice(0, cap);
    }
    s.keys = mergeKeys(raw.keys, null);
    if (raw.last && typeof raw.last === "object" && isNum(raw.last.wpm)) s.last = raw.last;
    return s;
  }
  /** Keep the newest `cap` daily results (keys look like 2026-12-07:30). */
  function capDaily(daily, cap) {
    var keys = Object.keys(daily).sort();
    var out = {};
    keys.slice(Math.max(0, keys.length - cap)).forEach(function (k) { out[k] = daily[k]; });
    return out;
  }
  function dailyKey(dKey, duration) { return dKey + ":" + duration; }
  function bestKey(kind, duration) { return (kind === "daily" ? "daily" : "practice") + ":" + duration; }

  /**
   * What a finished run counts as. Daily mode: the first finished attempt for that date and
   * length is the scored "daily"; later attempts on the same passage are "retry" (they count as
   * practice). Practice mode is always "practice".
   */
  function classify(store, mode, dKey, duration) {
    if (mode !== "daily") return "practice";
    return store.daily[dailyKey(dKey, duration)] ? "retry" : "daily";
  }

  /**
   * Add a finished run to the store (mutates it): history (capped at 40), the daily result,
   * best per mode, and the all-time key stats. result: {kind, dateKey, duration, wpm, accuracy,
   * strokes, errors, keys, at}. Returns {isBest (also true for the first score), first, previousBest}.
   */
  function recordRun(store, result, cap) {
    cap = cap || HISTORY_CAP;
    var entry = {
      kind: result.kind, dateKey: result.dateKey, duration: result.duration,
      wpm: result.wpm, accuracy: result.accuracy, strokes: result.strokes, errors: result.errors, at: result.at,
    };
    store.history.unshift(entry);
    if (store.history.length > cap) store.history.length = cap;
    if (result.kind === "daily") {
      store.daily[dailyKey(result.dateKey, result.duration)] = { wpm: result.wpm, accuracy: result.accuracy, at: result.at };
      store.daily = capDaily(store.daily, cap);
    }
    var bk = bestKey(result.kind, result.duration), prev = store.best[bk] || null;
    var isBest = !prev || result.wpm > prev.wpm || (result.wpm === prev.wpm && result.accuracy > prev.accuracy);
    if (isBest) store.best[bk] = { wpm: result.wpm, accuracy: result.accuracy, dateKey: result.dateKey, at: result.at };
    store.keys = mergeKeys(store.keys, result.keys);
    store.last = { keys: result.keys, wpm: result.wpm, accuracy: result.accuracy, duration: result.duration, kind: result.kind, dateKey: result.dateKey, at: result.at };
    return { isBest: isBest, first: !prev, previousBest: prev };
  }

  return {
    DURATIONS: DURATIONS, HISTORY_CAP: HISTORY_CAP, CHARS_PER_SECOND: CHARS_PER_SECOND, MIN_ATTEMPTS: MIN_ATTEMPTS,
    hashString: hashString, makeRng: makeRng, shuffle: shuffle, dateKey: dateKey, dailySeed: dailySeed,
    buildText: buildText, keyOf: keyOf, newRun: newRun, isFinished: isFinished, typeChars: typeChars, backspace: backspace,
    finish: finish, elapsedMs: elapsedMs, correctChars: correctChars, metrics: metrics, round1: round1,
    mergeKeys: mergeKeys, keyRate: keyRate, level: level, mostMissed: mostMissed,
    emptyStore: emptyStore, sanitizeStore: sanitizeStore, capDaily: capDaily, dailyKey: dailyKey, bestKey: bestKey,
    classify: classify, recordRun: recordRun,
  };
});
