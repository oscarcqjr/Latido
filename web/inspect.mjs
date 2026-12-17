import { parentPort, workerData } from "node:worker_threads";
import { parseJson } from "../oracle/src/service.ts";
import { parseTcx } from "../oracle/src/tcx.ts";
import {
  parseSession,
  evaluate,
  computeSessionHash,
  Rejection,
} from "../oracle/src/session.ts";

// The upload is never written to disk. Only normalized graph data and the
// admission result leave this disposable parser worker.
try {
  const { format, bytes, user } = workerData;
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const session =
    format === "tcx"
      ? parseTcx(text, user, "heart-demo")
      : parseSession(parseJson(text));
  const { start, end, samples } = session;
  let score = null,
    reason = null;
  try {
    score = evaluate(session, Math.floor(Date.now() / 1000));
  } catch (error) {
    if (!(error instanceof Rejection)) throw error;
    reason = error.message;
  }
  parentPort.postMessage({
    start,
    end,
    samples,
    score,
    reason,
    sessionHash: computeSessionHash(session),
  });
} catch (error) {
  parentPort.postMessage({
    error: error instanceof Rejection ? error.message : "invalid_body",
  });
}
