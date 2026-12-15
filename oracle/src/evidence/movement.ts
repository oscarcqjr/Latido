import { unix } from "../session.ts";
import type { MovementSeries, Segment, Observation } from "./movement-types.ts";

const limit = 2_000_000;
const maxIntervals = 14400;
export class MovementError extends Error {}
function fail(code: string): never {
  throw new MovementError(code);
}
function fields(
  value: unknown,
  names: string[],
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((name) => Object.hasOwn(value, name))
  );
}
function measurement(x: unknown, max: number): number | null {
  if (x === null) return null;
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < 0 || x > max)
    fail("movement_invalid_value");
  return x === 0 ? 0 : x;
}
function timestamp(t: unknown) {
  if (typeof t !== "string") fail("movement_invalid_time");
  try {
    return unix(t);
  } catch {
    fail("movement_invalid_time");
  }
}

// El contrato cerrado contiene exactamente tres claves y cuatro por intervalo.
// Contar los separadores antes de JSON.parse permite detectar incluso duplicados
// escritos con escapes. Limitar profundidad antes del recorrido del reviver.
function decode(raw: string | Uint8Array) {
  if (
    raw.length > limit ||
    (typeof raw === "string" && Buffer.byteLength(raw) > limit)
  )
    fail("movement_too_large");
  try {
    const text =
      typeof raw === "string"
        ? raw
        : new TextDecoder("utf-8", { fatal: true }).decode(raw);
    let keys = 0,
      depth = 0,
      quoted = false,
      commas = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted && ch === "\\") {
        i++;
        continue;
      }
      if (ch === '"') {
        quoted = !quoted;
        continue;
      }
      if (quoted) continue;
      if (ch === ":") keys++;
      if (ch === "," && ++commas > 4 * maxIntervals + 1) fail("movement_limit");
      if ((ch === "{" || ch === "[") && ++depth > 3)
        fail("movement_invalid_json");
      if (ch === "}" || ch === "]") depth--;
    }
    const data = JSON.parse(
      text,
      (_key: string, value: unknown, ctx?: { source?: string }) => {
        if (typeof value !== "number") return value;
        if (!ctx?.source || !Number.isSafeInteger(value))
          fail("movement_invalid_value");
        // Verificar escala decimal original incluso si Number redondeó a entero.
        const [base, exponent = "0"] = ctx.source.split(/[Ee]/);
        const digits = base.replace("-", "").replace(".", "");
        const fraction = base.includes(".")
          ? base.length - base.indexOf(".") - 1
          : 0;
        let end = digits.length;
        while (end && digits[end - 1] === "0") end--;
        if (end && Number(exponent) < fraction - (digits.length - end))
          fail("movement_invalid_value");
        return value;
      },
    );
    if (
      !Array.isArray(data?.intervals) ||
      keys !== 3 + 4 * data.intervals.length
    )
      fail("movement_invalid_fields");
    return data as unknown;
  } catch (e) {
    if (e instanceof MovementError) throw e;
    fail("movement_invalid_json");
  }
}

export function parseMovement(input: unknown): MovementSeries {
  const data =
    typeof input === "string" || input instanceof Uint8Array
      ? decode(input)
      : input;
  if (
    !fields(data, ["version", "modality", "intervals"]) ||
    data.version !== 1 ||
    (data.modality !== "walking" && data.modality !== "running")
  )
    fail("movement_invalid_fields");
  if (
    !Array.isArray(data.intervals) ||
    !data.intervals.length ||
    data.intervals.length > maxIntervals
  )
    fail("movement_limit");
  const segments: Segment[] = [];
  let previousEnd: unknown = null;
  for (const row of data.intervals) {
    if (!fields(row, ["start", "end", "steps", "cadenceMilliSpm"]))
      fail("movement_invalid_fields");
    // Dos extremos adyacentes idénticos ya pasaron la validación UTC estricta.
    const start =
      segments.length && row.start === previousEnd
        ? segments[segments.length - 1].end
        : timestamp(row.start);
    const end = timestamp(row.end);
    previousEnd = row.end;
    if (end <= start || end - start > 300) fail("movement_invalid_interval");
    if (segments.length && start < segments.at(-1)!.end)
      fail("movement_order_or_overlap");
    if (segments.length && end - segments[0].start > 14400)
      fail("movement_span");
    const steps = measurement(row.steps, 60000),
      cadenceMilliSpm = measurement(row.cadenceMilliSpm, 1000000);
    if (steps === null && cadenceMilliSpm === null)
      fail("movement_empty_interval");
    const conflict =
      steps !== null &&
      cadenceMilliSpm !== null &&
      (steps === 0) !== (cadenceMilliSpm === 0);
    const observation: Observation = conflict
      ? "conflicting"
      : steps || cadenceMilliSpm
        ? "reported_movement"
        : "reported_zero";
    segments.push({ start, end, steps, cadenceMilliSpm, observation });
  }
  return { modality: data.modality, segments };
}

// Numerador no negativo, redondeo de mitades hacia arriba.
export function rate(numerator: number, seconds: number) {
  return seconds
    ? Math.floor((numerator + Math.floor(seconds / 2)) / seconds)
    : null;
}
export function summarizeMovement({ modality, segments }: MovementSeries) {
  const durationSeconds = segments.at(-1)!.end - segments[0].start;
  let coveredSeconds = 0,
    stepSeconds = 0,
    cadenceSeconds = 0,
    steps = 0,
    weighted = 0,
    gaps = 0,
    maxIntervalSeconds = 0;
  const seconds = { reported_zero: 0, reported_movement: 0, conflicting: 0 };
  for (const [i, s] of segments.entries()) {
    const dt = s.end - s.start;
    if (i && s.start > segments[i - 1].end) gaps++;
    maxIntervalSeconds = Math.max(dt, maxIntervalSeconds);
    seconds[s.observation] += dt;
    coveredSeconds += dt;
    if (s.steps !== null) {
      stepSeconds += dt;
      steps += s.steps;
    }
    if (s.cadenceMilliSpm !== null) {
      cadenceSeconds += dt;
      weighted += s.cadenceMilliSpm * dt;
    }
  }
  return {
    modality,
    durationSeconds,
    coveredSeconds,
    unknownSeconds: durationSeconds - coveredSeconds,
    gaps,
    maxIntervalSeconds,
    seconds,
    stepSeconds,
    cadenceSeconds,
    observedSteps: stepSeconds ? steps : null,
    derivedCadenceMilliSpm: rate(steps * 60000, stepSeconds),
    reportedCadenceMilliSpm: rate(weighted, cadenceSeconds),
  };
}
