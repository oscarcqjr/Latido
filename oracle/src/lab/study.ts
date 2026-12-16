import { z } from "zod";
import { dimensions, type Scenario } from "./source.ts";
import { compareWindows, inspect } from "./compatibility.ts";

const labels = ["observed", "negative", "adversarial"] as const;
const reference = z.enum([...labels, "uncertain", "unusable"]);
export type Reference = z.infer<typeof reference>;
export type Trial = Readonly<{ scenario: Scenario; reference: Reference }>;
const results = [
  "sufficient_evidence",
  "insufficient_evidence",
  "rejected",
] as const;
const observation = z.strictObject({
  ...dimensions,
  reference,
  result: z.enum(results).nullable(),
});
export type Observation = z.infer<typeof observation>;

// Wilson bilateral, sin corrección de continuidad.
export function rate(numerator: number, denominator: number) {
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(denominator) ||
    numerator < 0 ||
    denominator < numerator
  )
    throw Error("invalid_count");
  if (!denominator) return { numerator, denominator, value: null, ci95: null };
  const value = numerator / denominator,
    z = 1.959963984540054,
    k = z * z;
  const center = (numerator + k / 2) / (denominator + k);
  const radius =
    (z * Math.sqrt(numerator * (1 - value) + k / 4)) / (denominator + k);
  return {
    numerator,
    denominator,
    value,
    ci95: [
      numerator === 0 ? 0 : Math.max(0, center - radius),
      numerator === denominator ? 1 : Math.min(1, center + radius),
    ],
  };
}
function matrix(rows: Observation[]) {
  const uncertain = rows.filter((x) => x.reference === "uncertain").length;
  const unusable = rows.filter(
    (x) => x.reference === "unusable" || x.result === null,
  ).length;
  const excluded = rows.filter(
    (x) =>
      x.reference === "uncertain" ||
      x.reference === "unusable" ||
      x.result === null,
  ).length;
  return {
    total: rows.length,
    uncertain,
    unusable,
    excluded,
    included: rows.length - excluded,
    rows: labels.map((label) => {
      const group = rows.filter(
        (x) => x.reference === label && x.result !== null,
      );
      const cells = results.map((result) => ({
        result,
        ...rate(group.filter((x) => x.result === result).length, group.length),
      }));
      return {
        label,
        cells,
        withoutAcceptance: rate(
          group.length - cells[0].numerator,
          group.length,
        ),
      };
    }),
  };
}
// Tabla matemática para ensayar recuentos, sin clasificación ni garantías.
export function aggregate(input: readonly Observation[]) {
  if (input.length > 10000) throw Error("study_limit");
  const parsed = z.array(observation).safeParse(input);
  if (!parsed.success) throw Error("invalid_observation");
  const rows = parsed.data;
  return {
    synthetic: true,
    overall: matrix(rows),
    strata: dimensions.modality.options.flatMap((modality) =>
      dimensions.family.options.map((family) => ({
        modality,
        family,
        ...matrix(
          rows.filter((x) => x.modality === modality && x.family === family),
        ),
      })),
    ),
  };
}
export function study(trials: readonly Trial[]) {
  if (trials.length > 10000) throw Error("study_limit");
  return aggregate(
    trials.map(({ scenario, reference }) => ({
      modality: scenario.modality,
      family: scenario.family,
      reference,
      result: inspect(scenario).result,
    })),
  );
}

// Comparación descriptiva por ventana. Se suman tiempos y recuentos, sin
// interpretar ventanas correlacionadas como ensayos Bernoulli independientes.
export function resolutionStudy(scenarios: readonly Scenario[]) {
  if (scenarios.length > 10000) throw Error("study_limit");
  const profiles = ([15, 30, 60] as const).map((widthSeconds) => ({
    widthSeconds,
    completeWindows: 0,
    comparable: 0,
    aggregationLoss: 0,
    alignmentLoss: 0,
    jointSeconds: 0,
    durationSeconds: 0,
  }));
  let excluded = 0;
  for (const s of scenarios) {
    const measurements = compareWindows(s);
    if (!measurements) {
      excluded++;
      continue;
    }
    for (const m of measurements) {
      const target = profiles.find((p) => p.widthSeconds === m.widthSeconds)!;
      for (const key of [
        "completeWindows",
        "comparable",
        "aggregationLoss",
        "alignmentLoss",
        "jointSeconds",
        "durationSeconds",
      ] as const)
        target[key] += m[key];
    }
  }
  return { synthetic: true, total: scenarios.length, excluded, profiles };
}
