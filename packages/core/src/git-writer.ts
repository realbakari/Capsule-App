import path from "node:path";
import { commitsSince, inRepository, lastCommitSubject, pullRequestBody, pullRequestTemplate, readBranchPatch, readGitStatus, readScopedDiff, recentSubjects } from "@capsule/filesystem";
import { gitWriter, type CapsuleSettings, type GitStatus, type GitTextDraft, type GitTextKind, type GitTextRequest, type HarnessId, type HarnessStatus, type PullRequestStart } from "@capsule/shared";
import type { OneShotRequest } from "@capsule/acp";
import { COMMIT_SCHEMA, commitQuestion, describePatch, patchFor, PULL_REQUEST_SCHEMA, pullRequestQuestion, readGitText } from "./git-text.js";

interface Dependencies {
  /** An empty folder of Capsule's own, for the CLI to start in. */
  folder: string;
  mock: boolean;
  harnesses(): Promise<HarnessStatus[]>;
  ask(harnessId: HarnessId, request: OneShotRequest): Promise<unknown>;
}

interface Place { cwd: string; settings: CapsuleSettings; preferred: Array<string | undefined>; }

/** Where a pull request from here would go, when the remote says. */
export function pullRequestBase(status: GitStatus): string | undefined {
  return status.pushRemote && status.defaultBranch ? `refs/remotes/${status.pushRemote}/${status.defaultBranch}` : undefined;
}

/** Writes commit messages and pull request descriptions when a person asks, one of each at a time per folder. */
export class GitWriter {
  private readonly writing = new Map<string, AbortController>();

  constructor(private readonly deps: Dependencies) {}

  /** What a pull request from here would say without anyone writing it: its own commits. */
  async start(cwd: string, draft: boolean): Promise<PullRequestStart> {
    return inRepository(cwd, async () => {
      const status = await readGitStatus(cwd);
      const base = pullRequestBase(status);
      const commits = base ? await commitsSince(cwd, base) : undefined;
      const branch = status.branch?.replace(/^.*\//, "").replace(/[-_]/g, " ") ?? "";
      const title = commits?.length === 1 ? commits[0]!.subject
        : commits?.length === 0 ? "" : status.branch === status.defaultBranch || !branch ? await lastCommitSubject(cwd) : branch.replace(/^./, (letter) => letter.toUpperCase());
      return {
        title, body: pullRequestBody(commits ?? [], []), draft,
        ...(status.branch ? { head: status.branch } : {}), ...(status.defaultBranch ? { base: status.defaultBranch } : {}),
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
      const { prompt, schema } = request.kind === "commit" ? await this.commit(place, request) : await this.pullRequest(place, request.notes);
      if (this.deps.mock) return await sample(request.kind, stop.signal);
      const writer = gitWriter(await this.deps.harnesses(), place.preferred, place.settings.agentOverrides);
      if (!writer) throw new Error("Install and sign in to Claude Code or Codex to have this written for you.");
      if (stop.signal.aborted) throw new Error("Stopped.");
      const written = readGitText(await this.deps.ask(writer.id, { prompt, schema, folder: this.deps.folder, signal: stop.signal }));
      if (!written) throw new Error(`${writer.name} did not write anything usable. Try again.`);
      return { ...written, writer: writer.name };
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

  private async pullRequest({ cwd, settings }: Place, notes?: string) {
    const status = await readGitStatus(cwd);
    const base = pullRequestBase(status);
    if (!base) throw new Error("The branch this would merge into is not known here. Fetch from the remote, then try again.");
    const commits = await commitsSince(cwd, base);
    if (!commits.length) throw new Error(`There is nothing here that ${status.defaultBranch} does not have. Commit first.`);
    const read = await readBranchPatch(cwd, base);
    const prompt = pullRequestQuestion({
      head: status.branch, base: status.defaultBranch, commits, template: await pullRequestTemplate(cwd),
      changes: describePatch(read.patch, read.omitted.map((file) => file.path)), instructions: settings.prInstructions, notes,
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
