import { execFile, spawn, type ChildProcess, type ExecFileException } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { onEnded } from "@capsule/process";
import { localTimings } from "@capsule/shared";
import { appleGit, GIT_MISSING } from "./apple-git.js";
import { assertGitAllowed, gitHeld } from "./git-trust.js";

/** Commands that rewrite a folder. Stopping one part-way leaves it half written, so they get minutes, not seconds. */
export const FOLDER_WRITE_TIMEOUT = 10 * 60_000;

/**
 * `git restore` runs the project's post-checkout hook, and a hook that fails
 * makes a finished restore report an error. Putting files back is not a checkout.
 */
export const WITHOUT_HOOKS = ["-c", "core.hooksPath=/dev/null"] as const;

/** Names read from `input`, NUL-separated: a command line holds only so many. Add to add, commit, reset and restore. */
export const PATHS_FROM_INPUT = ["--pathspec-from-file=-", "--pathspec-file-nul"] as const;

/** For commits that are Capsule's bookkeeping, not the user's authorship. */
export const CAPSULE_IDENTITY = { GIT_AUTHOR_NAME: "Capsule", GIT_AUTHOR_EMAIL: "capsule@localhost", GIT_COMMITTER_NAME: "Capsule", GIT_COMMITTER_EMAIL: "capsule@localhost" };

/** Commands that can run the user's hooks, which keep the language the user works in. */
const RUNS_HOOKS = new Set(["am", "checkout", "cherry-pick", "commit", "merge", "pull", "push", "rebase", "restore", "revert", "submodule", "switch", "worktree"]);

/** Never waits for a password. Asks for English, which Capsule reads failures in, wherever no hook of the user's would hear it too. */
function gitEnvironment(args: readonly string[], env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", ...(RUNS_HOOKS.has(gitOperation(args)) ? {} : { LC_ALL: "C", LANGUAGE: "" }) };
}

export async function git(cwd: string, args: string[], env = process.env, timeout = 30_000, input?: string): Promise<{ ok: boolean; stdout: string; stderr: string; exitCode?: number }> {
  const refusal = await appleGit.missing() ? GIT_MISSING : await gitHeld(cwd);
  return refusal ? { ok: false, stdout: "", stderr: refusal, exitCode: undefined } : runGit(cwd, args, env, timeout, input);
}

function runGit(cwd: string, args: string[], env: NodeJS.ProcessEnv, timeout: number, input?: string): Promise<{ ok: boolean; stdout: string; stderr: string; exitCode?: number }> {
  const operation = gitOperation(args);
  const label = operation === "status" ? "git.status" : operation === "diff" ? "git.diff" : operation === "show" ? "git.show"
    : ["rev-parse", "branch", "for-each-ref", "update-ref"].includes(operation) ? "git.refs"
    : ["write-tree", "read-tree", "add"].includes(operation) ? "git.snapshot" : "git.process";
  const end = localTimings.start(label);
  return new Promise((resolve) => {
    const start = (done: (error: ExecFileException | null, stdout: string, stderr: string) => void) => {
      const child = execFile("git", args, { cwd, env: gitEnvironment(args, env), encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 }, done);
      if (input === undefined) return;
      // Git may refuse before reading its input; its own error is the one to report.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input);
    };
    // Node throws, instead of calling back, when the system refuses the command line itself.
    const refused = (error: unknown) => {
      end(true);
      const long = (error as NodeJS.ErrnoException).code === "E2BIG";
      resolve({ ok: false, stdout: "", stderr: `\`git ${operation}\` could not start${long ? ": too many files were named at once." : "."}`, exitCode: undefined });
    };
    try { start((error, stdout, stderr) => {
      end(Boolean(error));
      // Node's message for a process stopped at the timeout only repeats the command line.
      const stopped = error?.killed && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && !stderr.trim() ? `${tookTooLong(operation, timeout).slice(0, -1)} and was stopped.` : "";
      resolve({ ok: !error, stdout, stderr: (stopped || stderr || (error ? silentFailure(operation, error) : "")).trim(),
        // Missing binaries, timeouts and output limits are not safe retry signals.
        exitCode: !error ? 0 : !error.killed && !error.signal && typeof error.code === "number" ? error.code : undefined });
    }); } catch (error) { refused(error); }
  });
}

