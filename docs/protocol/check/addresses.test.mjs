import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const run = (input) => spawnSync('node', ['check-addresses.mjs'], { input, cwd: new URL('.', import.meta.url), encoding: 'utf8' });

test('check-addresses accepts a real Gno address embedded in noisy gnokey-like text', () => {
  const r = run('0. mykey (local) - addr: g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5 pub: gpub1xyz, path: <nil>');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /pattern=OK\s+bech32=OK/);
});
test('check-addresses rejects a corrupted checksum', () => {
  const r = run('g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf6');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /bech32=FAIL/);
});
test('check-addresses reports when nothing is found', () => assert.equal(run('hello').status, 2));
