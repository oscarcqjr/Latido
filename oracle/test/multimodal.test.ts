import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { analyzeMultimodal } from "../src/evidence/multimodal.ts";
import { interval, motion, maximal } from "./movement-fixtures.ts";
import { session } from "./fixtures.ts";
import { computeSessionHash, evaluate, parseSession } from "../src/session.ts";
test("5D-C: ausencia, falta de intersección y señal cardíaca incompleta", () => {
  const samples = session(600, 10, 600).samples;
  const absent = analyzeMultimodal(samples);
  assert.ok(absent.cardiac.available);
  assert.equal(absent.provenance.movement, null);
  assert.equal(absent.comparisons, null);
  const outside = motion(interval(-20, 0), interval(600, 630));
  const r = analyzeMultimodal(samples, outside);
  assert.equal(r.alignment?.jointSeconds, 0);
  assert.equal(r.alignment?.unknownMovementSeconds, 600);
  assert.ok(
    r.comparisons?.every((c) => c.derived === null && c.reported === null),
  );
  const missing = analyzeMultimodal([], outside);
  assert.equal(missing.alignment, null);
  assert.equal(missing.movement?.observedSteps, 2);
});
test("5D-C: determinismo, C1, score e independencia de firma y registros", (t) => {
  const s = parseSession(session(600, 10, 600));
  const m = motion(interval(0, 30, 22), interval(30, 60, 25));
  const original = structuredClone(m);
  const hash = computeSessionHash(s);
  for (const array of [m.intervals, s.samples]) {
    array.forEach(Object.freeze);
    Object.freeze(array);
  }
  const spy = t.mock.method(crypto, "sign");
  const log = t.mock.method(console, "log", () => {});
  const err = t.mock.method(console, "error", () => {});
  syncBuiltinESMExports();
  try {
    const r = analyzeMultimodal(s.samples, Object.freeze(m));
    assert.deepEqual(r, analyzeMultimodal(s.samples, JSON.stringify(m)));
    assert.deepEqual(m, original);
    assert.equal(computeSessionHash(s), hash);
    assert.equal(evaluate(s, 600), 81);
    assert.ok(
      !/"(user|source|signature|sessionHash|stepsRaw|t|start|end|score|accepted|points|samplesRaw)":|"intervals":\[|1970-/.test(
        JSON.stringify(r),
      ),
    );
    assert.equal(
      spy.mock.callCount() + log.mock.callCount() + err.mock.callCount(),
      0,
    );
  } finally {
    spy.mock.restore();
    log.mock.restore();
    err.mock.restore();
    syncBuiltinESMExports();
  }
});
test("5D-C: 20000 muestras y 14400 intervalos sin ventanas ficticias", () => {
  const r = analyzeMultimodal(session(19999, 1, 19999).samples, maximal(), 15);
  assert.equal(r.alignment?.jointSeconds, 14400);
  assert.equal(r.alignment?.windows.length, 960);
  assert.equal(
    r.alignment?.windows.reduce((s, w) => s + (w.steps ?? 0), 0),
    14400,
  );
  assert.equal(r.comparisons?.[0].derived?.transitions, 959);
});
test("5D-C: traslación conjunta UTC, cambio de modalidad y C1 independiente", () => {
  const a = parseSession(session(600, 10, 600));
  const b = session(600, 10, 87000);
  const hash = computeSessionHash(a);
  const run = analyzeMultimodal(a.samples, {
    ...motion(interval(0, 120, 90)),
    modality: "running",
  });
  const later = analyzeMultimodal(b.samples, {
    ...motion(interval(86400, 86520, 90)),
    modality: "running",
  });
  assert.deepEqual(run, later);
  const walk = analyzeMultimodal(a.samples, motion(interval(0, 600 / 2, 10)));
  assert.notDeepEqual(run.movement, walk.movement);
  assert.equal(computeSessionHash(a), hash);
  assert.equal(evaluate(a, 600), 81);
});
