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
// El orden del catálogo resuelve empates de prioridad.
const catalog = Object.freeze({
  invalid_session: item(
    "structural",
    reject,
    "session.schema",
    "Sesión incompatible con el contrato.",
  ),
  bad_timestamps: item(
    "structural",
    reject,
    "session.samples",
    "Cronología inválida.",
  ),
  invalid_movement: item(
    "structural",
    reject,
    "movement.schema",
    "Movimiento incompatible con el contrato.",
  ),
  verification_failed: item(
    "provenance",
    reject,
    "provenance",
    "Falló una verificación obligatoria.",
  ),
  binding_failed: item(
    "provenance",
    reject,
    "crossSignalBinding",
    "Vinculación común contradicha.",
  ),
  manual_entry: admission("Entrada declarada manual."),
  unknown_source: admission("Dispositivo vacío."),
  future: admission("Fin posterior al reloj de evaluación."),
  stale: admission("Inicio fuera del plazo."),
  too_short: admission("Duración inferior al mínimo."),
  too_long: admission("Duración superior al máximo."),
  low_density: admission("Densidad insuficiente para admisión."),
  out_of_range: admission("Valores fuera del intervalo admitido."),
  gap: admission("Separación superior al máximo de admisión."),
  flatline: admission("Registro completamente constante."),
  invalid_score: admission("Calidad fuera del intervalo admisible."),
  movement_missing: item(
    "uncertainty",
    block,
    "movement",
    "Falta el registro de movimiento.",
  ),
  cardiacOrigin: item(
    "provenance",
    block,
    "provenance.cardiac",
    "Sin P4 cardíaca verificada.",
  ),
  movementOrigin: item(
    "provenance",
    block,
    "provenance.movement",
    "Sin P4 de movimiento verificada.",
  ),
  crossSignalBinding: item(
    "provenance",
    block,
    "crossSignalBinding",
    "Sin comprobación de captura común.",
  ),
  unavailable: item(
    "uncertainty",
    block,
    "requirements",
    "No se pudieron comprobar todos los requisitos.",
  ),
  aperiodic: item(
    "anomaly",
    block,
    "cardiac.patterns.periodic",
    "Periodicidad exacta detectada.",
  ),
  joint: item(
    "coverage",
    block,
    "alignment.jointSeconds",
    "Cobertura conjunta insuficiente.",
  ),
  positive: item(
    "coverage",
    block,
    "alignment.windows",
    "Faltan ventanas con movimiento positivo acreditado por el registro.",
  ),
  pairs: item(
    "consistency",
    block,
    "comparisons.direct",
    "Pocas ventanas comparables.",
  ),
  run: item(
    "consistency",
    block,
    "alignment.windows",
    "Falta continuidad de transiciones comparables.",
  ),
  cardiac_gap: item(
    "uncertainty",
    warn,
    "cardiac.time.gaps",
    "Huecos sin cobertura cardíaca inferida.",
  ),
  sparse_window: item(
    "uncertainty",
    warn,
    "cardiac.time.windows",
    "Ventanas con pocas muestras.",
  ),
  short_series: item(
    "uncertainty",
    warn,
    "cardiac.changes",
    "Serie corta para comparar cambios.",
  ),
  plateau: item("anomaly", warn, "cardiac.patterns", "Meseta parcial."),
  outlying_change: item("anomaly", warn, "cardiac.changes", "Cambio atípico."),
  conflict: item(
    "anomaly",
    warn,
    "alignment.conflictSeconds",
    "Pasos y cadencia discrepan en la sesión.",
  ),
  movement_gap: item(
    "uncertainty",
    warn,
    "alignment.unknownMovementSeconds",
    "Hay tiempo sin movimiento observado ni cero medido.",
  ),
  met: item(
    "consistency",
    "information",
    "requirements",
    "Se cumplen las condiciones experimentales.",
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
