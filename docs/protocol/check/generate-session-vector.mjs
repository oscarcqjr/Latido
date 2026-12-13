// Generates ../session-v1.vector.json (deterministic: no keys, no randomness).
// All sessions are SYNTHETIC test data, not real biometric recordings.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeSessionHash, sessionHashPreimage, truncateToSecond, normalizeTimes, timestampProblems, bech32Encode } from './lib.mjs';
import { createHash } from 'node:crypto';

const OUT = fileURLToPath(new URL('../session-v1.vector.json', import.meta.url));
const user = bech32Encode('g', createHash('sha256').update('latido-test-vector-user').digest().subarray(0, 20));
const iso = (base, sec) => new Date(Date.parse(base) + sec * 1000).toISOString().slice(0, 19) + 'Z';

function session(name, bpms, stepSec) {
  const start = '2026-12-13T07:02:10Z';
  const samples = bpms.map((bpm, i) => ({ t: iso(start, i * stepSec), bpm }));
  return {
    name,
    session: {
      version: 1, user, challengeId: 'cardio-30',
      source: { device: 'Synthetic Test Watch', app: 'synthetic-test', manualEntry: false },
      start: samples[0].t, end: samples[samples.length - 1].t, samples,
    },
  };
}
const sessions = [
  session('minimal_two_samples', [82, 84], 5),
  session('synthetic_twelve_samples', [82, 84, 90, 97, 105, 112, 118, 121, 119, 124, 128, 126], 5),
].map((c) => ({ ...c, preimage: sessionHashPreimage(c.session), sessionHash: computeSessionHash(c.session) }));

const base = sessions[1].session;
const withSamples = (samples) => ({ ...base, start: samples[0].t, end: samples[samples.length - 1].t, samples });
const coherence = {
  valid: [{ name: 'base', session: base }],
  invalid: [
    { name: 'start_differs_from_first_sample', session: { ...base, start: iso(base.start, -5) } },
    { name: 'end_differs_from_last_sample', session: { ...base, end: iso(base.end, 5) } },
    { name: 'duplicate_timestamp', session: withSamples([base.samples[0], { ...base.samples[1], t: base.samples[0].t }, ...base.samples.slice(2)]) },
    { name: 'timestamps_going_backwards', session: withSamples([base.samples[0], base.samples[2], base.samples[1], ...base.samples.slice(3)]) },
    { name: 'impossible_calendar_date', session: { ...base, start: '2026-02-30T07:02:10Z', samples: [{ ...base.samples[0], t: '2026-02-30T07:02:10Z' }, ...base.samples.slice(1)] } },
  ].map((c) => ({ ...c, expected: ['bad_timestamps'] })),
};
for (const c of coherence.valid) if (timestampProblems(c.session).length) throw new Error('valid case is not valid: ' + c.name);
for (const c of coherence.invalid) if (!timestampProblems(c.session).length) throw new Error('invalid case is valid: ' + c.name);

const normalization = {
  truncate: [
    ['2026-12-13T07:02:10Z', '2026-12-13T07:02:10Z'],
    ['2026-12-13T07:02:10.000Z', '2026-12-13T07:02:10Z'],
    ['2026-12-13T07:02:10.999Z', '2026-12-13T07:02:10Z'],
    ['2026-12-13T07:02:10.123456789Z', '2026-12-13T07:02:10Z'],
    ['2026-12-13T07:02:10.5+00:00', null],
    ['2026-12-13T07:02:10.Z', null],
    ['2026-02-30T07:02:10.500Z', null],
  ].map(([raw, expected]) => ({ raw, expected })),
  sequences: [
    { name: 'user_example_duplicate_after_truncation', raw: ['2026-12-13T12:30:15.200Z', '2026-12-13T12:30:15.800Z'], expected: { ok: false, reason: 'duplicate_after_truncation', index: 1 } },
    { name: 'fractions_but_distinct_seconds', raw: ['2026-12-13T12:30:15.800Z', '2026-12-13T12:30:16.100Z'], expected: { ok: true, times: ['2026-12-13T12:30:15Z', '2026-12-13T12:30:16Z'] } },
    { name: 'going_backwards', raw: ['2026-12-13T12:30:16.000Z', '2026-12-13T12:30:15.000Z'], expected: { ok: false, reason: 'not_increasing', index: 1 } },
    { name: 'unparseable_entry', raw: ['2026-12-13T12:30:15Z', 'not-a-date'], expected: { ok: false, reason: 'unparseable_timestamp', index: 1 } },
  ],
};
for (const c of normalization.truncate) if (truncateToSecond(c.raw) !== c.expected) throw new Error('truncate case disagrees: ' + c.raw);
for (const c of normalization.sequences) if (JSON.stringify(normalizeTimes(c.raw)) !== JSON.stringify(c.expected)) throw new Error('sequence case disagrees: ' + c.name);

const vector = {
  vectorVersion: 1,
  warning: 'Synthetic test data only. No real heart-rate recordings.',
  sessionHashSpec: 'sha256( "latido:session:v1\\n" + startUnix + "\\n" + endUnix + "\\n" + for each sample: tUnix + "," + bpm + "\\n" ), lowercase hex. Excludes user, challengeId and source.*',
  sessionHash: sessions,
  coherence,
  normalization,
};
const json = JSON.stringify(vector, null, 2).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
writeFileSync(OUT, json + '\n');
console.log('wrote', OUT);
sessions.forEach((s) => console.log(' ', s.name, s.sessionHash));
