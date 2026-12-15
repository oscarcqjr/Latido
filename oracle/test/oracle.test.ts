import { test } from "node:test";
import assert from "node:assert/strict";
import { session, xml, now, user, av, sv } from "./fixtures.ts";
import { createPublicKey, verify } from "node:crypto";
import { createOracle } from "../src/service.ts";
import {
  parseSession,
  computeSessionHash,
  message,
  unix,
  evaluate,
  recordQualityScore,
} from "../src/session.ts";
import { truncate, parseTcx } from "../src/tcx.ts";
test("C1, coherencia y exclusiones", () => {
  for (const v of sv.sessionHash) {
    const data = parseSession(v.session);
    assert.equal(computeSessionHash(data), v.sessionHash);
    data.user = av.otherValidUser;
    data.challengeId = "otro";
    data.source.device = "otro";
    assert.equal(computeSessionHash(data), v.sessionHash);
    data.samples[0].bpm++;
    assert.notEqual(computeSessionHash(data), v.sessionHash);
  }
  for (const v of sv.coherence.valid) parseSession(v.session);
  for (const v of sv.coherence.invalid)
    assert.throws(() => parseSession(v.session), /bad_timestamps/);
});
test("UTC y truncamiento TCX con vectores", () => {
  for (const v of av.timestamps.valid) assert.equal(unix(v.value), v.unix);
  for (const v of av.timestamps.invalid) assert.throws(() => unix(v));
  for (const v of sv.normalization.truncate) {
    if (v.expected === null) assert.throws(() => truncate(v.raw));
    else assert.equal(truncate(v.raw), v.expected);
  }
  for (const v of sv.normalization.sequences) {
    const read = () => parseTcx(xml(v.raw), user, "demo");
    if (v.expected.ok)
      assert.deepEqual(
        read().samples.map((s) => s.t),
        v.expected.times,
      );
    else assert.throws(read, /bad_timestamps/);
  }
});
function verifyMessage(key: string, msg: string, sig: string) {
  const publicKey = createPublicKey({
    format: "jwk",
    key: {
      kty: "OKP",
      crv: "Ed25519",
      x: Buffer.from(key, "hex").toString("base64url"),
    },
  });
  return verify(null, Buffer.from(msg), publicKey, Buffer.from(sig, "hex"));
}
test("mensajes congelados y firmas Ed25519", () => {
  for (const v of av.shouldVerify) {
    assert.equal(message(v.fields), v.message);
    assert.ok(
      verifyMessage(av.oraclePublicKeyHex, message(v.fields), v.signatureHex),
    );
  }
});
test("límites de duración, densidad y antigüedad", () => {
  const check = (s: ReturnType<typeof session>) =>
    evaluate(parseSession(s), now);
  assert.equal(check(session()), 81);
  assert.equal(check(session(14400)), 95);
  assert.equal(check(session(600, 10, now - 259200 + 600)), 81);
  assert.throws(() => check(session(599)), /too_short/);
  assert.throws(() => check(session(14401)), /too_long/);
  assert.throws(() => check(session(600, 10, now - 259200 + 599)), /stale/);
  assert.throws(() => check(session(600, 10, now + 1)), /future/);
  const sparse = session();
  sparse.samples.splice(1, 1);
  assert.throws(() => check(sparse), /low_density/);
});
test("intervalos y BPM inclusivos", () => {
  const s = session(600, 1);
  s.samples.splice(1, 59);
  s.samples[0].bpm = 35;
  s.samples[1].bpm = 220;
  assert.equal(evaluate(parseSession(s), now), 76);
  for (const bpm of [34, 221]) {
    s.samples[0].bpm = bpm;
    assert.throws(() => evaluate(parseSession(s), now), /out_of_range/);
  }
  s.samples[0].bpm = 35;
  s.samples.splice(1, 1);
  assert.throws(() => evaluate(parseSession(s), now), /gap/);
});
test("puntuación entera, escalones y saturación", () => {
  for (const [d, step, expected] of [
    [600, 10, 81],
    [900, 5, 90],
    [1200, 5, 93],
    [1800, 5, 100],
    [3600, 1, 100],
  ])
    assert.equal(evaluate(parseSession(session(d, step)), now), expected);
  assert.equal(recordQualityScore(629, 106, 5), 86);
  assert.equal(recordQualityScore(630, 106, 6), 86);
  assert.equal(recordQualityScore(600, 61, 60), 72);
});
test("esquema estricto y filtros", () => {
  const s = session();
  for (const invalid of [
    { ...s, chainId: "dev" },
    { ...s, user: user + "|" },
    { ...s, challengeId: "a|b" },
    { ...s, source: { ...s.source, other: true } },
    { ...s, source: { ...s.source, manualEntry: null } },
    { ...s, samples: Array(20001).fill(s.samples[0]) },
    { ...s, samples: [] },
  ])
    assert.throws(() => parseSession(invalid));
  for (const bpm of [-1, 301, 80.5]) {
    s.samples[0].bpm = bpm;
    assert.throws(() => parseSession(s));
  }
  s.samples.forEach((p) => (p.bpm = 80));
  assert.throws(() => evaluate(parseSession(s), now), /flatline/);
  s.source.manualEntry = true;
  assert.throws(() => evaluate(parseSession(s), now), /manual_entry/);
  s.source.manualEntry = false;
  s.source.device = " ";
  assert.throws(() => evaluate(parseSession(s), now), /unknown_source/);
});
test("TCX sin inferir manualEntry, DTD, dispositivo y muestras incompletas", () => {
  const read = (x: string) => parseTcx(x, user, "demo");
  const s = read(xml());
  assert.equal(s.source.manualEntry, null);
  assert.equal(
    computeSessionHash(s),
    computeSessionHash(parseSession(session())),
  );
  for (const input of [
    "<!DOCTYPE TrainingCenterDatabase>" + xml(),
    xml().replace("Device_t", "Application_t"),
    xml().replace("<Value>80</Value>", ""),
    xml().replace("<Track>", "<Track><Trackpoint/>"),
    xml().slice(0, -1),
    xml().replace("<Lap>", "<Lap>".repeat(25)),
  ])
    assert.throws(() => read(input));
});
test("HTTP, firma, dominio, reutilización entre formatos y rotación", async () => {
  const app = createOracle();
  const pub = async (a: typeof app) =>
    ((await (await a.request("/v1/pubkey")).json()) as { publicKey: string })
      .publicKey;
  const key = await pub(app);
  assert.notEqual(key, await pub(createOracle()));
  const res = await app.request("/v1/attest", {
    method: "POST",
    headers: {
      "Content-Type": "application/xml",
      "X-User": user,
      "X-Challenge-Id": "demo",
    },
    body: xml(),
  });
  assert.equal(res.status, 200);
  const { signature, ...fields } = (await res.json()) as any;
  assert.equal(fields.chainId, "dev");
  assert.equal(fields.realmPath, "gno.land/r/dev/latido");
  assert.equal(fields.score, 81);
  assert.ok(verifyMessage(key, message(fields), signature));
  assert.ok(!verifyMessage(key, message({ ...fields, score: 82 }), signature));
  assert.equal(
    (
      await app.request("/v1/attest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...session(), user: av.otherValidUser }),
      })
    ).status,
    409,
  );
});
test("HTTP rechaza exceso, claves duplicadas, dominio inyectado, origen y errores sin eco", async () => {
  const app = createOracle();
  const send = (body: string, headers = {}) =>
    app.request("/v1/attest", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body,
    });
  const raw = JSON.stringify(session());
  assert.equal(
    (await send(raw, { Origin: "https://example.org" })).status,
    403,
  );
  assert.equal((await send(raw, { "Content-Type": "text/plain" })).status, 415);
  assert.equal((await send(" ".repeat(2000001))).status, 413);
  assert.equal((await send('{"version":1,' + raw.slice(1))).status, 400);
  const err = await send('{"chainId":"synthetic-secret",' + raw.slice(1));
  assert.equal(err.status, 400);
  assert.equal((await err.text()).includes("synthetic-secret"), false);
  assert.equal((await send(raw)).status, 200);
});
test("límites estructurales, calendario y validación de campos firmados", () => {
  const s = session(19999, 1);
  assert.equal(parseSession(s).samples.length, 20000);
  assert.throws(() => parseSession({ ...s, samples: s.samples.slice(0, 1) }));
  assert.throws(() =>
    parseSession({ ...s, source: { ...s.source, device: "a".repeat(201) } }),
  );
  assert.throws(() =>
    parseSession({
      ...s,
      samples: [{ ...s.samples[0], extra: 1 }, s.samples.at(-1)],
    }),
  );
  const f = av.shouldVerify[0].fields;
  for (const changes of [
    { realmPath: "bad" },
    { chainId: "x|y" },
    { expires: -1 },
    { score: 69 },
    { score: 101 },
    { sessionHash: "F".repeat(64) },
  ])
    assert.throws(() => message({ ...f, ...changes }));
});
test("JSON y XML malformados, UTF-8 y límite por bytes", async () => {
  const app = createOracle();
  const post = (body: BodyInit, type = "application/json") =>
    app.request("/v1/attest", {
      method: "POST",
      headers: { "Content-Type": type },
      body,
    });
  assert.equal((await post(new Uint8Array([255]))).status, 400);
  assert.equal((await post("[".repeat(50000))).status, 400);
  assert.equal((await post("é".repeat(1000001))).status, 413);
  assert.equal((await post("<bad/>", "application/xml")).status, 400);
  const raw = JSON.stringify(session());
  assert.equal(
    (await post(raw.replace('"bpm":80', '"bpm":81,"b\\u0070m":80'))).status,
    400,
  );
  assert.equal((await post(raw.padEnd(2000000))).status, 200);
});
test("TCX rechaza bloques de pulso duplicados y varias actividades", () => {
  for (const invalid of [
    xml().replace("<HeartRateBpm>", "<HeartRateBpm/><HeartRateBpm>"),
    xml().replace("<Activity>", "<Activity/><Activity>"),
  ])
    assert.throws(() => parseTcx(invalid, user, "demo"), /invalid_tcx/);
});
