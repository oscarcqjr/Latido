import { generate, baseline } from "../src/lab/source.ts";
import { adapt } from "../src/lab/adapt.ts";
import { analyzeLab, summarize } from "../src/lab/compatibility.ts";
import { aggregate, type Observation } from "../src/lab/study.ts";
import assert from "node:assert/strict";
const times = 30;
function benchmark(name: string, run: () => unknown) {
  for (let i = 0; i < 4; i++) run();
  const ms: number[] = [];
  for (let i = 0; i < times; i++) {
    const start = performance.now();
    run();
    ms.push(performance.now() - start);
  }
  ms.sort((a, b) => a - b);
  console.log(
    name,
    ...[0.5, 0.95].map((q) => ms[Math.ceil(times * q) - 1].toFixed(4)),
  );
}
for (const durationSeconds of [600, 14400]) {
  const scenario = {
    ...baseline,
    durationSeconds,
    heart: "one" as const,
    movement: "counter" as const,
    intervalSeconds: 1 as const,
    reset: true,
  };
  const src = generate(scenario);
  const data = adapt(src);
  const analyzed = analyzeLab(data);
  assert(analyzed.ok && analyzed.metrics.comparable === durationSeconds / 30);
  benchmark(durationSeconds + " generation", () => generate(scenario));
  benchmark(durationSeconds + " adaptation", () => adapt(src));
  benchmark(durationSeconds + " analysis", () => analyzeLab(data));
  benchmark(durationSeconds + " report", () => summarize(analyzed));
}
const rows: Observation[] = Array.from({ length: 10000 }, () => ({
  family: "watch",
  modality: "running",
  reference: "observed",
  result: "insufficient_evidence",
}));
benchmark("10000 aggregate", () => aggregate(rows));
