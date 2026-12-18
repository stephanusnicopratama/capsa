import { fileURLToPath } from "node:url";
import { startServer } from "./hub.js";

const onFly = Boolean(process.env.FLY_APP_NAME);
const port = Number(process.env.PORT ?? (onFly ? 8080 : 8787));
const host = process.env.HOST ?? (onFly ? "0.0.0.0" : "127.0.0.1");
const dbPath =
  process.env.CAPSA_DB ?? process.env.BIG25_DB ?? fileURLToPath(new URL("../data/profiles.sqlite", import.meta.url));
const running = await startServer({ port, host, dbPath });
console.log(`Capsa listening on ${host}:${running.port}`);
