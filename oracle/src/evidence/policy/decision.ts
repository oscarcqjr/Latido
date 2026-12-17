import { ordered, type Code } from "./reasons.ts";
import { profile } from "./profile.ts";
import type { Requirements, PolicyReportV1 } from "./types.ts";

export function unknowns(): Requirements {
  return {
    cardiacOrigin: "unknown",
    movementOrigin: "unknown",
    crossSignalBinding: "unknown",
    joint: "unknown",
    positive: "unknown",
    pairs: "unknown",
    run: "unknown",
    aperiodic: "unknown",
  };
}
// Internal reducer for abstract requirements. It does not interpret certificates or external inputs.
export function decide(
  states: Requirements,
  observations: readonly Code[],
): PolicyReportV1 {
  const requirements = unknowns();
  const codes = new Set(observations);
  if (codes.has("met")) throw Error();
  for (const key of Object.keys(requirements) as (keyof Requirements)[]) {
    const value = states[key];
    if (!["unknown", "satisfied", "unsatisfied"].includes(value)) throw Error();
    requirements[key] = value;
    if (value === "unsatisfied") codes.add(key);
  }
  if (Object.values(requirements).includes("unknown")) codes.add("unavailable");
  const final = ordered(codes);
  const reject = final.find((r) => r.effect === "reject");
  const primary = reject ?? final.find((r) => r.effect === "block_sufficiency");
  if (!primary) final.unshift(...ordered(new Set(["met"])));
  const { policyId, policyVersion, reportVersion, analysisVersion, mode } =
    profile;
  return {
    policyId,
    policyVersion,
    reportVersion,
    analysisVersion,
    mode,
    requirements,
    result: reject
      ? "rejected"
      : primary
        ? "insufficient_evidence"
        : "sufficient_evidence",
    primaryReason: primary?.code ?? "met",
    reasons: final,
  };
}
