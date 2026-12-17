import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { computeSessionHash, message } from "../oracle/src/session.ts";
import { domainFor } from "../oracle/src/domain.ts";
import { authenticate, login } from "./auth.mjs";
import { demoUser, inspect, limit, throttle } from "./processing.mjs";
import { issuer } from "./issuance.mjs";
import {
  network,
  profile,
  eligibility,
  receipt,
  challenges,
  oracleKey,
} from "./rpc.mjs";
import { wallet } from "./wallet.js";

const end = Math.floor(Date.now() / 1000);
const samples = Array.from({ length: 61 }, (_, i) => ({
  t: new Date((end - 600 + i * 10) * 1000).toISOString().replace(".000", ""),
  bpm: 80 + Math.floor(i / 3),
}));
const session = {
  version: 1,
  start: samples[0].t,
  end: samples.at(-1).t,
  samples,
  user: demoUser,
  challengeId: "heart-demo",
  source: { device: "PRIVATE-MARKER", app: "test", manualEntry: false },
};
const json = (doc) => inspect(Buffer.from(JSON.stringify(doc)), "json");
const xml = `<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Activities><Activity><Lap><Track>${samples.map(({ t, bpm }) => `<Trackpoint><Time>${t}</Time><HeartRateBpm><Value>${bpm}</Value></HeartRateBpm></Trackpoint>`).join("")}</Track></Lap><Creator xsi:type="Device_t"><Name>PRIVATE-MARKER</Name></Creator></Activity></Activities></TrainingCenterDatabase>`;
test("JSON and TCX use identical normalized samples, C1 and score without source metadata", async () => {
  const result = await json(session);
  assert.deepEqual(result, await inspect(Buffer.from(xml), "tcx"));
  assert.equal(result.score, 81);
  assert.equal(result.sessionHash, computeSessionHash(session));
  assert.ok(!JSON.stringify(result).includes("PRIVATE-MARKER"));
  assert.deepEqual(result.samples, samples);
});
test("Malformed files, duplicate keys, byte limit, invalid UTF-8 and admission", async () => {
  await assert.rejects(
    inspect(Buffer.from(xml.replace("Device_t", "Unknown")), "tcx"),
    /unknown_source/,
  );
  await assert.rejects(
    inspect(Buffer.from('{"a":1,"a":2}'), "json"),
    /invalid_json/,
  );
  await assert.rejects(inspect(Buffer.from([255]), "json"), /invalid_body/);
  assert.throws(() => inspect(Buffer.alloc(limit + 1), "json"), /too_large/);
  assert.throws(() => inspect(Buffer.alloc(1), "zip"), /format/);
  assert.equal(
    (await inspect(Buffer.from(JSON.stringify(session).padEnd(limit)), "json"))
      .score,
    81,
  );
  const flat = await json({
    ...session,
    samples: samples.map((s) => ({ ...s, bpm: 90 })),
  });
  assert.equal(flat.reason, "flatline");
  assert.equal(flat.score, null);
  const rate = throttle(2);
  rate("one", 1);
  assert.throws(() => rate("one", 1), /busy/);
});
test("Adena published SignArbitrary example binds the exact origin, account, data and purpose", () => {
  // Public sample from https://docs.adena.app/integrations/transactions/sign-arbitrary-data
  const content = {
    signer: "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5",
    data: "Sign in to example.com\nNonce: 8f2c1b",
    origin: "https://example.com",
    purpose: "auth/SignIn",
  };
  const proof = {
    signed: {
      account_number: "0",
      chain_id: "gnoland-1",
      fee: { amount: [], gas: "0" },
      memo: "",
      msgs: [{ type: "sign/MsgSignData", value: content }],
      sequence: "0",
    },
    signature: {
      pubKey: {
        typeUrl: "/tm.PubKeySecp256k1",
        value: "A+FhNtsXHjLfSJk1lB8FbiL4mGPjc50Kt81J7EKDnJ2y",
      },
      signature:
        "JfD4s9UOBPnuLzTn3LSxezFATWR3FVSHeCX25jcNAUpYaC3Pt/mnilj794rPbwOt07/LXxofwxyuKq/L+HInBw==",
    },
  };
  assert.equal(authenticate(proof, content), true);
  for (const field of Object.keys(content))
    assert.equal(authenticate(proof, { ...content, [field]: "other" }), false);
  assert.equal(authenticate(proof, login(session, content.origin)), false);
  proof.signed.memo = "changed";
  assert.equal(authenticate(proof, content), false);
});
test("Wallet adapter checks its session, rejects other networks and clears on disconnect without signing", async () => {
  let id = network.chainId;
  const success = (data) => ({ status: "success", code: 0, data });
  const adapter = wallet(
    {
      AddEstablish: () => success({}),
      GetNetwork: () => success({ chainId: id }),
      GetAccount: () => success({ address: demoUser, chainId: id }),
    },
    network,
    () => {},
  );
  assert.equal(await adapter.connect(), demoUser);
  await assert.rejects(adapter.authorize({ signer: demoUser }), /disabled/);
  await assert.rejects(adapter.submit({ user: demoUser }), /disabled/);
  id = "onyx-1";
  await assert.rejects(adapter.authorize({ signer: demoUser }), /network/);
  await assert.rejects(adapter.connect(), /network/);
  id = network.chainId;
  adapter.disconnect();
  await assert.rejects(adapter.authorize({ signer: demoUser }), /account/);
});
test("Development keys sign exact v1 bytes with 900 s expiry and cache isolation", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const key = generateKeyPairSync("ed25519");
  assert.throws(() => issuer(key.privateKey, db), /disabled/);
  const service = issuer(key.privateKey, db, domainFor());
  const item = {
    sessionHash: computeSessionHash(session),
    score: 81,
    user: demoUser,
    challengeId: "heart-demo",
    start: end - 600,
  };
  const before = Math.floor(Date.now() / 1000);
  const a = service.issue(item);
  const { signature, publicKey, ...fields } = a;
  assert.equal(fields.chainId, "dev");
  assert.ok(
    fields.expires >= before + 900 &&
      fields.expires <= Math.floor(Date.now() / 1000) + 900,
  );
  assert.ok(
    verify(
      null,
      Buffer.from(message(fields)),
      key.publicKey,
      Buffer.from(signature, "hex"),
    ),
  );
  assert.deepEqual(service.issue(item), a);
  assert.throws(
    () => service.issue({ ...item, challengeId: "different" }),
    /duplicate/,
  );
  assert.throws(
    () => service.issue({ ...item, sessionHash: "0".repeat(64), start: 1 }),
    /stale/,
  );
});
if (process.env.LATIDO_READ_RPC === "1")
  test("Historical proof, account, oracle key, challenge and duplicate checks via read-only RPC", async () => {
    const user = "g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4";
    const key = await oracleKey();
    const p = await profile(user);
    assert.ok(p.count >= 1);
    const proof = p.history[0];
    assert.equal(
      proof.sessionHash,
      "5183cc6e9a524041ee26345d25145931e727ff0926d7090ca955b73280047407",
    );
    assert.equal(await eligibility(proof, key), "duplicate");
    assert.equal(await eligibility(proof, "0".repeat(64)), "key_mismatch");
    const hash = Buffer.from(
      "eZfzI0D3ThI3xU0G20zulz4HnDlmeQYXG7r1Pc7KE1U=",
      "base64",
    ).toString("hex");
    assert.deepEqual(await receipt(hash, proof), {
      state: "accepted",
      height: "2351488",
    });
    await assert.rejects(receipt(hash, { ...proof, score: 82 }));
    assert.ok(Array.isArray(await challenges()));
  });

