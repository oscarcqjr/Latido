import assert from "node:assert/strict";
import test from "node:test";
import { report, simulate, verified } from "./policy-fixtures.ts";
import { importedSource } from "../src/evidence/provenance.ts";
import { decide } from "../src/evidence/policy/decision.ts";
import type { Requirements } from "../src/evidence/policy/types.ts";
test("5E consistent P0 and two simulated P4 signals with an independent binding", () => {
  const a = report();
  assert.equal(a.result, "insufficient_evidence");
  assert.equal(a.primaryReason, "cardiacOrigin");
  const b = simulate(a.requirements);
  assert.equal(b.result, "sufficient_evidence");
  assert.equal(b.primaryReason, "met");
  for (const key of Object.keys(b.requirements) as (keyof Requirements)[]) {
    for (const state of ["unknown", "unsatisfied"] as const)
      assert.equal(
        decide({ ...b.requirements, [key]: state }, []).result,
        "insufficient_evidence",
      );
  }
  for (const pair of [
    [verified, importedSource()],
    [importedSource(), verified],
  ])
    assert.equal(
      simulate(a.requirements, ...pair).result,
      "insufficient_evidence",
    );
  for (const key of [
    "captureFreshness",
    "measurementIntegrity",
    "sessionBinding",
    "deliveryOrigin",
  ] as const)
    assert.equal(
      simulate(a.requirements, { ...verified, [key]: "unknown" }).result,
      "insufficient_evidence",
    );
  assert.equal(
    simulate(a.requirements, verified, verified, "unknown").result,
    "insufficient_evidence",
  );
});
test("5E precedence, warnings, closed catalog and order", () => {
  const s = report().requirements;
  const warn = simulate(s, verified, verified, "verified", [
    "plateau",
    "outlying_change",
  ]);
  assert.equal(warn.result, "sufficient_evidence");
  const fail = simulate(
    { ...s, positive: "unknown" },
    verified,
    verified,
    "failed",
    ["plateau", "plateau", "invalid_movement"],
  );
  assert.equal(fail.result, "rejected");
  assert.equal(fail.primaryReason, "invalid_movement");
  assert.deepEqual(
    fail,
    simulate({ ...s, positive: "unknown" }, verified, verified, "failed", [
      "invalid_movement",
      "plateau",
    ]),
  );
  assert.equal(
    simulate(s, { ...verified, deliveryOrigin: "failed" }).result,
    "rejected",
  );
  assert.throws(() => decide(s, ["injected" as never]));
  assert.throws(() => decide({} as Requirements, []));
});
