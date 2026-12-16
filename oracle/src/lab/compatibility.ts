import { analyzeMultimodal } from "../evidence/multimodal.ts";
import { evaluateEvidence } from "../evidence/policy/evaluate.ts";
import { profile } from "../evidence/policy/profile.ts";
import type { WindowSeconds } from "../evidence/movement-types.ts";
import { generate, type Scenario } from "./source.ts";
import { adapt, type Adapted } from "./adapt.ts";
import { unix } from "../session.ts";

// Solo métricas de resolución. Nunca recalcula una decisión para otra ventana.
export function measure(
  data: Extract<Adapted, { ok: true }>,
  width: WindowSeconds,
) {
  const { session, motion } = data;
  const a = analyzeMultimodal(session.samples, motion, width);
  const b = a.alignment;
  if (
    !a.cardiac.available ||
    !b ||
    !a.comparisons ||
    a.provenance.cardiac.level !== "P0" ||
    a.provenance.movement?.level !== "P0"
  )
    throw Error("invalid_analysis");
  const origin = unix(session.start);
  // Atribuir únicamente ventanas enteras con cobertura conjunta completa.
  // Un intervalo largo tiene precedencia sobre un cruce por desfase.
  const blocked = new Map<number, "aggregation" | "alignment">();
  for (const row of motion.intervals) {
    const start = unix(row.start) - origin,
      end = unix(row.end) - origin;
    for (
      let t = Math.max(0, Math.floor(start / width) * width);
      t < Math.min(end, b.durationSeconds);
      t += width
    ) {
      if (end - start > width) blocked.set(t, "aggregation");
      else if ((start < t || end > t + width) && !blocked.has(t))
        blocked.set(t, "alignment");
    }
  }
  let aggregationLoss = 0,
    alignmentLoss = 0;
  const samples = new Map(
    a.cardiac.time.windows.map((w) => [w.offsetSeconds, w.samples]),
  );
  for (const w of b.windows) {
    if (
      w.durationSeconds !== width ||
      w.jointSeconds !== width ||
      w.conflictSeconds ||
      (samples.get(w.offsetSeconds) ?? 0) < 2 ||
      w.reportedCadenceMilliSpm !== null ||
      w.derivedCadenceMilliSpm !== null
    )
      continue;
    const cause = blocked.get(w.offsetSeconds);
    if (cause === "aggregation") aggregationLoss++;
    if (cause === "alignment") alignmentLoss++;
  }
  return {
    widthSeconds: width,
    durationSeconds: b.durationSeconds,
    heartSeconds: a.cardiac.time.coveredSeconds,
    movementSeconds: b.movementSeconds,
    jointSeconds: b.jointSeconds,
    completeWindows: Math.floor(b.durationSeconds / width),
    comparable: a.comparisons[0].pairedWindows,
    aggregationLoss,
    alignmentLoss,
  };
}
export function analyzeLab(data: Adapted) {
  if (!data.ok) return data;
  const metrics = measure(data, profile.windowSeconds);
  const evaluation = evaluateEvidence(
    data.session,
    data.motion,
    unix(data.session.end),
  );
  if (!evaluation.ok || evaluation.report.result === "sufficient_evidence")
    throw Error("invalid_evaluation");
  return {
    ok: true as const,
    metrics,
    changes: data.changes,
    result: evaluation.report.result,
  };
}
export function summarize(a: ReturnType<typeof analyzeLab>) {
  const fixed = {
    provenance: "P0",
    synthetic: true,
    policyVersion: profile.policyVersion,
  } as const;
  if (!a.ok)
    return {
      ...fixed,
      status: a.status,
      reason: a.reason,
      metrics: null,
      result: null,
    };
  const m = a.metrics;
  const status =
    m.comparable === 0
      ? "insufficient_resolution"
      : m.jointSeconds < m.durationSeconds || m.comparable < m.completeWindows
        ? "partially_compatible"
        : "compatible";
  return {
    ...fixed,
    status,
    metrics: m,
    result: a.result,
    changes: a.changes,
  } as const;
}
export function inspect(s: Scenario) {
  return summarize(analyzeLab(adapt(generate(s))));
}
export function compareWindows(s: Scenario) {
  const data = adapt(generate(s));
  return data.ok ? ([15, 30, 60] as const).map((w) => measure(data, w)) : null;
}
export type Compatibility = ReturnType<typeof inspect>;
