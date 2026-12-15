import { physiological } from "./physiological.ts";
import { synthetic } from "./synthetic.ts";
import { unix } from "../session.ts";
import type { Sample, Point, Finding } from "./types.ts";
import { temporal } from "./temporal.ts";

function unavailable(code: Finding["code"], explanation: string) {
  const finding: Finding = {
    kind: code === "insufficient_samples" ? "uncertainty" : "contradiction",
    code,
    explanation,
    count: 1,
  };
  return { available: false as const, findings: [finding] };
}
export function analyze(
  samples: readonly Sample[],
  windowSeconds: 15 | 30 | 60 = 30,
) {
  if (![15, 30, 60].includes(windowSeconds))
    throw new RangeError("Ventana no admitida");
  if (samples.length > 20000)
    return unavailable("sample_limit", "El registro supera 20000 muestras.");
  const points: Point[] = [];
  for (const sample of samples) {
    if (!Number.isInteger(sample?.bpm) || sample.bpm < 0 || sample.bpm > 300)
      return unavailable(
        "invalid_bpm",
        "BPM fuera del contrato estructural v1.",
      );
    let second: number;
    try {
      second = unix(sample.t);
    } catch {
      return unavailable("invalid_time", "Timestamp incompatible con UTC v1.");
    }
    if (points.length && second <= points.at(-1)!.second)
      return unavailable(
        "invalid_time",
        "El orden temporal no es estrictamente creciente.",
      );
    points.push({ second, bpm: sample.bpm });
  }
  if (points.length < 2)
    return unavailable(
      "insufficient_samples",
      "Faltan muestras para calcular intervalos.",
    );
  const time = temporal(points, windowSeconds);
  const findings: Finding[] = [];
  if (time.gaps)
    findings.push({
      kind: "uncertainty",
      code: "gap",
      count: time.gaps,
      explanation: "Intervalos superiores a 10 s sin cobertura inferida.",
    });
  const sparse =
    time.emptyWindows + time.windows.filter((w) => w.samples < 2).length;
  if (sparse)
    findings.push({
      kind: "uncertainty",
      code: "sparse_window",
      count: sparse,
      explanation: "Ventanas con menos de dos muestras.",
    });
  const changes = physiological(points);
  const patterns = synthetic(points);
  return {
    available: true as const,
    time,
    changes: changes.metrics,
    patterns: patterns.metrics,
    findings: [...findings, ...changes.findings, ...patterns.findings],
  };
}