/** The subcommand, past global options such as `-c key=value` and `--literal-pathspecs`. */
export function gitOperation(args: readonly string[]): string {
  return args.find((arg, index) => !arg.startsWith("-") && args[index - 1] !== "-c") ?? "git";
}

/*
 * A failure with nothing on stderr. Node's own message is "Command failed:"
 * and the whole command line, which tells a reader nothing they can act on.
 */
export function silentFailure(operation: string, error: { code?: string | number | null }): string {
  if (error.code === "ENOENT") return GIT_MISSING;
  if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return `\`git ${operation}\` printed more than Capsule reads at once.`;
  return typeof error.code === "number" ? `\`git ${operation}\` failed with exit code ${error.code}.` : `\`git ${operation}\` failed.`;
}

export const tookTooLong = (operation: string, timeout: number) => `\`git ${operation}\` took longer than ${seconds(timeout)}.`;

function seconds(ms: number): string {
  if (ms >= 120_000) return `${Math.round(ms / 60_000)} minutes`;
  const count = Math.max(1, Math.round(ms / 1000));
  return `${count} second${count === 1 ? "" : "s"}`;
}

/** Display-only reads may return an excerpt. Mutating Git operations must use git(). */
export async function gitExcerpt(cwd: string, args: string[], maxBytes: number, timeout = 30_000, env: NodeJS.ProcessEnv = process.env): Promise<{ stdout: string; truncated: boolean }> {
  if (await appleGit.missing()) throw new Error(GIT_MISSING);
  await assertGitAllowed(cwd);
  const end = localTimings.start("git.diff");
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, env: gitEnvironment(args, env), encoding: "utf8", timeout, maxBuffer: maxBytes }, (error, stdout, stderr) => {
      // Node stops our child at the limit. A stderr overflow or a timeout is
      // still a failure, never evidence of a successfully read patch.
      const truncated = error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && error.message.startsWith("stdout maxBuffer");
      end(Boolean(error) && !truncated);
      // As in git(): a timeout says what was stopped, not the whole command line.
      const operation = gitOperation(args);
      const stopped = error?.killed && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && !stderr.trim() ? `${tookTooLong(operation, timeout).slice(0, -1)} and was stopped.` : "";
      if (error && !truncated) reject(new Error(stopped || stderr.trim() || silentFailure(operation, error)));
      else resolve({ stdout, truncated });
    });
  });
}

/**
 * One queue per Git common directory: linked worktrees share refs and locks.
 *
 * Reads wait their turn like writes, except beside a step that only waits,
 * for a hook or a remote, and has said so with `letReadsBy`. Such a read is
 * for display. A snapshot of another worktree goes by too: it writes objects,
 * an index of its own and its own ref, none of which the step reads. It waits
 * as before when its own worktree has work ahead of it, since that work may
 * change the files it is to record. Everything else that writes waits for the
 * whole step and for whatever went by it.
 */
export class RepositoryQueue {
  private tails = new Map<string, Promise<unknown>>();
  /** Which worktree each write in line is for, the running one included. */
  private writes = new Map<string, Array<string | undefined>>();
  private reads = new Map<string, Promise<unknown>>();
  private owners = new AsyncLocalStorage<string>();
  private open = new Set<string>();
  private opening = new Map<string, { promise: Promise<void>; resolve: () => void }>();
  private beside = new Map<string, Set<Promise<unknown>>>();

  run<T>(key: string, operation: () => Promise<T>, readKey?: string, place?: { worktree: string; snapshot?: boolean }): Promise<T> {
    if (this.owners.getStore() === key) return operation();
    const identity = JSON.stringify([key, readKey]);
    if (readKey) {
      const existing = this.reads.get(identity);
      if (existing) return existing as Promise<T>;
    } else this.forgetReads(key);
    const previous = (this.tails.get(key) ?? Promise.resolve()).then(() => undefined, () => undefined);
    const endWait = localTimings.start("git.queue");
    const start = () => { endWait(); return this.owners.run(key, operation); };
    const ahead = this.writes.get(key) ?? [];
    const goesBy = Boolean(readKey) || Boolean(place?.snapshot && ahead.every((worktree) => worktree !== undefined && worktree !== place.worktree));
    const pending = goesBy ? this.passing(key, previous, start) : previous.then(async () => {
      await Promise.allSettled(this.beside.get(key) ?? []);
      return start();
    });
    if (!readKey) {
      this.writes.set(key, [...ahead, place?.worktree]);
      const done = () => {
        const left = [...this.writes.get(key) ?? []];
        left.splice(left.indexOf(place?.worktree), 1);
        if (left.length) this.writes.set(key, left); else this.writes.delete(key);
      };
      void pending.then(done, done);
    }
    // A read that went by must not let the next in line start while the step it passed still runs.
    const tail = goesBy ? Promise.allSettled([previous, pending]) : pending;
    this.tails.set(key, tail);
    if (readKey) this.reads.set(identity, pending);
    const clear = () => { if (this.tails.get(key) === tail) this.tails.delete(key); };
    void tail.then(clear, clear);
    const forget = () => { if (this.reads.get(identity) === pending) this.reads.delete(identity); };
    void pending.then(forget, forget);
    return pending;
  }

