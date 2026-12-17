# FIT · Preliminary offline assessment

This review uses the documentation consulted during 5F-A on 14 December 2026.
This substage involved no new queries or installations. See [FIT activities](https://developer.garmin.com/fit/articles/file-types/activity.html)
and [encoding](https://developer.garmin.com/fit/articles/cookbook/encoding_activity_files.html).
The `decoded-fit-like` family models a hypothetical activity already decoded
into lab units. It does not reproduce binary messages, SDK field names or
guaranteed watch behavior.

## Requirements to validate before accepting data

| Group | Checks |
| --- | --- |
| Header, definitions, file identification | Check version, architecture, sizes, truncation, CRC and limits before allocating memory. A valid CRC cannot prove origin. |
| Activity, session, lap | Select walking or running, identify endpoints, distinguish elapsed time from active timer time and separate multisport sessions. |
| Time records | Distinguish UTC from local time, FIT from Unix epochs, compressed timestamps, seconds and fractions. Detect duplicates, reversals and conflicts. |
| Heart rate | Confirm per-record BPM, invalid values and gaps. Distinguish compressed heart rate messages from ordinary readings. Never mix channels or reconstruct BPM from RR intervals. |
| Steps and cycles | Confirm individual steps or cycles, one or both legs, cumulative or incremental values, endpoints, resets and pauses. A lap total cannot determine the distribution. |
| Cadence | Confirm units, fractional component, scales and interval averages versus instantaneous values. Never automatically double cycles to obtain steps per minute. |
| Timer events | Check start, stop, resume, automatic pauses and discontinuities. Never compress canonical time to remove pauses. |
| Device and extensions | Distinguish watches from external sensors. Ignore uninterpreted developer fields without granting trust. Discard location, identifiers, serial numbers and personal profiles. |

Imported files remain P0. A shared container cannot establish shared capture.
Require synthetic reference samples, truncation tests and limits on messages,
memory and CPU before opening a binary input path. Never log content or
unsanitized errors.

## Candidates for a future F19 audit

1. Garmin's official FIT SDK for JavaScript is the preferred candidate for
   checking the profile, scales, events and compressed fields in Node.
   Review licensing, version, ESM and TypeScript support, invalid values,
   handling of damaged files, resource usage and transitive dependencies.
2. `fit-file-parser` is a community candidate for differential comparison.
   Check for implicit unit or date conversion, dropped messages, session
   grouping and tolerance of CRC errors. Agreement between libraries still
   requires independent reference vectors.
3. Retain decoded synthetic representations. This is the only implemented
   option and supports temporal compatibility tests without interpreting FIT.

Current versions, licenses, maintenance and vulnerabilities remain unverified.
No library has been selected or authorized. Before installation, review
scripts, provenance, package integrity and options for isolated offline
execution. Real files and ambiguous transformations remain out of scope.
