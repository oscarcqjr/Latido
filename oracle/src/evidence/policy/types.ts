import type { profile } from "./profile.ts";
import type { Code } from "./reasons.ts";
export type State = "satisfied" | "unsatisfied" | "unknown";
export type Requirements = Record<
  | "cardiacOrigin"
  | "movementOrigin"
  | "crossSignalBinding"
  | "joint"
  | "positive"
  | "pairs"
  | "run"
  | "aperiodic",
  State
>;
export type Result =
  "sufficient_evidence" | "insufficient_evidence" | "rejected";
export type Reason = {
  code: Code;
  category:
    | "structural"
    | "admissibility"
    | "provenance"
    | "coverage"
    | "consistency"
    | "anomaly"
    | "uncertainty";
  effect: "reject" | "block_sufficiency" | "warning" | "information";
  indicatorRefs: readonly string[];
  explanation: string;
};
export type PolicyReportV1 = Pick<
  typeof profile,
  "policyId" | "policyVersion" | "reportVersion" | "analysisVersion" | "mode"
> & {
  result: Result;
  primaryReason: Code;
  reasons: readonly Reason[];
  requirements: Readonly<Requirements>;
};
export type Evaluation =
  | { ok: true; report: PolicyReportV1 }
  | { ok: false; error: "invalid_clock" | "analysis_failed" };
