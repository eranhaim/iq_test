import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { config } from "./config.js";
import { migrate } from "./db.js";

await migrate();
serve({ fetch: app.fetch, port: config.port }, ({ port }) =>
  console.log(`IQSona API listening on :${port}`),
);
