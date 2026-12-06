"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const L = require("../games/match/matchlogic.js");

describe("sizes and faces", () => {
  it("has Easy 4×3, Medium 4×4 and Hard 6×4, with enough original faces", () => {
    assert.deepEqual(L.SIZES.map((s) => [s.id, s.cols, s.rows, s.pairs]), [
      ["easy", 4, 3, 6],
      ["medium", 4, 4, 8],
      ["hard", 6, 4, 12],
    ]);
    assert.equal(L.FACES.length, 12);
    assert.equal(new Set(L.FACES.map((f) => f.id)).size, 12);
    L.FACES.forEach((f) => {
      assert.match(f.id, /^[a-z]+$/);
      assert.ok(f.title && f.title[0] === f.title[0].toUpperCase());
    });
    assert.equal(L.sizeById("nope").id, "easy");
    assert.equal(L.sizeById("hard").pairs, 12);
    assert.ok(L.faceById("leaf") && !L.faceById("copyrighted-character"));
  });
});

describe("seeded shuffle", () => {
  it("dateKey is the local date as YYYY-MM-DD", () => {
    assert.equal(L.dateKey(new Date(2026, 11, 7, 23, 59)), "2026-12-07");
    assert.equal(L.dateKey(new Date(2027, 0, 5, 0, 1)), "2027-01-05");
  });
  it("the daily deal is deterministic, valid pairs, and pinned for 2026-12-07", () => {
    const easy = L.deal("easy", L.dailySeed("2026-12-07", "easy"));
    const again = L.deal("easy", L.dailySeed("2026-12-07", "easy"));
    assert.ok(L.isValidDeal(easy) && L.isValidDeal(again));
    const faces = easy.cards.map((c) => c.face);
    assert.deepEqual(faces, again.cards.map((c) => c.face));
    // Pins: if this fails, the daily layout changed for everyone. Faces are append-only.
    assert.deepEqual(faces, ["seed", "fern", "shell", "fern", "shell", "pine", "pine", "seed", "sun", "sun", "stone", "stone"]);
    assert.equal(L.hashString(faces.join(",")), 3785160959);
    const medium = L.deal("medium", L.dailySeed("2026-12-07", "medium"));
    assert.ok(L.isValidDeal(medium));
    assert.deepEqual(medium.cards.map((c) => c.face), ["shell", "sun", "drop", "drop", "pine", "moon", "fern", "wave", "sun", "moon", "leaf", "fern", "pine", "leaf", "shell", "wave"]);
    assert.equal(L.hashString(medium.cards.map((c) => c.face).join(",")), 722345387);
    const hard = L.deal("hard", L.dailySeed("2026-12-07", "hard"));
    assert.ok(L.isValidDeal(hard));
    assert.deepEqual(hard.cards.map((c) => c.face), ["drop", "drop", "sun", "moon", "leaf", "bloom", "star", "stone", "bloom", "fern", "shell", "moon", "seed", "seed", "wave", "shell", "pine", "fern", "pine", "star", "wave", "sun", "leaf", "stone"]);
    assert.equal(L.hashString(hard.cards.map((c) => c.face).join(",")), 2719994697);
  });
  it("a different date or size gives a different layout, and the rng is deterministic", () => {
    const a = L.deal("easy", L.dailySeed("2026-12-07", "easy")).cards.map((c) => c.face).join();
    const b = L.deal("easy", L.dailySeed("2026-12-08", "easy")).cards.map((c) => c.face).join();
    const c = L.deal("medium", L.dailySeed("2026-12-07", "medium")).cards.map((c) => c.face).join();
    assert.notEqual(a, b);
    assert.notEqual(a, c);
    assert.ok(L.isValidDeal(L.deal("easy", L.dailySeed("2026-12-08", "easy"))));
    const r1 = L.makeRng("s"), r2 = L.makeRng("s");
    assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
  });
  it("practice seeds can differ, and every size is a valid pair packing", () => {
    const p1 = L.deal("hard", "twinleaf:practice:1");
    const p2 = L.deal("hard", "twinleaf:practice:2");
    assert.ok(L.isValidDeal(p1) && L.isValidDeal(p2));
    assert.notEqual(p1.cards.map((c) => c.face).join(), p2.cards.map((c) => c.face).join());
    L.SIZES.forEach((s) => assert.ok(L.isValidDeal(L.deal(s.id, "x"))));
    assert.ok(!L.isValidDeal(null));
    assert.ok(!L.isValidDeal({ size: "easy", cols: 4, rows: 3, pairs: 6, cards: [] }));
  });
});

