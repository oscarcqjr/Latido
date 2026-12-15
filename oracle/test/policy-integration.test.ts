import test from "node:test";
import assert from "node:assert/strict";
import { session, user, xml } from "./fixtures.ts";
import { parseTcx } from "../src/tcx.ts";
import { computeSessionHash, parseSession, evaluate } from "../src/session.ts";
import { report, coherent, simulate, walk } from "./policy-fixtures.ts";
import { evaluateEvidence } from "../src/evidence/policy/evaluate.ts";
import { motion, interval, maximal } from "./movement-fixtures.ts";
test("5E 80–81, C1, score y perfil TCX", () => {
  const s = parseSession(session(600, 10, 600));
  const hash = computeSessionHash(s);
  const a = report(s);
  assert.equal(a.result, "insufficient_evidence");
  assert.equal(a.requirements.aperiodic, "unsatisfied");
  assert.equal(simulate(a.requirements).result, "insufficient_evidence");
  assert.equal(evaluate(s, 600), 81);
  assert.equal(computeSessionHash(s), hash);
  const tcx = parseTcx(xml(s.samples.map((x) => x.t)), user, "demo");
  assert.deepEqual(evaluateEvidence(tcx, walk(), 600, "tcx"), {
    ok: true,
    report: a,
  });
});
test("5E admisibilidad, segundos límite y máximos estructurales", () => {
  const s = coherent();
  assert.equal(report(s, null, 599).primaryReason, "future");
  assert.equal(report(s, null, 259200).primaryReason, "movement_missing");
  assert.equal(report(s, null, 259201).primaryReason, "stale");
  assert.equal(
    report(session(14400, 1, 14400), maximal(), 14400).result,
    "insufficient_evidence",
  );
  assert.equal(
    report(session(19999, 1, 19999), maximal(), 19999).primaryReason,
    "too_long",
  );
  assert.equal(
    report(session(20000, 1, 20000), null, 20000).primaryReason,
    "invalid_session",
  );
  const gap = session(600, 5, 600);
  gap.samples.splice(1, 11);
  assert.equal(report(gap).result, "insufficient_evidence");
  assert(report(gap).reasons.some((x) => x.code === "cardiac_gap"));
  gap.samples.splice(1, 1);
  assert.equal(report(gap).primaryReason, "gap");
});
test("5E inyección, solapamiento y precedencia estructural", () => {
  const s = coherent();
  for (const prop of [
    "policy",
    "level",
    "verified",
    "threshold",
    "crossSignalBinding",
  ]) {
    assert.equal(
      report({ ...s, [prop]: true }).primaryReason,
      "invalid_session",
    );
    assert.equal(
      report(s, { ...walk(), [prop]: true }).primaryReason,
      "invalid_movement",
    );
  }
  s.source.manualEntry = true;
  assert.equal(report(s).primaryReason, "manual_entry");
  const r = report(s, motion(interval(0, 5), interval(4, 10)));
  assert.equal(r.primaryReason, "invalid_movement");
  assert.equal(r.result, "rejected");
  assert(r.reasons.some((x) => x.code === "manual_entry"));
});
