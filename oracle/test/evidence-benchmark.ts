import assert from "node:assert/strict";
import { setImmediate as yieldLoop } from "node:timers/promises";
import { analyze } from "../src/evidence/engine.ts";
import { session, iso } from "./fixtures.ts";

// Mide únicamente analyze con entrada preparada. No se imprimen diagnósticos.
const repeats = 20;
const round = (n: number) => Math.round(n * 100) / 100;
for (const size of [601, 14401, 20000]) {
  for (const shape of ["alternating", "irregular", "sparse"]) {
    const samples = session(size - 1, 1, 1000000).samples;
    let seed = 5,
      seconds = 0;
    if (shape !== "alternating")
      for (const p of samples) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        seconds += shape === "sparse" ? 60 : 1 + (seed % 12);
        p.t = iso(seconds);
        p.bpm = 60 + ((seed >>> 8) % 110);
      }
    for (let i = 0; i < 3; i++) analyze(samples);
    const times: number[] = [];
    const startCpu = process.cpuUsage();
    let rss = 0,
      heap = 0;
    for (let i = 0; i < repeats; i++) {
      await yieldLoop();
      const start = performance.now();
      const result = analyze(samples);
      times.push(performance.now() - start);
      assert.ok(result.available);
      const mem = process.memoryUsage();
      rss = Math.max(rss, mem.rss);
      heap = Math.max(heap, mem.heapUsed);
    }
    const cpu = process.cpuUsage(startCpu);
    times.sort((a, b) => a - b);
    const percentile = (p: number) => round(times[Math.ceil(repeats * p) - 1]);
    console.log(
      JSON.stringify({
        size,
        shape,
        repeats,
        p50ms: percentile(0.5),
        p95ms: percentile(0.95),
        cpuMsPerCall: round((cpu.user + cpu.system) / 1000 / repeats),
        rssMiB: round(rss / 1048576),
        heapMiB: round(heap / 1048576),
      }),
    );
  }
}
