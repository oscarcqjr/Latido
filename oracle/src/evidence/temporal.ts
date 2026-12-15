import type {
  Distribution,
  Point,
  TemporalReport,
  WindowSummary,
} from "./types.ts";

// Parámetro de análisis. No cambia el filtro de 60 s del oráculo.
export const maxBridgeSeconds = 10;

function quantile(sorted: number[], p: number) {
  const x = (sorted.length - 1) * p;
  const i = Math.floor(x);
  return sorted[i] + (x - i) * (sorted[Math.ceil(x)] - sorted[i]);
}
export function describe(values: readonly number[]): Distribution | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const median = quantile(sorted, 0.5);
  const q1 = quantile(sorted, 0.25),
    q3 = quantile(sorted, 0.75);
  const deviations = sorted
    .map((x) => Math.abs(x - median))
    .sort((a, b) => a - b);
  return {
    min: sorted[0],
    q1,
    median,
    q3,
    max: sorted[sorted.length - 1],
    mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    iqr: q3 - q1,
    mad: quantile(deviations, 0.5),
  };
}

// Ventanas semiabiertas excepto el extremo final. Solo se materializan
// las ventanas con muestras o cobertura. Nunca se recorre un hueco largo.
export function temporal(
  points: readonly Point[],
  windowSeconds: 15 | 30 | 60,
): TemporalReport {
  const durationSeconds = points.at(-1)!.second - points[0].second;
  const total = Math.ceil(durationSeconds / windowSeconds);
  const bins = new Map<number, { values: number[]; covered: number }>();
  function bin(index: number) {
    let b = bins.get(index);
    if (!b) {
      b = { values: [], covered: 0 };
      bins.set(index, b);
    }
    return b;
  }
  let gaps = 0,
    coveredSeconds = 0,
    maxIntervalSeconds = 0;
  for (let i = 0; i < points.length; i++) {
    const end = points[i].second - points[0].second;
    if (i) {
      const start = points[i - 1].second - points[0].second;
      const dt = end - start;
      maxIntervalSeconds = Math.max(maxIntervalSeconds, dt);
      if (dt > maxBridgeSeconds) gaps++;
      else {
        coveredSeconds += dt;
        const first = Math.floor(start / windowSeconds);
        const cut = Math.min(end, (first + 1) * windowSeconds);
        bin(first).covered += cut - start;
        if (end > cut) bin(first + 1).covered += end - cut;
      }
    }
    bin(Math.min(total - 1, Math.floor(end / windowSeconds))).values.push(
      points[i].bpm,
    );
  }
  const windows: WindowSummary[] = [];
  for (const [index, b] of bins) {
    const offsetSeconds = index * windowSeconds;
    const span = Math.min(windowSeconds, durationSeconds - offsetSeconds);
    const bpm = describe(b.values);
    const prev = windows.at(-1);
    const comparable =
      prev &&
      prev.offsetSeconds + windowSeconds === offsetSeconds &&
      prev.coveredSeconds === windowSeconds &&
      b.covered === span &&
      prev.samples >= 2 &&
      b.values.length >= 2;
    windows.push({
      offsetSeconds,
      durationSeconds: span,
      coveredSeconds: b.covered,
      samples: b.values.length,
      bpm,
      medianChangeBpm: comparable ? bpm!.median - prev.bpm!.median : null,
    });
  }
  return {
    durationSeconds,
    coveredSeconds,
    unknownSeconds: durationSeconds - coveredSeconds,
    gaps,
    maxIntervalSeconds,
    windowSeconds,
    emptyWindows: total - windows.length,
    bpm: describe(points.map((p) => p.bpm))!,
    windows,
  };
}
