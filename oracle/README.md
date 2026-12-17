# LATIDO local oracle v1

Development service using Node 26, native TypeScript, Hono, Zod and saxes.
Use synthetic sessions and accounts only. Run from the repository root
with Node 26.14, npm, Python 3.10+, Go and Gno v1.8.1 (gno, gnodev and gnokey on PATH).

```sh
(cd oracle && npm ci --ignore-scripts && npm run check && npm test)
python3 -B oracle/test/transport.py
python3 -B oracle/test/e2e.py
(cd oracle && node test/benchmark.ts)
(cd package/pulseattest && gno test .)
(cd realm/latido && gno test .)
python3 realm/latido/tests/integration.py
(cd docs/protocol/check && npm ci && npm test)
(cd docs/protocol/check/go && go test -count=1 ./...)
```

If the environment blocks reference runner subprocesses, run
`node --test --test-isolation=none *.test.mjs` from `docs/protocol/check`.
Transport tests use a child process on 127.0.0.1 and check Content-Length,
chunked transfer, both size limits, empty Origin, disconnects, lost responses,
concurrency and recovery. Expect only the port on stdout and nothing on stderr.
Tests inspect response keys and a synthetic marker. Coverage applies to
the errors exercised. Other internal adapter exceptions may behave differently.

Integration also requires Unix sockets. It reuses the temporary 3F environment
and replaces only the benchmark workload. It starts the original realm and
a server on a random port, creates two challenges and submits one JSON and
one TCX session with different samples. It checks two acceptances worth 81
points each, one per challenge, the five exact attributes of each `ProofAccepted`
(UTC day from the block via RPC), HTTP retries and realm rejection of each
replay with persistent state comparison. The expected total is 162 points.

## API

Run `cd oracle && npm start`. The service listens only on 127.0.0.1:8787 and
rejects `NODE_ENV=production`. Without environment variables it uses `dev`
and `gno.land/r/dev/latido`. For network demos, `LATIDO_PROFILE` accepts
`onyx` or `mainnet` together with `LATIDO_DEPLOYER`, a public Gno address
with a valid checksum. The domain is fixed at startup. See the
[procedure](../DEPLOY.md). Namespace validation reuses `docs/protocol/check/lib.mjs`.
Each startup generates an ephemeral Ed25519 key pair. The realm administrator
must register the new key after restarting.

- `GET /v1/pubkey` returns `publicKey` as 64 lowercase hexadecimal characters.
- `POST /v1/attest` accepts UTF-8 `application/json` following the
  [frozen schema](../docs/protocol/normalized-session.v1.schema.json)
  or `application/xml` with `X-User` and `X-Challenge-Id` headers.
  It checks the v1 address pattern without verifying checksum or ownership.
  The realm determines the caller and checks challenge activity and expiration.
- Responses include `chainId`, `realmPath`, `challengeId`, `user`, `sessionHash`,
  `score`, `expires` and `signature` (128 hexadecimal characters). Pass
  `challengeId`, `sessionHash`, `score`, `expires` and `signature` to `SubmitProof`.
  The oracle signs the UTF-8 v1 message without prehashing and sets expiration
  to signing time plus 900 s.
- JSON errors use the `error` field. Status 400 indicates invalid input,
  403 a present Origin header, 409 identity or domain conflict, 413 oversized
  body, 415 unsupported type or encoding, 422 failed filter and 503 exhausted
  capacity. Responses never echo samples.

## TCX profile

