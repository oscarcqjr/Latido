import type { Finding, Point } from "./types.ts";
import { describe, maxBridgeSeconds } from "./temporal.ts";

// Diferencias de BPM publicados, sin reconstruir intervalos entre latidos.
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
        "Muestras fuera del intervalo de admisión vigente de 35 a 220 BPM. Es una incompatibilidad con la política.",
    });
  const absoluteRate = describe(rates);
  // Cerca exterior de Tukey sobre pendientes absolutas locales. Si el
  // rango intercuartílico es cero, ignorar saltos de una unidad de BPM.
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
        "Menos de 12 intervalos comparables para estimar discontinuidades.",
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
          "Pendientes atípicas respecto a esta serie. Posibles transiciones de actividad o artefactos de adquisición.",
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
