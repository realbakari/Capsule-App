import { readFileSync } from "node:fs";
import { writeFileAtomic } from "@capsule/filesystem";

/*
 * Share links carry the listener's address, and they outlive a restart (the
 * grants are in the database). A fresh random port on every launch broke each
 * one, so the listener asks for the port it had last time and only takes a
 * new one when something else now holds it.
 */
export async function startOnRememberedPort<T extends { port: number }>(
  file: string,
  start: (port: number | undefined) => Promise<T>,
): Promise<T> {
  const remembered = readPort(file);
  let handle: T;
  try {
    handle = await start(remembered);
  } catch (error) {
    if (remembered === undefined || (error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    handle = await start(undefined);
  }
  if (handle.port !== remembered) {
    try {
      // Whole or not at all: half a number would be another port, and every link already shared would point at it.
      writeFileAtomic(file, `${handle.port}\n`);
    } catch {
      // Unremembered, the next launch picks a new port; this one still works.
    }
  }
  return handle;
}

function readPort(file: string): number | undefined {
  try {
    const port = Number(readFileSync(file, "utf8").trim());
    return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : undefined;
  } catch {
    return undefined;
  }
}
