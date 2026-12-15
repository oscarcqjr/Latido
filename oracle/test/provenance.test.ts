import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyGuarantees,
  importedSource,
  type Guarantees,
} from "../src/evidence/provenance.ts";
import { analyzeMultimodal } from "../src/evidence/multimodal.ts";
import { interval, motion } from "./movement-fixtures.ts";
import { session } from "./fixtures.ts";
test("5D-C: garantías hipotéticas individuales y fallo conservador", () => {
  const p0 = importedSource();
  const p1: Guarantees = { ...p0, deliveryOrigin: "verified" };
  const p2: Guarantees = { ...p1, providerAuthorization: "verified" };
  const p3: Guarantees = { ...p1, measurementIntegrity: "verified" };
  const p4: Guarantees = {
    ...p3,
    captureFreshness: "verified",
    sessionBinding: "verified",
  };
  for (const [index, g] of [p0, p1, p2, p3, p4].entries())
    assert.equal(classifyGuarantees(g).level, "P" + index);
  for (const k of [
    "deliveryOrigin",
    "measurementIntegrity",
    "providerAuthorization",
    "sessionBinding",
    "captureFreshness",
  ])
    assert.equal(classifyGuarantees({ ...p4, [k]: "failed" }).level, "P0");
  assert.equal(
    classifyGuarantees({ ...p4, sessionBinding: "unknown" }).level,
    "P3",
  );
  assert.equal(
    classifyGuarantees({ ...p4, captureFreshness: "unverified" }).level,
    "P3",
  );
  assert.equal(
    classifyGuarantees({ ...p4, deliveryOrigin: "unknown" }).level,
    "P0",
  );
});
test("5D-C: dos fuentes P0 independientes, sin elevación por metadatos", () => {
  const samples = session(600, 10, 600).samples.map((s) => ({
    ...s,
    level: "P4",
  }));
  const m = motion(interval(0, 30));
  const report = analyzeMultimodal(samples, m);
  assert.deepEqual(report.provenance.cardiac, importedSource());
  assert.deepEqual(report.provenance.movement, importedSource());
  assert.notEqual(report.provenance.cardiac, report.provenance.movement);
  for (const bad of [
    { ...m, level: "P4" },
    { ...m, providerAuthorization: "verified" },
    { ...m, intervals: [{ ...m.intervals[0], device: "trusted" }] },
  ]) {
    const r = analyzeMultimodal(samples, bad);
    assert.equal(r.movement, null);
    assert.equal(r.provenance.movement?.level, "P0");
    assert.ok(r.findings.some((f) => f.kind === "contradiction"));
  }
});
