# Internal BPM analysis · 5B and 5C

From `oracle`, import `analyze` from `./src/evidence/engine.ts` and call
`analyze(session.samples, 30)` with normalized v1 samples. Window sizes are
15, 30 (default) or 60 seconds. This experimental engine runs separately from
`/v1/attest`. It does not award points, sign, persist data or decide admission.
Reports contain potentially sensitive derived heart rate information.
Keep them in memory and out of logs, responses and Git.

## Interpretation

- `available` indicates whether metrics can be calculated. Fewer than two
  samples imply uncertainty. Invalid or non-increasing times, BPM outside
  the integer range 0–300 or more than 20000 samples prevent analysis.
  The caller validates the rest of the document with the existing parser.
- `time` uses seconds from the first sample. Windows are half-open, with
  the final endpoint included in the last window. Empty windows are omitted
  and counted in `emptyWindows`. Offsets locate them without allocating
  memory proportional to elapsed time.
- Estimated coverage sums intervals of up to 10 s inclusive. Longer intervals
  remain entirely unknown. This supports the 4F example independently of
  the 60 s admission limit. The engine never interpolates BPM. It compares
  medians only across consecutive, fully covered windows with at least two
  samples each. `null` denotes missing data.
- Sample distributions use no time weighting. Statistics include the mean,
  extremes, quartiles interpolated at (n−1)p, interquartile range and unscaled
  median absolute deviation. Dense segments can bias overall statistics.
  `changes` uses signed BPM differences and absolute slopes in BPM/s across
  covered intervals. It does not measure HRV.
- With at least 12 differences, the engine flags slopes above Q3 + 3 IQR
  for this series when the change exceeds one BPM. `patterns` counts equal
  pairs and continuous plateaus of at least 60 s. It searches uniformly
  sampled runs for exactly repeating variable blocks of 2–8 samples with
  at least four complete cycles and 12 samples. It keeps the longest run,
  breaking ties by shortest period. `cycles` counts complete sample blocks.
- `anomaly` flags a pattern for review. `uncertainty` indicates missing
  information or ambiguity. `contradiction` identifies a verifiable conflict
  with the schema or the current admission range of 35–220 BPM. Experimental
  indicators may reflect rounding, rhythmic activity, smoothing, transitions
  or recording failures. A lack of alerts cannot establish activity.
  The engine does not assess movement, provenance or identity.

## Reproduce from the oracle directory

```sh
npm run check
npm test
node --permission --allow-fs-read='*' --test --test-isolation=none test/temporal.test.ts test/anomalies.test.ts
node test/evidence-benchmark.ts
node test/benchmark.ts
```

The internal benchmark uses 3 warmups and 20 measurements per combination.
Uniform alternation, a deterministic irregular series and samples every 60 s
exercise different classification and window costs. Cases with 20000 samples
test structural limits and exceed the four-hour admission limit. Sampled RSS
and heap peaks cover the entire process. The 4F benchmark measures a separate
path including Hono, parsing and signing. Compare medians to estimate scale.
Adding percentiles does not yield observed latency. Analysis uses O(n) memory
and O(n log n) time for quantile sorting. The seven periodicity lags take
linear time.
