import { expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { AppleGit, appleGit } from "./apple-git.js";
import { readGitStatus } from "./git.js";

it("never starts Apple's stand-in for Git while the developer tools are missing, and notices when they arrive", async () => {
  let now = 0;
  let installed = false;
  const ask = vi.fn(async () => installed);
  const git = new AppleGit({ platform: "darwin", now: () => now, find: () => "/usr/bin/git", ask });
  expect(await Promise.all([git.missing(), git.missing(), git.missing()])).toEqual([true, true, true]);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(git.ready).toBe(false);
  installed = true;
  now = 6_000;
  expect(await git.missing()).toBe(false);
  expect(git.ready).toBe(true);
  now = 60_000;
  await git.missing();
  expect(ask).toHaveBeenCalledTimes(2);
});

it("asks nothing for a Git of the person's own, no Git at all, or another system", async () => {
  const ask = vi.fn(async () => false);
  for (const git of [new AppleGit({ platform: "darwin", find: () => "/opt/homebrew/bin/git", ask }), new AppleGit({ platform: "darwin", find: () => undefined, ask }), new AppleGit({ platform: "linux", ask })]) {
    expect(await git.missing()).toBe(false);
  }
  expect(ask).not.toHaveBeenCalled();
});

it("says Git is missing rather than calling the folder one without Git", async () => {
  vi.spyOn(appleGit, "ready", "get").mockReturnValue(false);
  const missing = vi.spyOn(appleGit, "missing").mockResolvedValue(true);
  expect(await readGitStatus(tmpdir())).toMatchObject({ available: false, isRepo: false });
  missing.mockResolvedValue(false);
  expect(await readGitStatus(tmpdir())).toMatchObject({ available: true, isRepo: false });
  vi.restoreAllMocks();
});
