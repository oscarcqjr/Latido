# LATIDO · Realm v1

The provisional module `gno.land/r/dev/latido` was tested locally with Gno v1.8.1. It imports `gno.land/p/example/pulseattest` through the root workspace. The [v1 protocol](../../docs/PROTOCOL.md) and [C1 decision](../../docs/SESSION_HASH_DECISION.md) define the message and hash. See [local tests](tests/README.md) to reproduce validation.

## Writes

All four operations require a direct `MsgCall`. The VM supplies the Gno parameter `cur realm`, omitted from the table. Failed validation triggers a `panic` and rejects the transaction.

| Operation | Caller | Effect |
|---|---|---|
| `SetOracleKey(keyHex string)` | Administrator | Installs or replaces the hex-encoded 32-byte Ed25519 public key |
| `CreateChallenge(id, name string, expires int64)` | Administrator | Creates an active challenge with a unique ID, nonempty name and future expiration in Unix seconds |
| `SetChallengeActive(id string, active bool)` | Administrator | Changes active status without extending the deadline. Allows deactivation after expiry |
| `SubmitProof(challengeID, sessionHash string, score int, expires int64, signature string)` | Claimant | Records a valid proof, updates statistics and emits an event |

Initialization stores the package creator using `unsafe.OriginCaller()`. Each write calls `runtime.AssertOriginCall()` directly and gets the account from `cur.Previous().Address()`. The realm rejects calls through intermediaries and `MsgRun`. It does not support relayers.

### Acceptance

1. The realm obtains the chain, path, user and block time from the runtime. It checks v1 syntax, challenge existence, activity and validity, a score of 70–100, a 64-character lowercase hexadecimal hash and a strictly future expiration.
2. It reconstructs the message with `pulseattest.Message` and verifies the hex-encoded 64-byte signature with `pulseattest.Verify` and the current key. Rotation can invalidate pending signatures.
3. It checks that the hash is new across the realm and that the user has not claimed this challenge on the same UTC day. Indexes retain the last day per pair and historical records by hash. The realm assumes nondecreasing chain time and rejects day reversals per user.
4. It adds the signed `score` as symbolic points. The day is the floor of the block's Unix time divided by 86400. Multiple acceptances on the same day add points but count as one streak day. A consecutive day increases the streak. A longer gap resets it to one.
5. It emits `ProofAccepted` with string attributes `user`, `challengeID`, `sessionHash`, `score` and `day`. The day records acceptance. Event consumers should also check the chain, emitting path and transaction success.

The points formula and ascending page order are local implementation choices. There are no tokens or reward transfers.

## Public queries

Users are Gno address strings. Accounts without records have zero counts and points.

| Function | Result |
|---|---|
| `ChallengeByID(id)` | `(Challenge, bool)` with an existence flag |
| `ChallengeCount()`, `Challenges(offset, limit)` | Total and page in creation order |
| `ProofByHash(hash)` | `(Proof, bool)` with an existence flag |
| `ProofCount()`, `ProofCountOf(user)` | Global and per-account counts |
| `History(offset, limit)`, `HistoryOf(user, offset, limit)` | Global and per-account pages in acceptance order |
| `HasProof(user, challengeID)` | Historical existence, even after the challenge expires |
| `PointsOf(user)` | Cumulative points as `int64` |
| `StreakOf(user)` | Consecutive days. Returns zero if the last acceptance was before yesterday UTC |

`Challenge` exposes `ID`, `Name`, `Active`, `Expires` and `CreatedAt`. The administrator controls `Active`. Also compare `Expires` with block time to determine validity.

`Proof` exposes `Number`, `User`, `ChallengeID`, `SessionHash`, `Score` and `Day`. Global numbering starts at 1. Page offsets start at 0, including per-user results. Pages hold up to 50 items. Negative or out-of-range offsets and nonpositive limits return empty pages. New acceptances append to the end.

### Display

`Render` accepts the empty path, `challenge/<id>`, `user/<address>` and `proof/<hash>`. The home page shows the first ten challenges and the ten latest proofs. The user view shows statistics and up to ten recent proofs. Responses never echo invalid paths. Names appear as text with encoded punctuation, replaced control characters and visual truncation at the 160-byte threshold respecting character boundaries. Data queries return the original name. Each interface must escape its output.

## Trust and limitations

- The realm checks an oracle statement. It cannot authenticate the athlete or sensor. C1 prevents reuse of identical content across accounts and challenges. Changing one BPM reading or shifting timestamps can produce a different hash.
- The oracle sets `expires` to signing time plus 900 seconds. The realm only knows the signed expiration and requires it to be later than the block. A compromised key can sign false data or longer deadlines. Users must also trust the administrator.
- Key configuration validates only format and length. An unusable key can interrupt verification. Names have no dedicated length limit and may contain spaces or control characters.
- The address, hash, score, challenge and acceptance day are public and linkable. Transaction arguments, including signatures and expirations, may also be public. The realm receives neither heart rate samples nor device metadata.
- Maps and indexes grow with use. Pagination bounds result counts without guaranteeing constant storage or gas costs. Tests use fresh local nodes without state migration or production capacity estimates.
