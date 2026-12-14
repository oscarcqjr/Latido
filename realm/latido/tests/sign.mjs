// Synthetic local attestations only. The private key never leaves this process.
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";

const cases = JSON.parse(readFileSync(0, "utf8"));
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const key = Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("hex");
const signatures = cases.map(fields => {
  const message = ["latido:v1", ...fields].join("|");
  return sign(null, Buffer.from(message, "utf8"), privateKey).toString("hex");
});
console.log(JSON.stringify({ key, signatures }));
