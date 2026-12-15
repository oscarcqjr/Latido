import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { report, coherent, walk } from "./policy-fixtures.ts";
import { evaluateEvidence } from "../src/evidence/policy/evaluate.ts";
test("5E errores técnicos sin informe ni contenido de entrada", () => {
  for (const n of [NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1])
    assert.deepEqual(evaluateEvidence(coherent(), null, n), {
      ok: false,
      error: "invalid_clock",
    });
  const trap = {
    get samples() {
      throw Error("synthetic-private");
    },
  };
  assert.deepEqual(evaluateEvidence(trap, null, 600), {
    ok: false,
    error: "analysis_failed",
  });
});
test("5E salida cerrada, sin mutación ni identificadores", () => {
  const s = coherent(),
    m = walk();
  s.source.device = "private-marker";
  const before = structuredClone([s, m]);
  const a = report(s, m);
  assert.deepEqual([s, m], before);
  assert.deepEqual(
    a,
    report(
      {
        ...s,
        challengeId: "other",
        source: { ...s.source, device: "different" },
      },
      m,
    ),
  );
  for (const token of [
    s.user,
    s.start,
    s.end,
    s.source.device,
    "samples",
    "signature",
    "cadenceMilliSpm",
    "sessionHash",
    "steps",
    "bpm",
  ])
    assert(!JSON.stringify(a).includes(token));
  assert.deepEqual(Object.keys(a).sort(), [
    "analysisVersion",
    "mode",
    "policyId",
    "policyVersion",
    "primaryReason",
    "reasons",
    "reportVersion",
    "requirements",
    "result",
  ]);
  assert.equal(
    a.policyId + "/" + a.policyVersion,
    "latido-evidence-policy/0.1.0",
  );
});
test("5E límites estáticos de dependencias y efectos", () => {
  const dir = new URL("../src/evidence/policy/", import.meta.url);
  for (const file of readdirSync(dir)) {
    const src = readFileSync(new URL(file, dir), "utf8");
    assert.doesNotMatch(
      src,
      /node:|\b(sign|fetch|process|console|crypto|privateKey|require|eval|setTimeout|WebSocket|XMLHttpRequest|localStorage)\b|import\s*\(|Date\.now/,
    );
    for (const [, path] of src.matchAll(/from\s+"([^"]+)"/g))
      assert.match(
        path,
        /^\.(?:\/\w+|\.\/(?:movement|multimodal|movement-types|\.\.\/session))\.ts$/,
      );
  }
  for (const file of ["service", "start", "session", "tcx"])
    assert.doesNotMatch(
      readFileSync(new URL("../src/" + file + ".ts", import.meta.url), "utf8"),
      /evidence\//,
    );
});
