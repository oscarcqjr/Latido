import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/evidence/engine.ts";
import { iso, session } from "./fixtures.ts";
import { computeSessionHash, parseSession } from "../src/session.ts";
const series = (seconds: number[]) =>
  seconds.map((t, i) => ({ t: iso(t), bpm: 70 + i }));
test("5B: ventanas, extremos, cuantiles y cambios", () => {
  const r = analyze(series([0, 10, 20, 30, 40, 50, 60]));
  assert.ok(r.available);
  assert.deepEqual(r.time.bpm, {
    min: 70,
    max: 76,
    q1: 71.5,
    q3: 74.5,
    median: 73,
    mean: 73,
    iqr: 3,
    mad: 2,
  });
  assert.deepEqual(
    r.time.windows.map((w) => [w.samples, w.medianChangeBpm]),
    [
      [3, null],
      [4, 3.5],
    ],
  );
  assert.equal(r.time.coveredSeconds, 60);
});
test("5B: huecos, cruce de ventana y final parcial", () => {
  const r = analyze(series([0, 8, 17, 25, 34, 101, 105]));
  assert.ok(r.available);
  assert.deepEqual(
    r.time.windows.map((w) => [
      w.offsetSeconds,
      w.coveredSeconds,
      w.durationSeconds,
    ]),
    [
      [0, 30, 30],
      [30, 4, 30],
      [90, 4, 15],
    ],
  );
  assert.equal(r.time.emptyWindows, 1);
  assert.equal(r.time.unknownSeconds, 67);
  assert.equal(r.time.gaps, 1);
  assert.ok(r.time.windows.every((w) => w.medianChangeBpm === null));
});
test("5B: desconocido frente a contradicción y límites estructurales", () => {
  for (const s of [[], series([1])])
    assert.equal(analyze(s).findings[0].kind, "uncertainty");
  for (const bpm of [NaN, Infinity, -1, 301, 1.1])
    assert.equal(analyze([{ t: iso(0), bpm }]).findings[0].code, "invalid_bpm");
  for (const s of [
    series([0, 0]),
    series([1, 0]),
    [{ t: "2025-02-29T00:00:00Z", bpm: 80 }],
  ])
    assert.equal(analyze(s).findings[0].code, "invalid_time");
  assert.equal(
    analyze(session(20000, 1).samples).findings[0].code,
    "sample_limit",
  );
  const r = analyze([
    { t: "0000-01-01T00:00:00Z", bpm: 0 },
    { t: "9999-12-31T23:59:59Z", bpm: 300 },
  ]);
  assert.ok(r.available);
  assert.equal(r.time.coveredSeconds, 0);
  assert.equal(r.time.windows.length, 2);
});
test("5B: determinismo, entrada congelada, C1 y conservación hasta 20000 muestras", () => {
  const s = parseSession(session(19999, 1));
  const hash = computeSessionHash(s);
  s.samples.forEach((p) => Object.freeze(p));
  Object.freeze(s.samples);
  for (const size of [15, 30, 60] as const) {
    const r = analyze(s.samples, size);
    assert.ok(r.available);
    assert.equal(
      r.time.windows.reduce((n, w) => n + w.samples, 0),
      20000,
    );
    assert.equal(
      r.time.windows.reduce((n, w) => n + w.coveredSeconds, 0),
      19999,
    );
    assert.deepEqual(r, analyze(s.samples, size));
  }
  assert.equal(computeSessionHash(s), hash);
});
