import { execFile } from "node:child_process";
import type { ToolStatus } from "@capsule/shared";
import { appleGit } from "./apple-git.js";

/**
 * What source-control tooling is present on this machine.
 *
 * Capsule reports only the tools it actually uses: git for everything, and the
 * GitHub CLI for pull requests. Listing providers it has no integration for
 * would tell someone to install a tool Capsule would then ignore.
 */

/**
 * Pull a version out of a tool's banner.
 *
 * Both write "<name> version X.Y.Z (extra)", and the extra part differs per
 * install — "(Apple Git-155)" against a release date — so only the number is
 * taken. Returns undefined rather than the raw line when there is no number,
 * because a version field showing a whole sentence is worse than an empty one.
 */
export function parseToolVersion(output: string): string | undefined {
  const match = /\bversion\s+v?(\d+(?:\.\d+)*)/i.exec(output);
  return match?.[1];
}

/**
 * The account `gh auth status` reports. Its output is human prose across
 * several lines, so this looks for the one shape it has committed to.
 */
export function parseGhAccount(output: string): string | undefined {
  const match = /Logged in to \S+ account (\S+)/i.exec(output);
  return match?.[1];
}

function probe(command: string, args: string[]): Promise<{ ok: boolean; text: string; stopped?: boolean }> {
  return new Promise((resolve) => {
    try {
      execFile(command, args, { encoding: "utf8", timeout: 2_000 }, (error, stdout, stderr) => {
        // gh writes auth status to stderr, git writes its version to stdout.
        resolve({ ok: !error, text: `${stdout ?? ""}\n${stderr ?? ""}`, stopped: Boolean(error?.killed) });
      });
    } catch {
      resolve({ ok: false, text: "" });
    }
  });
}

/*
 * The Settings pane and a paired viewer can ask at once, and `gh auth status`
 * may wait on the network. Callers that overlap share one probe; the next call
 * after it settles probes again, so a fresh install or sign-in shows up.
 */
let inFlight: Promise<ToolStatus[]> | undefined;

export function detectSourceControlTools(): Promise<ToolStatus[]> {
  inFlight ??= probeSourceControlTools().finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}

async function probeSourceControlTools(): Promise<ToolStatus[]> {
  const [git, gh] = await Promise.all([appleGit.missing().then((missing) => missing ? { ok: false, text: "" } : probe("git", ["--version"])), probe("gh", ["--version"])]);
  const ghAuth = gh.ok ? await probe("gh", ["auth", "status"]) : undefined;
  // No answer in time says nothing about whether someone is signed in.
  const unanswered = ghAuth && !ghAuth.ok && (ghAuth.stopped || /Timeout trying to log in/i.test(ghAuth.text));
  const account = ghAuth?.ok ? parseGhAccount(ghAuth.text) : undefined;

  return [
    {
      id: "git",
      name: "Git",
      command: "git",
      installed: git.ok,
      ...(git.ok ? { version: parseToolVersion(git.text) } : {}),
      ...(git.ok
        ? {}
        : {
            guidance:
              "Install the Xcode command line tools with `xcode-select --install`, or Git from git-scm.com.",
          }),
    },
    {
      id: "gh",
      name: "GitHub CLI",
      command: "gh",
      installed: gh.ok,
      ...(gh.ok ? { version: parseToolVersion(gh.text) } : {}),
      ...(account ? { account } : {}),
      ...(gh.ok
        ? account
          ? {}
          : { guidance: unanswered
              ? "Could not check the GitHub sign-in. Check your connection, then choose Check again."
              : "Signed out. Run gh auth login in a terminal to open pull requests from Capsule." }
        : {
            guidance:
              "Not installed. Pull request actions stay disabled without it — `brew install gh`.",
          }),
    },
  ];
}
