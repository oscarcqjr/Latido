import assert from "node:assert/strict";
import { session } from "./fixtures.ts";
import { motion, interval } from "./movement-fixtures.ts";
import { evaluateEvidence } from "../src/evidence/policy/evaluate.ts";
import {
  classifyGuarantees,
  type Guarantees,
} from "../src/evidence/provenance.ts";
import { decide } from "../src/evidence/policy/decision.ts";
import type { Code } from "../src/evidence/policy/reasons.ts";
import type { Requirements } from "../src/evidence/policy/types.ts";
export function coherent() {
  const s = session(600, 5, 600);
  s.samples.forEach((x, i) => (x.bpm = 80 + Math.floor(i / 6)));
  return s;
}
export function walk(n = 20) {
  return motion(
    ...Array.from({ length: n }, (_, i) =>
      interval(i * 30, i * 30 + 30, 30 + i),
    ),
  );
}
export function report(
  s: unknown = coherent(),
  m: unknown = walk(),
  now = 600,
) {
  const out = evaluateEvidence(s, m, now);
  assert(out.ok);
  return out.report;
}
export const verified: Guarantees = {
  deliveryOrigin: "verified",
  providerAuthorization: "verified",
  measurementIntegrity: "verified",
  captureFreshness: "verified",
  sessionBinding: "verified",
};
export function simulate(
  base: Requirements,
  heart = verified,
  movement = verified,
  binding: Guarantees["sessionBinding"] = "verified",
  codes: Code[] = [],
) {
  const check = (g: Guarantees) =>
    classifyGuarantees(g).level === "P4" ? "satisfied" : "unsatisfied";
  const failures: Code[] = [...codes];
  if ([heart, movement].some((g) => Object.values(g).includes("failed")))
    failures.push("verification_failed");
  if (binding === "failed") failures.push("binding_failed");
  return decide(
    {
      ...base,
      cardiacOrigin: check(heart),
      movementOrigin: check(movement),
      crossSignalBinding: binding === "verified" ? "satisfied" : "unknown",
    },
    failures,
  );
}
