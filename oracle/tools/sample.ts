import { domainFor } from "../src/domain.ts";
const user = process.argv[2];
domainFor("onyx", user);
const end = Math.floor(Date.now() / 1000);
const samples = Array.from({ length: 61 }, (_, i) => ({
  t: new Date((end - 600 + i * 10) * 1000).toISOString().replace(".000", ""),
  bpm: 80 + Math.floor(i / 3),
}));
console.log(
  JSON.stringify({
    version: 1,
    user,
    challengeId: "heart-demo",
    source: { device: "synthetic", app: "LATIDO demo", manualEntry: false },
    start: samples[0].t,
    end: samples.at(-1)!.t,
    samples,
  }),
);
