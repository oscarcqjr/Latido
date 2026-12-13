// Run: npm test   (from docs/protocol/check)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import {
  buildMessage, invalidFields, verifySignature, parseStrictUtc,
  bech32Verify, FIELD_PATTERNS, PROTOCOL_TAG,
} from './lib.mjs';

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const vector = load('../attestation-v1.vector.json');
const schema = load('../normalized-session.v1.schema.json');
const FIELD_ORDER = ['chainId', 'realmPath', 'challengeId', 'user', 'sessionHash', 'score', 'expires'];

describe('vector file hygiene', () => {
  test('contains no key material', () => {
    const forbidden = /seed|secret|private|mnemonic/i;
    const walk = (o) => Object.entries(o).forEach(([k, v]) => {
      assert.doesNotMatch(k, forbidden, `suspicious key name: ${k}`);
      if (v && typeof v === 'object') walk(v);
    });
    walk(vector);
  });
  test('is pure ASCII (confusable characters are visible as \\u escapes)', () => {
    assert.match(readFileSync(new URL('../attestation-v1.vector.json', import.meta.url), 'utf8'), /^[\x00-\x7f]*$/);
  });
  test('field patterns in the vector equal the ones in lib.mjs and in the schema', () => {
    assert.deepEqual(vector.fieldPatterns, FIELD_PATTERNS);
    assert.equal(schema.$defs.user.pattern, FIELD_PATTERNS.user);
    assert.equal(schema.$defs.challengeId.pattern, FIELD_PATTERNS.challengeId);
  });
});

describe('signed message: positive vectors', () => {
  for (const v of vector.shouldVerify) {
    test(`${v.name}: rebuilt message is byte-identical to the frozen one`, () => {
      assert.equal(buildMessage(v.fields), v.message);
      assert.equal(Buffer.from(v.message, 'utf8').toString('hex'), v.messageHex);
    });
    test(`${v.name}: layout is exactly 8 pipe-separated fields in the agreed order`, () => {
      const parts = v.message.split('|');
      assert.equal(parts.length, 8);
      assert.equal(parts[0], PROTOCOL_TAG);
      FIELD_ORDER.forEach((name, i) => assert.equal(parts[i + 1], String(v.fields[name]), `field ${name}`));
      assert.doesNotMatch(v.message, /\s/, 'no whitespace anywhere');
    });
    test(`${v.name}: all fields satisfy their syntax and the user address has a valid bech32 checksum`, () => {
      assert.deepEqual(invalidFields(v.fields), []);
      assert.ok(bech32Verify(v.fields.user));
    });
    test(`${v.name}: signature verifies against the oracle public key`, () => {
      assert.ok(verifySignature(vector.oraclePublicKeyHex, v.message, v.signatureHex));
    });
  }
});

describe('signed message: any change must break verification', () => {
  const [typical] = vector.shouldVerify;
  const { publicKeyHex, signatureHex, cases } = vector.messageMutationsShouldNotVerify;

  for (const c of cases) {
    test(`format/encoding mutation: ${c.name}`, () => {
      assert.notEqual(c.message, typical.message, 'mutation must differ from the original');
      assert.equal(verifySignature(publicKeyHex, c.message, signatureHex), false);
    });
  }

  test('changing the VALUE of any single field breaks verification', () => {
    const replacements = {
      chainId: 'gnoland-1',
      realmPath: 'gno.land/r/other/latido',
      challengeId: 'cardio-31',
      user: vector.otherValidUser,
      sessionHash: '0'.repeat(64),
      score: 86,
      expires: typical.fields.expires + 1,
    };
    for (const name of FIELD_ORDER) {
      const msg = buildMessage({ ...typical.fields, [name]: replacements[name] });
      assert.notEqual(msg, typical.message, name);
      assert.equal(verifySignature(vector.oraclePublicKeyHex, msg, typical.signatureHex), false, `field ${name}`);
    }
  });

  test('swapping ANY two fields breaks verification (all 21 pairs)', () => {
    const values = FIELD_ORDER.map((n) => String(typical.fields[n]));
    assert.equal(new Set(values).size, 7, 'test needs 7 distinct values to be meaningful');
    let pairs = 0;
    for (let i = 0; i < 7; i++) for (let j = i + 1; j < 7; j++) {
      const v = [...values];
      [v[i], v[j]] = [v[j], v[i]];
      const msg = [PROTOCOL_TAG, ...v].join('|');
      assert.equal(verifySignature(vector.oraclePublicKeyHex, msg, typical.signatureHex), false, `swap ${FIELD_ORDER[i]}<->${FIELD_ORDER[j]}`);
      pairs++;
    }
    assert.equal(pairs, 21);
  });
});

describe('signature and public key handling', () => {
  for (const c of vector.shouldNotVerify) {
    test(`must not verify (and must not throw): ${c.name}`, () => {
      assert.equal(verifySignature(c.publicKeyHex, c.message, c.signatureHex), false);
    });
  }
});

