import { fileURLToPath } from "node:url";
import { startServer } from "./hub.js";

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? "127.0.0.1";
const dbPath =
  process.env.CAPSA_DB ?? process.env.BIG25_DB ?? fileURLToPath(new URL("../data/profiles.sqlite", import.meta.url));
const running = await startServer({ port, host, dbPath });
console.log(`Capsa listening on ${host}:${running.port}`);
