import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { verify } from "node:crypto";
import { createOracle } from "../oracle/src/service.ts";
import {
  computeSessionHash,
  message,
  parseSession,
} from "../oracle/src/session.ts";

import * as chain from "./rpc.mjs";
import { authenticate, login, token } from "./auth.mjs";
import { demoUser, Failure, inspect, limit, throttle } from "./processing.mjs";

import { mainnetWrites } from "./release.js";
import { issuer } from "./issuance.mjs";

// Provisioning is separate from the web process. No signing key is generated
// for mainnet. The default entry point never enables production signing.
export async function start(credentials) {
  if (credentials && !mainnetWrites) throw Error("Mainnet signing disabled");
  const publicURL =
    process.env.PUBLIC_ORIGIN ?? process.env.RENDER_EXTERNAL_URL;
  const hosted = !!publicURL;
  const port = Number(process.env.PORT ?? 4173);
  const origin = publicURL ?? "http://127.0.0.1:" + port;
  const host = new URL(origin);
  if ((hosted && host.protocol !== "https:") || host.origin !== origin)
    throw Error("Invalid PUBLIC_ORIGIN");
  if (!hosted && (credentials || process.env.NODE_ENV === "production"))
    throw Error("Public HTTPS origin required");
  const production = credentials
    ? issuer(credentials.key, credentials.cache)
    : null;
  if (production && (await chain.oracleKey()) !== production.publicKey)
    throw Error("Unauthorized oracle key");
  const oracle = createOracle();
  const { publicKey } = await (await oracle.request("/v1/pubkey")).json();
  const key = {
    format: "jwk",
    key: {
      kty: "OKP",
      crv: "Ed25519",
      x: Buffer.from(publicKey, "hex").toString("base64url"),
    },
  };

  // The same fixed synthetic recording feeds the chart and the local oracle.
  const generator = fileURLToPath(
    new URL("../oracle/tools/sample.ts", import.meta.url),
  );
  const user = demoUser;
  function generate() {
    return parseSession(
      JSON.parse(
        execFileSync(process.execPath, [generator, user], { encoding: "utf8" }),
      ),
    );
  }
  let session = generate(),
    hash = computeSessionHash(session);
  const assets = new Map();
  for (const [file, type] of [
    ["index.html", "text/html"],
    ["app.js", "text/javascript"],
    ["release.js", "text/javascript"],
    ["wallet.js", "text/javascript"],
    ["style.css", "text/css"],
  ]) {
    assets.set(file === "index.html" ? "/" : "/" + file, [
      type,
      readFileSync(new URL(file, import.meta.url)),
    ]);
  }

  async function analyze(session, hash) {
    // No request fields, keys or domain settings come from the browser.
    const result = await oracle.request("/v1/attest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(session),
    });
    if (!result.ok) throw Error("Analysis failed");
    const { signature, ...fields } = await result.json();
    if (
      fields.chainId !== "dev" ||
      fields.realmPath !== "gno.land/r/dev/latido" ||
      fields.user !== session.user ||
      fields.challengeId !== session.challengeId ||
      fields.sessionHash !== hash ||
      fields.expires <= Math.floor(Date.now() / 1000) ||
      !verify(
        null,
        Buffer.from(message(fields)),
        key,
        Buffer.from(signature, "hex"),
      )
    ) {
      throw Error("Invalid attestation");
    }
    return { ...fields, signature, publicKey };
  }

  const tickets = new Map(),
    challenges = new Map();
  const rate = throttle();
  let active = 0,
    workers = 0;
  function clean() {
    for (const cache of [tickets, challenges]) {
      for (const [k, v] of cache) if (v.expires <= Date.now()) cache.delete(k);
    }
    production?.cleanup();
  }
  const cleaner = setInterval(clean, 10000).unref();

  async function readBody(req, max) {
    if (req.headers["content-encoding"]) throw new Failure("format", 415);
    if (Number(req.headers["content-length"]) > max)
      throw new Failure("too_large", 413);
    const chunks = [];
    let size = 0;
    const timer = setTimeout(() => req.destroy(), 8000);
    try {
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > max) throw new Failure("too_large", 413);
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } finally {
      clearTimeout(timer);
    }
  }
  async function allowed(fields) {
    if (!production) throw new Failure("disabled", 503);
    const error = await chain.eligibility(fields, production.publicKey);
    if (error) throw new Failure(error, 409);
  }
  async function route(req) {
    const path = req.url;
    if (req.method === "GET" && path === "/recording") {
      if (Date.now() - Date.parse(session.end) > 86400000) {
        session = generate();
        hash = computeSessionHash(session);
      }
      return { session, hash, network: chain.network };
    }
    if (req.method !== "POST" || req.headers.origin !== origin)
      throw new Failure("forbidden", 403);
    if (!production && ["/nonce", "/attest", "/preflight"].includes(path))
      throw new Failure("disabled", 503);
    // A single global budget also limits requests behind an untrusted proxy.
    const ip = req.socket.remoteAddress;
    rate("global", 360);
    if (!hosted) rate(ip, 120);
    if (
      ["/profile", "/nonce", "/preflight", "/challenges", "/receipt"].includes(
        path,
      )
    )
      rate("rpc", 90);
    if (path === "/inspect") {
      if (workers >= 2) throw new Failure("busy", 429);
      rate("uploads", 40);
      if (req.headers["content-type"] !== "application/octet-stream")
        throw new Failure("format", 415);
      workers++;
      try {
        const data = await inspect(
          await readBody(req, limit),
          req.headers["x-format"],
        );
        if (production && data.score !== null) {
          const id = token();
          tickets.set(id, {
            sessionHash: data.sessionHash,
            start: Date.parse(data.start) / 1000,
            score: data.score,
            expires: Date.now() + 600000,
          });
          data.ticket = id;
        }
        return data;
      } finally {
        workers--;
      }
    }
    if (req.headers["content-type"] !== "application/json")
      throw new Failure("format", 415);
    let input;
    try {
      input = JSON.parse((await readBody(req, 8192)).toString());
    } catch (e) {
      if (e instanceof Failure) throw e;
      throw new Failure("invalid_body");
    }
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Failure("invalid_body");
    const { user, challengeId, ticket, nonce, proof } = input;
    switch (path) {
      case "/analyze":
        if (input.hash !== hash) throw new Failure("changed", 409);
        return analyze(session, hash);
      case "/challenges": {
        const rows = await chain.challenges();
        const signing = production
          ? (await chain.oracleKey()) === production.publicKey
            ? "ready"
            : "key_mismatch"
          : "disabled";
        return { rows, signing };
      }
      case "/profile":
        return chain.profile(user, input.offset);
      case "/receipt":
        return chain.receipt(input.txHash, input);
      case "/nonce": {
        if (!chain.validAddress(user) || !chain.validId(challengeId))
          throw new Failure("account");
        const analysis = tickets.get(ticket);
        if (!analysis || analysis.expires <= Date.now())
          throw new Failure("expired", 410);
        rate("nonce:" + user, 6);
        const record = { ...analysis, user, challengeId };
        await allowed(record);
        const request = login(record, origin);
        challenges.set(request.nonce, { ...request, record });
        const { signer, data, purpose } = request;
        return { nonce: request.nonce, request: { signer, data, purpose } };
      }
      case "/attest": {
        const request = challenges.get(nonce);
        challenges.delete(nonce);
        if (
          !request ||
          request.expires <= Date.now() ||
          !authenticate(proof, request)
        )
          throw new Failure("auth", 403);
        const { record } = request;
        rate("sign:" + record.user, 4);
        await allowed(record);
        if (request.expires <= Date.now() || record.expires <= Date.now())
          throw new Failure("expired", 410);
        return production.issue(record);
      }
      case "/preflight": {
        if (!production || !chain.validHash(input.sessionHash))
          throw new Failure("disabled", 503);
        await allowed(input);
        return { ok: true };
      }
      default:
        throw new Failure("missing", 404);
    }
  }
  const server = createServer(
    {
      requestTimeout: 10000,
      headersTimeout: 5000,
      connectionsCheckingInterval: 1000,
    },
    async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
      );
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      if (hosted)
        res.setHeader("Strict-Transport-Security", "max-age=31536000");
      if (
        req.headers.host !== host.host ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (req.headers["sec-fetch-site"] &&
          !["same-origin", "none"].includes(req.headers["sec-fetch-site"]) &&
          req.url !== "/") ||
        (hosted && req.headers["x-forwarded-proto"] !== "https")
      )
        return res.writeHead(403).end();
      const asset = assets.get(req.url);
      if (req.method === "GET" && asset)
        return res
          .writeHead(200, { "Content-Type": asset[0] + "; charset=utf-8" })
          .end(asset[1]);
      res.setHeader("Content-Type", "application/json");
      if (active >= 10) return res.writeHead(429).end('{"error":"busy"}');
      active++;
      try {
        res.end(JSON.stringify(await route(req)));
      } catch (e) {
        const expected = e instanceof Failure;
        res.setHeader("Connection", "close");
        res
          .writeHead(expected ? e.status : 502)
          .end(JSON.stringify({ error: expected ? e.message : "unavailable" }));
      } finally {
        active--;
      }
    },
  );
  server.maxConnections = 48;
  server.setTimeout(18000);
  server.once("close", () => clearInterval(cleaner));
  return server.listen(port, hosted ? "0.0.0.0" : "127.0.0.1", () =>
    console.log(origin),
  );
}
if (import.meta.main) await start();
