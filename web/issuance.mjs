import { createPublicKey, sign, verify } from "node:crypto";
import { message } from "../oracle/src/session.ts";
import { network } from "./rpc.mjs";
import { mainnetWrites } from "./release.js";
import { Failure } from "./processing.mjs";

export function issuer(privateKey, db, domain = network) {
  if (!mainnetWrites && domain.chainId !== "dev")
    throw new Failure("disabled", 503);
  if (privateKey.asymmetricKeyType !== "ed25519")
    throw Error("Ed25519 required");
  const key = createPublicKey(privateKey);
  const publicKey = Buffer.from(
    key.export({ format: "jwk" }).x,
    "base64url",
  ).toString("hex");
  db.exec(`PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS signed (hash TEXT PRIMARY KEY,expires INTEGER NOT NULL,response TEXT NOT NULL)`);
  const purge = db.prepare("DELETE FROM signed WHERE expires<=?");
  const find = db.prepare("SELECT response FROM signed WHERE hash=?");
  const insert = db.prepare("INSERT INTO signed VALUES(?,?,?)");
  const count = db.prepare("SELECT COUNT(*) AS n FROM signed");
  const now = () => Math.floor(Date.now() / 1000);
  const cleanup = () => purge.run(now());
  cleanup();
  // One service instance, synchronous transaction across lookup and signing.
  function issue({ sessionHash, user, challengeId, score, start }) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const time = now();
      purge.run(time);
      const row = find.get(sessionHash);
      let response;
      if (row) {
        response = JSON.parse(row.response);
        if (
          response.user !== user ||
          response.challengeId !== challengeId ||
          response.publicKey !== publicKey ||
          response.chainId !== domain.chainId ||
          response.realmPath !== domain.realmPath ||
          response.sessionHash !== sessionHash ||
          response.score !== score ||
          response.expires <= time
        )
          throw new Failure("duplicate", 409);
      } else {
        if (
          !Number.isSafeInteger(start) ||
          start < time - 72 * 3600 ||
          start > time
        )
          throw new Failure("stale", 422);
        if (count.get().n >= 10000) throw new Failure("busy", 503);
        const fields = {
          ...domain,
          sessionHash,
          user,
          challengeId,
          score,
          expires: time + 900,
        };
        const signature = sign(
          null,
          Buffer.from(message(fields)),
          privateKey,
        ).toString("hex");
        response = { ...fields, signature, publicKey };
        insert.run(sessionHash, fields.expires, JSON.stringify(response));
      }
      const { signature, publicKey: pk, ...fields } = response;
      if (
        !verify(
          null,
          Buffer.from(message(fields)),
          key,
          Buffer.from(signature, "hex"),
        )
      )
        throw Error("signature");
      db.exec("COMMIT");
      return response;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return { issue, publicKey, cleanup };
}
