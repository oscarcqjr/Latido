import { readFileSync } from "node:fs";
const vector = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        "../../docs/protocol/" + name + "-v1.vector.json",
        import.meta.url,
      ),
      "utf8",
    ),
  );
const sv = vector("session"),
  av = vector("attestation");
const user: string = av.shouldVerify[0].fields.user;
const now = Math.floor(Date.now() / 1000);
const iso = (n: number) => new Date(n * 1000).toISOString().replace(".000", "");
function session(duration = 600, step = 10, end = now) {
  const samples = Array.from(
    { length: Math.ceil(duration / step) + 1 },
    (_, i) => ({
      t: iso(Math.min(end, end - duration + i * step)),
      bpm: 80 + (i % 2),
    }),
  );
  return {
    version: 1,
    user,
    challengeId: "demo",
    source: { device: "synthetic", app: "", manualEntry: false },
    start: samples[0].t,
    end: samples.at(-1)!.t,
    samples,
  };
}
function xml(times = session().samples.map((s) => s.t)) {
  return (
    '<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Activities><Activity><Lap><TriggerMethod>Manual</TriggerMethod><Track>' +
    times
      .map(
        (t, i) =>
          "<Trackpoint><Time>" +
          t +
          "</Time><HeartRateBpm><Value>" +
          (80 + (i % 2)) +
          "</Value></HeartRateBpm></Trackpoint>",
      )
      .join("") +
    '</Track></Lap><Creator xsi:type="Device_t"><Name>synthetic</Name></Creator></Activity></Activities></TrainingCenterDatabase>'
  );
}
export { session, xml, iso, now, user, av, sv };
