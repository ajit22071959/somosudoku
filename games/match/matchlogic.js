/**
 * Twinleaf logic: pure functions used by the page and by Node tests.
 *
 * A deal is a shuffled board of face-down pairs. Flip two cards; a match stays
 * up, a miss flips back after the page calls resolve(). The clock starts on the
 * first flip. Times are milliseconds from any clock; the page passes Date.now().
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TwinleafLogic = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var HISTORY_CAP = 40; // same cap as Keystream and saved sudoku games

  /** Twelve original face ids — enough for Hard (12 pairs). Titles are for labels. */
  var FACES = [
    { id: "leaf", title: "Leaf" },
    { id: "moon", title: "Moon" },
    { id: "sun", title: "Sun" },
    { id: "drop", title: "Drop" },
    { id: "star", title: "Star" },
    { id: "seed", title: "Seed" },
    { id: "wave", title: "Wave" },
    { id: "stone", title: "Stone" },
    { id: "bloom", title: "Bloom" },
    { id: "fern", title: "Fern" },
    { id: "pine", title: "Pine" },
    { id: "shell", title: "Shell" },
  ];

  var SIZES = [
    { id: "easy", label: "Easy", cols: 4, rows: 3, pairs: 6 },
    { id: "medium", label: "Medium", cols: 4, rows: 4, pairs: 8 },
    { id: "hard", label: "Hard", cols: 6, rows: 4, pairs: 12 },
  ];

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
  /** Same seed for every visitor on a given local date and size. */
  function dailySeed(key, sizeId) { return "twinleaf:daily:" + key + ":" + sizeId; }

  function sizeById(id) {
    var i;
    for (i = 0; i < SIZES.length; i++) if (SIZES[i].id === id) return SIZES[i];
    return SIZES[0];
  }
  function faceById(id) {
    var i;
    for (i = 0; i < FACES.length; i++) if (FACES[i].id === id) return FACES[i];
    return null;
  }

  /**
   * Deal a board. Seeded shuffle picks which faces appear (for sizes under 12
   * pairs) and then shuffles the pair of each into place.
   */
  function deal(sizeId, seed) {
    var size = sizeById(sizeId);
    var rng = makeRng(seed);
    var faces = FACES.map(function (f) { return f.id; });
    shuffle(faces, rng);
    faces = faces.slice(0, size.pairs);
    var pack = [];
    faces.forEach(function (f) { pack.push(f); pack.push(f); });
    shuffle(pack, rng);
    return {
      size: size.id,
      cols: size.cols,
      rows: size.rows,
      pairs: size.pairs,
      seed: String(seed),
      cards: pack.map(function (face, i) { return { i: i, face: face, state: "down" }; }),
      open: [],
      matched: 0,
      moves: 0,
      start: null,
      end: null,
      pending: null,
    };
  }

  /** Every face appears exactly twice, the count matches the size, and ids are known. */
  function isValidDeal(d) {
    if (!d || !Array.isArray(d.cards)) return false;
    var size = sizeById(d.size);
    if (d.cards.length !== size.pairs * 2) return false;
    if (d.cols !== size.cols || d.rows !== size.rows || d.pairs !== size.pairs) return false;
    var counts = {};
    var i, f;
    for (i = 0; i < d.cards.length; i++) {
      f = d.cards[i] && d.cards[i].face;
      if (!faceById(f)) return false;
      counts[f] = (counts[f] || 0) + 1;
    }
    var ids = Object.keys(counts);
    if (ids.length !== size.pairs) return false;
    for (i = 0; i < ids.length; i++) if (counts[ids[i]] !== 2) return false;
    return true;
  }

  function isFinished(d) { return !!(d && d.end !== null); }

  function canFlip(d, i) {
    if (!d || d.end !== null || d.pending) return false;
    if (i !== (i | 0) || i < 0 || i >= d.cards.length) return false;
    if (d.cards[i].state !== "down") return false;
    if (d.open.length >= 2) return false;
    return true;
  }

  /**
   * Flip card i. now is used to start or stop the clock.
   * Returns {event: "ignored"|"opened"|"match"|"mismatch"|"win", a?, b?}.
   */
  function flip(d, i, now) {
    if (!canFlip(d, i)) return { event: "ignored" };
    if (d.start === null) d.start = now;
    d.cards[i].state = "up";
    d.open.push(i);
    if (d.open.length < 2) return { event: "opened", a: i };
    d.moves++;
    var a = d.open[0], b = d.open[1];
    if (d.cards[a].face === d.cards[b].face) {
      d.cards[a].state = "matched";
      d.cards[b].state = "matched";
      d.matched++;
      d.open = [];
      if (d.matched === d.pairs) {
        d.end = now;
        return { event: "win", a: a, b: b };
      }
      return { event: "match", a: a, b: b };
    }
    d.pending = [a, b];
    return { event: "mismatch", a: a, b: b };
  }

  /** Turn a pending mismatch back face-down. No-op if nothing is pending. */
  function resolve(d) {
    if (!d || !d.pending) return d;
    d.pending.forEach(function (i) {
      if (d.cards[i] && d.cards[i].state === "up") d.cards[i].state = "down";
    });
    d.open = [];
    d.pending = null;
    return d;
  }

  function elapsedMs(d, now) {
    if (!d || d.start === null) return 0;
    var end = d.end !== null ? d.end : now;
    return Math.max(0, end - d.start);
  }

  /** Minutes, zero-padded seconds, and one tenth: 0:05.3 or 1:02.0 */
  function formatTime(ms) {
    ms = Math.max(0, Math.round(Number(ms) || 0));
    var tenths = Math.floor(ms / 100);
    var totalSec = Math.floor(tenths / 10);
    var t = tenths % 10;
    var m = Math.floor(totalSec / 60);
    var s = totalSec % 60;
    return m + ":" + pad2(s) + "." + t;
  }

  /** Neighbour index for arrow-key movement; stays on the board (no wrap). */
  function neighbor(index, dir, cols, n) {
    if (index < 0 || index >= n) return index;
    var r = Math.floor(index / cols), c = index % cols;
    var rows = Math.ceil(n / cols);
    if (dir === "left") c = Math.max(0, c - 1);
    else if (dir === "right") c = Math.min(cols - 1, c + 1);
    else if (dir === "up") r = Math.max(0, r - 1);
    else if (dir === "down") r = Math.min(rows - 1, r + 1);
    else return index;
    var j = r * cols + c;
    return j >= n ? index : j;
  }

  // ---------- saved scores ----------
  function emptyStore() { return { v: 1, best: {}, daily: {}, history: [], last: null }; }
  function isNum(x) { return typeof x === "number" && isFinite(x); }
  function isSizeId(id) { return SIZES.some(function (s) { return s.id === id; }); }

  function sanitizeStore(raw, cap) {
    var s = emptyStore();
    if (!raw || typeof raw !== "object") return s;
    cap = cap || HISTORY_CAP;
    if (raw.best && typeof raw.best === "object") {
      Object.keys(raw.best).forEach(function (k) {
        var b = raw.best[k];
        if (b && isNum(b.timeMs) && isNum(b.moves) && b.moves >= 0) {
          s.best[k] = { timeMs: b.timeMs, moves: b.moves | 0, dateKey: String(b.dateKey || ""), at: isNum(b.at) ? b.at : 0 };
        }
      });
    }
    if (raw.daily && typeof raw.daily === "object") {
      Object.keys(raw.daily).forEach(function (k) {
        var d = raw.daily[k];
        if (d && isNum(d.timeMs) && isNum(d.moves)) {
          s.daily[k] = { timeMs: d.timeMs, moves: d.moves | 0, at: isNum(d.at) ? d.at : 0 };
        }
      });
      s.daily = capDaily(s.daily, cap);
    }
    if (Array.isArray(raw.history)) {
      s.history = raw.history.filter(function (h) {
        return h && isNum(h.timeMs) && isNum(h.moves) && isSizeId(h.size);
      }).slice(0, cap);
    }
    if (raw.last && typeof raw.last === "object" && isNum(raw.last.timeMs)) s.last = raw.last;
    return s;
  }

  function capDaily(daily, cap) {
    var keys = Object.keys(daily).sort();
    var out = {};
    keys.slice(Math.max(0, keys.length - cap)).forEach(function (k) { out[k] = daily[k]; });
    return out;
  }
  function dailyKey(dKey, sizeId) { return dKey + ":" + sizeId; }
  function bestKey(kind, sizeId) { return (kind === "daily" ? "daily" : "practice") + ":" + sizeId; }

  /**
   * What a finished run counts as. Daily mode: the first finish for that date and
   * size is the scored "daily"; later finishes of the same layout are "retry"
   * (they count as practice). Practice mode is always "practice".
   */
  function classify(store, mode, dKey, sizeId) {
    if (mode !== "daily") return "practice";
    return store.daily[dailyKey(dKey, sizeId)] ? "retry" : "daily";
  }

  /** Lower time wins; a tied time is broken by fewer moves. */
  function isBetter(candidate, prev) {
    if (!prev) return true;
    if (candidate.timeMs < prev.timeMs) return true;
    if (candidate.timeMs > prev.timeMs) return false;
    return candidate.moves < prev.moves;
  }

  /**
   * Add a finished run to the store (mutates it). result: {kind, dateKey, size,
   * timeMs, moves, at}. Returns {isBest (also true for the first score), first, previousBest}.
   */
  function recordRun(store, result, cap) {
    cap = cap || HISTORY_CAP;
    var entry = {
      kind: result.kind, dateKey: result.dateKey, size: result.size,
      timeMs: result.timeMs, moves: result.moves, at: result.at,
    };
    store.history.unshift(entry);
    if (store.history.length > cap) store.history.length = cap;
    if (result.kind === "daily") {
      store.daily[dailyKey(result.dateKey, result.size)] = { timeMs: result.timeMs, moves: result.moves, at: result.at };
      store.daily = capDaily(store.daily, cap);
    }
    var bk = bestKey(result.kind, result.size), prev = store.best[bk] || null;
    var better = isBetter(result, prev);
    if (better) store.best[bk] = { timeMs: result.timeMs, moves: result.moves, dateKey: result.dateKey, at: result.at };
    store.last = entry;
    return { isBest: better, first: !prev, previousBest: prev };
  }

  return {
    FACES: FACES, SIZES: SIZES, HISTORY_CAP: HISTORY_CAP,
    hashString: hashString, makeRng: makeRng, shuffle: shuffle, dateKey: dateKey, dailySeed: dailySeed,
    sizeById: sizeById, faceById: faceById, deal: deal, isValidDeal: isValidDeal,
    isFinished: isFinished, canFlip: canFlip, flip: flip, resolve: resolve,
    elapsedMs: elapsedMs, formatTime: formatTime, neighbor: neighbor,
    emptyStore: emptyStore, sanitizeStore: sanitizeStore, capDaily: capDaily,
    dailyKey: dailyKey, bestKey: bestKey, classify: classify, isBetter: isBetter, recordRun: recordRun,
  };
});
