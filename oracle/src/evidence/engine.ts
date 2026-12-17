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
    throw new RangeError("Unsupported window");
  if (samples.length > 20000)
    return unavailable("sample_limit", "The recording exceeds 20000 samples.");
  const points: Point[] = [];
  for (const sample of samples) {
    if (!Number.isInteger(sample?.bpm) || sample.bpm < 0 || sample.bpm > 300)
      return unavailable(
        "invalid_bpm",
        "BPM outside the v1 schema range.",
      );
    let second: number;
    try {
      second = unix(sample.t);
    } catch {
      return unavailable("invalid_time", "Timestamp does not meet v1 UTC requirements.");
    }
    if (points.length && second <= points.at(-1)!.second)
      return unavailable(
        "invalid_time",
        "Timestamps must be strictly increasing.",
      );
    points.push({ second, bpm: sample.bpm });
  }
  if (points.length < 2)
    return unavailable(
      "insufficient_samples",
      "Too few samples to calculate intervals.",
    );
  const time = temporal(points, windowSeconds);
  const findings: Finding[] = [];
  if (time.gaps)
    findings.push({
      kind: "uncertainty",
      code: "gap",
      count: time.gaps,
      explanation: "Intervals longer than 10 s have no inferred coverage.",
    });
  const sparse =
    time.emptyWindows + time.windows.filter((w) => w.samples < 2).length;
  if (sparse)
    findings.push({
      kind: "uncertainty",
      code: "sparse_window",
      count: sparse,
      explanation: "Some windows contain fewer than two samples.",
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
