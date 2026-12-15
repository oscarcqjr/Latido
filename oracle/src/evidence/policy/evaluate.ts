import { parseSession, evaluate, Rejection, unix } from "../../session.ts";
import { analyzeMultimodal } from "../multimodal.ts";
import { parseMovement, MovementError } from "../movement.ts";
import { requirements } from "./requirements.ts";
import { decide, unknowns } from "./decision.ts";
import { rejection, type Code } from "./reasons.ts";
import { profile } from "./profile.ts";
import type { Evaluation } from "./types.ts";

// Datos normalizados internos, nunca texto JSON cardíaco sin procesar.
export function evaluateEvidence(
  input: unknown,
  movement: unknown,
  nowSeconds: number,
  format: "json" | "tcx" = "json",
): Evaluation {
  if (!Number.isSafeInteger(nowSeconds))
    return { ok: false, error: "invalid_clock" };
  try {
    const codes: Code[] = [];
    let session;
    try {
      if (format !== "json" && format !== "tcx") throw Error();
      session = parseSession(input, format);
      evaluate(session, nowSeconds);
    } catch (e) {
      if (!(e instanceof Rejection)) throw e;
      codes.push(rejection(e.message));
    }
    let motion = null;
    if (movement != null) {
      try {
        motion = parseMovement(movement);
      } catch (e) {
        if (!(e instanceof MovementError)) throw e;
        codes.push("invalid_movement");
      }
    }
    if (!session || codes.length)
      return { ok: true, report: decide(unknowns(), codes) };
    const analysis = analyzeMultimodal(
      session.samples,
      movement ?? null,
      profile.windowSeconds,
    );
    const data = requirements(analysis, motion, unix(session.start));
    return { ok: true, report: decide(data.states, data.codes) };
  } catch {
    return { ok: false, error: "analysis_failed" };
  }
}
