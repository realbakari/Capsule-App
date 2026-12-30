import { spawn, type ChildProcess } from "node:child_process";
import crossSpawn from "cross-spawn";

// Handles PATH/PATHEXT and npm's .cmd shims without passing unescaped arguments
// through shell:true. Callers still own cwd, environment, output and lifetime.
// The pinned package patch also escapes global batch wrappers on their second
// parsing pass. Native Windows argv tests cover both global and local shims.
export const spawnCommand = crossSpawn;
export const spawnCommandSync = crossSpawn.sync;

/** Only terminate a child captured at spawn time, never a process name. */
export function stopChild(child: ChildProcess, signal: NodeJS.Signals = "SIGTERM", group = false): void {
  if (!child.pid) return;
  // A detached POSIX group can outlive its leader while tools still hold its
  // pipes. Callers must capture this child themselves and request group cleanup.
  const ownedGroup = group && process.platform !== "win32";
  if (!ownedGroup && (child.exitCode !== null || child.signalCode !== null)) return;
  if (process.platform === "win32") {
    // A .cmd wrapper owns the CLI beneath it. Killing just cmd.exe leaks the
    // agent. /T follows this captured PID's children; /F is needed for consoles.
    const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    killer.on("error", () => { child.kill(); });
    return;
  }
  try {
    if (group) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch { /* The owned child already exited. */ }
}

/**
 * The child is gone, but a dev server or wrapper it started may not be. What is
 * left of its group has until the deadline to stop, then is killed. The group
 * keeps its id while anything is in it, so one found alive is never someone else's.
 */
export async function endLeftovers(child: ChildProcess, deadline: number): Promise<void> {
  if (process.platform === "win32" || !child.pid) return;
  const group = -child.pid;
  const occupied = () => { try { process.kill(group, 0); return true; } catch { return false; } };
  while (occupied()) {
    if (Date.now() >= deadline) { stopChild(child, "SIGKILL", true); return; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
