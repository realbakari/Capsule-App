import { applyBranchPrefix, withoutApostrophes, type GitChange, type GitOperation, type GitStatus } from "@capsule/shared";

/** Where the current branch stands against its remote: one state, so Push and Pull never disagree. */
export type SyncState =
  /** Git is part-way through something here, and a branch cannot move until that ends. */
  | { kind: "operation"; operation: GitOperation; }
  | { kind: "detached" }
  | { kind: "no-remote" }
  | { kind: "publish"; remote: string; }
  | { kind: "synced"; upstream: string; }
  | { kind: "ahead"; upstream: string; ahead: number; }
  | { kind: "behind"; upstream: string; behind: number; }
  | { kind: "diverged"; upstream: string; ahead: number; behind: number; };

export function syncState(git: GitStatus): SyncState {
  if (git.operation) return { kind: "operation", operation: git.operation };
  if (!git.branch || git.branch === "HEAD") return { kind: "detached" };
  if (!git.upstream) return git.pushRemote ? { kind: "publish", remote: git.pushRemote } : { kind: "no-remote" };
  const ahead = git.ahead ?? 0;
  const behind = git.behind ?? 0;
  if (ahead && behind) return { kind: "diverged", upstream: git.upstream, ahead, behind };
  if (behind) return { kind: "behind", upstream: git.upstream, behind };
  if (ahead) return { kind: "ahead", upstream: git.upstream, ahead };
  return { kind: "synced", upstream: git.upstream };
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export const operationName = ({ kind }: GitOperation) => kind === "am" ? "set of patches" : kind;

/** Why Push cannot run in this state; undefined when it can. */
export function pushBlocked(state: SyncState): string | undefined {
  switch (state.kind) {
    case "operation": return `Continue or abort the ${operationName(state.operation)} first.`;
    case "detached": return "Check out a branch before pushing.";
    case "no-remote": return "No remote is set for this branch, so its commits stay on this computer.";
    case "synced": return `Nothing to push: ${state.upstream} has every commit.`;
    case "behind":
    case "diverged": return `Pull first: ${state.upstream} has ${plural(state.behind, "commit")} this branch lacks.`;
    default: return undefined;
  }
}

/** What Commit takes: the staged index when there is one, else the files the user ticks. */
export type CommitPlan =
  | { kind: "clean" }
  /** Files a merge left unresolved. Git refuses any commit until each is staged as resolved. */
  | { kind: "conflicts"; count: number; }
  | { kind: "staged"; count: number; }
  | { kind: "choose"; tracked: GitChange[]; untracked: GitChange[]; };

const stagedCode = (code: string) => code[0] !== undefined && code[0] !== " " && code[0] !== "?";

const UNMERGED = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/** Why a commit cannot run while a merge is unresolved. */
export const conflictsReason = (count: number) => `Resolve the conflicts in ${plural(count, "file")}, then stage ${count === 1 ? "it" : "them"} to commit.`;

export function commitPlan(files: readonly GitChange[]): CommitPlan {
  if (files.length === 0) return { kind: "clean" };
  const unmerged = files.filter((file) => UNMERGED.has(file.code)).length;
  if (unmerged) return { kind: "conflicts", count: unmerged };
  const staged = files.filter((file) => stagedCode(file.code)).length;
  if (staged) return { kind: "staged", count: staged };
  return {
    kind: "choose",
    tracked: files.filter((file) => !file.code.startsWith("?")),
    untracked: files.filter((file) => file.code.startsWith("?")),
  };
}

export function onDefaultBranch(git: GitStatus): boolean {
  return Boolean(git.branch && git.branch === git.defaultBranch);
}

/** A branch name from the work's own words, under the configured prefix, not colliding with one that exists. */
export function suggestBranch(prefix: string | undefined, words: string | undefined, taken: readonly string[]): string {
  const slug = withoutApostrophes((words ?? "").split(/\r?\n/)[0]!).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^(.{1,40})(?:-.*)?$/, "$1").slice(0, 40).replace(/-+$/, "") || "changes";
  const base = applyBranchPrefix(prefix, slug);
  let name = base;
  for (let count = 2; taken.includes(name); count++) name = `${base}-${count}`;
  return name;
}

/** The working tree in a few words: how many files changed, or that none did. */
export function changesHeadline(git: Pick<GitStatus, "dirty" | "changed" | "files">): string {
  if (!git.dirty) return "No changes";
  const count = git.changed || git.files.length;
  return count ? `${plural(count, "file")} changed` : "Files changed";
}

/** The changed files by name, the first few and then how many more. */
export function changedNames(files: readonly { path: string }[], shown = 3): string {
  const names = files.slice(0, shown).map(({ path }) => path.replace(/\/$/, "").split("/").pop() || path);
  return files.length > shown ? `${names.join(", ")} and ${files.length - shown} more` : names.join(", ");
}

/** What is left to share, in a few words beside the changes; undefined when the branch and its remote agree. */
export function gitStanding(git: GitStatus): string | undefined {
  const sync = syncState(git);
  switch (sync.kind) {
    case "operation": { const name = operationName(sync.operation); return `${name[0]!.toUpperCase()}${name.slice(1)} in progress`; }
    case "ahead": return `${sync.ahead} to push`;
    case "behind": return `${sync.behind} to pull`;
    case "diverged": return `${sync.ahead} to push, ${sync.behind} to pull`;
    case "publish": return "Not published";
    default: return undefined;
  }
}
