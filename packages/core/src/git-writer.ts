import path from "node:path";
import { commitsSince, inRepository, lastCommitSubject, pullRequestBody, pullRequestTemplate, readBranchPatch, readGitStatus, readRemoteBranches, readScopedDiff, recentSubjects } from "@capsule/filesystem";
import { gitWriter, type CapsuleSettings, type GitStatus, type GitTextDraft, type GitTextKind, type GitTextRequest, type HarnessId, type HarnessStatus, type PullRequestStart } from "@capsule/shared";
import type { OneShotRequest } from "@capsule/acp";
import { COMMIT_SCHEMA, commitQuestion, describePatch, patchFor, PULL_REQUEST_SCHEMA, pullRequestQuestion, readGitText, withChecked } from "./git-text.js";

interface Dependencies {
  /** An empty folder of Capsule's own, for the CLI to start in. */
  folder: string;
  mock: boolean;
  harnesses(): Promise<HarnessStatus[]>;
  ask(harnessId: HarnessId, request: OneShotRequest): Promise<unknown>;
}

interface Place {
  cwd: string; settings: CapsuleSettings; preferred: Array<string | undefined>;
  /** What the work was started from, when a worktree recorded it. */
  from?: string;
  /** What Capsule saw pass on the commit that is checked out. */
  checked?: string;
}

/** Where a pull request from here would go: the branch's name on the remote, and the ref to count commits from. */
export interface PullRequestBase { name: string; ref: string; all: string[] }

/**
 * The chosen branch, else the one the work was started from, else the
 * default. `from` is a worktree's saved base, such as `origin/develop`; it
 * counts only while the remote still has that branch.
 */
export async function pullRequestBase(cwd: string, status: GitStatus, chosen?: string, from?: string): Promise<PullRequestBase | undefined> {
  const remote = status.pushRemote;
  if (!remote) {
    if (chosen) throw new Error("This repository has no remote to open a pull request on.");
    return undefined;
  }
  const own = status.upstream?.startsWith(`${remote}/`) ? status.upstream.slice(remote.length + 1) : undefined;
  const all = (await readRemoteBranches(cwd, remote)).filter((name) => name === status.defaultBranch || name !== status.branch && name !== own).sort();
  if (chosen && chosen !== status.defaultBranch && !all.includes(chosen)) throw new Error(`${chosen} is not on ${remote}. Fetch, then choose another branch.`);
  const started = from?.startsWith(`${remote}/`) ? from.slice(remote.length + 1) : undefined;
  const name = chosen ?? (started && all.includes(started) ? started : status.defaultBranch);
  return name ? { name, ref: `refs/remotes/${remote}/${name}`, all } : undefined;
}

/** Writes commit messages and pull request descriptions when a person asks, one of each at a time per folder. */
export class GitWriter {
  private readonly writing = new Map<string, AbortController>();

  constructor(private readonly deps: Dependencies) {}

