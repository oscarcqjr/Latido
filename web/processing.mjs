import { Worker } from "node:worker_threads";
export const demoUser = "g15cuun2pke5kft24a3m5tpjm4l0wse25mk0zs7d";
export const limit = 2000000;
export class Failure extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function inspect(bytes, format) {
  if (bytes.length > limit) throw new Failure("too_large", 413);
  if (!["json", "tcx"].includes(format)) throw new Failure("format", 415);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("inspect.mjs", import.meta.url), {
      workerData: { format, bytes, user: demoUser },
      env: {},
      execArgv: [],
      resourceLimits: {
        maxOldGenerationSizeMb: 96,
        maxYoungGenerationSizeMb: 16,
      },
    });
    const timer = setTimeout(() => {
      reject(new Failure("timeout", 408));
      worker.terminate();
    }, 4500);
    worker.once("message", (result) => {
      if (result.error) reject(new Failure(result.error));
      else resolve(result);
    });
    worker.once("error", () => reject(new Failure("invalid_body")));
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Failure("invalid_body"));
    });
  });
}

export function throttle(max = 1000) {
  const entries = new Map();
  return (name, limit) => {
    const now = Date.now();
    let entry = entries.get(name);
    if (!entry || entry.until <= now) {
      if (entries.size >= max) {
        for (const [k, v] of entries) if (v.until <= now) entries.delete(k);
        if (entries.size >= max) throw new Failure("busy", 429);
      }
      entry = { until: now + 60000, count: 0 };
      entries.set(name, entry);
    }
    if (++entry.count > limit) throw new Failure("busy", 429);
  };
}
