// Produce a fresh, minimal upload workspace. Never change the local dev modules.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { domainFor } from "../src/domain.ts";
const [owner, output] = process.argv.slice(2);
if (!output)
  throw Error("Usage: node oracle/tools/stage.ts ADDRESS NEW_DIRECTORY");
const realm = domainFor("onyx", owner).realmPath;
const pkg = "gno.land/p/" + owner + "/pulseattest";
mkdirSync(output, { mode: 0o700 });
writeFileSync(resolve(output, "gnowork.toml"), "# Local staging workspace\n");
for (const [dir, name, old, path] of [
  ["package/pulseattest", "pulseattest", "gno.land/p/example/pulseattest", pkg],
  ["realm/latido", "latido", "gno.land/r/dev/latido", realm],
]) {
  const source = new URL("../../" + dir + "/", import.meta.url);
  const dest = resolve(output, name);
  mkdirSync(dest);
  for (const file of readdirSync(source)) {
    if (
      file !== "gnomod.toml" &&
      (!file.endsWith(".gno") || file.endsWith("_test.gno"))
    )
      continue;
    let text = readFileSync(new URL(file, source), "utf8");
    if (file === "gnomod.toml") {
      if (!text.includes('module = "' + old + '"'))
        throw Error("Unexpected module");
      text = text.replace(/^#.*\n/gm, "").replace(old, path);
    }
    if (file === "proof.gno") {
      if (!text.includes('"gno.land/p/example/pulseattest"'))
        throw Error("Unexpected import");
      text = text.replace(
        '"gno.land/p/example/pulseattest"',
        JSON.stringify(pkg),
      );
    }
    writeFileSync(resolve(dest, file), text, { flag: "wx" });
  }
  console.log(path);
}