  /** What a pull request from here would say without anyone writing it: its own commits. */
  async start(cwd: string, draft: boolean, chosen?: string, from?: string, checked?: string): Promise<PullRequestStart> {
    return inRepository(cwd, async () => {
      const status = await readGitStatus(cwd);
      const base = await pullRequestBase(cwd, status, chosen, from);
      const commits = base ? await commitsSince(cwd, base.ref) : undefined;
      const branch = status.branch?.replace(/^.*\//, "").replace(/[-_]/g, " ") ?? "";
      const title = commits?.length === 1 ? commits[0]!.subject
        : commits?.length === 0 ? "" : status.branch === status.defaultBranch || !branch ? await lastCommitSubject(cwd) : branch.replace(/^./, (letter) => letter.toUpperCase());
      return {
        title, body: withChecked(pullRequestBody(commits ?? [], []), checked), draft,
        ...(status.branch ? { head: status.branch } : {}), ...(base ? { base: base.name, ...(base.all.length ? { bases: base.all } : {}) } : {}),
        ...(commits ? { commits: commits.length } : {}),
      };
    });
  }

  cancel(cwd: string, kind: GitTextKind): void {
    this.writing.get(`${kind}:${cwd}`)?.abort();
  }

  async write(place: Place, request: GitTextRequest): Promise<GitTextDraft> {
    const key = `${request.kind}:${place.cwd}`;
    if (this.writing.has(key)) throw new Error("This is already being written.");
    const stop = new AbortController();
    this.writing.set(key, stop);
    try {
      const { prompt, schema } = request.kind === "commit" ? await this.commit(place, request) : await this.pullRequest(place, request);
      if (this.deps.mock) return await sample(request.kind, stop.signal);
      const writer = gitWriter(await this.deps.harnesses(), place.preferred, place.settings.agentOverrides);
      if (!writer) throw new Error("Install and sign in to Claude Code or Codex to have this written for you.");
      if (stop.signal.aborted) throw new Error("Stopped.");
      const written = readGitText(await this.deps.ask(writer.id, { prompt, schema, folder: this.deps.folder, signal: stop.signal }));
      if (!written) throw new Error(`${writer.name} did not write anything usable. Try again.`);
      return { ...written, ...(request.kind === "pull-request" ? { body: withChecked(written.body, place.checked) } : {}), writer: writer.name };
    } finally { this.writing.delete(key); }
  }

  private async commit({ cwd, settings }: Place, request: Extract<GitTextRequest, { kind: "commit" }>) {
    const status = await readGitStatus(cwd);
    const staged = !("paths" in request.scope);
    const read = await readScopedDiff(cwd, staged ? "staged" : "uncommitted");
    const paths = "paths" in request.scope ? request.scope.paths : undefined;
    const patch = paths ? patchFor(read.patch, paths) : read.patch;
    const omitted = (read.omitted ?? []).map((file) => file.path).filter((name) => !paths || paths.includes(name));
    if (!patch && !omitted.length) throw new Error(staged ? "Nothing is staged. Choose the files to commit." : "These files have no changes to describe.");
    const prompt = commitQuestion({ branch: status.branch, recent: await recentSubjects(cwd), changes: describePatch(patch, omitted), instructions: settings.commitInstructions, notes: request.notes });
    return { prompt, schema: COMMIT_SCHEMA };
  }

  private async pullRequest({ cwd, settings, from, checked }: Place, { notes, base: chosen }: Extract<GitTextRequest, { kind: "pull-request" }>) {
    const status = await readGitStatus(cwd);
    const base = await pullRequestBase(cwd, status, chosen, from);
    if (!base) throw new Error("The branch this would merge into is not known here. Fetch from the remote, then try again.");
    const commits = await commitsSince(cwd, base.ref);
    if (!commits.length) throw new Error(`There is nothing here that ${base.name} does not have. Commit first.`);
    const read = await readBranchPatch(cwd, base.ref);
    const prompt = pullRequestQuestion({
      head: status.branch, base: base.name, commits, template: await pullRequestTemplate(cwd),
      changes: describePatch(read.patch, read.omitted.map((file) => file.path)), instructions: settings.prInstructions, notes: checked ? notes?.replace(checked, "") : notes,
    });
    return { prompt, schema: PULL_REQUEST_SCHEMA };
  }
}

/** Without a real agent there is still something to look at, and it says what it is. */
async function sample(kind: GitTextKind, signal: AbortSignal): Promise<GitTextDraft> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 1_200);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("Stopped.")); }, { once: true });
  });
  return { writer: "Sample agent", mock: true, title: kind === "commit" ? "Sample: describe the staged change" : "Sample: describe this branch",
    body: kind === "commit" ? "Written by the sample runtime. No agent read these changes." : "Written by the sample runtime. No agent read this branch.\n\n- One bullet for a reviewer\n- Another bullet" };
}

/** Where a CLI starts when it only has to write. */
export function writingFolder(userDataDir: string): string {
  return path.join(userDataDir, "writing");
}
