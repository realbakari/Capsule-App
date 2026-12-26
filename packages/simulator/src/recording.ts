import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { stopChild } from "@capsule/process";
import { assertUdid } from "./simctl.js";

/**
 * Screen recording through `simctl io recordVideo`. The recorder is a child
 * this process owns until Stop sends it an interrupt, which is how `simctl`
 * finishes the file. One recording per device.
 */

interface Recording {
  child: ChildProcess;
  file: string;
  startedAt: number;
  exited: Promise<number | null>;
}

const recordings = new Map<string, Recording>();

export function isRecording(udid: string): boolean {
  return recordings.has(udid);
}

/** A recorder that cannot start gives up well within this. */
const SETTLE_MS = 700;

export async function startRecording(udid: string, file: string, start: typeof spawn = spawn): Promise<void> {
  const id = assertUdid(udid);
  if (recordings.has(id)) throw new Error("This simulator is already being recorded.");
  const child = start("xcrun", ["simctl", "io", id, "recordVideo", "--codec=h264", "--force", file], { stdio: ["ignore", "ignore", "pipe"] });
  let said = "";
  child.stderr?.on("data", (chunk: Buffer) => { said = `${said}${String(chunk)}`.slice(-2_000); });
  const exited = new Promise<number | null>((resolve) => { child.on("exit", (code) => resolve(code)); child.on("error", () => resolve(null)); });
  recordings.set(id, { child, file, startedAt: Date.now(), exited });
  void exited.then(() => { if (recordings.get(id)?.child === child) recordings.delete(id); });
  const ended = await Promise.race([exited.then(() => true), new Promise<false>((resolve) => { setTimeout(() => resolve(false), SETTLE_MS); })]);
  if (ended) throw new Error(`The recording could not start${said.trim() ? `: ${said.trim().split("\n").at(-1)}` : ". Check that the simulator is booted."}`);
}

/** Resolves with the file once `simctl` has finished writing it. */
export async function stopRecording(udid: string): Promise<string> {
  const id = assertUdid(udid);
  const recording = recordings.get(id);
  if (!recording) throw new Error("This simulator is not being recorded.");
  recordings.delete(id);
  stopChild(recording.child, "SIGINT");
  const timer = setTimeout(() => stopChild(recording.child, "SIGKILL"), 15_000);
  await recording.exited;
  clearTimeout(timer);
  if (!existsSync(recording.file)) throw new Error("Nothing was recorded. The simulator may have stopped before the first frame.");
  return recording.file;
}

export function stopAllRecordings(): void {
  for (const udid of [...recordings.keys()]) void stopRecording(udid).catch(() => undefined);
}
