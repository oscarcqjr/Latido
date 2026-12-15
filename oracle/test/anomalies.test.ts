import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/evidence/engine.ts";
import { iso, session } from "./fixtures.ts";
import { evaluate, parseSession } from "../src/session.ts";
function report(values: number[], step = 5) {
  const result = analyze(values.map((bpm, i) => ({ t: iso(step * i), bpm })));
  assert.ok(result.available);
  return result;
}
test("5C: la sesión 80–81 de 4F tiene período 20 s y mantiene sus 81 puntos de calidad", () => {
  const s = parseSession(session(600, 10, 10000));
  const r = analyze(s.samples);
  assert.ok(r.available);
  assert.deepEqual(r.patterns.periodic, {
    periodSamples: 2,
    periodSeconds: 20,
    spanSamples: 61,
    cycles: 30,
  });
  assert.equal(r.changes.deltaBpm?.median, 0);
  assert.deepEqual(
    r.findings.map((f) => [f.kind, f.code]),
    [["anomaly", "periodic"]],
  );
  assert.equal(evaluate(s, 10000), 81);
});
test("5C: meseta constante, umbral temporal y ausencia de periodicidad variable", () => {
  const r = report(Array(13).fill(80));
  assert.equal(r.patterns.periodic, null);
  assert.equal(r.patterns.plateaus, 1);
  assert.equal(r.patterns.equalAdjacentPairs, 12);
  assert.equal(r.patterns.longestPlateauSeconds, 60);
  assert.equal(r.findings[0].kind, "uncertainty");
  assert.equal(report(Array(12).fill(80)).patterns.plateaus, 0);
});
test("5C: discontinuidades relativas y límites de política separados", () => {
  const values = Array(31).fill(89);
  values[15] = 160;
  const r = report(values);
  assert.equal(r.findings.find((f) => f.code === "outlying_change")?.count, 2);
  assert.equal(r.changes.absoluteRateBpmPerSecond?.max, 71 / 5);
  assert.equal(r.changes.deltaBpm?.min, -71);
  assert.equal(r.changes.deltaBpm?.max, 71);
  const limits = report([0, 35, 220, 300]);
  assert.equal(
    limits.findings.find((f) => f.kind === "contradiction")?.count,
    2,
  );
  assert.equal(limits.changes.outerFenceBpmPerSecond, null);
});
test("5C: ni saltos ni mesetas ni ciclos a través de huecos", () => {
  const r = report(
    Array.from({ length: 40 }, (_, i) => 80 + (i % 2)),
    11,
  );
  assert.equal(r.patterns.periodic, null);
  assert.equal(r.changes.deltaBpm, null);
  assert.equal(r.changes.absoluteRateBpmPerSecond, null);
  assert.equal(
    report(Array(30).fill(80), 11).patterns.longestPlateauSeconds,
    0,
  );
  assert.ok(r.findings.every((f) => f.kind === "uncertainty"));
});
test("5C: períodos parciales, límites y datos no uniformes", () => {
  const repeating = (n: number) =>
    Array.from({ length: n }, (_, i) => 80 + (i % 3));
  assert.equal(report(repeating(11)).patterns.periodic, null);
  assert.equal(
    report([100, ...repeating(12), 102]).patterns.periodic?.periodSamples,
    3,
  );
  assert.equal(
    report(Array.from({ length: 32 }, (_, i) => 80 + (i % 8))).patterns.periodic
      ?.periodSamples,
    8,
  );
  const r = analyze(
    repeating(40).map((bpm, i) => ({ t: iso(5 * i + (i % 2)), bpm })),
  );
  assert.ok(r.available);
  assert.equal(r.patterns.periodic, null);
});
test("5C: semilla fija, conservación e invariancia ante traslación UTC", () => {
  let seed = 5;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  for (let j = 0; j < 100; j++) {
    let t = 0,
      covered = 0;
    const samples = Array.from({ length: 2 + (rand() % 300) }, (_, i) => {
      const dt = i ? 1 + (rand() % 25) : 0;
      t += dt;
      if (dt <= 10) covered += dt;
      return { t: iso(t), bpm: rand() % 301 };
    });
    const r = analyze(samples);
    assert.ok(r.available);
    assert.equal(r.time.coveredSeconds, covered);
    assert.equal(r.time.unknownSeconds + covered, t);
    assert.equal(
      r.time.windows.reduce((n, w) => n + w.coveredSeconds, 0),
      covered,
    );
    assert.equal(
      r.time.windows.reduce((n, w) => n + w.samples, 0),
      samples.length,
    );
    assert.equal(r.changes.intervals + r.time.gaps, samples.length - 1);
    assert.deepEqual(
      r,
      analyze(
        samples.map((p) => ({ ...p, t: iso(Date.parse(p.t) / 1000 + 86400) })),
      ),
    );
  }
});
test("5C: aislamiento del motor respecto a firmas, registros y metadatos", async (t) => {
  const { default: crypto } = await import("node:crypto");
  const { syncBuiltinESMExports } = await import("node:module");
  const sign = t.mock.method(crypto, "sign");
  const log = t.mock.method(console, "log", () => {});
  const error = t.mock.method(console, "error", () => {});
  syncBuiltinESMExports();
  try {
    const s = session();
    const r = analyze(s.samples);
    assert.ok(r.available);
    const json = JSON.stringify(r);
    for (const key of [
      "user",
      "source",
      "signature",
      "sessionHash",
      "challengeId",
      "t",
    ])
      assert.ok(!json.includes('"' + key + '":'));
    assert.ok(!json.includes(s.start));
    assert.equal(sign.mock.callCount(), 0);
    assert.equal(log.mock.callCount() + error.mock.callCount(), 0);
  } finally {
    sign.mock.restore();
    log.mock.restore();
    error.mock.restore();
    syncBuiltinESMExports();
  }
});
test("5C: comparación independiente de tramos periódicos con búsqueda exhaustiva corta", () => {
  for (let period = 2; period <= 8; period++) {
    for (const split of [1, 9, 15, 36, 48]) {
      const values = Array.from({ length: 48 }, (_, i) =>
        i === split ? 99 : 70 + (i % period),
      );
      let longest = 0;
      for (let start = 0; start < values.length; start++) {
        for (let p = 2; p <= 8; p++) {
          let end = start + p;
          while (end < values.length && values[end] === values[end - p]) end++;
          if (end - start >= Math.max(12, p * 4))
            longest = Math.max(longest, end - start);
        }
      }
      assert.equal(report(values).patterns.periodic?.spanSamples ?? 0, longest);
    }
  }
});
