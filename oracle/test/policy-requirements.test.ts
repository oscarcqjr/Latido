import test from "node:test";
import assert from "node:assert/strict";
import { motion, interval } from "./movement-fixtures.ts";
import { report, walk } from "./policy-fixtures.ts";
const req = (m: unknown) => report(undefined, m).requirements;
test("5E inclusive thresholds and one second below", () => {
  assert.equal(req(walk(16)).joint, "satisfied");
  assert.equal(
    req(motion(...walk(15).intervals, interval(450, 479))).joint,
    "unsatisfied",
  );
  for (const n of [9, 10, 11, 12]) {
    const r = req(walk(n));
    assert.equal(r.positive, n >= 10 ? "satisfied" : "unsatisfied");
    assert.equal(r.pairs, n >= 12 ? "satisfied" : "unsatisfied");
  }
  for (const n of [6, 7])
    assert.equal(req(walk(n)).run, n === 7 ? "satisfied" : "unsatisfied");
  const alternating = motion(
    ...walk().intervals.map((w, i) =>
      i % 2 ? w : interval(i * 30, i * 30 + 30, null, 50000),
    ),
  );
  assert.equal(req(alternating).run, "unsatisfied");
});
test("5E no imputation, measured zero, outside data, conflict and partial coverage", () => {
  for (const m of [
    motion(interval(0, 300, 500), interval(300, 600, 500)),
    motion(interval(600, 900, 500)),
    motion(...walk().intervals.map((w) => ({ ...w, steps: 0 }))),
    motion(...walk().intervals.map((w) => ({ ...w, cadenceMilliSpm: 0 }))),
    motion(interval(-1, 29), ...walk(10).intervals.slice(1)),
  ]) {
    assert.equal(req(m).positive, "unsatisfied");
  }
  assert.equal(req(walk(20)).positive, "satisfied");
  assert.equal(req(null).positive, "unknown");
  assert.equal(req(motion(interval(600, 630))).joint, "unsatisfied");
  assert.equal(
    req(motion(interval(0, 300), interval(300, 600))).joint,
    "satisfied",
  );
});
test("5E positive cadence even when the reported mean rounds to zero", () => {
  const tiny = motion(
    ...Array.from({ length: 10 }, (_, i) => [
      interval(30 * i, 30 * i + 1, null, 1),
      interval(30 * i + 1, 30 * i + 30, null, 0),
    ]).flat(),
  );
  assert.equal(req(tiny).positive, "satisfied");
});
