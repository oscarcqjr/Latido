import { domainFor } from "./domain.ts";
import { generateKeyPairSync, sign } from "node:crypto";
import { Hono } from "hono";
import {
  computeSessionHash,
  evaluate,
  message,
  parseSession,
  Rejection,
  reject,
} from "./session.ts";
import { parseTcx } from "./tcx.ts";

const limit = 2_000_000;
async function read(req: Request) {
  if (Number(req.headers.get("content-length")) > limit) reject("too_large");
  const reader = req.body?.getReader();
  if (!reader) reject("invalid_body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        reject("too_large");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
// JSON.parse keeps only the last duplicate key. Detect duplicates before validation.
export function parseJson(text: string) {
  const stack: Set<string>[] = [];
  let tokens = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{" || ch === "[") {
      if (stack.length >= 3) reject("invalid_json");
      stack.push(new Set());
    } else if (ch === "}" || ch === "]") stack.pop();
    else if (ch === '"') {
      const start = i;
      while (++i < text.length && text[i] !== '"') {
        if (text[i] === "\\") i++;
      }
      const end = i + 1;
      while (i + 1 < text.length && /[ \r\n\t]/.test(text[i + 1])) i++;
      if (text[i + 1] === ":") {
        const key = JSON.parse(text.slice(start, end));
        const keys = stack.at(-1);
        if (!keys || keys.has(key)) reject("invalid_json");
        keys.add(key);
      }
    } else if (ch === "," && ++tokens > 41000) reject("invalid_json");
  }
  // Node 26 preserves the original token in context.source. A decimal
  // represents an integer if the shift covers all nonzero digits.
  return JSON.parse(
    text,
    (_key: string, value: unknown, context?: { source?: string }) => {
      if (typeof value !== "number") return value;
      if (!context?.source || !Number.isSafeInteger(value))
        reject("invalid_number");
      const [mantissa, exponent = "0"] = context.source.split(/[eE]/);
      const dot = mantissa.indexOf(".");
      const fraction = dot < 0 ? 0 : mantissa.length - dot - 1;
      const digits = mantissa.replace("-", "").replace(".", "");
      let end = digits.length;
      while (end && digits[end - 1] === "0") end--;
      if (end && Number(exponent) < fraction - (digits.length - end))
        reject("invalid_number");
      return value;
    },
  );
}
type Attestation = Parameters<typeof message>[0] & { signature: string };
export function createOracle({
  profile = "local",
  deployer = undefined as string | undefined,
  clock = () => Math.floor(Date.now() / 1000),
  capacity = 10000,
} = {}) {
  const domain = domainFor(profile, deployer);
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const key = Buffer.from(
    publicKey.export({ format: "jwk" }).x!,
    "base64url",
  ).toString("hex");
  const signed = new Map<string, Attestation>();
  let nextExpiry = Infinity;
  function purge() {
    const now = clock();
    if (now < nextExpiry) return;
    nextExpiry = Infinity;
    for (const [hash, proof] of signed) {
      if (proof.expires <= now) signed.delete(hash);
      else nextExpiry = Math.min(nextExpiry, proof.expires);
    }
  }
  const app = new Hono();
  app.onError((_, c) => c.json({ error: "internal_error" }, 500));
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (c.req.raw.headers.has("origin"))
      return c.json({ error: "origin_denied" }, 403);
    await next();
  });
  app.get("/v1/pubkey", (c) => c.json({ publicKey: key }));
  app.post("/v1/attest", async (c) => {
    const type = c.req.header("content-type")?.toLowerCase();
    if (
      !type ||
      !/^application\/(json|xml)(;\s*charset=utf-8)?$/.test(type) ||
      c.req.header("content-encoding")
    )
      return c.json({ error: "unsupported_media" }, 415);
    let s;
    try {
      const body = await read(c.req.raw);
      s = type.startsWith("application/json")
        ? parseSession(parseJson(body))
        : parseTcx(
            body,
            c.req.header("X-User"),
            c.req.header("X-Challenge-Id"),
          );
    } catch (err) {
      const error = err instanceof Rejection ? err.message : "invalid_body";
      return c.json({ error }, error === "too_large" ? 413 : 400);
    }
    const sessionHash = computeSessionHash(s);
    // No await between lookup, signing and insertion in this instance.
    purge();
    const existing = signed.get(sessionHash);
    if (existing) {
      if (
        existing.user !== s.user ||
        existing.challengeId !== s.challengeId ||
        existing.chainId !== domain.chainId ||
        existing.realmPath !== domain.realmPath
      )
        return c.json({ error: "duplicate" }, 409);
      return c.json(existing);
    }
    let score;
    try {
      score = evaluate(s, clock());
    } catch (err) {
      if (err instanceof Rejection) return c.json({ error: err.message }, 422);
      throw err;
    }
    if (signed.size >= capacity) return c.json({ error: "capacity" }, 503);
    const fields = {
      ...domain,
      user: s.user,
      challengeId: s.challengeId,
      sessionHash,
      score,
      expires: clock() + 900,
    };
    const signature = sign(
      null,
      Buffer.from(message(fields)),
      privateKey,
    ).toString("hex");
    const proof = { ...fields, signature };
    signed.set(sessionHash, proof);
    nextExpiry = Math.min(nextExpiry, proof.expires);
    return c.json(proof);
  });
  return Object.assign(app, { purge });
}
