// Checks real Gno addresses against the protocol's `user` pattern.
// Reads text from stdin or from file arguments, extracts every g1... token
// and reports, for each: pattern match and bech32 checksum.
// Usage:  gnokey list | node check-addresses.mjs
// Only PUBLIC addresses are read. Never pipe mnemonics or private keys here.
import { readFileSync } from 'node:fs';
import { FIELD_PATTERNS, bech32Verify } from './lib.mjs';

const text = process.argv.length > 2
  ? process.argv.slice(2).map((f) => readFileSync(f, 'utf8')).join('\n')
  : readFileSync(0, 'utf8');
const found = [...new Set(text.match(/\bg1[0-9a-z]{20,60}\b/g) ?? [])];
if (found.length === 0) { console.error('No g1... addresses found in the input.'); process.exit(2); }
const re = new RegExp(FIELD_PATTERNS.user);
let bad = 0;
for (const a of found) {
  const pattern = re.test(a), checksum = bech32Verify(a);
  if (!pattern || !checksum) bad++;
  console.log(`${a}  length=${a.length}  pattern=${pattern ? 'OK' : 'FAIL'}  bech32=${checksum ? 'OK' : 'FAIL'}`);
}
console.log(bad === 0 ? `\nAll ${found.length} address(es) accepted.` : `\n${bad} of ${found.length} address(es) REJECTED: report them, do not edit the pattern yet.`);
process.exit(bad === 0 ? 0 : 1);
