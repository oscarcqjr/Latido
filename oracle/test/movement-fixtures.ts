import { iso } from "./fixtures.ts";
import type {
  MovementInterval,
  MovementEvidenceV1,
} from "../src/evidence/movement-types.ts";
export const interval = (
  a: number,
  b: number,
  steps: number | null = 1,
  cadenceMilliSpm: number | null = null,
): MovementInterval => ({ start: iso(a), end: iso(b), steps, cadenceMilliSpm });
export const motion = (
  ...intervals: MovementInterval[]
): MovementEvidenceV1 => ({ version: 1, modality: "walking", intervals });
export const heart = (times: number[]) =>
  times.map((second, i) => ({ second, bpm: 80 + (i % 2) }));
export function maximal() {
  return motion(
    ...Array.from({ length: 14400 }, (_, i) => interval(i, i + 1, 1, 60000)),
  );
}
