import { expect, it } from "vitest";
import { remoteCommandFailure } from "./remote-errors.js";

it.each([
  ["Authentication failed", "access was denied"],
  ["Repository not found", "not found"],
  ["non-fast-forward", "remote branch has changed"],
  ["Could not resolve host", "connection"],
  ["Operation timed out", "may have completed"],
  ["fatal: unexpected error", "Operation failed."],
])("does not disclose credentials in %s", (error, expected) => {
  const output = error + " https://user:fixture-secret@host.test/repo?token=fixture-secret\u001b[31m";
  const result = remoteCommandFailure(output, "Operation failed.");
  expect(result).toContain(expected);
  expect(result).not.toContain("fixture-secret");
  expect(result).not.toContain("\u001b");
});

it.each([
  ["remote: error: GH001: Large files detected.\nremote: error: File video.mov is 143.20 MB; this exceeds GitHub's file size limit of 100.00 MB", "video.mov is over GitHub's 100 MB limit"],
  ["remote: error: GH006: Protected branch update failed for refs/heads/main.", "protected"],
  ["remote: error: GH013: Repository rule violations found for refs/heads/main.\nremote: - GITHUB PUSH PROTECTION\nremote:   - Push cannot contain secrets", "looks like a secret"],
  ["remote: error: GH013: Repository rule violations found for refs/heads/main.\nremote: - Changes must be made through a pull request.", "Changes must be made through a pull request."],
  ["! [remote rejected] main -> main (refusing to allow an OAuth App to create or update workflow `.github/workflows/ci.yml` without `workflow` scope)", "workflow"],
  ["a pull request for branch \"feature\" into branch \"main\" already exists:\nhttps://github.com/example/repo/pull/3", "already has an open pull request"],
  ["pull request create failed: GraphQL: No commits between main and feature (createPullRequest)", "no commits"],
  ["remote: The build queue is closed today.\n ! [remote rejected] main -> main (pre-receive hook declined)", "The build queue is closed today."],
])("says why the host refused: %s", (output, expected) => {
  const result = remoteCommandFailure(`${output}\nremote: see https://user:fixture-secret@host.test/x?token=fixture-secret\u001b[31m`, "Push failed.");
  expect(result).toContain(expected);
  expect(result).not.toContain("fixture-secret");
  expect(result).not.toContain("\u001b");
});
