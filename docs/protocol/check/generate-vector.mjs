// Generates ../attestation-v1.vector.json.
//
// PRIVACY/SECURITY: the Ed25519 key pair is random and lives only in memory
// for the duration of this script. The private key is never exported, printed
// or written anywhere, so no signing key for this vector exists afterwards.
// Anyone can verify the vector; nobody can produce new signatures for it.
//
// Re-running creates a DIFFERENT vector (new random key). That is why it
// refuses to overwrite the committed file unless --force is given: Gno tests
// and oracle tests copy these values and must be updated together.
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildMessage, bech32Encode, parseStrictUtc, FIELD_PATTERNS, invalidFields } from './lib.mjs';

const OUT = fileURLToPath(new URL('../attestation-v1.vector.json', import.meta.url));
if (existsSync(OUT) && !process.argv.includes('--force')) {
  console.error('Refusing to overwrite ' + OUT + ' (use --force and update every consumer).');
  process.exit(1);
}

const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
const rawPublic = (k) => k.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const { publicKey: otherPublicKey } = generateKeyPairSync('ed25519'); // only for the "wrong key" case
const oraclePublicKeyHex = rawPublic(publicKey);

// Synthetic, clearly fake inputs. sessionHash is OPAQUE here: it is not
// derived by any protocol formula (that decision is pending approval).
const user = bech32Encode('g', createHash('sha256').update('latido-test-vector-user').digest().subarray(0, 20));
const otherUser = bech32Encode('g', createHash('sha256').update('latido-test-vector-other-user').digest().subarray(0, 20));
const base = {
  chainId: 'onyx-1',
  realmPath: 'gno.land/r/example/latido',
  challengeId: 'cardio-30',
  user,
  sessionHash: sha256hex('latido-test-vector-session-1'),
  score: 85,
  expires: parseStrictUtc('2026-12-13T09:00:00Z'),
};

const signMsg = (m) => sign(null, Buffer.from(m, 'utf8'), privateKey).toString('hex');
const positive = [
  { name: 'typical', fields: base },
  { name: 'min_score_70', fields: { ...base, score: 70, challengeId: 'zone2-45', sessionHash: sha256hex('latido-test-vector-session-2') } },
  { name: 'max_score_100_long_path', fields: { ...base, score: 100, realmPath: 'gno.land/r/some-long.namespace/latido', chainId: 'gnoland-1', sessionHash: sha256hex('latido-test-vector-session-3') } },
].map(({ name, fields }) => {
  const message = buildMessage(fields);
  if (invalidFields(fields).length) throw new Error('invalid fields in ' + name);
  return { name, fields, message, messageHex: Buffer.from(message, 'utf8').toString('hex'), signatureHex: signMsg(message) };
});

// --- message mutations: signed with positive[0].signatureHex, must NOT verify
const M = positive[0].message;
const parts = M.split('|');
const swap = (i, j) => { const p = [...parts]; [p[i], p[j]] = [p[j], p[i]]; return p.join('|'); };
const messageMutations = [
  ['swap_challenge_and_user', swap(3, 4)],
  ['swap_score_and_expires', swap(6, 7)],
  ['swap_chain_and_realm', swap(1, 2)],
  ['space_after_separator', M.replace('|', '| ')],
  ['trailing_space', M + ' '],
  ['trailing_newline', M + '\n'],
  ['trailing_crlf', M + '\r\n'],
  ['leading_bom', '\uFEFF' + M],
  ['uppercase_session_hash', M.replace(base.sessionHash, base.sessionHash.toUpperCase())],
  ['score_decimal', M.replace('|85|', '|85.0|')],
  ['score_leading_zero', M.replace('|85|', '|085|')],
  ['score_plus_sign', M.replace('|85|', '|+85|')],
  ['fullwidth_separator', M.replace('|', '\uFF5C')],
  ['cyrillic_o_in_challenge', M.replace('cardio', 'cardi\u043E')],
  ['percent_encoded_separators', M.replaceAll('|', '%7C')],
  ['tag_uppercase', M.replace('latido:v1', 'LATIDO:v1')],
  ['tag_version_2', M.replace('latido:v1', 'latido:v2')],
  ['missing_last_field', parts.slice(0, -1).join('|')],
  ['extra_field', M + '|x'],
  ['empty', ''],
].map(([name, message]) => {
  if (message === M) throw new Error('mutation is a no-op: ' + name);
  return { name, message };
});

// --- signature / key level cases: every one must NOT verify
const sig0 = positive[0].signatureHex;
const flip = (h) => (h[0] === '0' ? '1' : '0') + h.slice(1);
const shouldNotVerify = [
  ['empty_signature', oraclePublicKeyHex, M, ''],
  ['signature_127_hex_chars', oraclePublicKeyHex, M, sig0.slice(0, -1)],
  ['signature_129_hex_chars', oraclePublicKeyHex, M, sig0 + '0'],
  ['signature_non_hex_char', oraclePublicKeyHex, M, sig0.slice(0, -1) + 'g'],
  ['signature_first_nibble_flipped', oraclePublicKeyHex, M, flip(sig0)],
  ['signature_of_another_message', oraclePublicKeyHex, M, positive[1].signatureHex],
  ['wrong_public_key', rawPublic(otherPublicKey), M, sig0],
  ['public_key_31_bytes', oraclePublicKeyHex.slice(0, 62), M, sig0],
  ['public_key_33_bytes', oraclePublicKeyHex + '00', M, sig0],
  ['public_key_all_zero', '00'.repeat(32), M, sig0],
  ['public_key_empty', '', M, sig0],
].map(([name, publicKeyHex, message, signatureHex]) => ({ name, publicKeyHex, message, signatureHex }));

// --- shared timestamp test data (Unix values computed by Node's Date)
const validTs = ['1970-01-01T00:00:00Z', '2026-12-13T07:02:10Z', '2028-02-29T23:59:59Z'];
const invalidTs = [
  '2026-12-13T07:02:10+00:00', '2026-12-13T07:02:10.000Z', '2026-12-13 07:02:10Z', '2026-12-13T07:02:10z',
  '2026-12-13T07:02:10', '2026-02-30T00:00:00Z', '2027-02-29T00:00:00Z', '2026-13-01T00:00:00Z',
  '2026-12-13T24:00:00Z', '2026-12-13T23:59:60Z', '2026-12-13T7:02:10Z', '', '2026-12-13',
];

const vector = {
  vectorVersion: 1,
  protocol: 'latido:v1',
  warning: 'Synthetic test data. The key pair was random and its private key was discarded when this file was generated: no signing key for this vector exists. Do not use any value here outside tests.',
  messageLayout: 'latido:v1|<chainId>|<realmPath>|<challengeId>|<user>|<sessionHash>|<score>|<expires>',
  oraclePublicKeyHex,
  fieldPatterns: FIELD_PATTERNS,
  shouldVerify: positive,
  messageMutationsShouldNotVerify: { signatureHex: sig0, publicKeyHex: oraclePublicKeyHex, cases: messageMutations },
  shouldNotVerify,
  otherValidUser: otherUser,
  timestamps: {
    valid: validTs.map((s) => ({ value: s, unix: parseStrictUtc(s) })),
    invalid: invalidTs,
  },
};

// Pure-ASCII output: invisible/confusable characters appear as \uXXXX escapes.
const json = JSON.stringify(vector, null, 2).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
writeFileSync(OUT, json + '\n');
console.log('wrote', OUT, '- positives:', positive.length, 'mutations:', messageMutations.length, 'sig cases:', shouldNotVerify.length);
