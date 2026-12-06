"use strict";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const K = require("../games/type/typelogic.js");
const P = require("../games/type/passages.js");

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);

describe("passages", () => {
  it("are original-looking plain text: enough of them, unique, only typeable characters", () => {
    assert.ok(P.length >= 24);
    assert.equal(new Set(P).size, P.length);
    P.forEach((p) => {
      assert.match(p, /^[A-Za-z ,.'?]+$/);
      assert.ok(p.length >= 120 && p.length <= 260, p.length + " " + p.slice(0, 20));
      assert.ok(!/  /.test(p) && p === p.trim());
    });
  });
});

describe("daily seed", () => {
  it("dateKey is the local date as YYYY-MM-DD", () => {
    assert.equal(K.dateKey(new Date(2026, 11, 7, 23, 59)), "2026-12-07");
    assert.equal(K.dateKey(new Date(2027, 0, 5, 0, 1)), "2027-01-05");
  });
  it("is stable for a date and differs between dates (pinned for 2026-12-07)", () => {
    const a = K.buildText(P, K.dailySeed("2026-12-07"), 30);
    const b = K.buildText(P, K.dailySeed("2026-12-07"), 30);
    assert.deepEqual(a, b);
    // Pins: if this fails, the daily passage changed for everyone. Passages are append-only.
    assert.deepEqual(a.parts, [7, 15, 11]);
    assert.equal(a.text.length, 552);
    assert.equal(K.hashString(a.text), 2446017467);
    assert.ok(a.text.startsWith("A map can show you where the river bends"));
    const c = K.buildText(P, K.dailySeed("2026-12-08"), 30);
    assert.deepEqual(c.parts, [9, 6, 27]);
    assert.notEqual(c.text, a.text);
  });
  it("the three lengths share their opening and each is long enough", () => {
    const t15 = K.buildText(P, K.dailySeed("2026-12-07"), 15).text;
    const t30 = K.buildText(P, K.dailySeed("2026-12-07"), 30).text;
    const t60 = K.buildText(P, K.dailySeed("2026-12-07"), 60).text;
    assert.ok(t30.startsWith(t15) && t60.startsWith(t30));
    K.DURATIONS.forEach((d) => assert.ok(K.buildText(P, "x", d).text.length >= d * K.CHARS_PER_SECOND));
  });
  it("a different seed gives a different practice text, and rng is deterministic", () => {
    assert.notEqual(K.buildText(P, "practice:1", 30).text, K.buildText(P, "practice:2", 30).text);
    const r1 = K.makeRng("s"), r2 = K.makeRng("s");
    assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
  });
  it("walks through every passage over the shuffle (no repeats within one text)", () => {
    const parts = K.buildText(P, "any", 60).parts;
    assert.equal(new Set(parts).size, parts.length);
  });
});

describe("typing, WPM and accuracy", () => {
  it("counts correct and wrong characters against the text", () => {
    const run = K.newRun("hello world", 30);
    K.typeChars(run, "helxo", 1000);
    assert.equal(run.typed, "helxo");
    assert.equal(run.strokes, 5);
    assert.equal(run.errors, 1);
    assert.equal(K.correctChars(run), 4);
    assert.deepEqual(run.keys.l, [2, 1]);   // the second l was typed as x
    assert.deepEqual(run.keys.o, [1, 0]);
  });
  it("net WPM uses correct characters, 5 per word, over the elapsed minutes", () => {
    const run = K.newRun("a".repeat(300), 60);
    K.typeChars(run, "a".repeat(100), 0);                 // start at t=0
    const m = K.metrics(run, 60000);                       // one minute later
    near(m.wpm, 100 / 5 / 1);                              // 20 WPM
    near(m.grossWpm, 20);
    const half = K.metrics(run, 30000);
    near(half.wpm, 40);
  });
  it("uncorrected mistakes cost net WPM but not gross WPM", () => {
    const run = K.newRun("a".repeat(100), 60);
    K.typeChars(run, "a".repeat(40) + "b".repeat(10), 0);
    const m = K.metrics(run, 60000);
    assert.equal(m.typed, 50);
    assert.equal(m.uncorrected, 10);
    near(m.wpm, 40 / 5);
    near(m.grossWpm, 50 / 5);
  });
  it("accuracy counts every keystroke, even mistakes that were corrected", () => {
    const run = K.newRun("abcd", 30);
    K.typeChars(run, "x", 0);
    K.backspace(run);
    K.typeChars(run, "abcd", 10);
    assert.equal(run.strokes, 5);
    assert.equal(run.errors, 1);
    const m = K.metrics(run, 5000);
    near(m.accuracy, 80);
    assert.equal(m.uncorrected, 0);
    assert.equal(m.correct, 4);
  });
  it("accuracy is 100% before typing and WPM is 0", () => {
    const run = K.newRun("abc", 30);
    const m = K.metrics(run, 99999);
    assert.equal(m.accuracy, 100);
    assert.equal(m.wpm, 0);
    assert.equal(m.elapsed, 0);
  });
  it("the clock starts on the first key and is capped at the test length", () => {
    const run = K.newRun("a".repeat(500), 15);
    assert.equal(K.elapsedMs(run, 5000), 0);
    K.typeChars(run, "a", 1000);
    assert.equal(K.elapsedMs(run, 3000), 2000);
    assert.equal(K.elapsedMs(run, 99999), 15000);
    K.finish(run, 99999);
    assert.equal(run.end, 16000);
    assert.equal(K.elapsedMs(run, 99999), 15000);
  });
  it("finishes when the text is complete, and ignores extra typing afterwards", () => {
    const run = K.newRun("hi", 30);
    K.typeChars(run, "hi!!", 500);
    assert.ok(K.isFinished(run));
    assert.equal(run.strokes, 2);
    assert.equal(run.end, 500);
    K.backspace(run);
    assert.equal(run.typed, "hi");
  });
  it("backspace never goes below empty and doesn't change stroke counts", () => {
    const run = K.newRun("abc", 30);
    K.typeChars(run, "ab", 0);
    K.backspace(run, 5);
    assert.equal(run.typed, "");
    assert.equal(run.strokes, 2);
  });
  it("tracks misses against the key that was expected, with capitals and ? mapped to their keys", () => {
    const run = K.newRun("Hi? ok", 30);
    K.typeChars(run, "Hx", 0);
    K.typeChars(run, "!", 1);
    K.typeChars(run, "-", 2);
    assert.deepEqual(run.keys.h, [1, 0]);
    assert.deepEqual(run.keys.i, [1, 1]);
    assert.deepEqual(run.keys["/"], [1, 1]);
    assert.deepEqual(run.keys[" "], [1, 1]);
    const caps = K.newRun("Hi", 30);
    K.typeChars(caps, "hi", 0);               // forgetting shift is a mistake on the h key
    assert.deepEqual(caps.keys.h, [1, 1]);
    assert.equal(K.keyOf("Q"), "q");
    assert.equal(K.keyOf("?"), "/");
  });
});

describe("heatmap", () => {
  it("merges key stats and ignores junk", () => {
    const merged = K.mergeKeys({ a: [10, 2], b: [4, 0] }, { a: [5, 1], c: [3, 3], bad: "x", worse: [-1, 0] });
    assert.deepEqual(merged, { a: [15, 3], b: [4, 0], c: [3, 3] });
    assert.deepEqual(K.mergeKeys(null, undefined), {});
  });
  it("aggregates an all-time map across runs through recordRun", () => {
    const store = K.emptyStore();
    const base = { kind: "practice", dateKey: "2026-12-07", duration: 30, wpm: 40, accuracy: 90, strokes: 0, errors: 0, at: 1 };
    K.recordRun(store, Object.assign({}, base, { keys: { e: [10, 1], t: [5, 0] } }));
    K.recordRun(store, Object.assign({}, base, { keys: { e: [10, 3], q: [4, 4] } }));
    assert.deepEqual(store.keys, { e: [20, 4], t: [5, 0], q: [4, 4] });
    assert.deepEqual(store.last.keys, { e: [10, 3], q: [4, 4] });
  });
  it("needs a few attempts before a key gets a rate", () => {
    assert.equal(K.keyRate([2, 1]), null);
    assert.equal(K.keyRate(undefined), null);
    assert.equal(K.keyRate([3, 1]), 1 / 3);
    assert.equal(K.keyRate([2, 1], 2), 0.5);
  });
  it("bands error rates", () => {
    assert.equal(K.level(null), -1);
    assert.equal(K.level(0), 0);
    assert.equal(K.level(0.01), 1);
    assert.equal(K.level(0.049), 1);
    assert.equal(K.level(0.05), 2);
    assert.equal(K.level(0.099), 2);
    assert.equal(K.level(0.1), 3);
    assert.equal(K.level(0.2), 4);
    assert.equal(K.level(1), 4);
  });
  it("lists the most missed keys by rate, then misses, ignoring thin or clean keys", () => {
    const keys = { a: [20, 2], b: [10, 5], c: [2, 2], d: [30, 0], e: [40, 4], f: [10, 5] };
    const top = K.mostMissed(keys, 3);
    assert.deepEqual(top.map((t) => t.key), ["b", "f", "e"]);
    assert.equal(top[0].rate, 0.5);
    assert.ok(!K.mostMissed(keys, 10).some((t) => t.key === "c" || t.key === "d"));
    assert.deepEqual(K.mostMissed({}, 3), []);
  });
});

describe("saved scores", () => {
  const mk = (over) => Object.assign({ kind: "practice", dateKey: "2026-12-07", duration: 30, wpm: 50, accuracy: 95, strokes: 100, errors: 5, keys: {}, at: 1 }, over);

  it("classifies the first finished daily as scored, later ones as retries, practice always practice", () => {
    const s = K.emptyStore();
    assert.equal(K.classify(s, "daily", "2026-12-07", 30), "daily");
    K.recordRun(s, mk({ kind: "daily" }));
    assert.equal(K.classify(s, "daily", "2026-12-07", 30), "retry");
    assert.equal(K.classify(s, "daily", "2026-12-07", 60), "daily");   // another length is its own daily
    assert.equal(K.classify(s, "daily", "2026-12-08", 30), "daily");   // a new day starts fresh
    assert.equal(K.classify(s, "practice", "2026-12-07", 30), "practice");
  });
  it("keeps the daily result per date, and a retry doesn't replace it", () => {
    const s = K.emptyStore();
    K.recordRun(s, mk({ kind: "daily", wpm: 44 }));
    K.recordRun(s, mk({ kind: "retry", wpm: 70 }));
    assert.equal(s.daily["2026-12-07:30"].wpm, 44);
    assert.equal(s.history.length, 2);
    assert.equal(s.history[0].kind, "retry");
  });
  it("keeps the best per mode and length; retries count toward practice", () => {
    const s = K.emptyStore();
    let r = K.recordRun(s, mk({ kind: "daily", wpm: 44 }));
    assert.ok(r.isBest && r.first);
    r = K.recordRun(s, mk({ kind: "retry", wpm: 70 }));
    assert.ok(r.isBest && r.first);                       // first practice score
    assert.equal(s.best["practice:30"].wpm, 70);
    assert.equal(s.best["daily:30"].wpm, 44);
    r = K.recordRun(s, mk({ kind: "practice", wpm: 60 }));
    assert.ok(!r.isBest);
    assert.equal(r.previousBest.wpm, 70);
    r = K.recordRun(s, mk({ kind: "practice", wpm: 71 }));
    assert.ok(r.isBest && !r.first);
    assert.equal(s.best["practice:30"].wpm, 71);
    r = K.recordRun(s, mk({ kind: "practice", duration: 15, wpm: 10 }));
    assert.ok(r.first);
    assert.deepEqual(Object.keys(s.best).sort(), ["daily:30", "practice:15", "practice:30"]);
  });
  it("breaks a WPM tie with accuracy", () => {
    const s = K.emptyStore();
    K.recordRun(s, mk({ wpm: 50, accuracy: 90 }));
    assert.ok(!K.recordRun(s, mk({ wpm: 50, accuracy: 90 })).isBest);
    assert.ok(K.recordRun(s, mk({ wpm: 50, accuracy: 96 })).isBest);
  });
  it("caps the history at 40, newest first", () => {
    assert.equal(K.HISTORY_CAP, 40);
    const s = K.emptyStore();
    for (let i = 0; i < 55; i++) K.recordRun(s, mk({ wpm: i, at: i }));
    assert.equal(s.history.length, 40);
    assert.equal(s.history[0].wpm, 54);
    assert.equal(s.history[39].wpm, 15);
  });
  it("caps the daily results at 40, dropping the oldest dates", () => {
    const s = K.emptyStore();
    for (let i = 1; i <= 48; i++) {
      const d = "2026-" + String(Math.ceil(i / 28)).padStart(2, "0") + "-" + String(((i - 1) % 28) + 1).padStart(2, "0");
      K.recordRun(s, mk({ kind: "daily", dateKey: d, at: i }));
    }
    const keys = Object.keys(s.daily).sort();
    assert.equal(keys.length, 40);
    assert.equal(keys[0], "2026-01-09:30");
    assert.equal(keys[39], "2026-02-20:30");
  });
  it("sanitizeStore repairs bad data and trims an over-long saved history", () => {
    assert.deepEqual(K.sanitizeStore(null), K.emptyStore());
    assert.deepEqual(K.sanitizeStore("nope"), K.emptyStore());
    const hist = [];
    for (let i = 0; i < 100; i++) hist.push({ wpm: i, accuracy: 90, duration: 30, kind: "practice", dateKey: "2026-12-07" });
    hist.push(null, { wpm: "x" });
    const s = K.sanitizeStore({ best: { "daily:30": { wpm: 50, accuracy: 90 }, bad: { wpm: "x" } }, daily: { "2026-12-07:30": { wpm: 40, accuracy: 90 }, junk: 5 }, history: hist, keys: { a: [3, 1], b: "z" }, last: { wpm: 3, keys: {} } });
    assert.equal(s.history.length, 40);
    assert.deepEqual(Object.keys(s.best), ["daily:30"]);
    assert.deepEqual(Object.keys(s.daily), ["2026-12-07:30"]);
    assert.deepEqual(s.keys, { a: [3, 1] });
    assert.ok(s.last);
    assert.deepEqual(K.sanitizeStore(JSON.parse(JSON.stringify(s))), s);
  });
});

describe("page files", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  it("the page loads the three scripts and uses the shared bottom padding", () => {
    const html = read("type/index.html");
    ["passages.js", "typelogic.js", "game.js"].forEach((f) => assert.ok(html.includes("games/type/" + f), f));
    assert.ok(html.includes("shared/base.css"));
    assert.ok(!/\.shell\s*\{[^}]*padding/.test(read("games/type/type.css")), "type.css must not override the shell padding");
  });
  it("uses its own storage namespace, not the site name", () => {
    const js = read("games/type/game.js");
    assert.ok(js.includes('"somo.type."'));
    assert.ok(!/somosudoku/.test(js));
  });
});
