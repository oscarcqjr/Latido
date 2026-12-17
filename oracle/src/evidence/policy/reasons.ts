import type { Reason } from "./types.ts";
function item(
  category: Reason["category"],
  effect: Reason["effect"],
  ref: string,
  explanation: string,
) {
  return Object.freeze({
    category,
    effect,
    indicatorRefs: Object.freeze([ref]),
    explanation,
  });
}
const reject = "reject",
  block = "block_sufficiency",
  warn = "warning";
const admission = (message: string) =>
  item("admissibility", reject, "session.evaluate", message);
// Catalog order breaks priority ties.
const catalog = Object.freeze({
  invalid_session: item(
    "structural",
    reject,
    "session.schema",
    "Session does not meet the schema.",
  ),
  bad_timestamps: item(
    "structural",
    reject,
    "session.samples",
    "Invalid timeline.",
  ),
  invalid_movement: item(
    "structural",
    reject,
    "movement.schema",
    "Movement data does not meet the schema.",
  ),
  verification_failed: item(
    "provenance",
    reject,
    "provenance",
    "A required verification failed.",
  ),
  binding_failed: item(
    "provenance",
    reject,
    "crossSignalBinding",
    "Evidence contradicts a shared capture.",
  ),
  manual_entry: admission("Input marked as manual."),
  unknown_source: admission("Empty device field."),
  future: admission("Session ends after the evaluation time."),
  stale: admission("Session starts outside the allowed period."),
  too_short: admission("Duration below minimum."),
  too_long: admission("Duration above maximum."),
  low_density: admission("Sample density below the admission threshold."),
  out_of_range: admission("Values outside the allowed range."),
  gap: admission("Gap exceeds the admission limit."),
  flatline: admission("Recording is constant throughout."),
  invalid_score: admission("Quality outside the allowed range."),
  movement_missing: item(
    "uncertainty",
    block,
    "movement",
    "Movement recording missing.",
  ),
  cardiacOrigin: item(
    "provenance",
    block,
    "provenance.cardiac",
    "No verified P4 cardiac provenance.",
  ),
  movementOrigin: item(
    "provenance",
    block,
    "provenance.movement",
    "No verified P4 movement provenance.",
  ),
  crossSignalBinding: item(
    "provenance",
    block,
    "crossSignalBinding",
    "Shared capture has not been verified.",
  ),
  unavailable: item(
    "uncertainty",
    block,
    "requirements",
    "Some requirements could not be verified.",
  ),
  aperiodic: item(
    "anomaly",
    block,
    "cardiac.patterns.periodic",
    "Exact periodicity detected.",
  ),
  joint: item(
    "coverage",
    block,
    "alignment.jointSeconds",
    "Insufficient joint coverage.",
  ),
  positive: item(
    "coverage",
    block,
    "alignment.windows",
    "Too few windows show recorded movement.",
  ),
  pairs: item(
    "consistency",
    block,
    "comparisons.direct",
    "Too few comparable windows.",
  ),
  run: item(
    "consistency",
    block,
    "alignment.windows",
    "Comparable transitions lack continuity.",
  ),
  cardiac_gap: item(
    "uncertainty",
    warn,
    "cardiac.time.gaps",
    "Gaps without inferred heart rate coverage.",
  ),
  sparse_window: item(
    "uncertainty",
    warn,
    "cardiac.time.windows",
    "Some windows have too few samples.",
  ),
  short_series: item(
    "uncertainty",
    warn,
    "cardiac.changes",
    "Series too short to compare changes.",
  ),
  plateau: item("anomaly", warn, "cardiac.patterns", "Partial plateau."),
  outlying_change: item("anomaly", warn, "cardiac.changes", "Unusual change."),
  conflict: item(
    "anomaly",
    warn,
    "alignment.conflictSeconds",
    "Steps and cadence disagree during the session.",
  ),
  movement_gap: item(
    "uncertainty",
    warn,
    "alignment.unknownMovementSeconds",
    "Some periods show neither observed movement nor a measured zero.",
  ),
  met: item(
    "consistency",
    "information",
    "requirements",
    "Experimental conditions met.",
  ),
});
export type Code = keyof typeof catalog;
export function rejection(code: string): Code {
  if (
    !Object.hasOwn(catalog, code) ||
    catalog[code as Code].effect !== "reject"
  )
    throw Error();
  return code as Code;
}
export function ordered(codes: Set<Code>): Reason[] {
  const keys = Object.keys(catalog) as Code[];
  const selected = keys.filter((k) => codes.has(k));
  if (selected.length !== codes.size) throw Error();
  return selected.map((code) => ({ code, ...catalog[code] }));
}
