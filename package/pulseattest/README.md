# pulseattest

Pure Gno functions for the LATIDO oracle attestation (protocol v1, see
`docs/PROTOCOL.md`). No state, no realm logic.

```go
// The exact text the oracle signs:
//   latido:v1|<chainID>|<realmPath>|<challengeID>|<user>|<sessionHash>|<score>|<expires>
msg := pulseattest.Message(chainID, realmPath, challengeID, user, sessionHash, score, expires)

// pubKey: 32 raw bytes. sigHex: exactly 128 hex characters (64 bytes).
ok := pulseattest.Verify(pubKey, msg, sigHex)
```

- `Message` does **not** validate its arguments. Validate every field against
  the syntax in `docs/PROTOCOL.md` section 4 first; a message built from
  unvalidated input simply fails `Verify`.
- `Verify` returns `false` (never panics) for a wrong-length key, a signature
  that is not exactly 128 hex characters, or empty inputs.
- Tests: `gno test ./package/pulseattest`. `vectors_test.gno` is generated from
  `docs/protocol/attestation-v1.vector.json`; do not edit it by hand
  (`node docs/protocol/check/generate-gno-vector.mjs` regenerates it).
- `gnomod.toml` holds a **placeholder** module path; set the real namespace
  before deploying.
