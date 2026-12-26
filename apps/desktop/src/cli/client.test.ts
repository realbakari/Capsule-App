import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const launched = vi.hoisted(() => [] as string[][]);
vi.mock("node:child_process", () => ({ execFile: (_file: string, args: string[], done: (error: Error) => void) => { launched.push(args); done(new Error("Not opened in a test.")); } }));

import { reach } from "./client.js";

const { execPath, platform } = process;
let profile = "";
afterEach(() => {
  process.execPath = execPath;
  Object.defineProperty(process, "platform", { value: platform });
  rmSync(profile, { recursive: true, force: true });
});

it("opens Capsule for a new command, but not to get back to one that was quit", async () => {
  profile = mkdtempSync(path.join(tmpdir(), "capsule-reach-"));
  process.execPath = "/Applications/Capsule.app/Contents/MacOS/Capsule";
  Object.defineProperty(process, "platform", { value: "darwin" });
  await expect(reach(profile, { events: true, reconnect: true })).rejects.toThrow("Capsule is not running.");
  expect(launched).toEqual([]);
  await expect(reach(profile, { events: true })).rejects.toThrow("could not be opened");
  expect(launched).toEqual([["-g", "-a", "/Applications/Capsule.app"]]);
});
