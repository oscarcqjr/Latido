import type { Finding, Point } from "./types.ts";
import { describe, maxBridgeSeconds } from "./temporal.ts";

// Use differences in reported BPM without reconstructing beat intervals.
export function physiological(points: readonly Point[]) {
  const findings: Finding[] = [];
  const differences: number[] = [],
    rates: number[] = [];
  let outside = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.bpm < 35 || p.bpm > 220) outside++;
    if (!i) continue;
    const seconds = p.second - points[i - 1].second;
    if (seconds > maxBridgeSeconds) continue;
    const delta = p.bpm - points[i - 1].bpm;
    differences.push(delta);
    rates.push(Math.abs(delta) / seconds);
  }
  if (outside)
    findings.push({
      kind: "contradiction",
      code: "outside_policy",
      count: outside,
      explanation:
        "Samples fall outside the current admission range of 35 to 220 BPM and violate the policy.",
    });
  const absoluteRate = describe(rates);
  // Apply Tukey's outer fence to absolute local slopes. When the
  // interquartile range is zero, ignore changes of one BPM.
  const fence =
    absoluteRate && rates.length >= 12
      ? absoluteRate.q3 + 3 * absoluteRate.iqr
      : null;
  if (fence === null)
    findings.push({
      kind: "uncertainty",
      code: "short_series",
      count: 1,
      explanation:
        "Fewer than 12 comparable intervals available to estimate discontinuities.",
    });
  else {
    const jumps = rates.filter(
      (rate, i) => rate > fence && Math.abs(differences[i]) > 1,
    ).length;
    if (jumps)
      findings.push({
        kind: "anomaly",
        code: "outlying_change",
        count: jumps,
        explanation:
          "Unusual slopes for this series may reflect activity transitions or recording artifacts.",
      });
  }
  return {
    findings,
    metrics: {
      intervals: differences.length,
      deltaBpm: describe(differences),
      absoluteRateBpmPerSecond: absoluteRate,
      outerFenceBpmPerSecond: fence,
    },
  };
}
