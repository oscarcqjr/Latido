import { createHash } from "node:crypto";
import { domainFor } from "../oracle/src/domain.ts";
import { bech32Verify } from "../docs/protocol/check/lib.mjs";

export const network = domainFor(
  "mainnet",
  "g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4",
);
export const validAddress = (a) =>
  typeof a === "string" && /^g1[a-z0-9]{38}$/.test(a) && bech32Verify(a);
export const validHash = (h) =>
  typeof h === "string" && /^[a-f0-9]{64}$/.test(h);
export const validId = (id) =>
  typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,31}$/.test(id);
function check(value) {
  if (!value) throw Error("rpc");
}
async function rpc(path) {
  const res = await fetch("https://rpc.gno.land/" + path, {
    redirect: "error",
    signal: AbortSignal.timeout(6500),
  });
  check(res.ok);
  const data = await res.json();
  check(data.result);
  return data.result;
}
async function query(path, data) {
  const raw = await rpc(
    "abci_query?path=%22vm/" +
      path +
      "%22&data=0x" +
      Buffer.from(data).toString("hex"),
  );
  const base = raw.response.ResponseBase;
  check(!base.Error && base.Data);
  return JSON.parse(Buffer.from(base.Data, "base64").toString());
}
async function read(expr) {
  return (await query("qeval_json", network.realmPath + "." + expr)).results;
}
async function one(expr) {
  const result = await read(expr);
  check(result.length === 1);
  return result[0];
}
function scalar(field, type) {
  check(
    field.T["@type"] === "/gno.PrimitiveType" && field.T.value === String(type),
  );
  if (type === 16) return field.V?.value ?? "";
  const n = field.N
    ? Number(Buffer.from(field.N, "base64").readBigInt64LE())
    : 0;
  check(Number.isSafeInteger(n) && n >= 0);
  if (type === 4) {
    check(n <= 1);
    return !!n;
  }
  return n;
}
async function record(row, kind) {
  check(row.T.ID === network.realmPath + "." + kind);
  const value = row.V.ObjectID
    ? (await query("qobject_json", row.V.ObjectID)).value
    : row.V;
  const types =
    kind === "Proof" ? [32, 16, 16, 16, 32, 1024] : [16, 16, 4, 1024, 1024];
  check(value.Fields.length === types.length);
  const fields = value.Fields.map((f, i) => scalar(f, types[i]));
  if (kind === "Proof") {
    const [number, user, challengeId, sessionHash, score, day] = fields;
    check(validHash(sessionHash) && validId(challengeId));
    return { number, user, challengeId, sessionHash, score, day };
  }
  const [id, name, active, expires] = fields;
  check(validId(id));
  return { id, name: name.slice(0, 160), active, expires };
}
async function page(expr, kind) {
  const { V } = await one(expr);
  const length = Number(V.Length);
  check(Number.isInteger(length) && length >= 0 && length <= 50);
  if (!length) return [];
  const list = V.Base.List;
  check(list.length === length);
  return Promise.all(list.map((row) => record(row, kind)));
}
export async function chainTime() {
  const info = await rpc("status");
  check(
    info.node_info.network === network.chainId && !info.sync_info.catching_up,
  );
  const seconds = Math.floor(
    Date.parse(info.sync_info.latest_block_time) / 1000,
  );
  check(Math.abs(Date.now() / 1000 - seconds) < 120);
  return seconds;
}
export async function oracleKey() {
  const { V } = await one("oracleKey");
  check(V.Length === "32" && V.Base.ObjectID);
  const { value } = await query("qobject_json", V.Base.ObjectID);
  check(
    value.ObjectInfo.Hash === V.Base.Hash &&
      value.ObjectInfo.ID === V.Base.ObjectID,
  );
  const start = Number(V.Offset);
  const hex = Buffer.from(value.Data, "base64")
    .subarray(start, start + 32)
    .toString("hex");
  check(validHash(hex));
  return hex;
}
export async function challenges() {
  const [time, rows] = await Promise.all([
    chainTime(),
    page("Challenges(0,50)", "Challenge"),
  ]);
  return rows.filter((c) => c.active && c.expires > time);
}
export async function profile(user, offset = 0) {
  check(
    validAddress(user) &&
      Number.isSafeInteger(offset) &&
      offset >= 0 &&
      offset <= 2147483647,
  );
  const q = (fn) => one(fn + '("' + user + '")');
  const [points, streak, count, history] = await Promise.all([
    q("PointsOf"),
    q("StreakOf"),
    q("ProofCountOf"),
    page('HistoryOf("' + user + '",' + offset + ",50)", "Proof"),
  ]);
  check(history.every((p) => p.user === user));
  return {
    points: scalar(points, 1024),
    streak: scalar(streak, 32),
    count: scalar(count, 32),
    history,
  };
}
export async function eligibility(
  { user, challengeId, sessionHash },
  publicKey,
) {
  check(validAddress(user) && validId(challengeId) && validHash(sessionHash));
  const [time, key, challenge, proof, last] = await Promise.all([
    chainTime(),
    oracleKey(),
    read('ChallengeByID("' + challengeId + '")'),
    read('ProofByHash("' + sessionHash + '")'),
    one('lastClaim["' + user + ":" + challengeId + '"]'),
  ]);
  if (key !== publicKey) return "key_mismatch";
  if (scalar(proof[1], 4)) return "duplicate";
  if (!scalar(challenge[1], 4)) return "inactive";
  const c = await record(challenge[0], "Challenge");
  if (!c.active || c.expires <= time || c.expires <= Date.now() / 1000)
    return "inactive";
  if (scalar(last, 1024) >= Math.floor(time / 86400)) return "daily";
  return null;
}
export async function receipt(
  txHash,
  { user, challengeId, sessionHash, score },
) {
  check(
    validHash(txHash) &&
      validAddress(user) &&
      validId(challengeId) &&
      validHash(sessionHash),
  );
  const tx = await rpc("tx?hash=0x" + txHash);
  check(
    createHash("sha256").update(Buffer.from(tx.tx, "base64")).digest("hex") ===
      txHash,
  );
  const base = tx.tx_result.ResponseBase;
  if (base.Error) return { state: "rejected" };
  const events = base.Events.filter(
    (e) => e.type === "ProofAccepted" && e.pkg_path === network.realmPath,
  );
  check(events.length === 1);
  const attrs = Object.fromEntries(
    events[0].attrs.map(({ key, value }) => [key, value]),
  );
  check(
    attrs.user === user &&
      attrs.challengeID === challengeId &&
      attrs.sessionHash === sessionHash &&
      attrs.score === String(score),
  );
  const [proof, found] = await read('ProofByHash("' + sessionHash + '")');
  check(scalar(found, 4));
  const p = await record(proof, "Proof");
  check(
    p.user === user &&
      p.sessionHash === sessionHash &&
      p.challengeId === challengeId &&
      p.score === score &&
      String(p.day) === attrs.day,
  );
  return { state: "accepted", height: tx.height };
}