  /** Runs one step of the operation that holds the queue, letting display reads by until it ends. */
  async letReadsBy<T>(step: () => Promise<T>): Promise<T> {
    const key = this.owners.getStore();
    if (key === undefined || this.open.has(key)) return step();
    this.open.add(key);
    this.opening.get(key)?.resolve();
    this.opening.delete(key);
    try { return await step(); }
    finally {
      this.open.delete(key);
      this.forgetReads(key);
    }
  }

  /** A read already queued before a write cannot answer a post-write read. */
  private forgetReads(key: string): void {
    for (const id of this.reads.keys()) if (JSON.parse(id)[0] === key) this.reads.delete(id);
  }

  /** Runs in its turn, or beside a step that only waits, whichever comes first. */
  private async passing<T>(key: string, previous: Promise<void>, start: () => Promise<T>): Promise<T> {
    let free = false;
    const turn = previous.then(() => { free = true; });
    while (!free && !this.open.has(key)) await Promise.race([turn, this.opened(key)]);
    if (free) return start();
    const reading = start();
    const others = this.beside.get(key) ?? new Set();
    this.beside.set(key, others.add(reading));
    try { return await reading; }
    finally {
      others.delete(reading);
      if (!others.size && this.beside.get(key) === others) this.beside.delete(key);
    }
  }

  private opened(key: string): Promise<void> {
    let waiting = this.opening.get(key);
    if (!waiting) {
      let resolve!: () => void;
      const promise = new Promise<void>((done) => { resolve = done; });
      waiting = { promise, resolve };
      this.opening.set(key, waiting);
    }
    return waiting.promise;
  }
}

const queue = new RepositoryQueue();
interface RepositoryPlace { key: string; worktree: string }
const resolving = new Map<string, Promise<RepositoryPlace>>();
async function repositoryPlace(cwd: string): Promise<RepositoryPlace> {
  const canonical = await realpath(cwd).catch(() => path.resolve(cwd));
  let pending = resolving.get(canonical);
  if (!pending) {
    // The common folder is one a repository's worktrees share; the other is each one's own.
    pending = git(canonical, ["rev-parse", "--git-common-dir", "--absolute-git-dir"]).then(async (result) => {
      const [common, own] = result.stdout.split(/\r?\n/u);
      return result.ok && common ? { key: await realpath(path.resolve(canonical, common)), worktree: own || canonical } : { key: canonical, worktree: canonical };
    });
    resolving.set(canonical, pending);
    const clear = () => { if (resolving.get(canonical) === pending) resolving.delete(canonical); };
    void pending.then(clear, clear);
  }
  return pending;
}

export async function inRepository<T>(cwd: string | undefined, operation: () => Promise<T>, readKey?: string): Promise<T> {
  if (!cwd) return operation();
  const { key, worktree } = await repositoryPlace(cwd);
  return queue.run(key, operation, readKey && JSON.stringify([path.resolve(cwd), readKey]), { worktree });
}

/** For work that only records a worktree's files: it does not wait for a hook or a remote in another worktree. */
export async function snapshotInRepository<T>(cwd: string, operation: () => Promise<T>): Promise<T> {
  const { key, worktree } = await repositoryPlace(cwd);
  return queue.run(key, operation, undefined, { worktree, snapshot: true });
}

/** The top of the working tree `cwd` is in: `cwd` itself outside a repository. */
export async function repositoryRoot(cwd: string): Promise<string> {
  const located = await git(cwd, ["rev-parse", "--show-toplevel"]);
  // Only the line ending goes: a folder name may itself end in a space.
  return located.ok ? located.stdout.replace(/\r?\n$/, "") || cwd : cwd;
}

