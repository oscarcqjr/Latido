import { z } from "zod";

// Única entrada al simulador. Sin muestras externas, identidades ni garantías.
export const dimensions = {
  modality: z.enum(["walking", "running"]),
  family: z.enum(["watch", "band", "decoded-fit-like"]),
};
const scenario = z
  .strictObject({
    ...dimensions,
    durationSeconds: z.int().min(600).max(14400).multipleOf(60),
    heart: z.enum(["one", "five", "changes", "fractional-bpm", "constant"]),
    movement: z.enum([
      "increments",
      "counter",
      "unknown-counter",
      "mean",
      "instant",
      "zero",
    ]),
    intervalSeconds: z.union([
      z.literal(1),
      z.literal(5),
      z.literal(30),
      z.literal(60),
    ]),
    shiftSeconds: z.int().min(-29).max(29),
    pause: z.boolean(),
    reset: z.boolean(),
    overlap: z.boolean(),
    fractionalTime: z.boolean(),
  })
  .refine(
    (s) =>
      !s.reset || s.movement === "counter" || s.movement === "unknown-counter",
  );
export type Scenario = z.infer<typeof scenario>;
export const baseline: Readonly<Scenario> = Object.freeze({
  modality: "walking",
  family: "watch",
  durationSeconds: 600,
  heart: "five",
  movement: "increments",
  intervalSeconds: 30,
  shiftSeconds: 0,
  pause: false,
  reset: false,
  overlap: false,
  fractionalTime: false,
});
export type Reading = Readonly<{
  start: number;
  end: number;
  value: number;
  channel: 1 | 2;
  epoch: number;
}>;
export function generate(input: Scenario) {
  const parsed = scenario.safeParse(input);
  if (!parsed.success) throw Error("invalid_scenario");
  const s = parsed.data;
  const dt = s.heart === "five" ? 5 : 1;
  const start = s.fractionalTime ? 0.5 : 0;
  const pause = s.pause ? { start: 240, end: 300 } : null;
  const heart: { second: number; bpm: number }[] = [];
  for (let t = 0; t <= s.durationSeconds; t += dt) {
    if (pause && t >= pause.start && t < pause.end) continue;
    const bpm =
      s.heart === "constant"
        ? 80
        : 80 +
          (Math.floor(t / 15) % 33) +
          (s.heart === "fractional-bpm" ? 0.5 : 0);
    if (s.heart !== "changes" || heart.at(-1)?.bpm !== bpm)
      heart.push({ second: start + t, bpm });
  }
  const movement: Reading[] = [];
  const counter = s.movement === "counter" || s.movement === "unknown-counter";
  const cadence = s.movement === "instant" || s.movement === "mean";
  const events: { second: number; kind: "pause" | "resume" | "reset" }[] = [];
  if (pause)
    events.push(
      { second: start + pause.start, kind: "pause" },
      { second: start + pause.end, kind: "resume" },
    );
  let total = 0,
    epoch = 0;
  let frozenGap: { start: number; end: number } | null = null;
  for (let t = 0; t < s.durationSeconds; t += s.intervalSeconds) {
    const left = start + t + s.shiftSeconds,
      right = left + s.intervalSeconds;
    if (s.reset && t === 360) {
      epoch++;
      total = 0;
      events.push({ second: left, kind: "reset" });
    }
    // Descartar por completo cualquier intervalo que cruce la pausa.
    if (pause && left < start + pause.end && right > start + pause.start) {
      frozenGap ??= { start: left, end: right };
      frozenGap.end = right;
      continue;
    }
    const steps =
      s.movement === "zero"
        ? 0
        : s.intervalSeconds * (s.modality === "walking" ? 2 : 3);
    total += steps;
    const value = counter
      ? total
      : cadence
        ? (steps * 60000) / s.intervalSeconds
        : steps;
    const row = { start: left, end: right, value, epoch, channel: 1 as const };
    movement.push(row);
    if (s.overlap && t === 0) movement.push({ ...row, channel: 2 });
  }
  return {
    s,
    heart,
    movement,
    events,
    source: "synthetic" as const,
    provenance: "P0" as const,
    clock: "unix-seconds" as const,
    samplePeriodSeconds: dt,
    condensed: s.heart === "changes",
    counter:
      s.movement === "counter"
        ? ({
            origin: start + s.shiftSeconds,
            initial: 0,
            resetTo: 0,
            paused: "frozen",
            boundary: "end",
            frozenGap,
          } as const)
        : null,
  };
}
export type Source = ReturnType<typeof generate>;
