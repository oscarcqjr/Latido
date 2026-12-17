import assert from "node:assert/strict";
import test from "node:test";
import {
  report,
  coherent,
  walk,
  simulate,
  verified,
} from "./policy-fixtures.ts";
import { interval, motion } from "./movement-fixtures.ts";
test("5E deterministic discrete reference, outside data, trust and continuity", () => {
  let seed = 79;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 120; i++) {
    const s = coherent();
    for (const x of s.samples) x.bpm = 70 + (next() % 61);
    const windows = walk().intervals.map((w) =>
      next() % 7 === 0 ? null : { ...w, steps: next() % 3 },
    );
    const m = motion(...windows.filter((w) => w !== null));
    const a = report(s, m);
    assert.deepEqual(a, report(s, structuredClone(m)));
    assert.equal(a.result, "insufficient_evidence");
    assert.equal(new Set(a.reasons.map((r) => r.code)).size, a.reasons.length);
    const bits = windows.map((w) => (w ? "1" : "0")).join("");
    const count = bits.replaceAll("0", "").length;
    const ok = (x: boolean) => (x ? "satisfied" : "unsatisfied");
    assert.equal(a.requirements.joint, ok(count >= 16));
    assert.equal(
      a.requirements.positive,
      ok(windows.filter((w) => w?.steps).length >= 10),
    );
    assert.equal(a.requirements.run, ok(bits.includes("1111111")));
    assert.equal(a.requirements.pairs, ok(count >= 12));
    assert.deepEqual(
      a,
      report(s, motion(...m.intervals, interval(600, 660, 100))),
    );
    assert.equal(
      simulate(a.requirements, verified, {
        ...verified,
        captureFreshness: "unknown",
      }).result,
      "insufficient_evidence",
    );
  }
});
