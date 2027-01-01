// Runs the relay on a server of its own. docs/internals/relay.md says how it is set up and what it may see.
import console from "node:console";
import { readFileSync } from "node:fs";
import process from "node:process";
import { startRelay } from "../src/relay.ts";

const { PORT = "8080", RELAY_KEY, RELAY_CERT } = process.env;
const relay = await startRelay({
  port: Number(PORT),
  // Without them, whatever stands in front has to end TLS and pass plain TCP on.
  ...(RELAY_KEY && RELAY_CERT ? { tls: { key: readFileSync(RELAY_KEY), cert: readFileSync(RELAY_CERT) } } : {}),
});
console.log(`The relay is listening on ${relay.port}.`);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void relay.stop().then(() => process.exit(0)));