/** One commit, push or pull a person can cancel. */
interface GitAction { cancelled: boolean; past: boolean; stop?: () => void }
const actions = new Map<string, Set<GitAction>>();
const currentAction = new AsyncLocalStorage<GitAction>();

/** Runs a commit, push or pull so that `cancelGit` for the same folder can end it. */
export async function cancellableGit<T>(cwd: string | undefined, work: () => Promise<T>): Promise<T> {
  if (!cwd) return work();
  const folder = path.resolve(cwd);
  const action: GitAction = { cancelled: false, past: false };
  const running = actions.get(folder) ?? new Set<GitAction>();
  actions.set(folder, running.add(action));
  try { return await currentAction.run(action, work); }
  finally {
    running.delete(action);
    if (!running.size && actions.get(folder) === running) actions.delete(folder);
  }
}

/** Ends what `cancellableGit` started in this folder. False when nothing there can still be stopped. */
export function cancelGit(cwd: string): boolean {
  const stoppable = [...actions.get(path.resolve(cwd)) ?? []].filter((action) => !action.past);
  for (const action of stoppable) { action.cancelled = true; action.stop?.(); }
  return stoppable.length > 0;
}

/** From here the action rewrites files, and stopping it part-way would leave them half written. True when it was cancelled first. */
export function pastCancelling(): boolean {
  const action = currentAction.getStore();
  if (action && !action.cancelled) action.past = true;
  return Boolean(action?.cancelled);
}

const OUTPUT_LIMIT = 16 * 1024 * 1024;

/**
 * Runs the part of an action that waits, for the user's hooks or a remote:
 * in a process group of its own, so a cancel or the time limit ends the hook's
 * programs too, and with display reads let by.
 */
export async function gitWaiting(cwd: string, args: string[], options: { timeout: number; input?: string }): Promise<Awaited<ReturnType<typeof git>> & { cancelled?: boolean }> {
  const refusal = await gitHeld(cwd);
  if (refusal) return { ok: false, stdout: "", stderr: refusal, exitCode: undefined };
  const action = currentAction.getStore();
  if (action?.cancelled) return { ok: false, stdout: "", stderr: "", exitCode: undefined, cancelled: true };
  const operation = gitOperation(args);
  const end = localTimings.start("git.process");
  return queue.letReadsBy(() => new Promise((resolve) => {
    const child = spawn("git", args, {
      cwd, env: gitEnvironment(args, process.env), detached: process.platform !== "win32", windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    const output = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"] as const) {
      child[name].setEncoding("utf8");
      child[name].on("data", (text: string) => { if (output[name].length < OUTPUT_LIMIT) output[name] += text; });
    }
    child.stdin.on("error", () => undefined);
    child.stdin.end(options.input ?? "");
    let late = false;
    let force: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { if (force) return; endGroup(child, "SIGTERM"); force = setTimeout(() => endGroup(child, "SIGKILL"), 2_000); };
    const limit = setTimeout(() => { late = true; stop(); }, options.timeout);
    if (action) action.stop = stop;
    const finish = (code: number | null, error?: NodeJS.ErrnoException) => {
      clearTimeout(limit);
      clearTimeout(force);
      // Git ends at once; a hook that takes no notice would go on changing files.
      if (force) endGroup(child, "SIGKILL");
      if (action?.stop === stop) action.stop = undefined;
      end(code !== 0);
      const failure = late ? `${tookTooLong(operation, options.timeout).slice(0, -1)} and was stopped.` : "";
      resolve({ ok: code === 0, stdout: output.stdout, stderr: (failure || output.stderr || (code === 0 ? "" : silentFailure(operation, { code: error?.code ?? code }))).trim(),
        exitCode: late || action?.cancelled ? undefined : code ?? undefined, ...(code !== 0 && action?.cancelled ? { cancelled: true } : {}) });
    };
    child.on("error", (error) => finish(null, error));
    onEnded(child, finish);
  }));
}

/** Ends a program Capsule started in a process group of its own, and everything that program started. */
export function endGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return;
  if (process.platform === "win32") { execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => undefined); return; }
  // The group is this child's own; once every member is gone there is nothing to signal.
  try { process.kill(-child.pid, signal); } catch { /* It already ended. */ }
}
