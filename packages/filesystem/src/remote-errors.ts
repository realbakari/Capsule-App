import { hideSecrets } from "@capsule/shared";

const ESCAPES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

/** The host's own sentences about a push it refused, without its codes, rules and any line that names an address. */
function hostReasons(output: string): string {
  const said = output.replace(ESCAPES, "").split(/\r?\n/).flatMap((line) => {
    const text = /^remote:\s*(.*)$/.exec(line.trim())?.[1]?.replace(/^(error: )?(GH\d+: )?[-*\s]*/, "").trim() ?? "";
    return !/[A-Za-z]{2}/.test(text) || /:\/\/|^(Resolving deltas|Repository rule violations found)/.test(text) ? [] : [text];
  });
  return [...new Set(said)].slice(0, 5).map(hideSecrets).join(" ").slice(0, 500);
}

/** What GitHub refuses for a reason of its own, each with what to do about it. */
function knownRefusal(output: string): string | undefined {
  if (/GH001|exceeds GitHub's file size limit/.test(output)) {
    const files = [...output.matchAll(/File (.+?) is [\d.]+ ?[KMG]B; this exceeds/g)].map((match) => match[1]).slice(0, 3).join(", ");
    return `${files || "A file in these commits"} is over GitHub's 100 MB limit for one file. Take it out of the commits, or keep it in Git LFS, then push again.`;
  }
  if (/GITHUB PUSH PROTECTION|Push cannot contain secrets/i.test(output)) {
    const places = [...output.matchAll(/path: (\S+)/g)].map((match) => match[1]).slice(0, 3).join(", ");
    return `GitHub found what looks like a secret in these commits${places ? `, in ${places},` : ""} and refused the push. Take it out of the commits and replace that key, then push again.`;
  }
  if (/without `?workflows?`? (scope|permission)/i.test(output)) {
    return "GitHub refused a change to a workflow file, because your sign-in does not have the workflow permission. Sign in to GitHub again with that permission, then push again.";
  }
  if (/GH006|GH013|protected branch hook declined/.test(output)) {
    const refused = output.includes("GH013") ? "GitHub's rules for this repository did not allow this push." : "This branch is protected on GitHub, so it did not take the push.";
    return `${refused} ${hostReasons(output.replace(/^.*GH006.*$/gm, "")) || "Push to another branch and open a pull request."}`;
  }
  if (/a pull request for branch .* already exists/i.test(output)) return "This branch already has an open pull request.";
  if (/No commits between/i.test(output)) return "There are no commits to open a pull request for: the branch has nothing its base does not.";
  return undefined;
}

/** Remote command output can echo credential-bearing URLs. Publish advice, or the host's own reason, not raw output. */
export function remoteCommandFailure(output: string, fallback: string): string {
  const known = knownRefusal(output);
  if (known) return known;
  if (/authentication failed|bad credentials|permission denied|could not read (username|password)|HTTP (401|403)/i.test(output)) {
    return "Repository access was denied. Check your Git sign-in and repository permissions, then retry.";
  }
  if (/host key verification failed/i.test(output)) {
    return "This computer has not connected to that host over SSH before. Connect to it once in a terminal, or use the HTTPS address.";
  }
  if (/repository not found|HTTP 404/i.test(output)) {
    return "The repository was not found or is not accessible to your account. Check the repository and your sign-in.";
  }
  if (/non-fast-forward|fetch first|stale info/i.test(output)) {
    return "The remote branch has changed. Pull its changes, then push again.";
  }
  if (/could not resolve host|failed to connect|network is unreachable/i.test(output)) {
    return "Could not reach the repository host. Check your connection, then retry.";
  }
  if (/timed? out|timeout/i.test(output)) {
    return "The repository operation timed out. Refresh its state before retrying; it may have completed remotely.";
  }
  const reasons = output.includes("[remote rejected]") ? hostReasons(output) : "";
  return reasons ? `The repository host refused this. It said: ${reasons}` : fallback;
}
