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

// --- sessionHash, option C1 (approved) --------------------------------------
// Digest of the session DATA only: start, end and every (t, bpm).
// Deliberately excludes user, challengeId and source.* (declared metadata).
import { createHash } from 'node:crypto';

export const SESSION_HASH_DOMAIN = 'latido:session:v1\n';

export function sessionHashPreimage(session) {
  const unix = (s) => {
    const u = parseStrictUtc(s);
    if (u === null) throw new Error('invalid timestamp: ' + JSON.stringify(s));
    return u;
  };
  let out = SESSION_HASH_DOMAIN + unix(session.start) + '\n' + unix(session.end) + '\n';
  for (const s of session.samples) out += unix(s.t) + ',' + s.bpm + '\n';
  return out;
}

export const computeSessionHash = (session) =>
  createHash('sha256').update(sessionHashPreimage(session), 'utf8').digest('hex');

// --- timestamp normalization (web, block 5B) ---------------------------------
// Fractions are TRUNCATED (floor), never rounded. If two raw samples collapse
// onto the same second the whole session is REJECTED: samples are never merged
// or dropped silently, because that would change the data the oracle scores.
export function truncateToSecond(raw) {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{1,9})?Z$/.exec(raw);
  if (!m) return null;
  const whole = m[1] + 'Z';
  return parseStrictUtc(whole) === null ? null : whole;
}

// Returns { ok: true, times } or { ok: false, reason, index }.
export function normalizeTimes(rawTimes) {
  const times = [];
  let prev = null;
  for (let i = 0; i < rawTimes.length; i++) {
    const t = truncateToSecond(rawTimes[i]);
    if (t === null) return { ok: false, reason: 'unparseable_timestamp', index: i };
    const u = parseStrictUtc(t);
    if (prev !== null && u === prev) return { ok: false, reason: 'duplicate_after_truncation', index: i };
    if (prev !== null && u < prev) return { ok: false, reason: 'not_increasing', index: i };
    times.push(t);
    prev = u;
  }
  return { ok: true, times };
}

// --- D4 coherence (oracle, reported with the existing code `bad_timestamps`) --
export function timestampProblems(session) {
  const us = session.samples.map((s) => parseStrictUtc(s.t));
  if (us.includes(null) || parseStrictUtc(session.start) === null || parseStrictUtc(session.end) === null) return ['bad_timestamps'];
  for (let i = 1; i < us.length; i++) if (us[i] <= us[i - 1]) return ['bad_timestamps'];
  if (session.start !== session.samples[0].t) return ['bad_timestamps'];
  if (session.end !== session.samples[session.samples.length - 1].t) return ['bad_timestamps'];
  return [];
}
