// Reference helpers for the LATIDO v1 protocol checks.
// Zero dependencies: only Node built-ins. These are NOT the production
// implementations (those live in oracle/, web/ and the Gno packages); they
// exist so the frozen test vector can be verified independently of them.
import { createPublicKey, verify as edVerify } from 'node:crypto';

export const PROTOCOL_TAG = 'latido:v1';
export const SEPARATOR = '|';

// Syntax of every field that goes into the signed message. None of these
// character classes contains '|', so the message can never be ambiguous.
export const FIELD_PATTERNS = {
  chainId: '^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$',
  realmPath: '^[a-z0-9][a-z0-9._-]{0,63}(/[a-z0-9][a-z0-9._-]{0,63})+$',
  challengeId: '^[a-z0-9][a-z0-9-]{0,31}$',
  user: '^g1[02-9ac-hj-np-z]{38}$', // bech32 charset: no '1', 'b', 'i', 'o'
  sessionHash: '^[0-9a-f]{64}$',
  score: '^(0|[1-9][0-9]*)$',
  expires: '^[1-9][0-9]{0,18}$',
};

// Exact byte layout (PA-01). The result is later encoded as UTF-8.
export function buildMessage({ chainId, realmPath, challengeId, user, sessionHash, score, expires }) {
  return [PROTOCOL_TAG, chainId, realmPath, challengeId, user, sessionHash, String(score), String(expires)].join(SEPARATOR);
}

// Returns a list of field names that violate FIELD_PATTERNS (empty = valid).
export function invalidFields(fields) {
  return Object.entries(FIELD_PATTERNS)
    .filter(([name, p]) => !new RegExp(p).test(String(fields[name])))
    .map(([name]) => name);
}

// Ed25519 (RFC 8032, "pure" mode) over the raw UTF-8 bytes of the message.
// Mirrors the contract of pulseattest.Verify (PA-02): malformed input
// returns false, it never throws.
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
export function verifySignature(publicKeyHex, message, signatureHex) {
  if (!/^[0-9a-fA-F]{64}$/.test(publicKeyHex) || !/^[0-9a-fA-F]{128}$/.test(signatureHex)) return false;
  try {
    const key = createPublicKey({
      key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(publicKeyHex, 'hex')]),
      format: 'der',
      type: 'spki',
    });
    return edVerify(null, Buffer.from(message, 'utf8'), key, Buffer.from(signatureHex, 'hex'));
  } catch {
    return false;
  }
}

// Strict UTC timestamp: YYYY-MM-DDTHH:MM:SSZ, real calendar date, whole
// seconds. Returns Unix seconds or null. The round-trip through Date rejects
// impossible dates (Feb 30, hour 24, second 60) that a regex alone accepts.
export function parseStrictUtc(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi, se);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + 'Z' !== s) return null;
  return ms / 1000;
}

// --- bech32 (BIP-173), used by Gno for "g1..." addresses -------------------
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk >>> 0;
}
const hrpExpand = (hrp) => [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
function to5bit(bytes) {
  let acc = 0, bits = 0;
  const out = [];
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { bits -= 5; out.push((acc >> bits) & 31); }
  }
  if (bits > 0) out.push((acc << (5 - bits)) & 31);
  return out;
}
export function bech32Encode(hrp, bytes) {
  const data = to5bit(bytes);
  const mod = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  return hrp + '1' + [...data, ...checksum].map((d) => CHARSET[d]).join('');
}
export function bech32Verify(addr, hrp = 'g') {
  const pos = addr.lastIndexOf('1');
  if (pos < 1 || addr.slice(0, pos) !== hrp) return false;
  const data = [...addr.slice(pos + 1)].map((c) => CHARSET.indexOf(c));
  return data.length >= 6 && !data.includes(-1) && polymod([...hrpExpand(hrp), ...data]) === 1;
}
