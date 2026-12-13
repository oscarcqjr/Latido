// Tests for the approved sessionHash (C1), timestamp normalization and D4 coherence.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import {
  computeSessionHash, sessionHashPreimage, truncateToSecond, normalizeTimes, timestampProblems, parseStrictUtc,
} from './lib.mjs';

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const vec = load('../session-v1.vector.json');
const schema = load('../normalized-session.v1.schema.json');
const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema);
const clone = (o) => structuredClone(o);
const base = vec.sessionHash[1].session;
const baseHash = computeSessionHash(base);

describe('sessionHash C1: frozen vectors', () => {
  for (const c of vec.sessionHash) {
    test(`${c.name}: session is schema-valid and coherent`, () => {
      assert.ok(validate(c.session), JSON.stringify(validate.errors));
      assert.deepEqual(timestampProblems(c.session), []);
    });
    test(`${c.name}: preimage and hash match the frozen values`, () => {
      assert.equal(sessionHashPreimage(c.session), c.preimage);
      assert.equal(computeSessionHash(c.session), c.sessionHash);
      assert.match(c.sessionHash, /^[0-9a-f]{64}$/);
    });
  }
  test('preimage layout: domain line, start, end, then one "t,bpm" line per sample, each ending in \\n', () => {
    const lines = vec.sessionHash[0].preimage.split('\n');
    assert.equal(lines[0], 'latido:session:v1');
    assert.equal(lines.length, 1 + 2 + 2 + 1, 'domain + start + end + 2 samples + trailing empty after final \\n');
    assert.equal(lines.at(-1), '');
    assert.match(lines[3], /^\d+,\d+$/);
  });
});

describe('sessionHash C1: properties', () => {
  test('is IGNORED by user, challengeId and every source field (declared metadata)', () => {
    const m = clone(base);
    m.user = 'g1' + 'q'.repeat(38);
    m.challengeId = 'other-challenge';
    m.source = { device: 'Another Watch', app: 'x', manualEntry: true };
    assert.equal(computeSessionHash(m), baseHash);
  });
  test('changes when a single BPM changes', () => {
    const m = clone(base); m.samples[5].bpm += 1;
    assert.notEqual(computeSessionHash(m), baseHash);
  });
  test('changes when a single timestamp changes by one second', () => {
    const m = clone(base);
    m.samples[5].t = '2026-12-13T07:02:36Z'; // original is 07:02:35
    assert.notEqual(m.samples[5].t, base.samples[5].t);
    assert.notEqual(computeSessionHash(m), baseHash);
  });
  test('changes when start or end changes', () => {
    assert.notEqual(computeSessionHash({ ...base, start: '2026-12-13T07:02:09Z' }), baseHash);
    assert.notEqual(computeSessionHash({ ...base, end: '2026-12-13T07:03:10Z' }), baseHash);
  });
  test('changes when samples are reordered, removed or appended', () => {
    const swapped = clone(base); [swapped.samples[2], swapped.samples[3]] = [swapped.samples[3], swapped.samples[2]];
    const shorter = clone(base); shorter.samples.pop();
    const longer = clone(base); longer.samples.push({ t: '2026-12-13T07:03:10Z', bpm: 100 });
    for (const m of [swapped, shorter, longer]) assert.notEqual(computeSessionHash(m), baseHash);
  });
  test('refuses to hash an invalid timestamp instead of hashing garbage', () => {
    const m = clone(base); m.samples[0].t = '2026-02-30T07:02:10Z';
    assert.throws(() => computeSessionHash(m), /invalid timestamp/);
  });
  test('"t,bpm" boundaries are unambiguous', () => {
    // 1,23 followed by 2,4 versus 1,2 followed by 34,... must never alias.
    const a = sessionHashPreimage({ start: '1970-01-01T00:00:01Z', end: '1970-01-01T00:00:02Z', samples: [{ t: '1970-01-01T00:00:01Z', bpm: 23 }, { t: '1970-01-01T00:00:02Z', bpm: 4 }] });
    const b = sessionHashPreimage({ start: '1970-01-01T00:00:01Z', end: '1970-01-01T00:00:02Z', samples: [{ t: '1970-01-01T00:00:01Z', bpm: 2 }, { t: '1970-01-01T00:00:02Z', bpm: 34 }] });
    assert.notEqual(a, b);
  });
  test('a manipulated copy is simply a DIFFERENT session (documented limit of any hash)', () => {
    const shifted = clone(base);
    const shift = (s) => new Date(Date.parse(s) + 3600_000).toISOString().slice(0, 19) + 'Z';
    shifted.start = shift(shifted.start); shifted.end = shift(shifted.end);
    shifted.samples.forEach((s) => { s.t = shift(s.t); });
    assert.deepEqual(timestampProblems(shifted), [], 'the re-timed copy is perfectly coherent');
    assert.notEqual(computeSessionHash(shifted), baseHash, 'and it gets a new hash: hashing cannot detect it');
  });
});

describe('D4 coherence (reported as bad_timestamps)', () => {
  for (const c of vec.coherence.valid) test(`valid: ${c.name}`, () => assert.deepEqual(timestampProblems(c.session), []));
  for (const c of vec.coherence.invalid) {
    test(`invalid: ${c.name}`, () => assert.deepEqual(timestampProblems(c.session), c.expected));
  }
});

describe('TCX timestamp normalization (web, block 5B)', () => {
  for (const c of vec.normalization.truncate) {
    test(`truncate ${JSON.stringify(c.raw)} -> ${JSON.stringify(c.expected)}`, () => assert.equal(truncateToSecond(c.raw), c.expected));
  }
  for (const c of vec.normalization.sequences) {
    test(`sequence: ${c.name}`, () => assert.deepEqual(normalizeTimes(c.raw), c.expected));
  }
  test('truncation floors, it never rounds up', () => {
    assert.equal(parseStrictUtc(truncateToSecond('2026-12-13T07:02:10.999Z')), parseStrictUtc('2026-12-13T07:02:10Z'));
  });
});