describe('field syntax guards against separator injection', () => {
  const ok = vector.shouldVerify[0].fields;
  const bad = {
    challengeId: ['a|b', 'Cardio-30', 'cardio 30', '', '-cardio', 'x'.repeat(33)],
    chainId: ['onyx|1', 'onyx 1', '', '-onyx'],
    realmPath: ['gno.land/r/a|b/latido', 'gno.land', '/r/x/latido', 'gno.land/r/x/latido/', 'gno.land/r/x y/latido'],
    user: ['g1abc', ok.user.toUpperCase(), ok.user + 'q', 'x' + ok.user.slice(1), ok.user.replace(/.$/, '1'), ok.user.replace(/.$/, 'b')],
    sessionHash: ['A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), ''],
    score: ['85.0', '085', '+85', '-5', '', ' 85', '85|'],
    expires: ['0', '01', '-1', '1.5', '', '9'.repeat(20)],
  };
  for (const [field, values] of Object.entries(bad)) {
    test(`rejects malformed ${field}`, () => {
      for (const v of values) assert.ok(invalidFields({ ...ok, [field]: v }).includes(field), `${field}=${JSON.stringify(v)}`);
    });
  }
  test('bech32 checksum detects a single-character change', () => {
    assert.ok(bech32Verify(ok.user));
    const flipped = ok.user.slice(0, -1) + (ok.user.endsWith('q') ? 'p' : 'q');
    assert.equal(bech32Verify(flipped), false);
  });
});

describe('timestamps (shared data for oracle and web)', () => {
  for (const t of vector.timestamps.valid) {
    test(`valid ${t.value} -> ${t.unix}`, () => assert.equal(parseStrictUtc(t.value), t.unix));
  }
  for (const s of vector.timestamps.invalid) {
    test(`invalid ${JSON.stringify(s)}`, () => assert.equal(parseStrictUtc(s), null));
  }
});

describe('normalized session JSON schema', () => {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validate = ajv.compile(schema);
  const user = vector.shouldVerify[0].fields.user;
  const good = () => ({
    version: 1, user, challengeId: 'cardio-30',
    source: { device: 'Device name', app: 'source-app', manualEntry: false },
    start: '2026-12-13T07:02:10Z', end: '2026-12-13T07:02:15Z',
    samples: [{ t: '2026-12-13T07:02:10Z', bpm: 82 }, { t: '2026-12-13T07:02:15Z', bpm: 84 }],
  });
  const mutate = (fn) => { const d = good(); fn(d); return d; };

  test('accepts the documented example shape', () => assert.ok(validate(good()), JSON.stringify(validate.errors)));
  test('accepts empty device/app strings (the oracle reports unknown_source, the schema does not)', () => {
    assert.ok(validate(mutate((d) => { d.source.device = ''; d.source.app = ''; })));
  });
  test('accepts bpm at the schema limits 0 and 300 (physiological limits are an oracle filter)', () => {
    assert.ok(validate(mutate((d) => { d.samples[0].bpm = 0; d.samples[1].bpm = 300; })));
  });
  test('accepts exactly 20000 samples and rejects 20001', () => {
    const many = (n) => Array.from({ length: n }, (_, i) => ({ t: '2026-12-13T07:02:10Z', bpm: 80 + (i % 5) }));
    assert.ok(validate(mutate((d) => { d.samples = many(20000); })));
    assert.equal(validate(mutate((d) => { d.samples = many(20001); })), false);
  });

  const rejects = {
    'version 2': (d) => { d.version = 2; },
    'version as string': (d) => { d.version = '1'; },
    'missing user': (d) => { delete d.user; },
    'user without g1 prefix': (d) => { d.user = 'x' + d.user.slice(1); },
    'user too short': (d) => { d.user = d.user.slice(0, -1); },
    'user uppercase': (d) => { d.user = d.user.toUpperCase(); },
    'challengeId with pipe': (d) => { d.challengeId = 'a|b'; },
    'challengeId uppercase': (d) => { d.challengeId = 'Cardio-30'; },
    'missing source': (d) => { delete d.source; },
    'manualEntry as string': (d) => { d.source.manualEntry = 'false'; },
    'extra top-level field': (d) => { d.extra = 1; },
    'extra source field': (d) => { d.source.model = 'x'; },
    'extra sample field': (d) => { d.samples[0].hr = 1; },
    'start with offset': (d) => { d.start = '2026-12-13T07:02:10+00:00'; },
    'start with fraction': (d) => { d.start = '2026-12-13T07:02:10.000Z'; },
    'sample t without Z': (d) => { d.samples[0].t = '2026-12-13T07:02:10'; },
    'bpm 301': (d) => { d.samples[0].bpm = 301; },
    'bpm -1': (d) => { d.samples[0].bpm = -1; },
    'bpm fractional': (d) => { d.samples[0].bpm = 80.5; },
    'bpm as string': (d) => { d.samples[0].bpm = '80'; },
    'only one sample': (d) => { d.samples = d.samples.slice(0, 1); },
    'no samples': (d) => { d.samples = []; },
    'samples not an array': (d) => { d.samples = {}; },
  };
  for (const [name, fn] of Object.entries(rejects)) {
    test(`rejects: ${name}`, () => assert.equal(validate(mutate(fn)), false));
  }
});
