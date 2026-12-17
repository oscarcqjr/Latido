import test from "node:test";
import assert from "node:assert/strict";
import {
  baseline,
  generate,
  type Source,
  type Scenario,
} from "../src/lab/source.ts";
import { inspect } from "../src/lab/compatibility.ts";

// Discrete brute-force reference independent of production alignment and comparison.
function reference({ s, heart, movement }: Source) {
  const n = s.durationSeconds;
  const hr = new Uint8Array(n),
    mv = new Uint8Array(n);
  for (let i = 1; i < heart.length; i++) {
    const left = heart[i - 1].second,
      right = heart[i].second;
    if (right - left <= 10) hr.fill(1, left, right);
  }
  for (const row of movement)
    mv.fill(1, Math.max(0, row.start), Math.max(0, row.end));
  const joint = hr.map((x, i) => x * mv[i]);
  let comparable = 0,
    aggregationLoss = 0,
    alignmentLoss = 0;
  for (let from = 0; from < n; from += 30) {
    const end = from + 30;
    if (joint.slice(from, end).includes(0)) continue;
    const rows = movement.filter((x) => x.start < end && x.end > from);
    if (rows.some((x) => x.end - x.start > 30)) aggregationLoss++;
    else if (rows.some((x) => x.start < from || x.end > end)) alignmentLoss++;
    else comparable++;
  }
  const sum = (x: Uint8Array) => x.reduce((a, b) => a + b, 0);
  return {
    widthSeconds: 30,
    durationSeconds: n,
    heartSeconds: sum(hr),
    movementSeconds: sum(mv),
    jointSeconds: sum(joint),
    completeWindows: n / 30,
    comparable,
    aggregationLoss,
    alignmentLoss,
  };
}
test("5F 512 scenarios against a per-second reference, seed 510", () => {
  let seed = 510;
  const pick = <T>(xs: readonly T[]) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return xs[Math.floor((seed / 4294967296) * xs.length)];
  };
  for (let i = 0; i < 512; i++) {
    const movement = pick(["increments", "counter", "mean", "zero"] as const);
    const s: Scenario = {
      ...baseline,
      movement,
      modality: pick(["walking", "running"]),
      intervalSeconds: pick([1, 5, 30, 60]),
      heart: pick(["one", "five", "changes"]),
      shiftSeconds: pick([-29, -15, -5, 0, 0, 5, 15, 29]),
      pause: pick([true, false]),
      reset: movement === "counter" && pick([true, false]),
      durationSeconds: pick([600, 660, 900]),
    };
    const result = inspect(s);
    assert.deepEqual(result.metrics, reference(generate(s)), JSON.stringify(s));
    assert.deepEqual(result, inspect(s));
    assert.equal(result.provenance, "P0");
    assert.notEqual(result.result, "sufficient_evidence");
  }
});
