import { SaxesParser } from "saxes";
import { parseSession, reject, unix } from "./session.ts";

const ns = "http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2";
const xsi = "http://www.w3.org/2001/XMLSchema-instance";
const activity = "TrainingCenterDatabase/Activities/Activity";
const point = activity + "/Lap/Track/Trackpoint";
const creator = activity + "/Creator";
const time = point + "/Time",
  rate = point + "/HeartRateBpm/Value";
export function truncate(raw: string) {
  const t = raw.replace(/\.\d+Z$/, "Z");
  unix(t);
  return t;
}
// Perfil TCX v2 acotado. El disparador de vuelta no declara el origen de las muestras.
export function parseTcx(
  xml: string,
  user: string | undefined,
  challengeId: string | undefined,
) {
  const parser = new SaxesParser({ xmlns: true });
  const samples: { t: string; bpm: number }[] = [];
  const stack: string[] = [];
  let activities = 0,
    creators = 0,
    count = 0,
    device: string | undefined,
    t: string | undefined,
    bpm: number | undefined;
  let content = "";
  let heartRateSeen = false;
  const leaves = [time, rate, creator + "/Name"];
  const invalid = (): never => reject("invalid_tcx");
  parser.on("doctype", invalid);
  parser.on("error", invalid);
  parser.on("cdata", invalid);
  parser.on("processinginstruction", invalid);
  parser.on("xmldecl", (d) => {
    if (d.encoding && d.encoding.toLowerCase() !== "utf-8") invalid();
  });
  let attributes = 0;
  parser.on("opentagstart", (tag) => {
    attributes = 0;
    if (
      ++count > 120000 ||
      stack.length >= 24 ||
      leaves.includes(stack.join("/")) ||
      tag.name.length - tag.name.indexOf(":") - 1 > 100
    )
      invalid();
  });
  parser.on("attribute", () => {
    if (++attributes > 32) invalid();
  });
  parser.on("opentag", (tag) => {
    stack.push(tag.uri === ns ? tag.local : "#");
    const path = stack.join("/");
    if (stack.length === 1 && path !== "TrainingCenterDatabase") invalid();
    if (
      ["Activity", "Trackpoint", "Creator", "HeartRateBpm"].includes(
        tag.local,
      ) &&
      ![activity, point, creator, point + "/HeartRateBpm"].includes(path)
    )
      invalid();
    if (path === activity && ++activities > 1) invalid();
    if (path === creator) {
      const type = Object.values(tag.attributes).find(
        (a) => a.uri === xsi && a.local === "type",
      )?.value;
      if (
        ++creators > 1 ||
        !type ||
        !/^([\w.-]+:)?Device_t$/.test(type) ||
        parser.resolve(type.includes(":") ? type.split(":")[0] : "") !== ns
      )
        reject("unknown_source");
    }
    if (path === point) {
      if (samples.length >= 20000) invalid();
      heartRateSeen = false;
      t = undefined;
      bpm = undefined;
    }
    if (path === point + "/HeartRateBpm") {
      if (heartRateSeen) invalid();
      heartRateSeen = true;
    }
    content = "";
  });
  parser.on("text", (v) => {
    if (leaves.includes(stack.join("/"))) {
      content += v;
      if (content.length > 800) invalid();
    }
  });
  parser.on("closetag", () => {
    const path = stack.join("/");
    if (path === time) {
      if (t !== undefined) invalid();
      t = truncate(content);
    }
    if (path === rate) {
      if (bpm !== undefined || !/^\d{1,3}$/.test(content)) invalid();
      bpm = Number(content);
    }
    if (path === creator + "/Name") {
      if (device !== undefined) invalid();
      device = content;
    }
    if (path === point) {
      if (t === undefined || bpm === undefined) return invalid();
      samples.push({ t, bpm });
    }
    stack.pop();
  });
  parser.write(xml).close();
  if (!device) reject("unknown_source");
  return parseSession(
    {
      version: 1,
      user,
      challengeId,
      source: { device, app: "", manualEntry: null },
      samples,
      start: samples[0]?.t,
      end: samples.at(-1)?.t,
    },
    "tcx",
  );
}