describe("match logic", () => {
  function dailyEasy() { return L.deal("easy", L.dailySeed("2026-12-07", "easy")); }

  it("starts face-down, ignores a second flip of the same card, and starts the clock on the first flip", () => {
    const d = dailyEasy();
    assert.ok(d.cards.every((c) => c.state === "down"));
    assert.equal(L.elapsedMs(d, 9999), 0);
    assert.equal(L.flip(d, 0, 1000).event, "opened");
    assert.equal(d.start, 1000);
    assert.equal(d.cards[0].state, "up");
    assert.equal(L.flip(d, 0, 1100).event, "ignored");
    assert.equal(d.moves, 0);
    assert.equal(L.elapsedMs(d, 2500), 1500);
  });
  it("a matching second flip stays up and counts as one move", () => {
    const d = dailyEasy();
    // seed/fern/shell/fern — indices 1 and 3 are fern
    assert.equal(L.flip(d, 1, 0).event, "opened");
    const ev = L.flip(d, 3, 400);
    assert.equal(ev.event, "match");
    assert.equal(d.moves, 1);
    assert.equal(d.matched, 1);
    assert.equal(d.cards[1].state, "matched");
    assert.equal(d.cards[3].state, "matched");
    assert.deepEqual(d.open, []);
    assert.equal(L.flip(d, 1, 500).event, "ignored");
  });
  it("a miss stays up until resolve(), then both turn back down", () => {
    const d = dailyEasy();
    assert.equal(L.flip(d, 0, 0).event, "opened"); // seed
    const ev = L.flip(d, 1, 200);                  // fern
    assert.equal(ev.event, "mismatch");
    assert.equal(d.moves, 1);
    assert.equal(d.cards[0].state, "up");
    assert.equal(d.cards[1].state, "up");
    assert.equal(L.flip(d, 2, 300).event, "ignored"); // locked while pending
    L.resolve(d);
    assert.equal(d.cards[0].state, "down");
    assert.equal(d.cards[1].state, "down");
    assert.equal(d.pending, null);
    assert.equal(L.flip(d, 2, 400).event, "opened");
  });
  it("finishing the last pair ends the game and freezes the clock", () => {
    const d = dailyEasy();
    const pairs = [[0, 7], [1, 3], [2, 4], [5, 6], [8, 9], [10, 11]];
    pairs.forEach((p, i) => {
      L.flip(d, p[0], i * 100);
      const ev = L.flip(d, p[1], i * 100 + 50);
      assert.equal(ev.event, i === pairs.length - 1 ? "win" : "match");
    });
    assert.ok(L.isFinished(d));
    assert.equal(d.moves, 6);
    assert.equal(d.matched, 6);
    assert.equal(d.end, 550);
    assert.equal(L.elapsedMs(d, 99999), 550);
    assert.equal(L.flip(d, 0, 99999).event, "ignored");
  });
  it("out-of-range flips are ignored", () => {
    const d = dailyEasy();
    assert.equal(L.flip(d, -1, 0).event, "ignored");
    assert.equal(L.flip(d, 12, 0).event, "ignored");
    assert.equal(L.flip(d, 1.5, 0).event, "ignored");
  });
  it("arrow-key neighbours stay on the board", () => {
    assert.equal(L.neighbor(0, "left", 4, 12), 0);
    assert.equal(L.neighbor(0, "up", 4, 12), 0);
    assert.equal(L.neighbor(0, "right", 4, 12), 1);
    assert.equal(L.neighbor(0, "down", 4, 12), 4);
    assert.equal(L.neighbor(11, "right", 4, 12), 11);
    assert.equal(L.neighbor(11, "down", 4, 12), 11);
    assert.equal(L.neighbor(5, "left", 4, 12), 4);
  });
  it("formats times with a tenth of a second", () => {
    assert.equal(L.formatTime(0), "0:00.0");
    assert.equal(L.formatTime(530), "0:00.5");
    assert.equal(L.formatTime(12500), "0:12.5");
    assert.equal(L.formatTime(62500), "1:02.5");
    assert.equal(L.formatTime(-3), "0:00.0");
  });
});

