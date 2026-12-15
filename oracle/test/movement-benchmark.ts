import { setImmediate as pause } from "node:timers/promises";
import { analyze } from "../src/evidence/engine.ts";
import { parseMovement } from "../src/evidence/movement.ts";
import { align } from "../src/evidence/alignment.ts";
import { correspondence } from "../src/evidence/consistency.ts";
import { analyzeMultimodal } from "../src/evidence/multimodal.ts";
import { session } from "./fixtures.ts";
import { motion, interval } from "./movement-fixtures.ts";

const repeats = 20;
const round = (n: number) => Math.round(n * 100) / 100;
for (const size of [601, 14401, 20000]) {
  const count = Math.min(size - 1, 14400);
  const samples = session(size - 1, 1, size - 1).samples;
  const points = samples.map((p, second) => ({ second, bpm: p.bpm }));
  const input = motion(
    ...Array.from({ length: count }, (_, i) =>
      interval(i, i + 1, i % 3, (i % 3) * 60000),
    ),
  );
  const raw = Buffer.from(JSON.stringify(input));
  const series = parseMovement(input);
  const stages = {
    cardiac: () => analyze(samples),
    validate: () => parseMovement(input),
    decodeValidate: () => parseMovement(raw),
    alignment: () => align(points, series, 30),
    fiveLags: () => correspondence(points, series, 30),
    combined: () => analyzeMultimodal(samples, input),
    combinedBytes: () => analyzeMultimodal(samples, raw),
  };
  for (const [stage, run] of Object.entries(stages)) {
    for (let j = 0; j < 3; j++) run();
    let rss = 0,
      heap = 0;
    const times: number[] = [];
    const cpu = process.cpuUsage();
    for (let j = 0; j < repeats; j++) {
      await pause();
      const start = performance.now();
      run();
      times.push(performance.now() - start);
      const mem = process.memoryUsage();
      rss = Math.max(rss, mem.rss);
      heap = Math.max(heap, mem.heapUsed);
    }
    const used = process.cpuUsage(cpu);
    times.sort((a, b) => a - b);
    const p = (q: number) => round(times[Math.ceil(q * repeats) - 1]);
    console.log(
      JSON.stringify({
        size,
        count,
        bytes: raw.length,
        stage,
        p50: p(0.5),
        p95: p(0.95),
        cpuMs: round((used.user + used.system) / 1000 / repeats),
        rssMiB: round(rss / 1048576),
        heapMiB: round(heap / 1048576),
      }),
    );
  }
}
