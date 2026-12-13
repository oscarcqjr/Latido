# `sessionHash`: analysis and decision request (D1)

Status: **DECIDED: option C1 approved by the developer** (together with D2-D5 in
`PROTOCOL.md`). The text below is kept as the record of the analysis. The binding
definition is in `PROTOCOL.md` section 5. The oracle implementation comes in block 4C;
reference implementations and shared vectors already exist in `docs/protocol/`.

## 1. What the field is used for

The same 64-hex string plays three roles, and no single formula is best at all of them:

1. **Deduplication key.** The realm refuses a hash it has already stored (rule 4); the oracle keeps a set of hashes it signed (filter 1, `duplicate`).
2. **Public identifier.** It is the key of `Render("proof/<hash>")` and appears in the `ProofAccepted` event, so it is **published on-chain forever**.
3. **Integrity binding.** Because it is inside the signed message, it can tie the oracle's signature to *exactly* the data that was evaluated, if (and only if) the hash covers that data.

## 2. The current formula and its problems

```text
SHA-256( device | startRoundedToMinute | durationInMinutes )
```

| # | Problem | Consequence |
|---|---|---|
| P1 | **Inputs are attacker-controlled metadata.** Editing `device`, the start by a minute, or the duration produces a new hash. | The "duplicate" rule is bypassed by editing the file, so the same workout can be re-claimed. |
| P2 | **Does not include the user, and collides across people.** Two users in the same class/group run with the same watch model, start minute and duration get the same hash. | A legitimate user can be blocked as `duplicate`. Worse, an attacker who knows those three public-ish values can submit a *plausible fake* with them first and **burn the victim's hash** (griefing). |
| P3 | **Under-specified.** Rounding of the start (floor or nearest?), of the duration (floor/round/ceil?), the timestamp format inside the string, device normalization (case, spaces, Unicode), and `\|` appearing inside `device` are all undefined. | Two correct implementations can produce different hashes; `a\|b` style ambiguities are possible. |
| P4 | **Privacy leak: the hash is invertible.** The inputs have tiny entropy and the hash is public. | Measured in my sandbox (toy but real): given only a published hash, the block time, the 72 h window and a 10-name device list, the exact device, start minute and duration were recovered after 4.2 million guesses in **3.1 seconds** on one CPU core. (Hash input format simulated, since the proposal does not fix the string layout.) This contradicts "no exact times are published". |
| P5 | **No integrity.** It does not cover a single heart-rate sample. | Two different curves with the same metadata share a hash: the signature does not tell which data was scored. |
| P6 | **Proves nothing about authenticity.** | Common to *every* option below. No hash shows that a workout happened. |

## 3. Alternatives

| Opt | Definition | Dedup | Integrity | Privacy on-chain | Notes |
|---|---|---|---|---|---|
| A | Current formula | Weak (P1, P2) | None | Leaks time/duration (P4) | Not recommended |
| B | Length-prefixed, domain-separated hash of `user + device + start + duration` | Coarse; fixes P2/P3 | None | Still invertible (P4); the address is public | Fixes ambiguity only |
| **C1** | Domain-separated digest of **session data only**: `start`, `end`, every `(t, bpm)`. Excludes `user`, `challengeId`, `source` | Exact-content, **global** (one workout is claimable once, by anyone, for any challenge) | **Yes**, binds the signature to the evaluated data | Safe: hundreds of high-entropy samples cannot be enumerated | **Recommended** |
| C2 | Same as C1 plus `user` and `challengeId` | Exact-content per user and challenge (same file may count for two challenges, or for two accounts) | Yes | Safe | Choose if one workout should satisfy several challenges |
| D | `HMAC-SHA256(oracleSecret, C1 or B preimage)` | As the base option | As the base option | Safe even for low-entropy inputs | Needs a second secret; rotating it changes every hash (dedup break); users cannot recompute it |
| E | Not a hash: the oracle remembers signed **time intervals** per user and rejects overlaps | Semantic (catches re-timed or lightly edited copies within memory) | None | Requires retaining timestamps | Contradicts "keep only hashes". Out of MVP scope; listed for completeness |

**Which serves what.** A and B are *deduplication keys* built on declared
metadata. C1/C2 are *content integrity* digests whose deduplication is
exact-match only. D is a privacy wrapper. E is the only one aimed at semantic
duplicates.

## 4. Honest limit of any hash-based deduplication

Editing one sample, or shifting every timestamp by a few hours (still inside
the 72 h window), yields a new hash under A, B, C1, C2 and D. A hash stops
accidental and naive repeat submissions; it does **not** stop a motivated user
replaying yesterday's real file with new timestamps. The controls that bound
abuse are the rest of the design: one reward per challenge per UTC day
(rule 5), the score threshold, the heuristic filters, and the documented trust
in the oracle. This must stay visible in the README.

## 5. Recommendation: Option C1

```text
preimage = "latido:session:v1\n"
         + <startUnix> + "\n"
         + <endUnix>   + "\n"
         + for each sample in file order:  <tUnix> + "," + <bpm> + "\n"

sessionHash = lowercase-hex( SHA-256( UTF-8(preimage) ) )
```

- `startUnix`, `endUnix`, `tUnix`: base-10 Unix seconds parsed from the strict UTC timestamps. `bpm`: base-10 integer. No leading zeros.
- `user`, `challengeId` and `source.*` are excluded on purpose: declared metadata must not be able to change the identity of the workout, and the user and challenge are already bound by the signed message.
- The `latido:session:v1\n` prefix is domain separation, so this digest can never be confused with another SHA-256 use.

Why not A/B: they leak (P4) and are trivially editable (P1). Why C1 over C2:
rule 4 already makes the hash global, so "one workout, one claim" is the
behaviour the proposal describes; C1 also stops the same file being shared
between two accounts. If you want one workout to count towards two
challenges, choose C2 (the only change is two extra lines in the preimage).

Consequences if approved:

- One implementation, `computeSessionHash`, in the oracle (block 4C). The web does not compute it; the realm treats it as opaque (checks only `^[0-9a-f]{64}$`).
- I will add a shared vector `session -> sessionHash` to `docs/protocol/` with property tests: reordering samples changes the hash; changing one BPM or one timestamp changes it; changing `user`, `challengeId` or `device` does **not** (C1); the output is 64 lowercase hex.
- `PROTOCOL.md` section 5 is updated and the protocol is then frozen.

## 6. Decision record

C1 approved as written. Recorded consequences:

- One exact session can be claimed once, globally.
- A manipulated copy is a different session; hashing cannot detect it.
- The hash is computed over normalized, truncated, whole-second timestamps.
- If a future requirement needs one workout to count for several challenges, that
  is a protocol change (option C2), not a configuration change.