describe("scoring and storage", () => {
  const mk = (over) => Object.assign({ kind: "practice", dateKey: "2026-12-07", size: "easy", timeMs: 20000, moves: 10, at: 1 }, over);

  it("classifies the first finished daily as scored, later ones as retries, practice always practice", () => {
    const s = L.emptyStore();
    assert.equal(L.classify(s, "daily", "2026-12-07", "easy"), "daily");
    L.recordRun(s, mk({ kind: "daily" }));
    assert.equal(L.classify(s, "daily", "2026-12-07", "easy"), "retry");
    assert.equal(L.classify(s, "daily", "2026-12-07", "hard"), "daily");
    assert.equal(L.classify(s, "daily", "2026-12-08", "easy"), "daily");
    assert.equal(L.classify(s, "practice", "2026-12-07", "easy"), "practice");
  });
  it("keeps the daily result per date and size, and a retry does not replace it", () => {
    const s = L.emptyStore();
    L.recordRun(s, mk({ kind: "daily", timeMs: 18000, moves: 8 }));
    L.recordRun(s, mk({ kind: "retry", timeMs: 9000, moves: 6 }));
    assert.equal(s.daily["2026-12-07:easy"].timeMs, 18000);
    assert.equal(s.history.length, 2);
    assert.equal(s.history[0].kind, "retry");
  });
  it("keeps the best per mode and size; retries count toward practice; lower time wins", () => {
    const s = L.emptyStore();
    let r = L.recordRun(s, mk({ kind: "daily", timeMs: 18000, moves: 8 }));
    assert.ok(r.isBest && r.first);
    r = L.recordRun(s, mk({ kind: "retry", timeMs: 9000, moves: 6 }));
    assert.ok(r.isBest && r.first);
    assert.equal(s.best["practice:easy"].timeMs, 9000);
    assert.equal(s.best["daily:easy"].timeMs, 18000);
    r = L.recordRun(s, mk({ kind: "practice", timeMs: 12000, moves: 7 }));
    assert.ok(!r.isBest);
    assert.equal(r.previousBest.timeMs, 9000);
    r = L.recordRun(s, mk({ kind: "practice", timeMs: 8000, moves: 9 }));
    assert.ok(r.isBest && !r.first);
    assert.equal(s.best["practice:easy"].timeMs, 8000);
    r = L.recordRun(s, mk({ kind: "practice", size: "hard", timeMs: 40000, moves: 20 }));
    assert.ok(r.first);
    assert.deepEqual(Object.keys(s.best).sort(), ["daily:easy", "practice:easy", "practice:hard"]);
  });
  it("breaks a time tie with fewer moves, and an equal run is not a new best", () => {
    const s = L.emptyStore();
    L.recordRun(s, mk({ timeMs: 15000, moves: 10 }));
    assert.ok(!L.recordRun(s, mk({ timeMs: 15000, moves: 10 })).isBest);
    assert.ok(L.recordRun(s, mk({ timeMs: 15000, moves: 8 })).isBest);
    assert.ok(!L.isBetter({ timeMs: 16000, moves: 1 }, { timeMs: 15000, moves: 20 }));
  });
  it("caps the history at 40, newest first", () => {
    assert.equal(L.HISTORY_CAP, 40);
    const s = L.emptyStore();
    for (let i = 0; i < 55; i++) L.recordRun(s, mk({ timeMs: i * 100, at: i }));
    assert.equal(s.history.length, 40);
    assert.equal(s.history[0].timeMs, 5400);
    assert.equal(s.history[39].timeMs, 1500);
  });
  it("caps the daily results at 40, dropping the oldest dates", () => {
    const s = L.emptyStore();
    for (let i = 1; i <= 48; i++) {
      const d = "2026-" + String(Math.ceil(i / 28)).padStart(2, "0") + "-" + String(((i - 1) % 28) + 1).padStart(2, "0");
      L.recordRun(s, mk({ kind: "daily", dateKey: d, at: i }));
    }
    const keys = Object.keys(s.daily).sort();
    assert.equal(keys.length, 40);
    assert.equal(keys[0], "2026-01-09:easy");
    assert.equal(keys[39], "2026-02-20:easy");
  });
  it("sanitizeStore repairs bad data and trims an over-long saved history", () => {
    assert.deepEqual(L.sanitizeStore(null), L.emptyStore());
    assert.deepEqual(L.sanitizeStore("nope"), L.emptyStore());
    const hist = [];
    for (let i = 0; i < 100; i++) hist.push({ timeMs: i, moves: 8, size: "easy", kind: "practice", dateKey: "2026-12-07" });
    hist.push(null, { timeMs: "x" }, { timeMs: 1, moves: 2, size: "jumbo" });
    const s = L.sanitizeStore({
      best: { "daily:easy": { timeMs: 12000, moves: 8 }, bad: { timeMs: "x" } },
      daily: { "2026-12-07:easy": { timeMs: 12000, moves: 8 }, junk: 5 },
      history: hist,
      last: { timeMs: 3, moves: 2 },
    });
    assert.equal(s.history.length, 40);
    assert.deepEqual(Object.keys(s.best), ["daily:easy"]);
    assert.deepEqual(Object.keys(s.daily), ["2026-12-07:easy"]);
    assert.ok(s.last);
    assert.deepEqual(L.sanitizeStore(JSON.parse(JSON.stringify(s))), s);
  });
});

describe("page files", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  it("the page loads the scripts and uses the shared bottom padding", () => {
    const html = read("match/index.html");
    ["matchlogic.js", "game.js"].forEach((f) => assert.ok(html.includes("games/match/" + f), f));
    assert.ok(html.includes("shared/base.css"));
    assert.ok(html.includes("Twinleaf"));
    assert.ok(!/\.shell\s*\{[^}]*padding/.test(read("games/match/match.css")), "match.css must not override the shell padding");
  });
  it("uses its own storage namespace, not the site name, and draws original faces", () => {
    const js = read("games/match/game.js");
    assert.ok(js.includes('"somo.match."'));
    assert.ok(!/somosudoku/.test(js));
    const logic = read("games/match/matchlogic.js");
    assert.ok(!/nintendo|pokemon|mario|disney|marvel|pokemon/i.test(logic + js));
  });
});
