import { monitorEventLoopDelay } from "node:perf_hooks";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
import { createOracle } from "../src/service.ts";
import { session, xml, user, now } from "./fixtures.ts";

// Fixed batches with synthetic bodies prepared before timing. Each success signs a distinct hash.
const repeats = 20;
const round = (x: number) => Math.round(x * 100) / 100;
const mib = (n: number) => round(n / 1048576);
async function run(format: "xml" | "json", size: number, reject: boolean) {
  const app = createOracle({ clock: () => now });
  const headers = {
    "Content-Type": "application/" + format,
    "X-User": user,
    "X-Challenge-Id": "demo",
  };
  const bodies = Array.from({ length: repeats }, (_, i) => {
    const s = session(size - 1, 1, now - i);
    if (format === "json") {
      if (reject) s.samples.at(-1)!.bpm = 221;
      return JSON.stringify(s);
    }
    const raw = xml(s.samples.map((p) => p.t));
    return reject
      ? raw.replace(
          "<Creator ",
          "<Creator " +
            Array.from({ length: 33 }, (_, j) => "a" + j + '="v" ').join(""),
        )
      : raw;
  });
  const bytes = Buffer.byteLength(bodies[0]);
  assert.ok(bytes <= 2000000);
  const lag = monitorEventLoopDelay({ resolution: 1 });
  lag.enable();
  await pause(5);
  const before = process.cpuUsage();
  let rss = 0,
    heap = 0,
    rejected = 0;
  const times: number[] = [];
  for (const body of bodies) {
    await pause(2);
    const start = performance.now();
    const res = await app.request("/v1/attest", {
      method: "POST",
      headers,
      body,
    });
    await res.arrayBuffer();
    times.push(performance.now() - start);
    assert.equal(res.status, reject ? (format === "xml" ? 400 : 422) : 200);
    if (!res.ok) rejected++;
    const mem = process.memoryUsage();
    rss = Math.max(rss, mem.rss);
    heap = Math.max(heap, mem.heapUsed);
  }
  const cpu = process.cpuUsage(before);
  await pause(5);
  lag.disable();
  times.sort((a, b) => a - b);
  const percentile = (p: number) =>
    round(times[Math.ceil(p * times.length) - 1]);
  console.log(
    JSON.stringify({
      format,
      size,
      bytes,
      repeats,
      rejected,
      p50ms: percentile(0.5),
      p95ms: percentile(0.95),
      cpuMs: round((cpu.user + cpu.system) / 1000),
      rssMiB: mib(rss),
      heapMiB: mib(heap),
      lagP95ms: round(lag.percentile(95) / 1e6),
      lagMaxMs: round(lag.max / 1e6),
    }),
  );
}
for (const format of ["json", "xml"] as const) {
  for (const size of [601, 14401]) await run(format, size, false);
  await run(format, 14401, true);
}