Under the [Garmin TCX v2 schema](https://www8.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd),
`Creator` is optional and `HeartRateBpm` may be absent. This reader requires
exactly one `Activity` in `Activities`, a `Creator` with `xsi:type` of `Device_t`
in the TCX namespace and a nonempty `Name`, plus `Time` and `HeartRateBpm/Value`
in every `Lap/Track/Trackpoint`. It follows file order, derives endpoints from
samples and discards metadata unrelated to the calculation. It does not validate
the entire XSD. It rejects DTDs, CDATA, processing instructions, depth over 24,
more than 120000 elements or more than 32 attributes per element. The reader
limits depth, count and local name length at `opentagstart` and counts each
attribute at `attribute`. By the time saxes emits an event, it has already read
the individual name or attribute. The byte limit remains necessary. Tests used
only synthetic data.

A `TriggerMethod` of `Manual` describes a lap. TCX has no equivalent of
`manualEntry`. The reader preserves this as unknown (`null`) and leaves `app`
empty. JSON requires the boolean and rejects `true`. Metadata cannot authenticate
a sensor. The reader truncates TCX fractions in UTC Z and rejects duplicate or
decreasing times. JSON requires whole UTC Z seconds and D4 consistency.

The `device` field must contain text after trimming and at most 200 well-formed
Unicode code points. Some controls or invisible characters such as U+200B
satisfy this policy. It establishes neither identity nor visible text.
XML and JSON syntax rules differ.

JSON number validation uses the original token provided by Node 26 to the
`JSON.parse` reviver. It removes trailing mantissa zeros before comparing
scale with exponent. Both `8.0e1` and `800e-1` represent 80. The parser rejects
`80.000000000000001` even though `Number` would round it.

## Provisional policy

Bodies are limited to 2000000 bytes and 2–20000 samples. The schema accepts
integer BPM from 0–300 and admission requires 35–220. A nonempty device,
varying BPM, a start within the last 72 hours and an end no later than the
current second are required. For D seconds between endpoints, N samples and
a maximum gap of G seconds, require 600 ≤ D ≤ 14400, 60 × (N − 1) ≥ 6 × D
and G ≤ 60.

```text
recordQualityScore = 60 + min(20, floor(D / 90))
                        + min(10, floor(60 × (N − 1) / D))
                        + max(0, 10 − floor(G / 6))
```

The oracle signs this value as `score` (70–100). The lowest attainable value
under these filters is 72. It measures recording quality and continuity.
Sedentary or fabricated sessions can pass. It cannot prove intensity,
authorship or actual exercise.

## Privacy and trust

- C1 includes endpoints and all samples and excludes user, challenge and
  source. The realm accepts an exact session only once globally. Changing
  one BPM value or shifting times can produce a different hash. The public
  hash allows comparison with a known session. Address, score and challenge
  are public.
- The in-memory cache holds up to 10000 valid attestations indexed by C1.
  It stores only signed responses. After structural validation and C1
  calculation, retries for the same user, challenge and domain return the
  same HTTP 200 response without signing again or extending `expires`.
  Retrieval remains possible even if the start has just crossed 72 hours.
  Source metadata is outside C1 identity. Another identity or domain gets
  409. The domain is fixed and inaccessible to the request.
- At `expires`, all filters must run again. When the earliest expiration
  arrives, cleanup checks entries both before lookup and on a one-second
  timer. Clock rollback can extend observed validity. Cleanup is independent
  of insertion order. Memory release depends on the runtime. A full cache
  still allows retrieval of active responses and returns 503 for new issuance.
- Each instance has its own cache and key. Restarting loses both. The API
  does not verify client control of an address. Anyone who knows the samples
  could submit a request first. Only the realm enforces persistent uniqueness
  and verifies the claimant.
- The service writes no session files or body logs and never exports the
  private key. Objects become eligible for garbage collection. JavaScript
  cannot guarantee immediate physical erasure. Never enable dumps or body traces.
- The service allows up to 12 connections and 15 seconds of inactivity.
  It lacks HTTP authentication, per-client quotas, production key custody
  and comprehensive overload protection. Never expose the port. A compromised
  key could sign fabricated scores or long expirations that the realm cannot
  distinguish from legitimate ones.

## Reproducible local measurements

From `oracle`, run `node test/benchmark.ts` with Node 26.14.0. The program
emits six JSON objects with 20 sequential requests per batch and a 2 ms pause
between requests. It uses Hono in memory without sockets or Gno. It prepares
synthetic bodies with one second between samples. Each success uses a distinct
hash and signs it. Late rejections use a final BPM of 221 or too many attributes
in `Creator`. The large valid TCX body occupies 1498044 bytes.

These results come from one local run. Latencies and event loop delays are
in milliseconds. CPU sums user and system time per batch in ms. RSS and heap
are the highest values observed in MiB after requests in a single process.

| Format | Samples | Rejections | p50 | p95 | CPU | RSS | Heap | Delay p95 | Max delay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| JSON | 601 | 0 | 2.70 | 7.99 | 133.15 | 109.93 | 23.78 | 7.84 | 24.08 |
| JSON | 14401 | 0 | 44.46 | 56.51 | 1207.21 | 209.89 | 90.98 | 57.11 | 77.79 |
| JSON | 14401 | 20 | 44.29 | 53.60 | 1090.80 | 258.77 | 132.24 | 49.12 | 57.28 |
| TCX | 601 | 0 | 6.25 | 12.11 | 231.56 | 262.77 | 143.39 | 12.84 | 19.74 |
| TCX | 14401 | 0 | 128.91 | 135.99 | 2994.99 | 307.64 | 115.89 | 136.05 | 155.06 |
| TCX | 14401 | 20 | 104.18 | 149.74 | 2606.03 | 354.76 | 169.35 | 147.98 | 151.91 |

The numbers reflect previous batches, prepared bodies and garbage collection.
They exclude instantaneous peaks and cannot isolate per-request cost. The
sample is small and establishes no load ceiling. Synchronous processing of
large TCX bodies can delay other requests. The service sets no CPU or memory
quotas or absolute receive deadline. Keep it in local development.
