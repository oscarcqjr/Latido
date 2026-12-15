import { createHash } from "node:crypto";
import { z } from "zod";

export class Rejection extends Error {}
export function reject(code: string): never {
  throw new Rejection(code);
}
const label = z
  .string()
  .refine((s) => s.isWellFormed() && [...s].length <= 200);
const target = {
  user: z.string().regex(/^g1[02-9ac-hj-np-z]{38}$/),
  challengeId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/),
};
const source = z.strictObject({
  device: label,
  app: label,
  manualEntry: z.boolean(),
});
const schema = z.strictObject({
  version: z.literal(1),
  ...target,
  source,
  start: z.string(),
  end: z.string(),
  samples: z
    .array(z.strictObject({ t: z.string(), bpm: z.int().min(0).max(300) }))
    .min(2)
    .max(20000),
});
type Session = z.infer<typeof schema>;
export type RecordData = Omit<Session, "source"> & {
  source: Omit<Session["source"], "manualEntry"> & {
    manualEntry: boolean | null;
  };
};

export function parseSession(
  input: unknown,
  format: "json" | "tcx" = "json",
): RecordData {
  if (
    !Array.isArray((input as Session)?.samples) ||
    (input as Session).samples.length > 20000
  )
    reject("invalid_session");
  const result = (
    format === "json"
      ? schema
      : schema.extend({ source: source.extend({ manualEntry: z.null() }) })
  ).safeParse(input);
  if (!result.success) reject("invalid_session");
  const data = result.data;
  if (data.start !== data.samples[0].t || data.end !== data.samples.at(-1)!.t)
    reject("bad_timestamps");
  let last = -Infinity;
  for (const sample of data.samples) {
    const t = unix(sample.t);
    if (t <= last) reject("bad_timestamps");
    last = t;
  }
  return data;
}
export function unix(t: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t)) reject("bad_timestamps");
  const ms = Date.parse(t);
  if (
    !Number.isFinite(ms) ||
    new Date(ms).toISOString() !== t.slice(0, -1) + ".000Z"
  )
    reject("bad_timestamps");
  return ms / 1000;
}
export function recordQualityScore(d: number, n: number, g: number) {
  return (
    60 +
    Math.min(20, Math.floor(d / 90)) +
    Math.min(10, Math.floor((60 * (n - 1)) / d)) +
    Math.max(0, 10 - Math.floor(g / 6))
  );
}
export function evaluate(s: RecordData, now: number) {
  const start = unix(s.start),
    end = unix(s.end),
    duration = end - start;
  if (s.source.manualEntry) reject("manual_entry");
  if (!s.source.device.trim()) reject("unknown_source");
  if (end > now) reject("future");
  if (now - start > 72 * 3600) reject("stale");
  if (duration < 600) reject("too_short");
  if (duration > 14400) reject("too_long");
  if (60 * (s.samples.length - 1) < 6 * duration) reject("low_density");
  let prev = start,
    gap = 0,
    constant = true;
  for (const { t, bpm } of s.samples) {
    if (bpm < 35 || bpm > 220) reject("out_of_range");
    if (bpm !== s.samples[0].bpm) constant = false;
    const current = unix(t);
    gap = Math.max(gap, current - prev);
    prev = current;
  }
  if (gap > 60) reject("gap");
  if (constant) reject("flatline");
  const score = recordQualityScore(duration, s.samples.length, gap);
  if (score < 70 || score > 100) reject("invalid_score");
  return score;
}
export function computeSessionHash(s: RecordData) {
  const hash = createHash("sha256").update(
    "latido:session:v1\n" + unix(s.start) + "\n" + unix(s.end) + "\n",
  );
  for (const { t, bpm } of s.samples) hash.update(unix(t) + "," + bpm + "\n");
  return hash.digest("hex");
}
const fields = z.strictObject({
  ...target,
  chainId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/),
  realmPath: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]{0,63}(\/[a-z0-9][a-z0-9._-]{0,63})+$/),
  sessionHash: z.string().regex(/^[0-9a-f]{64}$/),
  score: z.int().min(70).max(100),
  expires: z.int().positive(),
});
export function message(input: z.infer<typeof fields>) {
  const f = fields.parse(input);
  return [
    "latido:v1",
    f.chainId,
    f.realmPath,
    f.challengeId,
    f.user,
    f.sessionHash,
    f.score,
    f.expires,
  ].join("|");
}
