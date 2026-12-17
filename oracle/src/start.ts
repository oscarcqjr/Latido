import { serve } from "@hono/node-server";
import { createOracle } from "./service.ts";
if (process.env.NODE_ENV === "production") throw Error("Local development only");
const app = createOracle({
  profile: process.env.LATIDO_PROFILE,
  deployer: process.env.LATIDO_DEPLOYER,
});
const server = serve(
  {
    fetch: app.fetch,
    hostname: "127.0.0.1",
    port: process.argv.includes("--ephemeral") ? 0 : 8787,
  },
  ({ port }) => console.log(port),
);
server.maxConnections = 12;
server.setTimeout(15000);
const cleanup = setInterval(app.purge, 1000);
cleanup.unref();
server.once("close", () => clearInterval(cleanup));
