import { commandTitle, insideShell, isSearch } from "./command-title.js";
import { mergeDelegation, type DelegationDetails } from "./delegation.js";
import { readToolActivityDetails, type ToolActivityDetails } from "./tool-activity.js";
import { ownToolKind, ownToolLabel } from "./own-tools.js";
import { toolKindFrom, type ToolKind } from "./tool-run-summary.js";

/**
 * The readable part of a frame's text.
 *
 * Harnesses narrate their own plumbing: "Read File (pending)", "tool call
 * (completed): ```console …", a fenced block where a filename was expected.
 * Printed verbatim under a row that already says "Read 1 file", that is noise
 * at best and a contradiction at worst — a completed row is not pending.
 */
export function cleanActivityDetail(message: string | undefined): string | undefined {
  let text = (message ?? "").trim().split("\n")[0]?.trim() ?? "";
  if (!text) return undefined;
  // "tool call (completed): …", "tool call: …"
  text = text.replace(/^tool[_\s-]?call\s*(\([a-z]+\))?\s*:\s*/iu, "");
  // A fence, with or without a language, wherever it starts.
  text = text.replace(/```+\s*[a-z0-9]*\s*/giu, " ");
  // The status a frame carries about itself; the row's own glyph says this.
  text = text.replace(/\s*\((pending|completed|running|failed|done)\)\s*/giu, " ");
  // "Execute `cmd`" under a row that already says "Ran 3 commands": the verb repeats the row.
  text = text.replace(/^(execute|run|bash|shell)\s+(?=`)/iu, "");
  // Backticks are the agent's Markdown; cut to one line they are often left unbalanced.
  text = text.replace(/`+/gu, "");
  text = text.replace(/\s+/gu, " ").trim();
  if (!text || text.length < 2) return undefined;
  // A row is one line and is cut to fit where it is drawn. This only bounds what is kept.
  return text.slice(0, 400);
}

/** One tool call as a transcript shows it, in the window and in a terminal. */
export interface ToolObservation {
  id: string;
  timestamp: string;
  title: string;
  command: boolean;
  kind: ToolKind;
  status: "running" | "waiting" | "completed" | "failed" | "denied" | "reported";
  details?: ToolActivityDetails;
  /** Set when the step handed work to a subagent. */
  delegation?: DelegationDetails;
  /** A person let this one run: once, or for the rest of the conversation. */
  allowed?: "once" | "session";
  /** The turn ended before anyone answered, so it never ran. Its status is "denied". */
  unanswered?: true;
}

/** Tools whose own name reads as code. */
const PLAIN_TITLE: Record<string, string> = { WebSearch: "Search", WebFetch: "Fetch", NotebookEdit: "Edit", MultiEdit: "Edit", fileChange: "Edit", Grep: "Search for", Glob: "Find", TodoWrite: "Update the plan",
  TaskCreate: "Add to the plan:", TaskUpdate: "Update the plan", TaskList: "Read the plan", TaskGet: "Read the plan", "Run update_steps": "Update the plan", Skill: "Use skill",
  subAgentActivity: "Subagent", "automations.peek": "Read the automations", "automations.create": "Set up an automation", "automations.update": "Change an automation" };

/** What a step is doing, and what it did. One that failed or was refused keeps the plain word: it did not happen. */
const TENSES: Record<string, [doing: string, done: string]> = {
  Read: ["Reading", "Read"], Edit: ["Editing", "Edited"], Write: ["Writing", "Wrote"], Search: ["Searching", "Searched"],
  "Search for": ["Searching for", "Searched for"], Find: ["Looking for", "Looked for"], Fetch: ["Fetching", "Fetched"], "Update the plan": ["Updating the plan", "Updated the plan"], "Add to the plan:": ["Adding to the plan:", "Added to the plan:"], "Read the plan": ["Reading the plan", "Read the plan"], "Use skill": ["Using skill", "Used skill"],
  "Read the automations": ["Reading the automations", "Read the automations"], "Set up an automation": ["Setting up an automation", "Set up an automation"], "Change an automation": ["Changing an automation", "Changed an automation"],
};

/** Titles that only name the tool that ran a command. */
const SHELL_TITLE = /^(?:bash|powershell|shell|terminal|execute|exec|run|command)$/iu;

/** A tool's name without the form programs call it by: `mcp__tracker__create_issue` is "tracker: create issue". */
export function readableToolName(title: string, status?: string, input?: string): string {
  const server = /^mcp__(.+?)__(.+)$/u.exec(title);
  return ownToolLabel(title, status, input) ?? (server ? `${server[1]!.replace(/_/gu, " ")}: ${server[2]!.replace(/[_-]+/gu, " ")}` : title);
}

/** What a row says: what the agent said it was for, else the command itself, or the tool with the file, page or words it was given. */
export function toolLabel({ title, details, status, delegation, command }: Pick<ToolObservation, "title" | "details" | "delegation"> & { status?: ToolObservation["status"]; command?: boolean }): string {
  if (delegation) {
    const name = delegation.title ?? delegation.role ?? title;
    return status === "failed" && delegation.error ? `${name}: ${delegation.error}` : name;
  }
  const own = ownToolLabel(title, status, details?.input, details?.locations);
  if (own) return own;
  if (details?.purpose) return details.purpose;
  const given = details?.input?.split("\n").find((line) => line.trim())?.trim();
  const input = details?.input?.trim();
  if (SHELL_TITLE.test(title)) return input ? commandTitle(input) : title;
  // A title is cut to one short line, so the command it was cut from says more.
  if (command && /\s/u.test(title)) {
    // The title may still be in the shell that the command itself was taken out of.
    const whole = input?.replace(/`+/gu, "").replace(/\s+/gu, " ") ?? "", cut = insideShell(title).trim();
    return commandTitle(input && (whole.startsWith(title) || (cut && whole.startsWith(cut))) ? input : title);
  }
  if (title.startsWith("mcp__")) return readableToolName(title);
  // Any longer title already says what it is about.
  if (!/^[\w-]+$/u.test(title) && !Object.hasOwn(PLAIN_TITLE, title)) return title;
  const files = new Set(details?.changes?.map((change) => change.path) ?? details?.locations).size;
  const subject = given ?? (files > 1 ? `${files} files` : (details?.changes?.[0]?.path ?? details?.locations?.[0])?.split(/[\\/]/u).filter(Boolean).at(-1));
  const plain = Object.hasOwn(PLAIN_TITLE, title) ? PLAIN_TITLE[title]! : title;
  const tense = TENSES[plain];
  const name = (status === "running" ? tense?.[0] : status === "completed" ? tense?.[1] : undefined) ?? plain;
  return subject ? `${name} ${subject}` : name;
}

