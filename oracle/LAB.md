# Synthetic acquisition and statistics lab · 5F-B / 5F-C.1

Experimental local research only. Never supply real sessions. The lab accepts
a closed simulation configuration. It has no file reader, consent handling,
providers, persistence, credentials, HTTP, signing or realm connection.
Intermediate objects from `generate` and `adapt` contain ephemeral synthetic data.
Internal stages assume generator objects without getters or proxies. Never expose
them as external validators. Use `inspect`, `study` and `resolutionStudy` in
internal tools. Their outputs contain only categories and aggregates.

## Representations

`Scenario` starts from `baseline` and accepts only the following dimensions.
Generator limits apply to the lab. Unix seconds start at zero for reproducibility.
The admission clock corresponds to the end of the simulation.

| Field | Meaning |
| --- | --- |
| family | watch, band or decoded-fit-like. Labels define strata without emulating real devices |
| modality | walking or running, respectively 2 or 3 synthetic steps per second of interval |
| durationSeconds | 600 to 14400 in multiples of 60 |
| heart | one every second, five every five seconds, changes only when values change, constant without variation or fractional-bpm with an extra half unit |
| movement | increments per interval, measured zero, known cumulative counter, unknown-counter without a contract, mean in thousandths of a step per minute or instant for a point reading |
| intervalSeconds | 1, 5, 30 or 60. Observations arrive at the end of each half-open interval. For instant, only the endpoint value is known |
| shiftSeconds | Integer from −29 to 29 applied when generating movement. No clock adjustment to optimize correlation |
| fractionalTime | Adds half a second, incompatible without an authorized rule |
| overlap | A second source overlaps the first interval |
| pause | Omits heart rate readings in [240,300) and discards entire intervals touching the interior of the pause. The simulated counter remains frozen throughout the resulting gap |
| reset | Counters only. A new epoch starts with an explicit reset to zero at the start of the interval at 360 plus the offset |

The generator changes BPM in 15 s steps. Condensed reporting omits repeated
readings. Gaps remain empty. At 1 Hz, 14401 samples include both endpoints.
The v1 structural limit of 20000 samples cannot fit into four hours with
strictly increasing whole-second timestamps.

## Adaptation and compatibility

Integer times remain intact and appear in UTC (`utc_seconds`). The adapter
marks pause omissions as `pause_omission`. It subtracts counter values only
with known origin, initial zero, endpoints, continuity and pause semantics
(`counter_deltas`). An epoch change requires a matching event (`explicit_reset`).
A decrease without an event is a conflict. The adapter never extrapolates,
redistributes, interpolates, rounds, reconciles or converts instantaneous cadence.
Movement distinguishes `null` from zero. A fixed synthetic identity satisfies
the local session schema and never leaves the lab.

The lab applies `parseSession` and `parseMovement`. For adapted inputs it
measures with `analyzeMultimodal` and separately calls `evaluateEvidence`.
This repeats analysis and validation to preserve the existing policy.
All sources are P0. Unexpected sufficiency or technical errors stop the study.
Neither counts as a negative result.

| Status | Interpretation |
| --- | --- |
| structural_conflict | Overlap, decreasing counter without reset or structurally invalid record |
| unauthorized_transformation | Fractional times or BPM would require changes |
| unknown_semantics | Unverified interval mean or missing counter assurances |
| insufficient_resolution | No comparable windows |
| partially_compatible | Some windows are comparable but joint coverage is incomplete or a full window cannot be compared |
| compatible | Complete joint coverage and all full windows comparable |

The report gives the first adaptation obstacle, checking overlap, fractions
and semantics first. Failed adaptation leaves metrics and outcome `null`.
Technical classification is descriptive and applies no acceptance thresholds.
A constant series can be compatible and still receive `rejected`.

Measurements include cardiac, movement and joint seconds, duration, full
windows and direct 5D pairs. Divide times by duration for proportions.
Losses count full windows with complete joint coverage, at least two samples,
no conflict and no usable cadence. An interval longer than the window
(`aggregationLoss`) takes precedence over a shorter or equal interval crossing
a boundary (`alignmentLoss`). Gaps do not count toward these losses. Global
step totals never establish activity. `compareWindows` and `resolutionStudy`
compare only resolution at 15, 30 and 60 seconds. Windows and seconds sum
by profile, giving longer sessions more weight in time totals. There are no
alternative decisions or threshold changes. F18 remains pending.

## Statistics

`Trial` pairs a configuration with a reference defined before evaluation.
`observed` means simulated activity, `negative` a synthetic control and
`adversarial` a controlled test. Labels affect neither generator nor policy.
`study` produces an overall table and six strata crossing family and modality.
`aggregate` tests the arithmetic of all three columns using fictional categorical
observations for counts. It assigns no provenance and never simulates P4.
The 10000-row limit is a logical maximum, independent of CPU budget.

Each row includes `sufficient_evidence`, `insufficient_evidence` and `rejected`,
plus the sum of the last two (`withoutAcceptance`). Each cell reports count,
row denominator, fraction and a two-sided 95% Wilson interval without
continuity correction. For x successes in n cases, p=x/n and
z=1.959963984540054, center=(x+z²/2)/(n+z²) and
radius=z·√(x·(1−p)+z²/4)/(n+z²). When n=0, rate and interval are `null`.

`uncertain` and `unusable` have separate counts. Adaptation failures are also
unusable. `excluded` counts the union once. Report exclusions alongside rates
conditional on usable cases.

Correlated synthetic cases are dependent. Wilson intervals test instrumentation
under a binomial model. These simulations cannot establish real rates of fraud,
authenticity, sensitivity or specificity. Zero acceptances under P0 follow
from policy.

## Run from the oracle directory

```sh
npm run check
node --permission --allow-fs-read='*' --test --test-isolation=none test/lab*.test.ts
node --permission --allow-fs-read='*' test/lab-benchmark.ts
node --permission --allow-fs-read='*' --test --test-isolation=none --test-skip-pattern='^(HTTP signing|HTTP rejects|malformed JSON|exact numbers|lost response|retrieve valid results|capacity and eviction|count actual Ed25519)' test/*.test.ts
```

The last command excludes eight earlier tests that generate signatures.
The benchmark prints nearest-rank p50 and p95 in milliseconds with four
warmups and thirty runs per stage. It reuses prepared inputs. Compatibility
report timing excludes serialization. Aggregation of 10000 rows is measured
separately from scenario evaluation.
