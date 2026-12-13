# LATIDO protocol, version 1 (DRAFT, not frozen)

Status: **FROZEN on 2026-12-13.** Decisions D1-D5 were approved by the developer, and
the developer confirmed on their own machine that the checks in `docs/protocol/check`
pass (Node v26.14.0: 133/133; Go 1.27.5: pass) and that the `user` pattern accepts a
real address produced by Gno v1.8.1 (section 8).
Nothing in this file may be changed by the web, oracle or realm in isolation. Any change
requires explicit developer approval and a new vector; a change to the signed message
or the `sessionHash` derivation is a new protocol version, not an edit of v1.
Machine-checkable companions live in `docs/protocol/`.

| File | Purpose |
|---|---|
| `docs/protocol/normalized-session.v1.schema.json` | Structural contract of the normalized session (JSON Schema 2020-12) |
| `docs/protocol/attestation-v1.vector.json` | Frozen test vector for the signed message (data, not code) |
| `docs/protocol/session-v1.vector.json` | `sessionHash` vectors, timestamp normalization and coherence cases (synthetic data) |
| `docs/protocol/check/` | Zero-dependency reference checks (Node and Go) that verify the vector |
| `docs/SESSION_HASH_DECISION.md` | Analysis of `sessionHash`; **requires approval** |

## 1. What the protocol claims (and does not)

The oracle signs "this normalized session is *compatible with the rules* in
effect, with score N". It does **not** prove that a particular person exercised,
nor that the data came from a genuine sensor: `device`, `app` and `manualEntry`
are metadata declared by the file. The oracle sees the normalized samples while
it evaluates them; the design goal is to **not persist and not publish** them.
Trust in the oracle operator is a known limitation of the MVP.

## 2. Normalized session JSON

```ts
// Reference shape. The enforceable contract is the JSON Schema; the oracle
// will express it with Zod (block 4A) and the web will produce it (block 5B).
interface NormalizedSessionV1 {
  version: 1;
  user: string;          // Gno address, "g1" + 38 bech32 chars
  challengeId: string;   // ^[a-z0-9][a-z0-9-]{0,31}$
  source: { device: string; app: string; manualEntry: boolean };
  start: string;         // strict UTC timestamp, see section 3
  end: string;           // strict UTC timestamp
  samples: Array<{ t: string; bpm: number }>; // 2..20000 items; bpm integer 0..300
}
```

Schema-level limits (structure only) versus filter-level rules (oracle):

| Concern | Schema | Oracle filter |
|---|---|---|
| `bpm` | integer 0..300 | 35..220 (`out_of_range`) |
| `device` | string, may be empty | non-empty (`unknown_source`) |
| `samples` count | 2..20000 | density / gaps (`low_density`, `gap`) |
| timestamps | strict text format | calendar validity, ordering, window |
| HTTP body | n/a | max 2 MB |

Unknown properties are rejected (`additionalProperties: false`) at every level.

## 3. Time rules

1. **Format.** `YYYY-MM-DDTHH:MM:SSZ`: UTC, whole seconds, literal `Z`. Rejected:
   offsets (`+00:00`), fractions (`.000Z`), lowercase `z`, a space instead of `T`,
   missing `Z`. The web truncates fractional seconds when normalizing TCX.
2. **Calendar validity** is not expressible in JSON Schema. Parsers must reject
   `2026-02-30`, month 13, hour 24 and second 60 (round-trip check). Shared
   valid/invalid data is in the vector file (`timestamps`).
3. **Unix conversion** is plain UTC seconds since 1970-01-01 (no leap seconds).
4. **Ordering** (`bad_timestamps`): `samples[i].t` strictly increasing.
5. **Coherence** *(approved, D4)*: `start == samples[0].t` and
   `end == samples[last].t`. Duration is derived from the samples, never from
   a declared value that could disagree with them. A violation is reported with
   the existing code `bad_timestamps`; no new rejection code is introduced.
6. **Fractional seconds** *(approved, D5)*: the web **truncates** (floors, never
   rounds) fractions of a second. If two raw samples land on the same second
   after truncation (e.g. `12:30:15.200` and `12:30:15.800`), the web **rejects
   the whole session with a clear error**. It never merges or drops samples
   silently, because that would change the data the oracle scores. The oracle
   enforces the same invariant independently through rule 4. Offsets other than
   `Z` are not handled by this protocol; whether real TCX files carry them is to
   be checked in block 5B against real files (none have been inspected yet).
