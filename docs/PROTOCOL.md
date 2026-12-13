# LATIDO protocol, version 1 (DRAFT, not frozen)

Status: **draft pending developer approval** of the decisions in section 7.
Nothing in this file may be changed by the web, oracle or realm in isolation.
Machine-checkable companions live in `docs/protocol/`.

| File | Purpose |
|---|---|
| `docs/protocol/normalized-session.v1.schema.json` | Structural contract of the normalized session (JSON Schema 2020-12) |
| `docs/protocol/attestation-v1.vector.json` | Frozen test vector for the signed message (data, not code) |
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
5. **Coherence** *(proposed, decision D4)*: `start == samples[0].t` and
   `end == samples[last].t`. Duration is derived from the samples, never from
   a declared value that could disagree with them.
6. **Freshness** (`stale`): `start` within the last 72 hours of the oracle clock.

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
| `user` | `^g1[02-9ac-hj-np-z]{38}$` | Oracle on input; realm takes it from the caller |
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
length guards are mandatory. Whether Gno's `crypto/ed25519` behaves the same is
**not verified yet** (block 2).

**Validity.** The realm requires `expires > block time (Unix seconds)`.
The oracle sets `expires = now + TTL` (TTL: decision D2).

**What the binding gives.** `chainId` + `realmPath` prevent replay on another
network or realm; `user` makes the attestation unusable by another address;
`challengeId` prevents reuse across challenges; `expires` bounds the window.
Replay of the same attestation by the same user is stopped by the realm's
`sessionHash` uniqueness rule, not by the signature.

## 5. `sessionHash`

**Pending (D1).** The formula in the original proposal is analysed in
`docs/SESSION_HASH_DECISION.md`, which finds it unsuitable. Until approval the
protocol treats `sessionHash` as an **opaque 64-char lowercase hex string**; the
frozen vector uses an arbitrary value that is *not* derived by any formula.
The realm never needs to know how it is derived.

## 6. Test vector and how each block must use it

`attestation-v1.vector.json` holds 3 verifying messages, 20 message mutations
(order, whitespace, newline, BOM, case, decimals, look-alike Unicode, wrong
version, missing/extra field...), 11 signature/key failure cases, and shared
timestamp cases. The signing key was random and **discarded at generation time**;
no private key exists in the repository. `check/generate-vector.mjs` documents
the provenance and refuses to overwrite the file without `--force`.

| Block | Obligation |
|---|---|
| 2 `pulseattest` | Copy the constants into a Gno test (Gno tests cannot read this file). `Message` must reproduce `message`; `Verify` must accept `shouldVerify` and reject everything else without panicking. |
| 4C oracle | Load the JSON directly. Its message builder must equal `message`. |
| 5 web | Displays/relays values; does not build or sign the message. |
| 6 integration | Confirm the Gno test constants still equal this JSON. |

Run the reference checks: `cd docs/protocol/check && npm ci && npm test`, and
`cd docs/protocol/check/go && go test ./...`.

## 7. Decisions awaiting approval

| ID | Decision | Proposal |
|---|---|---|
| D1 | `sessionHash` derivation | Option C1 of `SESSION_HASH_DECISION.md` (content digest of start, end and samples; excludes user, challenge and declared metadata) |
| D2 | Attestation lifetime (not defined by the original proposal) | `expires = now + 900` seconds |
| D3 | Field syntax tighter than the original proposal (full bech32 `user`, charset for ids, `samples` minimum 2) | As in sections 2 and 4 |
| D4 | `start`/`end` must equal first/last sample time; web truncates fractional seconds | As in section 3 |

## 8. Not verified yet

- Gno's own `crypto/ed25519` against this vector (block 2). So far it is verified
  with Node/OpenSSL and Go's standard library only.
- The runtime API the realm uses to read chain ID, realm path and caller (block 3).
- The exact argument list of `SubmitProof` (implied: `challengeId`, `sessionHash`,
  `score`, `expires`, signature; user is the caller). Fixed in block 3B.
