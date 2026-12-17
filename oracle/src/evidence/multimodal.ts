import { analyze } from "./engine.ts";
import type { Sample } from "./types.ts";
import type { WindowSeconds } from "./movement-types.ts";
import { parseMovement, summarizeMovement, MovementError } from "./movement.ts";
import { correspondence } from "./consistency.ts";
import { importedSource } from "./provenance.ts";

type Observation = {
  kind: "uncertainty" | "anomaly" | "contradiction";
  code: string;
  explanation: string;
};

// Only operational entry point for imports. Callers cannot supply a level
// or assurance. Reports never include the original inputs.
export function analyzeMultimodal(
  samples: readonly Sample[],
  input: unknown = null,
  width: WindowSeconds = 30,
) {
  const cardiac = analyze(samples, width);
  const provenance = {
    cardiac: importedSource(),
    movement: input === null ? null : importedSource(),
  };
  const findings: Observation[] = [...cardiac.findings];
  const base = { analysisVersion: 1 as const, cardiac, provenance, findings };
  const absent = {
    ...base,
    movement: null,
    alignment: null,
    comparisons: null,
  };
  if (input === null) {
    findings.push({
      kind: "uncertainty",
      code: "movement_missing",
      explanation: "No movement data supplied.",
    });
    return absent;
  }
  let series;
  try {
    series = parseMovement(input);
  } catch (e) {
    if (!(e instanceof MovementError)) throw e;
    findings.push({
      kind: "contradiction",
      code: e.message,
      explanation: "Input does not meet the movement schema.",
    });
    return absent;
  }
  const movement = summarizeMovement(series);
  findings.push({
    kind: "uncertainty",
    code: "movement_source_unverified",
    explanation: "The origin of the imported recordings has not been verified.",
  });
  if (movement.seconds.conflicting)
    findings.push({
      kind: "anomaly",
      code: "movement_cadence_mismatch",
      explanation:
        "Steps and cadence disagree on whether movement occurred. Check how the source aggregates data.",
    });
  if (!cardiac.available) return { ...absent, movement };
  // analyze already checked format, calendar and order with unix. Avoid serializing ISO twice.
  const points = samples.map((s) => ({
    second: Date.parse(s.t) / 1000,
    bpm: s.bpm,
  }));
  const { alignment, comparisons } = correspondence(points, series, width);
  if (!alignment.jointSeconds)
    findings.push({
      kind: "uncertainty",
      code: "movement_no_overlap",
      explanation: "No shared coverage at zero lag.",
    });
  else if (alignment.unknownMovementSeconds)
    findings.push({
      kind: "uncertainty",
      code: "movement_gap",
      explanation: "Movement intervals are missing during the session.",
    });
  if (movement.maxIntervalSeconds > width)
    findings.push({
      kind: "uncertainty",
      code: "movement_resolution_low",
      explanation: "Some intervals exceed the analysis window.",
    });
  const direct = comparisons[0];
  if (!direct.reported && !direct.derived)
    findings.push({
      kind: "uncertainty",
      code: "movement_sparse",
      explanation:
        "No comparable transitions between adjacent windows at zero lag.",
    });
  return { ...base, movement, alignment, comparisons };
}
