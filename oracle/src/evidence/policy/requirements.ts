import type { analyzeMultimodal } from "../multimodal.ts";
import type { MovementSeries } from "../movement-types.ts";
import { profile as p } from "./profile.ts";
import { unknowns } from "./decision.ts";
import type { Code } from "./reasons.ts";
type Analysis = ReturnType<typeof analyzeMultimodal>;
const state = (pass: boolean) => (pass ? "satisfied" : "unsatisfied");

// Recorrido exclusivo de importaciones. Ni siquiera un informe con nivel
// inyectado puede elevar la confianza en este recorrido.
export function requirements(
  a: Analysis,
  motion: MovementSeries | null,
  start: number,
) {
  const states = unknowns();
  const codes: Code[] = ["crossSignalBinding"];
  if (
    a.analysisVersion !== p.analysisVersion ||
    a.provenance.cardiac.level !== "P0" ||
    !a.cardiac.available ||
    a.cardiac.time.windowSeconds !== p.windowSeconds
  )
    throw Error();
  states.cardiacOrigin = "unsatisfied";
  states.aperiodic = state(a.cardiac.patterns.periodic === null);
  for (const { code } of a.cardiac.findings) {
    switch (code) {
      case "gap":
        codes.push("cardiac_gap");
        break;
      case "short_series":
      case "plateau":
      case "outlying_change":
      case "sparse_window":
        codes.push(code);
        break;
      case "periodic":
        break;
      case "outside_policy":
        throw Error();
      default:
        throw Error();
    }
  }
  const b = a.alignment;
  if (!motion) {
    if (b || a.provenance.movement !== null) throw Error();
    codes.push("movement_missing");
    return { states, codes };
  }
  if (
    !b ||
    a.provenance.movement?.level !== "P0" ||
    b.windowSeconds !== p.windowSeconds ||
    b.lagSeconds !== p.lagSeconds ||
    b.durationSeconds !== a.cardiac.time.durationSeconds
  )
    throw Error();
  states.movementOrigin = "unsatisfied";
  if (b.conflictSeconds) codes.push("conflict");
  if (b.unknownMovementSeconds) codes.push("movement_gap");
  const width = p.windowSeconds;
  const samples = new Map(
    a.cardiac.time.windows.map((w) => [w.offsetSeconds, w.samples]),
  );
  let positive = 0,
    pairs = 0,
    longest = 0,
    derived = 0,
    reported = 0,
    previous = -Infinity,
    cursor = 0;
  for (const w of b.windows) {
    const offset = w.offsetSeconds;
    if (
      w.durationSeconds !== width ||
      w.conflictSeconds ||
      w.jointSeconds !== width ||
      (samples.get(offset) ?? 0) < 2
    )
      continue;
    const d = w.derivedCadenceMilliSpm !== null,
      r = w.reportedCadenceMilliSpm !== null;
    if (!d && !r) continue;
    pairs++;
    // El promedio redondeado de 5D puede ocultar una declaración positiva.
    // Solo se consulta la fuente si cubre la ventana con intervalos íntegros.
    let moving = (w.steps ?? 0) > 0;
    if (r) {
      const left = start + offset;
      while (
        cursor < motion.segments.length &&
        motion.segments[cursor].start < left + width
      ) {
        const s = motion.segments[cursor++];
        if (
          s.start >= left &&
          s.end <= left + width &&
          (s.cadenceMilliSpm ?? 0) > 0
        )
          moving = true;
      }
    }
    if (moving) positive += width;
    if (offset - previous !== width) derived = reported = 0;
    derived = d ? derived + 1 : 0;
    reported = r ? reported + 1 : 0;
    longest = Math.max(longest, derived - 1, reported - 1);
    previous = offset;
  }
  if (
    a.comparisons?.[0]?.lagSeconds !== 0 ||
    a.comparisons[0].pairedWindows !== pairs
  )
    throw Error();
  states.joint = state(
    b.jointSeconds * 100 >= b.durationSeconds * p.jointPercent,
  );
  states.positive = state(
    positive * 100 >= b.durationSeconds * p.positivePercent,
  );
  states.pairs = state(pairs >= p.minPairs);
  states.run = state(longest >= p.minRun);
  return { states, codes };
}
