import test from "node:test";
import assert from "node:assert/strict";
import { baseline } from "../src/lab/source.ts";
import {
  resolutionStudy,
  aggregate,
  study,
  rate,
  type Observation,
} from "../src/lab/study.ts";
test("5F two-sided 95% Wilson interval, extremes and empty denominator", () => {
  assert.deepEqual(rate(0, 0), {
    numerator: 0,
    denominator: 0,
    value: null,
    ci95: null,
  });
  const [lo, hi] = rate(5, 10).ci95!;
  assert(Math.abs(lo - 0.23659309) < 1e-7 && Math.abs(hi - 0.76340691) < 1e-7);
  assert.equal(rate(0, 10).ci95![0], 0);
  assert.equal(rate(10, 10).ci95![1], 1);
  for (const x of [-1, 2, NaN, 0.5]) assert.throws(() => rate(x, 1));
});
test("5F complete mathematical table and exclusions without double counting", () => {
  const input: Observation[] = [];
  for (const reference of ["observed", "negative", "adversarial"] as const)
    for (const result of [
      "sufficient_evidence",
      "insufficient_evidence",
      "rejected",
    ] as const)
      input.push({ reference, result, modality: "running", family: "band" });
  input.push(
    { ...input[0], reference: "uncertain", result: null },
    { ...input[0], reference: "unusable" },
    { ...input[0], result: null },
    { ...input[0], reference: "uncertain" },
  );
  const { overall, strata } = aggregate(input);
  assert.deepEqual(
    [
      overall.total,
      overall.included,
      overall.excluded,
      overall.uncertain,
      overall.unusable,
    ],
    [13, 9, 4, 2, 3],
  );
  for (const row of overall.rows) {
    assert.deepEqual(
      row.cells.map((x) => x.value),
      [1 / 3, 1 / 3, 1 / 3],
    );
    assert.equal(row.withoutAcceptance.value, 2 / 3);
  }
  assert.equal(
    strata.reduce((n, x) => n + x.total, 0),
    13,
  );
  assert.throws(() => aggregate([{ ...input[0], family: "private" } as never]));
  assert.throws(() => aggregate(Array(10001).fill(input[0])));
});
test("5F independent labels, strata and technically unusable cases", () => {
  const x = study([
    { reference: "observed", scenario: baseline },
    {
      reference: "negative",
      scenario: { ...baseline, heart: "constant", family: "band" },
    },
    { reference: "adversarial", scenario: { ...baseline, overlap: true } },
  ]);
  assert.equal(x.overall.rows[0].cells[1].numerator, 1);
  assert.equal(x.overall.rows[1].cells[2].numerator, 1);
  assert.equal(x.overall.unusable, 1);
  assert.equal(x.overall.rows[2].cells[0].denominator, 0);
  assert(!JSON.stringify(x).includes("samples"));
});
test("5F aggregate resolution comparison without alternative decisions", () => {
  const r = resolutionStudy([
    baseline,
    { ...baseline, intervalSeconds: 60 },
    { ...baseline, fractionalTime: true },
  ]);
  assert.equal(r.excluded, 1);
  assert.deepEqual(
    r.profiles.map((p) => p.comparable),
    [0, 20, 20],
  );
  assert.deepEqual(
    r.profiles.map((p) => p.jointSeconds),
    [1200, 1200, 1200],
  );
  assert(!JSON.stringify(r).includes("result"));
});
