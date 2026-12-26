import { IpcArgumentError, type ArgParser } from "@capsule/contracts";
import { parseGitTextKind, parseGitTextNotes, parseNewPullRequest, type GitCommitScope, type GitTextRequest, type PullRequestAction } from "@capsule/shared";

const MAX_PATHS = 2_000;

/** What a commit takes: absent or `{ staged: true }` is the index as staged; `{ paths }` names the files. */
export const commitScope: ArgParser<GitCommitScope> = (value, channel, index) => {
  if (value === undefined) return { staged: true };
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new IpcArgumentError(channel, index, "must be an object");
  const raw = value as { staged?: unknown; paths?: unknown };
  if (raw.staged === true && raw.paths === undefined) return { staged: true };
  if (!Array.isArray(raw.paths) || raw.paths.length === 0 || raw.paths.length > MAX_PATHS
    || raw.paths.some((item) => typeof item !== "string" || !item || item.includes("\0"))) {
    throw new IpcArgumentError(channel, index, `must be { staged: true } or 1 to ${MAX_PATHS} file paths`);
  }
  return { paths: raw.paths as string[] };
};

/** What to write, and for a commit, about which files. */
export const gitTextRequest: ArgParser<GitTextRequest> = (value, channel, index) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new IpcArgumentError(channel, index, "must be an object");
  const raw = value as { kind?: unknown; scope?: unknown; notes?: unknown; base?: unknown };
  const kind = parseGitTextKind(raw.kind);
  const notes = parseGitTextNotes(raw.notes);
  return kind === "commit" ? { kind, scope: commitScope(raw.scope, channel, index), ...(notes ? { notes } : {}) } : { kind, ...(notes ? { notes } : {}), ...parseNewPullRequest({ base: raw.base }) };
};

/** What to do to which pull request, and the commit it was asked about. */
export const pullRequestAction: ArgParser<PullRequestAction> = (value, channel, index) => {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const kind = (["merge", "ready", "close", "rerun"] as const).find((item) => item === raw.kind);
  if (!kind || typeof raw.url !== "string" || !Number.isInteger(raw.number) || typeof raw.headCommit !== "string" || !/^[a-f0-9]{40}$/iu.test(raw.headCommit)) {
    throw new IpcArgumentError(channel, index, "must name an action, a pull request and the commit it was read at");
  }
  return { kind, url: raw.url, number: raw.number as number, headCommit: raw.headCommit };
};
