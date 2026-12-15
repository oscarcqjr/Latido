import { test } from "node:test";
import assert from "node:assert/strict";
import { align } from "../src/evidence/alignment.ts";
import { parseMovement } from "../src/evidence/movement.ts";
import { interval, motion, heart } from "./movement-fixtures.ts";
test("5D-B: coberturas disjuntas y límites semiabiertos", () => {
  const a = align(
    heart([0, 10, 20, 30, 60]),
    parseMovement(motion(interval(30, 60, 30))),
    60,
  );
  assert.equal(a.movementSeconds, 30);
  assert.equal(a.jointSeconds, 0);
});
test("5D-B: no se prorratean pasos de intervalos partidos o recortados", () => {
  const h = heart([0, 10, 20, 30, 40, 50, 60]);
  const m = parseMovement(motion(interval(0, 60, 60, 60000)));
  const a = align(h, m, 30);
  assert.deepEqual(
    a.windows.map((w) => [w.steps, w.reportedCadenceMilliSpm]),
    [
      [null, null],
      [null, null],
    ],
  );
  assert.equal(a.jointSeconds, 60);
  assert.equal(align(h, m, 60).windows[0].steps, 60);
  const b = align(
    h,
    parseMovement(motion(interval(-10, 20, 8), interval(50, 80, 9))),
    30,
  );
  assert.equal(b.movementSeconds, 30);
  assert.ok(b.windows.every((w) => w.steps === null));
});
test("5D-B: intersección contra referencia por segundo, semilla 54", () => {
  let seed = 54;
  const rand = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 100; i++) {
    const times = [0],
      rows = [];
    let t = -20;
    for (let j = 0; j < 24; j++) {
      times.push(times.at(-1)! + 1 + rand(19));
      const start = t + rand(10);
      t = start + 1 + rand(14);
      rows.push(interval(start, t, rand(9)));
    }
    const h = heart(times),
      m = parseMovement(motion(...rows));
    for (const lag of [0, 15, 30, 60, 90] as const) {
      const width = ([15, 30, 60] as const)[i % 3];
      const a = align(h, m, width, lag);
      let joint = 0,
        observed = 0;
      const perWindow = new Map<number, number>();
      for (let s = 0; s < times.at(-1)!; s++) {
        if (!m.segments.some((r) => s >= r.start && s < r.end)) continue;
        observed++;
        const overlap = times.some(
          (end, k) =>
            k > 0 &&
            end - times[k - 1] <= 10 &&
            s + lag >= times[k - 1] &&
            s + lag < end,
        );
        if (overlap) {
          joint++;
          const key = s - (s % width);
          perWindow.set(key, (perWindow.get(key) ?? 0) + 1);
        }
      }
      assert.equal(a.jointSeconds, joint);
      assert.equal(a.movementSeconds, observed);
      assert.equal(a.unknownMovementSeconds + observed, a.durationSeconds);
      assert.ok(joint <= observed);
      for (const w of a.windows)
        assert.equal(w.jointSeconds, perWindow.get(w.offsetSeconds) ?? 0);
      assert.equal(
        a.windows.reduce((sum, w) => sum + w.jointSeconds, 0),
        joint,
      );
    }
  }
});