if (process.env.LATIDO_HTTP_TEST === "1")
  test("Loopback policy, privacy, challenge gating, cache and HTTP size enforcement", async (t) => {
    const { start } = await import("./server.mjs");
    const { once } = await import("node:events");
    const server = await start();
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    const call = (path, data, extra = {}) =>
      fetch(origin + "/" + path, {
        method: "POST",
        headers: { origin, "content-type": "application/json", ...extra },
        body: typeof data === "string" ? data : JSON.stringify(data),
      });
    const upload = {
      "content-type": "application/octet-stream",
      "x-format": "json",
    };
    const { hash } = await (await fetch(origin + "/recording")).json();
    const demo = await (await call("analyze", { hash })).json();
    assert.equal(demo.chainId, "dev");
    assert.deepEqual(demo, await (await call("analyze", { hash })).json());
    assert.equal(
      (
        await call("inspect", session, {
          ...upload,
          origin: "https://example.org",
        })
      ).status,
      403,
    );
    assert.equal((await fetch(origin + "/auth.mjs")).status, 403);
    const broken = await call("inspect", "PRIVATE-MARKER", upload);
    assert.equal(broken.status, 400);
    assert.equal(broken.headers.get("cache-control"), "no-store");
    assert.equal(broken.headers.get("access-control-allow-origin"), null);
    assert.equal((await broken.text()).includes("PRIVATE-MARKER"), false);
    const r = await call("inspect", session, upload);
    const body = await r.json();
    assert.equal(body.score, 81);
    assert.equal("ticket" in body, false);
    assert.equal((await call("preflight", {})).status, 503);
    assert.ok(!JSON.stringify(body).includes("PRIVATE-MARKER"));
    assert.equal(
      (
        await call("nonce", {
          ticket: body.ticket,
          user: demoUser,
          challengeId: "heart-demo",
        })
      ).status,
      503,
    );
    assert.equal(
      (await call("attest", { nonce: "forged", score: 100 })).status,
      503,
    );
    assert.equal(
      (await call("inspect", "x".repeat(limit + 1), upload)).status,
      413,
    );
    const concurrent = await Promise.all(
      Array.from({ length: 6 }, () => call("inspect", session, upload)),
    );
    assert.ok(concurrent.some((r) => r.status === 429));
    assert.ok(concurrent.some((r) => r.ok));
  });

if (process.env.LATIDO_HTTP_TEST === "1")
  test("Hosted preview rejects insecure origins and untrusted HTTP traffic", async (t) => {
    const { start } = await import("./server.mjs");
    const { once } = await import("node:events");
    const previous = process.env.PUBLIC_ORIGIN;
    t.after(() => {
      if (previous === undefined) delete process.env.PUBLIC_ORIGIN;
      else process.env.PUBLIC_ORIGIN = previous;
    });
    process.env.PUBLIC_ORIGIN = "http://example.org";
    await assert.rejects(start(), /Invalid PUBLIC_ORIGIN/);
    process.env.PUBLIC_ORIGIN = "https://127.0.0.1:" + process.env.PORT;
    await assert.rejects(start({}), /Mainnet signing disabled/);
    const server = await start();
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port;
    assert.equal((await fetch(url)).status, 403);
    const r = await fetch(url, { headers: { "x-forwarded-proto": "https" } });
    assert.equal(r.status, 200);
    assert.ok(r.headers.get("strict-transport-security"));
    assert.match(
      r.headers.get("content-security-policy"),
      /frame-ancestors 'none'/,
    );
  });
