import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createOracle, parseJson } from "../src/service.ts";
import {
  evaluate,
  unix,
  parseSession,
  computeSessionHash,
} from "../src/session.ts";
import { parseTcx } from "../src/tcx.ts";
import { session, xml, user, av, now, iso } from "./fixtures.ts";

function client(clock: () => number, capacity = 2) {
  const app = createOracle({ clock, capacity });
  return async (body: unknown, origin?: string) => {
    const res = await app.request("/v1/attest", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(origin === undefined ? {} : { Origin: origin }),
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    const raw = await res.text();
    const data = JSON.parse(raw);
    if (res.status !== 200) assert.deepEqual(Object.keys(data), ["error"]);
    return { status: res.status, raw, data };
  };
}
test("números exactos y origen vacío", async () => {
  const post = client(() => now);
  const raw = JSON.stringify(session());
  for (const token of [
    "80.000000000000001",
    "79.999999999999999",
    "1e-500",
    "8.01e1",
    "1e500",
    "80.01",
    "80.0001e0",
  ]) {
    const r = await post(raw.replace('"bpm":80', '"bpm":' + token));
    assert.equal(r.status, 400);
  }
  assert.equal(
    (await post(raw.replace('"version":1', '"version":1.00000000000000001')))
      .status,
    400,
  );
  assert.equal((await post(raw, "")).status, 403);
  for (const token of ["8e1", "80.0000", "8000e-2", "0.080e+3", "8.0E01"]) {
    assert.equal(
      (await post(raw.replace('"bpm":80', '"bpm":' + token))).status,
      200,
    );
  }
  assert.equal(parseJson("0e-99999999"), 0);
});
test("respuesta perdida, reintentos simultáneos, identidad, expiración exacta y reinicio", async () => {
  let t = now;
  const post = client(() => t);
  const s = session();
  const first = await post(s);
  assert.equal(first.status, 200);
  t += 899;
  const retries = await Promise.all(Array.from({ length: 8 }, () => post(s)));
  for (const retry of retries) assert.deepEqual(retry, first);
  for (const changed of [{ user: av.otherValidUser }, { challengeId: "other" }])
    assert.equal((await post({ ...s, ...changed })).status, 409);
  const restarted = await client(() => t)(s);
  assert.notEqual(restarted.data.signature, first.data.signature);
  t++;
  const second = await post(s);
  assert.equal(second.status, 200);
  assert.equal(second.data.expires, t + 900);
  assert.notEqual(second.data.signature, first.data.signature);
  assert.equal((await post(s)).raw, second.raw);
  t += 900;
  assert.equal((await post({ ...s, user: av.otherValidUser })).status, 200);
});
test("recuperación vigente al cruzar 72 h, reevaluación al expirar", async () => {
  let t = now;
  const post = client(() => t);
  const s = session(600, 10, now - 259200 + 600);
  const first = await post(s);
  assert.equal(first.status, 200);
  t += 1;
  assert.deepEqual(await post(s), first);
  t += 899;
  assert.equal((await post(s)).data.error, "stale");
});
test("capacidad y purga independiente del orden de inserción tras retroceso", async () => {
  let t = now;
  const post = client(() => t);
  const a = session(600, 10, now - 100),
    b = session(600, 10, now - 101),
    c = session(600, 10, now - 102);
  const first = await post(a);
  t -= 100;
  const second = await post(b);
  assert.equal(second.status, 200);
  assert.equal((await post(c)).status, 503);
  assert.deepEqual(await post(a), first);
  t += 900;
  assert.equal((await post(c)).status, 200);
  assert.deepEqual(await post(a), first);
  assert.equal((await post(b)).status, 503);
  t += 100;
  assert.equal((await post(b)).status, 200);
});
test("TCX, namespaces, entidades, atributos y etiquetas Unicode", () => {
  const read = (s: string) => parseTcx(s, user, "demo");
  const base = xml();
  const attrs = (n: number) =>
    Array.from({ length: n }, (_, i) => " a" + i + '="v"').join("");
  read(base.replace("<Lap>", "<Lap" + attrs(32) + ">"));
  const ns = "http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2";
  read(
    base
      .replace("<Creator ", '<Creator xmlns:d="' + ns + '" ')
      .replace("Device_t", "d:Device_t"),
  );
  assert.equal(
    read(base.replace("synthetic", "A&amp;B&#x21;")).source.device,
    "A&B!",
  );
  for (const bad of [
    base.replace("<Lap>", "<Lap" + attrs(33) + ">"),
    base.replace(ns, "urn:other"),
    base.replace("Device_t", "z:Device_t"),
    base.replace("synthetic", "&missing;"),
    base.replace("synthetic", "<![CDATA[watch]]>"),
    base.replace("<Time>", "<Time/><Time>"),
    base.replace("<Lap>", "<?x y?><Lap>"),
    base.replace("<Name>", "<Name>A</Name><Name>"),
  ])
    assert.throws(() => read(bad));
  const s = session();
  for (const device of ["😀".repeat(200), "\u200b", "a\u0000b"])
    assert.equal(
      evaluate(parseSession({ ...s, source: { ...s.source, device } }), now),
      81,
    );
  for (const device of ["😀".repeat(201), "\ud800", "\u3000"])
    assert.throws(() =>
      evaluate(parseSession({ ...s, source: { ...s.source, device } }), now),
    );
});
test("semilla 4, equivalencia diferencial UTC/TCX/JSON/C1 y score con BigInt", async () => {
  let state = 4;
  const rand = (limit: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % limit;
  };
  const end = Date.UTC(2024, 2, 1, 0, 3) / 1000;
  const post = client(() => end, 100);
  for (let i = 0; i < 64; i++) {
    const step = 1 + rand(10),
      n = Math.ceil(600 / step) + rand(60),
      d = n * step;
    const s = session(d, step, end - rand(3600));
    const start = Date.parse(s.start) / 1000;
    const times = s.samples.map((_, j) =>
      iso(start + j * step).replace("Z", "." + rand(1000) + "Z"),
    );
    const a = parseSession(parseJson(JSON.stringify(s))),
      b = parseTcx(xml(times), user, "demo");
    assert.deepEqual(a.samples, b.samples);
    const lines = ["latido:session:v1", start, start + d];
    for (let j = 0; j <= n; j++) {
      assert.equal(unix(a.samples[j].t), start + j * step);
      lines.push([start + j * step, 80 + (j % 2)].join(","));
    }
    const expected = createHash("sha256")
      .update(lines.join("\n") + "\n")
      .digest("hex");
    const score =
      70 +
      Math.min(20, Number(BigInt(d) / 90n)) +
      Math.min(10, Number((60n * BigInt(n)) / BigInt(d))) -
      Number(BigInt(step) / 6n);
    for (const record of [a, b]) {
      assert.equal(computeSessionHash(record), expected);
      assert.equal(evaluate(record, end), score);
    }
    const bad = structuredClone(s);
    bad.samples[rand(n)].bpm = 221;
    assert.equal((await post(bad)).status, 422);
    const invalid = [...times];
    invalid[1] = times[0];
    assert.throws(() => parseTcx(xml(invalid), user, "demo"));
    assert.throws(() => unix("2023-02-29T00:00:00Z"));
    const zeros = 1 + rand(30);
    assert.equal(parseJson("80" + "0".repeat(zeros) + "e-" + zeros), 80);
    assert.throws(() => parseJson("80." + "0".repeat(zeros) + "1"));
  }
});
test("contar llamadas reales a Ed25519 durante rechazos, reintentos y renovación", async (t) => {
  const spy = t.mock.method(crypto, "sign");
  syncBuiltinESMExports();
  try {
    let time = now;
    const post = client(() => time, 1);
    const s = session();
    assert.equal(
      (await post({ ...s, source: { ...s.source, manualEntry: true } })).status,
      422,
    );
    assert.equal((await post('{"version":1.2}')).status, 400);
    assert.equal(spy.mock.callCount(), 0);
    const replies = await Promise.all(Array.from({ length: 6 }, () => post(s)));
    assert.ok(
      replies.every((r) => r.status === 200 && r.raw === replies[0].raw),
    );
    assert.equal(spy.mock.callCount(), 1);
    assert.equal((await post({ ...s, challengeId: "otro" })).status, 409);
    assert.equal((await post(session(600, 10, now - 1))).status, 503);
    assert.equal(spy.mock.callCount(), 1);
    time += 900;
    assert.equal((await post(s)).status, 200);
    assert.equal(spy.mock.callCount(), 2);
  } finally {
    spy.mock.resetCalls();
    spy.mock.restore();
    syncBuiltinESMExports();
  }
});
test("mutaciones reproducibles de JSON, calendario y TCX frente a referencias independientes", async () => {
  const post = client(() => now);
  const s = session();
  for (let i = 0; i < 32; i++) {
    const suffix = String.fromCodePoint(0x1f600 + i);
    const variant = { ...s, source: { ...s.source, device: '"\\' + suffix } };
    const raw = JSON.stringify(variant);
    assert.deepEqual(parseJson(raw), variant);
    const dup = raw.replace('"bpm":80', '"bpm":80,"\\u0062pm":' + i);
    assert.equal((await post(dup)).status, 400);
    const day = String(i + 1).padStart(2, "0");
    const t = "2024-02-" + day + "T00:00:00Z";
    if (i < 29) assert.equal(unix(t), Date.UTC(2024, 1, i + 1) / 1000);
    else assert.throws(() => unix(t));
    const times = s.samples.map((p) => p.t);
    times[i] = times[i].replace("Z", "+00:00");
    assert.throws(() => parseTcx(xml(times), user, "demo"));
  }
});
