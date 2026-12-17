import { maxBridgeSeconds } from "./temporal.ts";
import { rate } from "./movement.ts";
import type { Point } from "./types.ts";
import type {
  MovementSeries,
  WindowSeconds,
  LagSeconds,
} from "./movement-types.ts";

// Internal input has already been validated. Use the movement timeline.
// For lag L, observe heart rate at t+L without moving samples or extending the session.
export function align(
  points: readonly Point[],
  motion: MovementSeries,
  width: WindowSeconds,
  lag: LagSeconds = 0,
) {
  if (![15, 30, 60].includes(width) || ![0, 15, 30, 60, 90].includes(lag))
    throw new RangeError("Unsupported window or lag");
  const origin = points[0].second;
  const end = points.at(-1)!.second;
  const durationSeconds = end - origin;
  function empty(index: number) {
    const offsetSeconds = index * width;
    return {
      offsetSeconds,
      durationSeconds: Math.min(width, durationSeconds - offsetSeconds),
      movementSeconds: 0,
      jointSeconds: 0,
      stepSeconds: 0,
      cadenceSeconds: 0,
      steps: 0,
      weighted: 0,
      conflictSeconds: 0,
    };
  }
  const bins = new Map<number, ReturnType<typeof empty>>();
  let cursor = 1,
    movementSeconds = 0,
    jointSeconds = 0,
    conflictSeconds = 0;
  for (const s of motion.segments) {
    const stop = Math.min(s.end, end);
    // Intervals last at most 300 s. Skip empty windows.
    for (let start = Math.max(origin, s.start); start < stop;) {
      const index = Math.floor((start - origin) / width);
      const b = bins.get(index) ?? empty(index);
      bins.set(index, b);
      const right = Math.min(stop, origin + (index + 1) * width);
      const span = right - start;
      b.movementSeconds += span;
      movementSeconds += span;
      if (s.observation === "conflicting") {
        b.conflictSeconds += span;
        conflictSeconds += span;
      }
      if (start === s.start && right === s.end) {
        if (s.steps !== null) {
          b.steps += s.steps;
          b.stepSeconds += span;
        }
        if (s.cadenceMilliSpm !== null) {
          b.weighted += s.cadenceMilliSpm * span;
          b.cadenceSeconds += span;
        }
      }
      while (cursor < points.length) {
        const leftHr = points[cursor - 1].second - lag;
        const rightHr = points[cursor].second - lag;
        if (leftHr >= right) break;
        if (rightHr > start && rightHr - leftHr <= maxBridgeSeconds) {
          const shared = Math.min(right, rightHr) - Math.max(start, leftHr);
          b.jointSeconds += shared;
          jointSeconds += shared;
        }
        if (rightHr > right) break;
        cursor++;
      }
      start = right;
    }
  }
  const windows = Array.from(bins.values(), ({ steps, weighted, ...b }) => ({
    ...b,
    steps: b.stepSeconds === b.durationSeconds ? steps : null,
    derivedCadenceMilliSpm:
      b.stepSeconds === b.durationSeconds
        ? rate(60000 * steps, b.durationSeconds)
        : null,
    reportedCadenceMilliSpm:
      b.cadenceSeconds === b.durationSeconds
        ? rate(weighted, b.durationSeconds)
        : null,
  }));
  return {
    lagSeconds: lag,
    windowSeconds: width,
    durationSeconds,
    movementSeconds,
    conflictSeconds,
    unknownMovementSeconds: durationSeconds - movementSeconds,
    jointSeconds,
    windows,
  };
}
export type Alignment = ReturnType<typeof align>;
