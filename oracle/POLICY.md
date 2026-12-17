# Experimental evidence policy 5E

`latido-evidence-policy/0.1.0` interprets v1 analysis indicators in memory.
Use it only for local research with synthetic data. Reports never authorize
signatures, score people or prove physical activity.

## Inputs and trust boundary

The only integration entry point is `evaluateEvidence(input, movement, nowSeconds, format)`.
It accepts an object normalized by the v1 parsers, optional 5D movement data
(object, text or bytes), an integer Unix clock in seconds and an internal
format of `json` by default or `tcx` for TCX parser output. Use stable data
objects without getters or proxies. The adapter controls format and clock.
Transport checks and validation of original numeric tokens remain necessary.
Never expose this function as an HTTP route.

The policy calls `parseSession` and `evaluate` directly to reuse their filters.
It retains the first admission rejection and also checks movement structure.
Rejection skips further analysis and leaves unevaluated requirements unknown.
Recording quality adds no trust. Admissible inputs go through `analyzeMultimodal`.
Validating movement twice allows exact interval lookups without changing the
5D contract. The multimodal report is discarded.

## Results and precedence

`ok: false` returns only `invalid_clock` or `analysis_failed` without a decision.
`ok: true` includes a `PolicyReportV1` with report, analysis and policy versions,
experimental mode, result, requirements, primary reason and catalog reasons
with category, effect, references and explanation. It excludes inputs, times,
identifiers, hashes and individual counts. The catalog fixes the order and
removes duplicates. Reasons can reveal qualitative characteristics of the
recording. Keep them internal and ephemeral.

1. **rejected** applies to incompatible structure, failed mandatory verification,
   contradicted binding or rejection under current admission rules. A rule
   violation implies nothing about intent.
2. **insufficient_evidence** applies when any requirement is `unsatisfied` or
   `unknown` or an explicit block exists. Warnings alone do not block.
3. **sufficient_evidence** requires every requirement to be `satisfied` with
   no blocks or rejections. Only simulated lab assumptions can reach this state.

Both imported sources are P0. A missing source remains unknown.
Matching signals and metadata cannot raise provenance. Each signal would need
individual P4 under 5D (origin, integrity, freshness and session binding) plus
independent verification of shared capture. Two individual bindings cannot
establish that relationship. No real verifier exists. The `decide` reducer
operates on abstract internal states and provides neither verification nor
authorization. Only tests map hypothetical assurances to higher states.
Never accept client-supplied states or reports.

## Indicators

- Use 30 s windows from the start at zero lag. Secondary lags are descriptive.
  Joint coverage must reach at least 80% of the full duration, including
  observed zeros. Gaps over 10 s have no imputed heart rate coverage.
- Require at least 12 full windows with complete joint coverage, no conflict,
  at least two samples and available derived or reported cadence. Require six
  or more contiguous transitions in one channel without combining channels.
- Positive comparable windows must cover at least 50% of total duration.
  Any step or positive reported cadence in a complete channel suffices.
  Check before rounding. This measures the duration of windows containing
  evidence. A single step can mark a whole window, so the result cannot
  measure active time. Never prorate, include outside totals or extrapolate
  the final partial window. Percentage comparisons use exact integer products.
- Exact periodicity detected by 5C blocks sufficiency experimentally.
  Partial plateaus, unusual changes, gaps and local conflicts trigger warnings.
  Quantization, pauses, slow sensors and aggregation can cause these patterns.
  Jointly fabricated signals can meet every temporal criterion.
  The thresholds lack scientific validation.

## Pending transition

C1 and the v1 signed message do not bind movement, provenance or policy
version. The current cache still follows ORA-05. The test simulation uses
fictional labels to distinguish evaluation identity, evidence, domain,
profile, version and key epoch. It implements neither fingerprints nor
revocation. Invalidating an entry leaves delivered signatures valid.
Future activation would require one issuance gate, retirement of old routes
and in-flight requests, continued blocking by C1 and coordinated key rotation
or waiting for verified on-chain expiration. O1–O11 remain pending.

## Reproduce from the oracle directory

```sh
npm run check
npm test
node --permission --allow-fs-read='*' --test --test-isolation=none test/policy-*.test.ts
node test/policy-benchmark.ts
```

The benchmark uses synthetic objects, five warmups and 40 measurements per
stage. It prints size, stage and nearest-rank p50/p95 in ms. Base measures
5D. Pure measures requirements and decision with prepared analysis and
intervals. Full includes validation and admission without transport. Added
cost includes repeated validation. Requirement processing is linear in
windows and intervals. At 20000 samples one second apart, full rejects
on duration before 5D. The admissible maximum at 1 Hz is 14401 samples
with 14400 intervals. Do not extrapolate to concurrent traffic.
