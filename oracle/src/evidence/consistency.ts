import { align, type Alignment } from "./alignment.ts";
import type { Point } from "./types.ts";
import type { MovementSeries, WindowSeconds } from "./movement-types.ts";

type Pair = {
  offset: number;
  bpm: number;
  derived: number | null;
  reported: number | null;
};
function trend(pairs: Pair[], field: "derived" | "reported", width: number) {
  let together = 0,
    opposite = 0,
    stable = 0;
  for (let i = 1; i < pairs.length; i++) {
    const a = pairs[i - 1],
      b = pairs[i];
    const from = a[field],
      to = b[field];
    if (b.offset - a.offset !== width || from === null || to === null) continue;
    const direction = Math.sign(b.bpm - a.bpm) * Math.sign(to - from);
    if (direction > 0) together++;
    else if (direction < 0) opposite++;
    else stable++;
  }
  const transitions = together + opposite + stable;
  return transitions ? { transitions, together, opposite, stable } : null;
}

// Se observa la mediana cardíaca en [inicio + L, fin + L).
// La muestra extrema final de la sesión se incluye como en 5B.
function compare(points: readonly Point[], alignment: Alignment) {
  const {
    windowSeconds: width,
    lagSeconds: lag,
    windows,
    jointSeconds,
  } = alignment;
  const pairs: Pair[] = [];
  let cursor = 0;
  for (const w of windows) {
    if (
      w.durationSeconds !== width ||
      w.jointSeconds !== width ||
      w.conflictSeconds ||
      (w.reportedCadenceMilliSpm === null && w.derivedCadenceMilliSpm === null)
    )
      continue;
    const start = points[0].second + w.offsetSeconds + lag;
    const end = start + width;
    while (cursor < points.length && points[cursor].second < start) cursor++;
    const values: number[] = [];
    while (
      cursor < points.length &&
      (points[cursor].second < end ||
        (cursor === points.length - 1 && points[cursor].second === end))
    )
      values.push(points[cursor++].bpm);
    if (values.length < 2) continue;
    // Como máximo 61 muestras por ventana tras validar UTC estricto.
    values.sort((a, b) => a - b);
    const bpm =
      (values[Math.floor((values.length - 1) / 2)] +
        values[Math.floor(values.length / 2)]) /
      2;
    pairs.push({
      offset: w.offsetSeconds,
      bpm,
      derived: w.derivedCadenceMilliSpm,
      reported: w.reportedCadenceMilliSpm,
    });
  }
  return {
    lagSeconds: lag,
    jointSeconds,
    pairedWindows: pairs.length,
    derived: trend(pairs, "derived", width),
    reported: trend(pairs, "reported", width),
  };
}

export function correspondence(
  points: readonly Point[],
  motion: MovementSeries,
  width: WindowSeconds,
) {
  const alignment = align(points, motion, width);
  const comparisons = [compare(points, alignment)];
  for (const lag of [15, 30, 60, 90] as const)
    comparisons.push(compare(points, align(points, motion, width, lag)));
  return { alignment, comparisons };
}
