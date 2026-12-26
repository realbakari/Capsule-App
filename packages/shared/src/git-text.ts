import { agentEnabled, type AgentOverrides } from "./agent-overrides.js";
import type { HarnessStatus } from "./harness.js";
import type { GitCommitScope } from "./types.js";

/*
 * Commit messages and pull request descriptions an agent writes when asked.
 * It is one question to a coding CLI on this computer, with no conversation,
 * no tools and nothing changed: the words land in a box the person edits.
 */

/** GitHub's own limits; it refuses anything longer. */
export const PULL_REQUEST_TITLE_LIMIT = 256;
export const PULL_REQUEST_BODY_LIMIT = 65_536;
/** What is already in the box goes along as notes, up to this much. */
export const GIT_TEXT_NOTES_LIMIT = 4_000;

export type GitTextKind = "commit" | "pull-request";
export type GitTextRequest =
  | { kind: "commit"; scope: GitCommitScope; notes?: string }
  | { kind: "pull-request"; notes?: string; base?: string };

export interface GitTextDraft {
  title: string;
  body: string;
  /** Who wrote it, by name. */
  writer: string;
  /** Written by the sample runtime, not by an agent. */
  mock?: boolean;
}

/** What a new pull request would hold, read before anything is pushed. */
export interface PullRequestStart {
  title: string;
  body: string;
  draft: boolean;
  head?: string;
  /** The branch it goes into, by its name on the remote. */
  base?: string;
  /** Every branch it could go into, when the remote's branches are known. */
  bases?: string[];
  /** Commits it would carry; absent when there is no base to count from. */
  commits?: number;
}

export interface NewPullRequestInput {
  title?: string;
  body?: string;
  draft?: boolean;
  /** Use the title and body as they are, adding nothing. */
  exact?: boolean;
  /** The branch it goes into, by its name on the remote. Left out, the one the work was started from. */
  base?: string;
  sessionId?: string;
}

/** The CLIs that can answer once without starting a conversation. */
export const GIT_WRITERS: readonly string[] = ["claude", "codex"];

/** Who writes here: this conversation's agent, then the usual one, then whichever is installed. */
export function gitWriter(
  harnesses: ReadonlyArray<Pick<HarnessStatus, "id" | "name" | "binaryPath" | "loginState">>,
  preferred: ReadonlyArray<string | undefined>,
  overrides?: AgentOverrides,
): { id: HarnessStatus["id"]; name: string } | undefined {
  const able = harnesses.filter((item) => GIT_WRITERS.includes(item.id) && item.binaryPath
    && item.loginState !== "logged_out" && item.loginState !== "config_invalid" && agentEnabled(overrides, item.id));
  const chosen = preferred.map((id) => able.find((item) => item.id === id)).find(Boolean) ?? able[0];
  return chosen && { id: chosen.id, name: chosen.name };
}

export function parseGitTextKind(value: unknown): GitTextKind {
  if (value !== "commit" && value !== "pull-request") throw new Error("Choose a commit message or a pull request.");
  return value;
}

/** Everything but a commit's scope, which has its own check. */
export function parseGitTextNotes(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > GIT_TEXT_NOTES_LIMIT) throw new Error(`Notes must be text of at most ${GIT_TEXT_NOTES_LIMIT} characters.`);
  return value.trim() || undefined;
}

export function parseNewPullRequest(value: unknown): NewPullRequestInput {
  if (value === undefined) return {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("A new pull request must be an object.");
  const raw = value as Record<string, unknown>;
  const text = (key: "title" | "body" | "sessionId" | "base", limit: number) => {
    const item = raw[key];
    if (item === undefined) return {};
    if (typeof item !== "string") throw new Error(`A pull request's ${key} must be text.`);
    if (item.length > limit) throw new Error(`Shorten the ${key === "body" ? "description" : key}: ${limit.toLocaleString("en-US")} characters at most.`);
    return { [key]: item };
  };
  const flag = (key: "draft" | "exact") => {
    const item = raw[key];
    if (item === undefined) return {};
    if (typeof item !== "boolean") throw new Error(`A pull request's ${key} must be true or false.`);
    return { [key]: item };
  };
  const exact = flag("exact");
  // Only an exact title is GitHub's title as it stands; the other form may carry a whole commit message.
  return { ...text("title", raw.exact === true ? PULL_REQUEST_TITLE_LIMIT : PULL_REQUEST_BODY_LIMIT), ...text("body", PULL_REQUEST_BODY_LIMIT), ...flag("draft"), ...exact, ...text("base", 256), ...text("sessionId", 256) };
}
