import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcess, spawn } from "node:child_process";
import { expect, it } from "vitest";
import { isRecording, startRecording, stopRecording } from "./recording.js";

const UDID = "1F0BAB41-6C6A-48F4-8D60-A0FA315A06B7";

function recorder(): { start: typeof spawn; child: ChildProcess } {
  const child = Object.assign(new EventEmitter(), { stderr: new PassThrough(), pid: undefined }) as unknown as ChildProcess;
  return { child, start: (() => child) as unknown as typeof spawn };
}

it("says why a recording could not start, and lets another one begin", async () => {
  const { child, start } = recorder();
  const starting = startRecording(UDID, "/nowhere/clip.mp4", start);
  expect(isRecording(UDID)).toBe(true);
  child.stderr!.emit("data", Buffer.from("An error was encountered.\nThis device is not booted.\n"));
  child.emit("exit", 1);
  await expect(starting).rejects.toThrow("The recording could not start: This device is not booted.");
  expect(isRecording(UDID)).toBe(false);
});

it("does not call a recording saved when there is no file", async () => {
  const { child, start } = recorder();
  await startRecording(UDID, "/nowhere/clip.mp4", start);
  const stopping = stopRecording(UDID);
  child.emit("exit", 0);
  await expect(stopping).rejects.toThrow("Nothing was recorded");
});
