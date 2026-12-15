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

// Única entrada operativa para material importado. Ningún nivel o garantía
// se admite como parámetro. Las entradas originales nunca se incluyen en el informe.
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
      explanation: "No se aportó movimiento.",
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
      explanation: "Entrada incompatible con el contrato de movimiento.",
    });
    return absent;
  }
  const movement = summarizeMovement(series);
  findings.push({
    kind: "uncertainty",
    code: "movement_source_unverified",
    explanation: "El origen de los registros importados no se ha verificado.",
  });
  if (movement.seconds.conflicting)
    findings.push({
      kind: "anomaly",
      code: "movement_cadence_mismatch",
      explanation:
        "Pasos y cadencia difieren sobre la presencia de movimiento. Revisar la agregación de la fuente.",
    });
  if (!cardiac.available) return { ...absent, movement };
  // analyze ya validó formato, calendario y orden con unix. Evitar una segunda serialización ISO.
  const points = samples.map((s) => ({
    second: Date.parse(s.t) / 1000,
    bpm: s.bpm,
  }));
  const { alignment, comparisons } = correspondence(points, series, width);
  if (!alignment.jointSeconds)
    findings.push({
      kind: "uncertainty",
      code: "movement_no_overlap",
      explanation: "No hay segundos de cobertura común sin retardo.",
    });
  else if (alignment.unknownMovementSeconds)
    findings.push({
      kind: "uncertainty",
      code: "movement_gap",
      explanation: "Faltan intervalos de movimiento durante la sesión.",
    });
  if (movement.maxIntervalSeconds > width)
    findings.push({
      kind: "uncertainty",
      code: "movement_resolution_low",
      explanation: "Hay intervalos más extensos que la ventana de análisis.",
    });
  const direct = comparisons[0];
  if (!direct.reported && !direct.derived)
    findings.push({
      kind: "uncertainty",
      code: "movement_sparse",
      explanation:
        "Sin transiciones comparables entre ventanas adyacentes sin retardo.",
    });
  return { ...base, movement, alignment, comparisons };
}
