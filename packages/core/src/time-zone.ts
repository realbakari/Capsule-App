import { readlinkSync } from "node:fs";

/** What names the computer's time zone, or undefined where nothing on disk does (Windows). */
function hostZone(): string | undefined {
  try { return readlinkSync("/etc/localtime"); } catch { return undefined; }
}

let seen = hostZone();

/**
 * Takes up the computer's time zone after it changed. Node reads the zone once
 * and keeps it, so a schedule set for nine would go on running at nine where
 * the computer used to be. Node reads it again when TZ changes: setting and
 * removing it does that and leaves the environment as it was.
 */
export function refreshTimeZone(env: NodeJS.ProcessEnv = process.env, zone: () => string | undefined = hostZone): boolean {
  // A zone chosen in the environment stands.
  if (env.TZ !== undefined) return false;
  const now = zone();
  if (now !== undefined && now === seen) return false;
  seen = now;
  env.TZ = "UTC";
  delete env.TZ;
  return true;
}
