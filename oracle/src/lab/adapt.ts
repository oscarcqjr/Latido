import { parseSession, Rejection } from "../session.ts";
import { parseMovement, MovementError } from "../evidence/movement.ts";
import type { MovementEvidenceV1 } from "../evidence/movement-types.ts";
import type { Source } from "./source.ts";
export type Failure =
  "unknown_semantics" | "structural_conflict" | "unauthorized_transformation";
export type Change =
  | "utc_seconds"
  | "counter_deltas"
  | "explicit_reset"
  | "pause_omission"
  | "fractional_block"
  | "counter_unknown"
  | "instant_not_mean"
  | "overlap"
  | "invalid_record";
const iso = (second: number) =>
  new Date(second * 1000).toISOString().replace(".000", "");
function fail(status: Failure, reason: Change) {
  return { ok: false as const, status, reason };
}
// Etapa interna sobre objetos producidos por generate, nunca un decodificador público.
export function adapt(src: Source) {
  const { s, heart, movement, events } = src;
  if (
    movement.some(
      (r, i) => r.channel !== 1 || (i > 0 && r.start < movement[i - 1].end),
    )
  )
    return fail("structural_conflict", "overlap");
  if (
    heart.some(
      (x) => !Number.isSafeInteger(x.second) || !Number.isSafeInteger(x.bpm),
    ) ||
    movement.some(
      (r) => !Number.isSafeInteger(r.start) || !Number.isSafeInteger(r.end),
    )
  )
    return fail("unauthorized_transformation", "fractional_block");
  if (s.movement === "instant")
    return fail("unknown_semantics", "instant_not_mean");
  if (s.movement === "unknown-counter")
    return fail("unknown_semantics", "counter_unknown");
  const changes: Change[] = ["utc_seconds"];
  if (s.pause) changes.push("pause_omission");
  const intervals = [];
  let previous = 0,
    epoch = 0;
  const c = src.counter;
  if (s.movement === "counter") {
    if (
      !c ||
      c.origin !== movement[0]?.start ||
      c.initial !== 0 ||
      c.resetTo !== 0 ||
      c.boundary !== "end" ||
      c.paused !== "frozen"
    )
      return fail("unknown_semantics", "counter_unknown");
    changes.push("counter_deltas");
  }
  let last = c?.origin;
  for (const r of movement) {
    let value = r.value;
    if (s.movement === "counter") {
      const gap = c?.frozenGap;
      if (
        r.end - r.start !== s.intervalSeconds ||
        (r.start !== last &&
          !(
            s.pause &&
            gap &&
            last === gap.start &&
            r.start === gap.end &&
            events.some((e) => e.kind === "pause" && e.second >= gap.start) &&
            events.some((e) => e.kind === "resume" && e.second <= gap.end)
          ))
      )
        return fail("unknown_semantics", "counter_unknown");
      if (
        events.some((e) => e.kind === "reset" && e.second === r.start) !==
        (r.epoch !== epoch)
      )
        return fail("unknown_semantics", "counter_unknown");
      if (r.epoch !== epoch) {
        if (
          r.epoch !== epoch + 1 ||
          !events.some((e) => e.kind === "reset" && e.second === r.start)
        )
          return fail("unknown_semantics", "counter_unknown");
        epoch = r.epoch;
        previous = 0;
        changes.push("explicit_reset");
      }
      if (!Number.isSafeInteger(value) || value < previous)
        return fail("structural_conflict", "invalid_record");
      value -= previous;
      previous = r.value;
      last = r.end;
    }
    const mean = s.movement === "mean";
    intervals.push({
      start: iso(r.start),
      end: iso(r.end),
      steps: mean ? null : value,
      cadenceMilliSpm: mean ? value : null,
    });
  }
  if (
    s.movement === "counter" &&
    (epoch !== Number(s.reset) || last !== s.shiftSeconds + s.durationSeconds)
  )
    return fail("unknown_semantics", "counter_unknown");
  const motion: MovementEvidenceV1 = {
    version: 1,
    modality: s.modality,
    intervals,
  };
  const samples = heart.map((x) => ({ t: iso(x.second), bpm: x.bpm }));
  try {
    parseMovement(motion);
    const session = parseSession({
      version: 1,
      user: "g1" + "a".repeat(38),
      challengeId: "lab",
      source: { device: "synthetic", app: "lab", manualEntry: false },
      start: samples.at(0)?.t,
      end: samples.at(-1)?.t,
      samples,
    });
    return { ok: true as const, session, motion, changes };
  } catch (e) {
    if (e instanceof Rejection || e instanceof MovementError)
      return fail("structural_conflict", "invalid_record");
    throw e;
  }
}
export type Adapted = ReturnType<typeof adapt>;
