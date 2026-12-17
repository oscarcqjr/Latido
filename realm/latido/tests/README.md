# LATIDO local tests 3A–3F

Run unit and integration tests separately from the repository root.

```sh
(cd package/pulseattest && gno test -v .)
(cd realm/latido && gno test -v .)
python3 realm/latido/tests/integration.py
(cd package/pulseattest && gno fmt -diff . && gno lint .)
(cd realm/latido && gno fmt -diff . && gno lint .)
(cd docs/protocol/check && node --test *.test.mjs)
(cd docs/protocol/check/go && go test -count=1 ./...)
```

## Requirements

- Node.js 20 or later for test signing and regression tests. Install the reference suite dependencies with `npm ci` in `docs/protocol/check`. See its `go/go.mod` for Go requirements. Verified with Node 26.14.0 and Go 1.27.5.
- Python 3.11 or later with the standard library and assertions enabled. Do not use `-O`.
- Gno v1.8.1 tools `gno`, `gnodev` and `gnokey` on PATH. The script checks the `gno` version. Use the same installation for all three tools because the tests rely on that version's output formats.
- Unix sockets, permission to start processes and make local connections, a writable temporary directory with a short path and a stable local clock. The node uses the default ID `dev`.
- The complete checkout including the `gnowork.toml` marker, provisional modules and attestation vector in `docs/protocol/`.

Each integration scenario uses synthetic accounts, a temporary keyring, development gas and a private RPC socket. No personal keys, real funds or external services are needed. On exit the script asks the `gnodev` child process to terminate. After ten seconds it forcibly stops that child if necessary and waits for it to exit. Context managers release temporary resources. Forcibly interrupting Python can prevent cleanup.

## Coverage

1. A Gno test generated in a temporary directory loads every positive case from the frozen JSON. It calls `pulseattest.Message`, `pulseattest.Verify` and realm validation with synthetic blocks before expiry and at the exact second of expiry. Running unit tests alone does not generate this test.
2. The first node loads uninstrumented production files and their manifest. The second uses a separate directory and accounts. Only the second adds `Probe`, `Rollback` and `RollbackProof`. The script generates the last function by copying the body of `SubmitProof` in the temporary directory. After verifying a valid signature, writing the five maps and emitting the event, it checks the entries and triggers a uniquely identifiable failure. The failed response must have an empty event list, the proof must be absent and state must remain unchanged. Resubmitting the same signature via `SubmitProof` must succeed with one event, followed by duplicate hash rejection.
3. Both nodes test the deployer account, key, challenge management and all three administrative operations from another account, an intermediary realm and `MsgRun`. Each rejection must occur in `DeliverTx` for the expected reason. The tests skip preliminary simulation.
4. Before and after each rejection, the tests compare `vm/qeval_json` responses for the administrator, key and seven state maps in one query per snapshot, including persistent references and their hashes. Separate checks cover fields of independent challenges, including a name containing `|`. Comparisons cover LATIDO state only, excluding gas and account sequences.
5. Unit tests advance VM time in five-second steps. Integration tests query the block header by height for each timed transaction. The local clock only schedules submissions. Heavy load can cause a missed one-second window. Late blocks allow up to three attempts with separate challenges. Each node must reject at least once at the exact second of expiry.
6. `sign.mjs` generates an ephemeral Ed25519 key per scenario and independently signs synthetic cases. It returns only the public key and signatures. Tests submit the same attestation through another realm, `MsgRun` and a direct call. They check domain and field changes, expiration, global replay and daily limits. The daily test compares both block header days. A legitimate acceptance across midnight restarts the scenario once on a fresh node. A second same-day acceptance or a daily limit rejection across different days fails the test. Each acceptance requires exactly one LATIDO `ProofAccepted` with the five expected attributes. RPC queries cover statistics, histories and all four views.
7. Gno unit tests simulate midnight, yesterday's window, streak loss and restart, and pagination over 55 records. Integration tests leave the system clock unchanged and never advance the node by days. The 50 million gas budget applies only to local tests.
8. Queries for `ProofByHash` and `ChallengeByID` preserve both return values. Tests check the type, existence flag and each field, including zero values for missing records. They resolve persistent references through `vm/qobject_json` where applicable.
9. The temporary vector test also runs unit tests in alphabetical and reverse order with a control entry in `challengeIndex`. `TestClaimCounterLimits` forces the points and individual counter limits, checks the maximum representable value and preserves prior entries on overflow rejection. It does not build a maximum-sized map to force the global count derived from `len(proofs)`.

## Gas and query benchmark

Run from the repository root with the same requirements and no external node.

```sh
python3 realm/latido/tests/integration.py --benchmark 1 10 50 100
```

Benchmark mode uses the original realm on one fresh local node. Sizes must be strictly increasing positive integers. Each proof has its own challenge and distinct synthetic hash. All use one account and score 85. Each batch of up to 50 signatures uses a fresh ephemeral key. The benchmark checks total proofs, challenges and points and emits one JSON object per size. Gas covers the last transaction of each type, excluding rotation. The byte increase covers only that acceptance.

Each time is the median of three `vm/qeval_json` queries in milliseconds, including `gnokey` startup, local communication and decoding. The benchmark checks record counts and queries the latest record, first and last global history pages, last user page and last challenge page. Each page holds up to 50 results.

### Local reference run with Gno v1.8.1

| Records | Creation gas | Acceptance gas | Δ bytes | Latest record | First page | Last page | User | Challenges |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 3345793 | 8341938 | 2110 | 28.96 | 26.32 | 27.37 | 30.42 | 28.91 |
| 10 | 3469210 | 8798941 | 1450 | 29.70 | 29.44 | 29.97 | 31.17 | 29.92 |
| 50 | 4017016 | 10261154 | 1452 | 28.94 | 36.37 | 35.45 | 39.99 | 33.52 |
| 100 | 4701282 | 12165858 | 1453 | 30.44 | 32.74 | 35.56 | 35.75 | 32.84 |

Proofs and challenges grow together in this run. Latency includes system load and can vary. The first and last pages coincide up to 50 entries. The benchmark excludes RPC query gas, cold reads, concurrency, multiple claimants and maximum capacity. For larger samples, consider two transactions per record, local balance, batch validity and gas limits. Do not extrapolate to 10000 records.

## Known limits

- Configuration validates 64 hexadecimal characters and decodes 32 bytes. A key of that length can still be unusable. The native verifier rejects small-order keys. Misconfiguration can interrupt verification until replacement.
- Names must be nonempty but may contain spaces, controls and separators. There is no project-specific maximum. Future interfaces must treat names as data and escape them for display.
- Time does not automatically change the stored active flag. Activation requires an unexpired challenge. Deactivation remains possible after expiry. `SubmitProof` checks both activity and expiration.
- Integration establishes local behavior only for this Gno version. The workspace resolves provisional paths during tests without publishing dependencies.
- Unicode names may look identical or mix scripts. Keep the canonical ID visible. Long names increase storage and query sizes even when shortened for display.
- Tests check Markdown and `vm/qrender` responses. Final HTML and links after full Gnoweb processing still need browser verification.
