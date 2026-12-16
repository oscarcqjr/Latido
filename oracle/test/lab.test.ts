import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { baseline, generate, type Scenario } from "../src/lab/source.ts";
import { adapt } from "../src/lab/adapt.ts";
import { inspect, compareWindows } from "../src/lab/compatibility.ts";
import { computeSessionHash, evaluate } from "../src/session.ts";
const run = (patch: Partial<Scenario>) => inspect({ ...baseline, ...patch });
test("5F representaciones, P0 y separación entre contrato y evidencia", () => {
  const good = run({});
  assert.equal(good.status, "compatible");
  assert.equal(good.result, "insufficient_evidence");
  assert.equal(good.provenance, "P0");
  assert.equal(run({ heart: "constant" }).status, "compatible");
  assert.equal(run({ heart: "constant" }).result, "rejected");
  assert.equal(run({ movement: "zero" }).metrics?.comparable, 20);
  assert.equal(run({ heart: "changes" }).metrics?.heartSeconds, 0);
  assert.equal(run({ pause: true }).status, "partially_compatible");
  assert.equal(run({ movement: "mean" }).metrics?.comparable, 20);
  for (const movement of ["instant", "unknown-counter"] as const) {
    const r = run({ movement });
    assert.equal(r.status, "unknown_semantics");
    assert.equal(r.result, null);
  }
  for (const patch of [
    { fractionalTime: true },
    { heart: "fractional-bpm" as const },
  ])
    assert.equal(run(patch).status, "unauthorized_transformation");
  assert.equal(run({ overlap: true }).status, "structural_conflict");
});
test("5F minuto completo y desplazamientos sin inventar pasos", () => {
  const r = run({ intervalSeconds: 60 });
  assert.equal(r.status, "insufficient_resolution");
  assert.equal(r.metrics?.jointSeconds, 600);
  assert.equal(r.metrics?.aggregationLoss, 20);
  assert.equal(r.metrics?.comparable, 0);
  const shifted = run({ shiftSeconds: 5 });
  assert.equal(shifted.metrics?.alignmentLoss, 19);
  assert.equal(shifted.metrics?.movementSeconds, 595);
  assert.deepEqual(
    compareWindows({ ...baseline, intervalSeconds: 60 })?.map(
      (x) => x.comparable,
    ),
    [0, 0, 10],
  );
  assert.deepEqual(run({ intervalSeconds: 60 }), r);
});
test("5F contador por época, pausa y límites verificables", () => {
  const src = generate({
    ...baseline,
    movement: "counter",
    reset: true,
    pause: true,
    shiftSeconds: 5,
  });
  const before = structuredClone(src);
  const a = adapt(src);
  assert(a.ok);
  assert(a.changes.includes("explicit_reset"));
  assert.deepEqual(src, before);
  const inc = adapt(
    generate({ ...src.s, movement: "increments", reset: false }),
  );
  assert(inc.ok);
  assert.deepEqual(a.motion, inc.motion);
  for (const bad of [
    { ...src, counter: null },
    { ...src, events: [] },
    { ...src, movement: src.movement.filter((_, i) => i !== 2) },
  ])
    assert.equal(adapt(bad).ok, false);
  const corrupt = structuredClone(src);
  corrupt.movement[1] = { ...corrupt.movement[1], value: 1 };
  assert.equal(adapt(corrupt).ok, false);
});
test("5F límites, C1 y calidad invariantes", () => {
  const s = {
    ...baseline,
    durationSeconds: 14400,
    intervalSeconds: 1 as const,
    heart: "one" as const,
  };
  const a = adapt(generate(s));
  assert(a.ok);
  assert.equal(a.session.samples.length, 14401);
  assert.equal(a.motion.intervals.length, 14400);
  const hash = computeSessionHash(a.session);
  const score = evaluate(a.session, 14400);
  assert.equal(run(s).metrics?.comparable, 480);
  const b = adapt(generate({ ...s, intervalSeconds: 60 }));
  assert(b.ok);
  assert.equal(computeSessionHash(b.session), hash);
  assert.equal(evaluate(b.session, 14400), score);
  assert.equal(score, 100);
  for (const patch of [
    { durationSeconds: 14460 },
    { shiftSeconds: 0.5 },
    { durationSeconds: NaN },
    { intervalSeconds: 0 },
    { reset: true },
    { level: "P4" },
    { samples: [] },
    { user: "secret" },
  ])
    assert.throws(
      () => inspect({ ...baseline, ...patch } as Scenario),
      /invalid_scenario/,
    );
});
test("5F privacidad, módulos permitidos e inmutabilidad", () => {
  const root = new URL("../src/lab/", import.meta.url);
  for (const file of readdirSync(root)) {
    const text = readFileSync(new URL(file, root), "utf8");
    assert.doesNotMatch(
      text,
      /node:|\b(sign|fetch|crypto|process|console|privateKey|require|eval|WebSocket|localStorage)\b|import\s*\(|Date\.now|Math\.random|service\.ts|start\.ts/,
    );
    for (const [, path] of text.matchAll(/from\s+"([^"]+)"/g))
      assert.match(
        path,
        /^(zod|\.\/\w+\.ts|\.\.\/(session|evidence\/(movement-types|movement|multimodal|policy\/(evaluate|profile)))\.ts)$/,
      );
  }
  const s = Object.freeze({ ...baseline, family: "decoded-fit-like" as const });
  const a = inspect(s);
  assert.deepEqual(a, inspect(s));
  assert.doesNotMatch(
    JSON.stringify(a),
    /"(samples|user|device|start|end|bpm|steps|sessionHash|signature|intervals|t)"|1970-/,
  );
});
