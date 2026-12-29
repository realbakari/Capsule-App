import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { CloneProgress } from "@capsule/shared";
import { appleGit } from "./apple-git.js";
import { endGroup } from "./git-process.js";
import { remoteCommandFailure } from "./remote-errors.js";

export interface CloneRepositoryResult {
  ok: boolean;
  detail: string;
  path?: string;
  name?: string;
  cancelled?: boolean;
}

export interface CloneOptions {
  /** Aborting ends Git, which takes its half-made folder with it. */
  signal?: AbortSignal;
  onProgress?: (progress: CloneProgress) => void;
}

export function repositoryNameFromUrl(url: string): string {
  const trimmed = url.trim().replace(/[/?#]+$/, "").replace(/\/+\.git$/i, "");
  const tail = trimmed.split(/[/:]/).filter(Boolean).pop() ?? "repository";
  const withoutGit = tail.replace(/\.git$/i, "");
  return withoutGit.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "repository";
}

export function cloneRepositoryArgs(url: string, destination: string): string[] {
  return ["clone", "--progress", "--", url, destination];
}

function validGitUrl(url: string): boolean {
  if (!url || url.startsWith("-")) return false;
  return /^(https?|ssh|git):\/\//i.test(url) || /^[\w.-]+@[\w.-]+:.+/.test(url);
}

export async function cloneRepository(
  parentDirectory: string,
  url: string,
  requestedName?: string,
  options: CloneOptions = {},
): Promise<CloneRepositoryResult> {
  const remote = url.trim();
  if (!validGitUrl(remote)) {
    return { ok: false, detail: "Enter an HTTPS, SSH, or git repository URL." };
  }
  const parent = path.resolve(parentDirectory);
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
    return { ok: false, detail: "Choose an existing destination folder." };
  }
  const name = (requestedName?.trim() || repositoryNameFromUrl(remote))
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  if (!name) return { ok: false, detail: "Repository name is empty." };
  const destination = path.join(parent, name);
  if (fs.existsSync(destination)) {
    return { ok: false, detail: `A folder named ${name} already exists there.` };
  }

  if (await appleGit.missing()) return { ok: false, detail: "Git is not installed. Install the Xcode command line tools, or Git from git-scm.com, then try again." };
  const first = await runClone(parent, remote, destination, options);
  // One account often reaches GitHub over only one of HTTPS and SSH.
  const other = first.refused && !options.signal?.aborted && !fs.existsSync(destination) ? otherGitHubAddress(remote) : undefined;
  const second = other ? await runClone(parent, other, destination, options) : undefined;
  if (first.ok || second?.ok) return { ok: true, detail: `Cloned ${name}.`, path: destination, name };
  // Git removes what it made when it fails or is stopped. What is still there may not be Git's, so it is named, not deleted.
  const left = fs.existsSync(destination) ? ` There is still a folder named ${name} there. Look inside, then move it before you try again.` : "";
  if (options.signal?.aborted) return { ok: false, cancelled: true, detail: `Cloning was cancelled.${left}` };
  return { ok: false, detail: `${remoteCommandFailure(first.output, "Could not clone the repository. Check its address and your Git setup.")}${left}` };
}

/** The same GitHub repository by the other way of signing in. */
export function otherGitHubAddress(url: string): string | undefined {
  const https = /^https:\/\/(?:[^@/]+@)?github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url);
  if (https) return `git@github.com:${https[1]}.git`;
  const ssh = /^(?:ssh:\/\/)?git@github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url);
  return ssh ? `https://github.com/${ssh[1]}.git` : undefined;
}

const STEPS: ReadonlyArray<[RegExp, CloneProgress["step"]]> = [[/^Receiving objects/i, "downloading"], [/^Resolving deltas/i, "unpacking"], [/^(Updating|Checking out) files/i, "writing"]];

/** The latest percentage in what Git just printed; its lines are redrawn in place. */
export function readCloneProgress(text: string): CloneProgress | undefined {
  for (const line of text.split(/[\r\n]+/).reverse()) {
    const percent = /(\d{1,3})% \(\d+\/\d+\)/.exec(line)?.[1];
    const step = STEPS.find(([pattern]) => pattern.test(line))?.[1];
    if (percent && step) return { step, percent: Math.min(100, Number(percent)) };
  }
  return undefined;
}

function runClone(parent: string, remote: string, destination: string, { signal, onProgress }: CloneOptions): Promise<{ ok: boolean; output: string; refused: boolean }> {
  if (signal?.aborted) return Promise.resolve({ ok: false, output: "", refused: false });
  // Progress and refusals are read in English. Only the language changes: a hook from the person's template may run, and keeps their character set.
  const { LC_ALL: locale, ...environment } = process.env;
  return new Promise((resolve) => {
    const child = spawn("git", cloneRepositoryArgs(remote, destination), {
      // Nobody can answer a question here, so a sign-in that needs one fails at once and says so.
      cwd: parent, env: { ...environment, ...(locale ? { LANG: locale, LC_CTYPE: locale } : {}), LC_MESSAGES: "C", LANGUAGE: "", GIT_TERMINAL_PROMPT: "0" }, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32", windowsHide: true,
    });
    let output = "";
    let force: ReturnType<typeof setTimeout> | undefined;
    // Git takes its half-made folder away when it is asked to stop, so it gets time to.
    const stop = () => { if (force) return; endGroup(child, "SIGTERM"); force = setTimeout(() => endGroup(child, "SIGKILL"), 10_000); };
    signal?.addEventListener("abort", stop, { once: true });
    const append = (chunk: Buffer | string) => {
      output = `${output}${String(chunk)}`.slice(-16_000);
      const progress = onProgress && readCloneProgress(String(chunk));
      if (progress) onProgress(progress);
    };
    const finish = (ok: boolean, text = output) => {
      clearTimeout(force);
      signal?.removeEventListener("abort", stop);
      resolve({ ok, output: text, refused: !ok && /authentication failed|permission denied|could not read (username|password)|terminal prompts disabled|repository not found|host key verification failed/i.test(text) });
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", () => finish(false, output || "Git could not start."));
    child.on("close", (code) => finish(code === 0));
  });
}