7. **Freshness** (`stale`): `start` within the last 72 hours of the oracle clock.

## 4. Signed message

Exact layout, UTF-8, **no** BOM, trailing newline or whitespace:

```text
latido:v1|<chainId>|<realmPath>|<challengeId>|<user>|<sessionHash>|<score>|<expires>
```

Eight fields joined by `|` (0x7C). The first is the literal `latido:v1`.

| Field | Syntax (regex) | Who validates |
|---|---|---|
| `chainId` | `^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$` | Oracle at startup (`CHAIN_ID`); realm uses its own runtime value |
| `realmPath` | `^[a-z0-9][a-z0-9._-]{0,63}(/[a-z0-9][a-z0-9._-]{0,63})+$` | Oracle at startup (`REALM_PATH`); realm uses its own runtime value |
| `challengeId` | `^[a-z0-9][a-z0-9-]{0,31}$` | Realm in `CreateChallenge`; oracle on input |
| `user` | `^g1[02-9ac-hj-np-z]{38}$` (confirmed against a real address, see section 8) | Oracle on input; realm takes it from the caller |
| `sessionHash` | `^[0-9a-f]{64}$` (derivation pending, D1) | Oracle computes; realm checks the syntax |
| `score` | `^(0\|[1-9][0-9]*)$` (realm enforces 70..100) | Realm |
| `expires` | `^[1-9][0-9]{0,18}$` (int64 seconds) | Realm |

No class contains `|`, whitespace or control characters, so concatenation is
unambiguous (no field can smuggle a separator). Integers are plain base-10:
no sign, no leading zeros, no decimals, no exponent.

`chainId` and `realmPath` must match **byte for byte** the values the realm
sees at runtime (the exact Gno API to read them is confirmed in blocks 2/3,
not assumed here).

**Signature.** Ed25519 (RFC 8032 pure mode, no pre-hash, no context) over the raw
UTF-8 bytes of the message. The message is neither hashed nor hex-decoded first.
Signature = 64 bytes = **128 hex characters**, lowercase when produced.
Public key = 32 bytes = **64 hex characters** (this is what `GET /v1/pubkey` returns).

**Verifier contract (PA-02).** `Verify` returns `false`, never panics, for: wrong
key length, wrong signature length, non-hex characters, empty inputs.
Go's `ed25519.Verify` *panics* on a public key that is not 32 bytes, so the
length guards are mandatory in Go. Gno's native `crypto/ed25519.Verify` (v1.8.1,
read in its source and exercised by the `package/pulseattest` tests) behaves
differently: it returns `false` for a key that is not 32 bytes or a signature that
is not 64 bytes, and it also rejects small-order public keys. `pulseattest.Verify`
still checks lengths itself and never relies on a panic.

**Validity** *(approved, D2)*. The realm requires `expires > block time (Unix seconds)`.
The oracle sets `expires = attestationTime + 900`, where `attestationTime` is the
oracle clock **at the moment it signs**. The window starts when the attestation is
issued, not when the workout began (the 72 h freshness rule in section 3 is a
separate check on `start`).

**What the binding gives.** `chainId` + `realmPath` prevent replay on another
network or realm; `user` makes the attestation unusable by another address;
`challengeId` prevents reuse across challenges; `expires` bounds the window.
Replay of the same attestation by the same user is stopped by the realm's
`sessionHash` uniqueness rule, not by the signature.

## 5. `sessionHash`

**Approved (D1): option C1.** The formula in the original proposal was analysed in
`docs/SESSION_HASH_DECISION.md` and replaced.

```text
preimage    = "latido:session:v1\n"
            + <startUnix> + "\n" + <endUnix> + "\n"
            + for each sample, in file order:  <tUnix> + "," + <bpm> + "\n"
sessionHash = lowercase-hex( SHA-256( UTF-8(preimage) ) )
```

