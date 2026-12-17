import type { Finding, Point } from "./types.ts";
import { maxBridgeSeconds } from "./temporal.ts";

// Experimental exact repetition criteria. They cannot identify the author.
export function synthetic(points: readonly Point[]) {
  const findings: Finding[] = [];
  let repeats = 0,
    runStart = 0,
    plateaus = 0,
    longestPlateauSeconds = 0;
  for (let i = 1; i <= points.length; i++) {
    const last = points[i - 1];
    if (
      i < points.length &&
      points[i].second - last.second <= maxBridgeSeconds &&
      points[i].bpm === last.bpm
    ) {
      repeats++;
      continue;
    }
    const seconds = last.second - points[runStart].second;
    longestPlateauSeconds = Math.max(longestPlateauSeconds, seconds);
    if (seconds >= 60) plateaus++;
    runStart = i;
  }
  if (plateaus)
    findings.push({
      kind: "uncertainty",
      code: "plateau",
      count: plateaus,
      explanation:
        "Identical BPM for at least 60 s may reflect stability, rounding, smoothing or a stuck sensor.",
    });

  // Compare each fixed lag within uniformly sampled runs.
  // Keep the longest run and break ties by shortest period.
  let periodic: null | {
    periodSamples: number;
    periodSeconds: number;
    spanSamples: number;
    cycles: number;
  } = null;
  let regularStart = 0;
  const lengths = new Uint32Array(9);
  let lastChange = 0;
  for (let i = 1; i < points.length; i++) {
    const dt = points[i].second - points[i - 1].second;
    if (
      dt > maxBridgeSeconds ||
      (i > 1 && dt !== points[i - 1].second - points[i - 2].second)
    ) {
      regularStart = dt > maxBridgeSeconds ? i : i - 1;
      lengths.fill(0);
    }
    if (points[i].bpm !== points[i - 1].bpm) lastChange = i;
    for (let period = 2; period <= 8; period++) {
      if (i - regularStart < period) break;
      if (points[i].bpm !== points[i - period].bpm) {
        lengths[period] = 0;
        continue;
      }
      const spanSamples = period + ++lengths[period];
      if (
        spanSamples < Math.max(12, period * 4) ||
        lastChange <= i - spanSamples + 1
      )
        continue;
      if (
        !periodic ||
        spanSamples > periodic.spanSamples ||
        (spanSamples === periodic.spanSamples &&
          period < periodic.periodSamples)
      ) {
        periodic = {
          periodSamples: period,
          periodSeconds: period * dt,
          spanSamples,
          cycles: Math.floor(spanSamples / period),
        };
      }
    }
  }
  if (periodic)
    findings.push({
      kind: "anomaly",
      code: "periodic",
      count: 1,
      explanation:
        "A uniformly sampled block of varying values repeats exactly. Check for quantization, processing or artificial generation.",
    });
  return {
    findings,
    metrics: {
      equalAdjacentPairs: repeats,
      longestPlateauSeconds,
      plateaus,
      periodic,
    },
  };
}
