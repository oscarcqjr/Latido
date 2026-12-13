// Drift guard: the generated Gno test data must equal what the frozen vector
// would generate. If the vector changes, regenerate with
//   node generate-gno-vector.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { renderGnoVectors, OUT } from './generate-gno-vector.mjs';

test('package/pulseattest/vectors_test.gno matches the shared vector', () => {
  assert.ok(existsSync(OUT), `missing ${OUT}; run: node generate-gno-vector.mjs`);
  const v = JSON.parse(readFileSync(new URL('../attestation-v1.vector.json', import.meta.url), 'utf8'));
  assert.equal(readFileSync(OUT, 'utf8'), renderGnoVectors(v), 'stale: run node generate-gno-vector.mjs');
});