/** One event about a call, read over what was known of it. New output replaces the old whole. */
export function readToolStep(data: Record<string, unknown>, event: { id: string; type: string; timestamp: string; message?: string }, previous?: ToolObservation): ToolObservation {
  const stream = String(data.streamKind ?? event.type);
  const text = typeof data.title === "string" ? data.title : previous?.title || event.message || (typeof data.text === "string" ? data.text : "");
  const next = readToolActivityDetails(data);
  const reads = cleanActivityDetail(text) ?? previous?.title ?? "Tool activity";
  // One agent says only "File" and its path, whatever it does to it.
  const title = /^File \S/u.test(reads) && next.locations?.length && (data.kind === "read" || data.kind === "edit") ? (data.kind === "read" ? "Read" : "Edit") : reads;
  const status = String(data.status ?? event.type.split(".")[1] ?? "");
  const reported = status === "failed" ? "failed"
    : /^(completed|done)$/u.test(status) ? "completed"
      : /^(in_progress|running)$/u.test(status) ? "running"
        : status === "pending" ? "waiting" : previous?.status ?? "reported";
  const own = ownToolKind(title, next.locations ?? previous?.details?.locations);
  const command = !own && (data.kind === "execute" || stream === "command" || previous?.command === true
    // Only a guess from the title, for an agent that does not say.
    || data.kind === undefined && /^(execute|run|ran|exec|bash|powershell|shell|sh|git|gh|ls|rg|grep)\b/iu.test(title));
  const inferred = own ?? toolKindFrom(data.kind, title, command);
  const delegation = mergeDelegation(previous?.delegation, data.delegation);
  // A tail from an earlier snapshot must not hang off a later head.
  const kept = next.output === undefined ? previous?.details : { ...previous?.details, outputTail: undefined, omittedLines: undefined };
  const details = { ...kept, ...next };
  const nothingFound = command && details.exitCode === 1 && !details.output && isSearch(details.input ?? title);
  if (nothingFound) details.exitCode = undefined;
  return {
    id: event.id, timestamp: previous?.timestamp ?? event.timestamp, title, command,
    kind: delegation ? "delegate" : inferred !== "other" ? inferred : previous?.kind ?? inferred,
    // Launching one into the background ends the call, not the work. One that was blocked is reported as failed, and never ran.
    status: details.blocked ? "denied" : nothingFound ? "completed" : command && details.exitCode && reported === "completed" ? "failed" : reported === "completed" && delegation?.background && !delegation.finished ? "running" : reported,
    ...(delegation ? { delegation } : {}),
    details,
  };
}
