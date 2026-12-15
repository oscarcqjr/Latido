import assert from "node:assert/strict";
import { session } from "./fixtures.ts";
import { maximal, motion, interval } from "./movement-fixtures.ts";
import { parseMovement } from "../src/evidence/movement.ts";
import { analyzeMultimodal } from "../src/evidence/multimodal.ts";
import { requirements } from "../src/evidence/policy/requirements.ts";
import { decide } from "../src/evidence/policy/decision.ts";
import { evaluateEvidence } from "../src/evidence/policy/evaluate.ts";
const repeats = 40;
for (const size of [601, 14401, 20000]) {
  const s = session(size - 1, 1, size - 1);
  const m =
    size === 601
      ? motion(...Array.from({ length: 600 }, (_, i) => interval(i, i + 1)))
      : maximal();
  const series = parseMovement(m);
  const base = () => analyzeMultimodal(s.samples, m);
  const analysis = base();
  const pure = () => {
    const { states, codes } = requirements(analysis, series, 0);
    return decide(states, codes);
  };
  const full = () => evaluateEvidence(s, m, size - 1);
  const check = full();
  assert(check.ok);
  if (size === 20000) assert.equal(check.report.primaryReason, "too_long");
  else assert.deepEqual(check.report, pure());
  for (const [stage, fn] of Object.entries({ base, pure, full })) {
    for (let i = 0; i < 5; i++) fn();
    const times: number[] = [];
    for (let i = 0; i < repeats; i++) {
      const start = performance.now();
      fn();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const percentile = (q: number) =>
      times[Math.ceil(q * times.length) - 1].toFixed(3);
    console.log(size, stage, percentile(0.5), percentile(0.95));
  }
}
