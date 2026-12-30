import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { readGitStatus } from "./git.js";

it("tells a folder that is gone from one that was never set", async () => {
  expect((await readGitStatus(path.join(tmpdir(), "capsule-folder-that-moved"))).folderMissing).toBe(true);
  expect((await readGitStatus(undefined)).folderMissing).toBeUndefined();
});
