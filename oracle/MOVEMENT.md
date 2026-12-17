# Movement and provenance · 5D-B and 5D-C

Experimental local library for synthetic data. From `oracle`, import
`analyzeMultimodal` from `./src/evidence/multimodal.ts` and call
`analyzeMultimodal(session.samples, movement, 30)`. The first argument contains
previously normalized v1 samples. Windows can span 15, 30 (default) or 60 seconds.
Modality is self-reported. Results describe coverage and trends without deciding
admission, identity or physical authenticity.

## Independent contract

```json
{
  "version": 1,
  "modality": "walking",
  "intervals": [
    {"start":"2026-01-01T00:00:00Z","end":"2026-01-01T00:00:30Z","steps":42,"cadenceMilliSpm":84000},
    {"start":"2026-01-01T00:00:30Z","end":"2026-01-01T00:01:00Z","steps":0,"cadenceMilliSpm":null},
    {"start":"2026-01-01T00:01:30Z","end":"2026-01-01T00:02:00Z","steps":null,"cadenceMilliSpm":93000}
  ]
}
```

- Modality must be `walking` or `running`. All fields are required and the
  schema is closed. Supply 1–14400 ordered, non-overlapping, half-open
  intervals [start, end) in strict UTC whole seconds. Each lasts 1–300 s.
  The full span including gaps cannot exceed 14400 s.
- `steps` counts increments of 0–60000 per interval. The adapter must know
  the semantics. Never supply cumulative counters. `cadenceMilliSpm` is the
  interval mean in thousandths of a step per minute, from 0 to 1000000.
  These technical limits are provisional. Never supply instantaneous readings.
- `null` means an unknown measurement. At least one of the two measurements
  must exist. Zero is a reported value. The example includes 30 s without a
  record and 30 s with a reported zero. Category durations describe entire
  intervals with that report and cannot establish movement every second.
- Pass serialized data directly as a string or `Uint8Array` (strict UTF-8),
  up to 2000000 bytes. Preprocessing with `JSON.parse` loses duplicate keys
  and precision. Node 26 checks the original digits. Previously constructed
  internal objects must contain trusted plain data without getters. The parser
  validates shape, counts and values. Only text or bytes allow checks of the
  original size and representation.
- Keeping the parser separate from the endpoint gives each its own limits.
  Movement JSON can contain 57601 structural commas, exceeding the heart rate
  reader's 41000. The parser checks key counts against the closed schema.
  Revisit this check if a future version adds optional fields.
- `parseMovement` returns internal segments in Unix seconds or throws
  `MovementError` with a stable code. `analyzeMultimodal` turns contract
  errors into findings without echoing input. Missing input (`null`) produces
  uncertainty and preserves the cardiac report. Unexpected failures propagate.
  Helpers `align` and `correspondence` assume validated series.

## Coverage and trends

`movement` summarizes the entire source, including data outside the session.
Gaps span the first start through the last end. Derived cadence equals
60000 times steps divided by seconds with known steps. Reported cadence is
weighted by seconds with cadence. Round each result to the nearest integer,
rounding ties up. Denominators can differ. A simultaneous zero and positive
measurement produce a descriptive discrepancy.

`alignment` clips movement coverage to the cardiac session. Cardiac segments
join samples up to 10 s apart. An ordered traversal computes the exact
intersection with movement, including internal gaps. Zero intervals also
provide coverage. Windows without records are omitted and relative offsets
retained. Read `unknownMovementSeconds` for total session time without
documented movement data.

Steps or cadence belong to a window only if whole intervals with that
measurement cover the window exactly. A minute with 60 steps cannot be split
into two halves of 30 steps. With 30 s windows, coverage and the global total
remain intact but both local counts are `null`. Per-window `stepSeconds` and
`cadenceSeconds` count only whole assignable intervals.

`comparisons` retains five lags of 0, 15, 30, 60 and 90 s. For movement at t,
it examines heart rate at t + lag without adjusting clocks or selecting a
maximum. Each comparison includes joint seconds and comparable windows.
Windows must be full, consecutive and conflict-free, with complete joint
coverage, at least two cardiac samples and available cadence of the same type.
The median includes the final session sample if it coincides with the last
window endpoint. Counts distinguish changes with matching signs, opposite
signs or at least one stable series. Reported and derived cadence have
separate results. `null` means no comparable transitions. A trend cannot
estimate the probability of activity.

## Provenance and privacy

The operational path assigns P0 separately to each imported source.
It rejects client assurances. `classifyGuarantees` models internal test
hypotheses and has no real verifiers. P1 assumes verified delivery origin.
P2 adds provider authorization and assumes a future adapter has verified
direct retrieval. P3 requires verified origin and integrity since acquisition.
P4 adds freshness and session binding. Any verification failure leaves P0
and preserves the failed state. No level physically identifies the participant.
There are no external adapters.

Reports contain sensitive metrics. Use them only in memory without logging,
persistence or publication. The library cannot prevent callers from saving
results. C1 binds only cardiac samples. The report cannot generally detect
fabricated recordings, shifted recordings or recordings from different people.
The v1 signature, cache and endpoint remain unchanged.

## Tests and measurements

Run from `oracle` with Node 26 and dependencies installed.

```sh
npm run check
npm test
node --permission --allow-fs-read='*' --test --test-isolation=none test/{movement,alignment,consistency,provenance,multimodal}.test.ts
node test/movement-benchmark.ts
```

The benchmark uses three warmups and 20 measurements per stage with a 30 s
window. Stages overlap and must not be added. Alignment takes O(n + m) with
bounded windows and durations. The five lags are fixed. Cardiac analysis
remains O(n log n) and total space is O(n + m). Inputs with 20000 samples
exceed the oracle's admissible duration and exercise its structural limit.
The generator creates contiguous 1 s intervals.

Local measurements used Node 26.14.0, 20000 samples and 14400 intervals.
Latency is in ms and process memory in MiB sampled after each call.

| Stage | p50 | p95 | Mean CPU | RSS | Heap |
|---|---:|---:|---:|---:|---:|
| Cardiac | 19.04 | 21.51 | 22.34 | 222.73 | 75.35 |
| Object validation | 9.58 | 12.31 | 12.67 | 229.11 | 90.57 |
| Decoding and validation | 41.98 | 46.96 | 47.78 | 233.96 | 73.51 |
| Alignment | 0.39 | 0.43 | 0.56 | 233.96 | 28.39 |
| Correspondence at five lags | 4.20 | 4.39 | 4.75 | 233.96 | 54.59 |
| Multimodal object | 36.37 | 39.96 | 41.47 | 233.96 | 66.73 |
| Multimodal with UTF-8 movement | 72.39 | 77.45 | 87.14 | 222.66 | 69.42 |

Serialized movement occupies 1368048 bytes. Token validation adds significant
cost. Revisit the provisional additional 25 ms budget if adding a serialized
path. Memory reflects previous batches and garbage collection. The engine
remains isolated, so measurements exclude concurrent load and HTTP latency.
