import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseMovement,
  summarizeMovement,
  MovementError,
} from "../src/evidence/movement.ts";
import { interval, motion, maximal } from "./movement-fixtures.ts";
test("5D-B: ceros, huecos y denominadores separados", () => {
  const m = summarizeMovement(
    parseMovement(
      motion(
        interval(0, 30, 42, 84000),
        interval(30, 60, 45),
        interval(60, 90, 0, 0),
        interval(120, 150, null, 93000),
      ),
    ),
  );
  assert.equal(m.observedSteps, 87);
  assert.equal(m.unknownSeconds, 30);
  assert.equal(m.gaps, 1);
  assert.deepEqual(m.seconds, {
    reported_zero: 30,
    reported_movement: 90,
    conflicting: 0,
  });
  assert.equal(m.derivedCadenceMilliSpm, 58000);
  assert.equal(m.reportedCadenceMilliSpm, 59000);
  const z = summarizeMovement(parseMovement(motion(interval(0, 1, null, 0))));
  assert.equal(z.observedSteps, null);
  assert.equal(z.derivedCadenceMilliSpm, null);
  assert.equal(z.reportedCadenceMilliSpm, 0);
  assert.equal(
    summarizeMovement(parseMovement(motion(interval(0, 5, 0, 1)))).seconds
      .conflicting,
    5,
  );
});
test("5D-B: límites, tipos, orden, campos y calendario", () => {
  const r = interval(0, 300, 60000, 1000000),
    m = motion(r);
  assert.equal(parseMovement({ ...m, modality: "running" }).segments.length, 1);
  for (const bad of [
    null,
    {},
    motion(),
    { ...m, modality: "bike" },
    { ...m, version: 2 },
    { ...m, level: "P4" },
    motion(interval(0, 301)),
    motion(interval(2, 2)),
    motion(interval(2, 1)),
    motion(r, r),
    motion(r, interval(299, 310)),
    motion(interval(500, 510), r),
    motion(r, interval(14400, 14401)),
    motion(interval(0, 1, null, null)),
    motion(interval(0, 1, 0, 1000001)),
    ...[NaN, Infinity, -1, 1.5, 60001, "2", false, undefined].map((steps) => ({
      ...m,
      intervals: [{ ...r, steps }],
    })),
    ...[
      { start: "2025-02-29T00:00:00Z" },
      { end: "1970-01-01T00:05:00.1Z" },
      { counter: 123 },
      { cadenceMilliSpm: 0.1 },
      { steps: undefined },
    ].map((x) => ({ ...m, intervals: [{ ...r, ...x }] })),
  ])
    assert.throws(() => parseMovement(bad), MovementError);
});
test("5D-B: JSON exacto, claves duplicadas y tamaño en bytes", () => {
  const raw = JSON.stringify(motion(interval(0, 1, 8)));
  for (const bad of [
    raw.replace('"steps":8', '"steps":8,"st\\u0065ps":8'),
    raw.replace(":8", ":8.00000000000000001"),
    raw.replace(":8", ":1e-999"),
    new Uint8Array([255]),
    "[".repeat(10000),
  ])
    assert.throws(() => parseMovement(bad), MovementError);
  assert.equal(parseMovement(raw.replace(":8", ":80e-1")).segments[0].steps, 8);
  assert.equal(parseMovement(raw.padEnd(2000000)).segments.length, 1);
  assert.throws(() => parseMovement(raw.padEnd(1999999) + "é"), /too_large/);
});
test("5D-B: máximo estructural y conservación de incrementos", () => {
  const max = maximal();
  const summary = summarizeMovement(
    parseMovement(Buffer.from(JSON.stringify(max))),
  );
  assert.equal(summary.observedSteps, 14400);
  assert.equal(summary.coveredSeconds, 14400);
  assert.throws(() =>
    parseMovement(motion(...max.intervals, interval(14400, 14401))),
  );
  assert.equal(
    summarizeMovement(
      parseMovement(motion(interval(0, 30, 10), interval(30, 60, 20))),
    ).observedSteps,
    30,
  );
});
test("5D-B: redondeo y cotas aritméticas sin pérdida de pasos", () => {
  const round = summarizeMovement(
    parseMovement(motion(interval(0, 64, 1, 500))),
  );
  assert.equal(round.derivedCadenceMilliSpm, 938);
  const max = motion(
    ...Array.from({ length: 14400 }, (_, i) =>
      interval(i, i + 1, 60000, 1000000),
    ),
  );
  const s = summarizeMovement(parseMovement(max));
  assert.equal(s.observedSteps, 864000000);
  assert.equal(s.derivedCadenceMilliSpm, 3600000000);
  assert.equal(s.reportedCadenceMilliSpm, 1000000);
  assert.equal(s.unknownSeconds, 0);
});