`startUnix`, `endUnix` and `tUnix` are base-10 seconds parsed from the strict UTC timestamps; `bpm` is a base-10
integer; no leading zeros. `user`, `challengeId` and `source.*` are **excluded**.
Vectors: `session-v1.vector.json`, verified by two independent implementations
(Node and Go). The realm treats the value as opaque and checks only its syntax.
The attestation vector's `sessionHash` is still an arbitrary opaque value; the two
vectors are independent on purpose.

**Limits of C1 (must be repeated in the README).**
- An exact session can be claimed **once, globally**: not twice by the same user,
  by two accounts, or for two challenges.
- It does **not** stop someone from manipulating the data. Changing one BPM, or
  shifting every timestamp, produces a *different session* with a different hash
  (`session.test.mjs` demonstrates this). Hashing is not fraud detection.
- It proves nothing about whether a workout really happened. The limits on abuse
  come from the other rules: one reward per challenge per UTC day, the score
  threshold, the heuristic filters, and trust in the oracle operator.

## 6. Test vector and how each block must use it

`attestation-v1.vector.json` holds 3 verifying messages, 20 message mutations
(order, whitespace, newline, BOM, case, decimals, look-alike Unicode, wrong
version, missing/extra field...), 11 signature/key failure cases, and shared
timestamp cases. The signing key was random and **discarded at generation time**;
no private key exists in the repository. `check/generate-vector.mjs` documents
the provenance and refuses to overwrite the file without `--force`.

| Block | Obligation |
|---|---|
| 2 `pulseattest` | Gno tests cannot read this file, so `package/pulseattest/vectors_test.gno` is **generated** from it (`node generate-gno-vector.mjs`) and `gno-vector.test.mjs` fails if the two drift. `Message` must reproduce `message`; `Verify` must accept `shouldVerify` and reject everything else without panicking. |
| 4A/4B oracle | Reject non-strict timestamps and apply the D4 coherence rule; reproduce `coherence` cases from `session-v1.vector.json`. |
| 4C oracle | Load both JSON vectors directly. Its message builder must equal `message`; `computeSessionHash` must reproduce every `sessionHash`. |
| 5B web | Normalize timestamps exactly as the `normalization` cases (truncate, reject duplicates). Does not compute `sessionHash` and does not build or sign the message. |
| 5 web (other) | Displays/relays values only. |
| 6 integration | Confirm the Gno test constants still equal this JSON. |

Run the reference checks from the repository root:
`cd docs/protocol/check && npm ci && npm test`, then `cd go && go test ./...`.

## 7. Decisions (all approved by the developer)

| ID | Decision | Outcome |
|---|---|---|
| D1 | `sessionHash` derivation | **Approved**: option C1 (section 5) |
| D2 | Attestation lifetime | **Approved**: 900 s, counted from the moment the oracle signs |
| D3 | Strict field syntax (full bech32 `user`, id charsets, `samples` minimum 2, unknown fields rejected) | **Approved**; the `user` pattern was confirmed against a real Gno v1.8.1 address (section 8) |
| D4 | `start`/`end` equal first/last sample time | **Approved** |
| D5 | Duplicate timestamps after truncation | **Approved**: reject the whole session, never merge or drop |

## 8. Verification status

### Confirmed

- **`user` pattern against a real address.** The developer ran
  `(cd /tmp && timeout 25 gnodev local 2>&1) | node check-addresses.mjs` with Gno v1.8.1.
  `gnodev` printed `g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5`: length 40, pattern OK,
  bech32 checksum OK. Limits of this evidence: it is **one** address, and it is a
  user-account address. Realm-derived addresses have the same format (bech32 over
  20 bytes) but were not tested. If a later block finds an address this pattern
  rejects, report it before changing anything.
- Reference checks pass on the developer's machine (Node and Go), see the status line.

### Not verified yet

- Real TCX files: sampling rate, fractional seconds and time offsets are untested
  (block 5B).
- Gno's own `crypto/ed25519` against this vector: confirmed with the developer's
  installed Gno v1.8.1. `cd package/pulseattest && gno test .` passes.
  **Not yet tested on-chain.**
- The runtime API the realm uses to read chain ID, realm path and caller (block 3).
- The exact argument list of `SubmitProof` (implied: `challengeId`, `sessionHash`,
  `score`, `expires`, signature; user is the caller). Fixed in block 3B.
