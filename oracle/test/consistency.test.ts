import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeMultimodal } from "../src/evidence/multimodal.ts";
import { interval, motion } from "./movement-fixtures.ts";
import { iso } from "./fixtures.ts";
const samples = Array.from({ length: 121 }, (_, i) => ({
  t: iso(i),
  bpm: 80 + Math.floor(i / 30),
}));
test("5D-C: five independent lags with rising steps and falling cadence", () => {
  const input = motion(
    ...[0, 30, 60, 90].map((s, i) =>
      interval(s, s + 30, i + 1, 90000 - i * 1000),
    ),
  );
  const r = analyzeMultimodal(samples, input);
  assert.ok(r.comparisons);
  assert.deepEqual(
    r.comparisons.map((c) => [c.lagSeconds, c.jointSeconds, c.pairedWindows]),
    [
      [0, 120, 4],
      [15, 105, 3],
      [30, 90, 3],
      [60, 60, 2],
      [90, 30, 1],
    ],
  );
  assert.equal(r.comparisons[0].derived?.together, 3);
  assert.equal(r.comparisons[0].reported?.opposite, 3);
  assert.equal(r.comparisons[4].derived, null);
});
test("5D-C: zero variation and partial source", () => {
  const input = motion(interval(0, 30, 0), interval(30, 60, 0));
  const r = analyzeMultimodal(samples, input);
  assert.equal(r.comparisons?.[0].derived?.stable, 1);
  assert.equal(r.comparisons?.[0].reported, null);
  assert.equal(r.alignment?.unknownMovementSeconds, 60);
  assert.equal(r.alignment?.windows[0].steps, 0);
});
test("5D-C: gaps and conflicts prevent comparisons across nonconsecutive windows", () => {
  for (const rows of [[], [interval(30, 60, 0, 40000)]]) {
    const r = analyzeMultimodal(
      samples,
      motion(interval(0, 30), ...rows, interval(60, 90)),
    );
    assert.equal(r.comparisons?.[0].derived, null);
    assert.equal(r.alignment?.conflictSeconds, rows.length * 30);
  }
});
test("5D-C: coarse resolution preserves totals and coverage without imputing cadence", () => {
  const m = motion(interval(0, 60, 55), interval(60, 120, 90));
  const r = analyzeMultimodal(samples, m);
  assert.equal(r.alignment?.jointSeconds, 120);
  assert.equal(r.movement?.observedSteps, 145);
  assert.equal(r.comparisons?.[0].derived, null);
  assert.equal(
    analyzeMultimodal(samples, m, 60).comparisons?.[0].derived?.together,
    1,
  );
});
