import type { ChatMessage, ReasoningSummary, Run, RunEvent } from "@capsule/shared";
import { readToolActivityDetails, reportsTarget, requestedTool, type ToolActivityDetails, type ToolKind } from "@capsule/shared";
import { cleanActivityDetail } from "./activity";

export type { ToolKind };

export interface ToolObservation {
  id: string;
  timestamp: string;
  title: string;
  command: boolean;
  kind: ToolKind;
  status: "running" | "waiting" | "completed" | "failed" | "denied" | "reported";
  details?: ToolActivityDetails;
  /** A person let this one run: once, or for the rest of the conversation. */
  allowed?: "once" | "session";
}

/** Tools whose own name reads as code. */
const PLAIN_TITLE: Record<string, string> = { WebSearch: "Search", WebFetch: "Fetch", NotebookEdit: "Edit", MultiEdit: "Edit", fileChange: "Edit", Grep: "Search for", Glob: "Find", TodoWrite: "Update the plan" };

/** What a step is doing, and what it did. One that failed or was refused keeps the plain word: it did not happen. */
const TENSES: Record<string, [doing: string, done: string]> = {
  Read: ["Reading", "Read"], Edit: ["Editing", "Edited"], Write: ["Writing", "Wrote"], Search: ["Searching", "Searched"],
  "Search for": ["Searching for", "Searched for"], Find: ["Looking for", "Looked for"], Fetch: ["Fetching", "Fetched"], "Update the plan": ["Updating the plan", "Updated the plan"],
};

/** Titles that only name the tool that ran a command. */
const SHELL_TITLE = /^(?:bash|shell|terminal|execute|exec|run|command)$/iu;

/** What a row says: what the agent said it was for, else the command itself, or the tool with the file, page or words it was given. */
export function toolLabel({ title, details, status }: Pick<ToolObservation, "title" | "details"> & { status?: ToolObservation["status"] }): string {
  if (details?.purpose) return details.purpose;
  const given = details?.input?.split("\n").find((line) => line.trim())?.trim();
  // Where it ran is the same for every step of a turn, so the row starts at what it did.
  if (SHELL_TITLE.test(title)) return given?.replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+?)\s*(?:&&|;)\s*(?=\S)/u, "") ?? title;
  const server = /^mcp__(.+?)__(.+)$/u.exec(title);
  if (server) return `${server[1]!.replace(/_/gu, " ")}: ${server[2]!.replace(/[_-]+/gu, " ")}`;
  // Any longer title already says what it is about.
  if (!/^[\w-]+$/u.test(title)) return title;
  const files = new Set(details?.changes?.map((change) => change.path) ?? details?.locations).size;
  const subject = given ?? (files > 1 ? `${files} files` : (details?.changes?.[0]?.path ?? details?.locations?.[0])?.split(/[\\/]/u).findLast(Boolean));
  const plain = PLAIN_TITLE[title] ?? title;
  const tense = TENSES[plain];
  const name = (status === "running" ? tense?.[0] : status === "completed" ? tense?.[1] : undefined) ?? plain;
  return subject ? `${name} ${subject}` : name;
}

/**
 * What else the work log keeps beside tool calls: the agent's reasoning, a
 * person's answer to an approval or question, and a context compaction. Each
 * is one quiet row; none of them is the agent's reply.
 */
export type WorkNote =
  | { kind: "reasoning"; id: string; timestamp: string; text: string }
  | { kind: "decision"; id: string; timestamp: string; outcome: "allowed" | "allowed-session" | "denied" | "unanswered" | "answered"; subject: string; detail?: string }
  /** What Capsule or the agent did to this turn that its reply does not say, such as a request that was declined. */
  | { kind: "notice"; id: string; timestamp: string; text: string }
  /** The agent checked its goal, or finished with it. */
  | { kind: "goal"; id: string; timestamp: string; outcome: "not-met" | "met" | "blocked"; reason?: string }
  | { kind: "compaction"; id: string; timestamp: string; active: boolean; automatic: boolean };

export type TranscriptRow =
  | { kind: "message"; id: string; message: ChatMessage }
  | { kind: "activity"; id: string; tools: ToolObservation[] }
  | { kind: "note"; id: string; note: WorkNote };

const SETTLED_STATUSES: ReadonlyArray<Run["status"]> = ["completed", "failed", "cancelled", "blocked"];

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** A note from one event, or nothing when the event is not one a person needs in the log. */
function workNote(event: RunEvent, data: Record<string, unknown>, stream: string, settled: boolean, reasoning: ReasoningSummary): WorkNote | undefined {
  const base = { id: event.id, timestamp: event.timestamp };
  if (stream === "thinking" || /^(think|thought|reason)/u.test(event.type)) {
    // The live steps card shows reasoning while the turn runs; the log keeps it after.
    const body = event.message || text(data.text);
    return settled && reasoning !== "hidden" && body ? { ...base, kind: "reasoning", text: data.segment === true ? `${body.trim()}\n\n` : body } : undefined;
  }
  if (event.type === "goal") {
    const status = (data.goal as { status?: unknown } | undefined)?.status;
    // Setting and pausing it are the person's own doing, and their message and Stop already show it.
    const outcome = status === "complete" ? "met" : status === "blocked" ? "blocked" : status === "active" && (data.goal as { checks?: number }).checks ? "not-met" : undefined;
    return outcome && { ...base, kind: "goal", outcome, ...(text(data.reason) ? { reason: text(data.reason) } : {}) };
  }
  // Why the agent is waiting shows beside its progress, and is over once it goes on.
  if (event.type === "notice") return "waiting" in data || !text(event.message) ? undefined : { ...base, kind: "notice", text: event.message.trim() };
  if (stream === "compaction" || event.type === "compaction") {
    return { ...base, kind: "compaction", active: !settled && data.phase === "start", automatic: data.trigger !== "manual" };
  }
  // Only the engine's record carries a decision; a runtime's own "approval.resolved" frame is not one.
  if (event.type === "approval.resolved" && typeof data.decision === "string") {
    const outcome = data.question === true ? "unanswered" : data.decision === "denied" ? "denied"
      : data.decision === "approved_session" ? "allowed-session" : "allowed";
    const target = text(data.target);
    // "Denied: Allow Bash?" says two things at once; the tool's name is enough.
    return { ...base, kind: "decision", outcome, subject: requestedTool(text(data.action) ?? "Request"), ...(target && reportsTarget({ target }) ? { detail: target } : {}) };
  }
  if (event.type === "question.answered" && Array.isArray(data.questions)) {
    const answers = data.questions.flatMap((row) => row && typeof row === "object" && typeof (row as { answer?: unknown }).answer === "string"
      ? [{ question: String((row as { question?: unknown }).question ?? ""), answer: answerWithFiles(row as { answer: string; files?: unknown }) }] : []);
    if (!answers.length) return undefined;
    return { ...base, kind: "decision", outcome: "answered",
      subject: answers.length === 1 ? answers[0]!.answer : `${answers.length} questions`,
      detail: answers.map((row) => `${row.question}: ${row.answer}`).join("\n") };
  }
  return undefined;
}

/** Why the agent is waiting right now, such as a busy provider, until it goes on. */
export function waitingNotice(run: Pick<Run, "id">, events: readonly RunEvent[]): string | undefined {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]!;
    if (event.runId === run.id && event.type === "notice" && "waiting" in (event.data ?? {})) return event.data?.waiting === true ? text(event.message) : undefined;
  }
  return undefined;
}

/** A person's answer to a request to act, as opposed to an answer to the agent's question. */
const isAnswer = (note: WorkNote): note is Extract<WorkNote, { kind: "decision" }> => note.kind === "decision" && ["allowed", "allowed-session", "denied"].includes(note.outcome);

/** "SQLite, with shot.png", or the files alone when they were the answer. */
function answerWithFiles({ answer, files }: { answer: string; files?: unknown }): string {
  const names = (Array.isArray(files) ? files : []).flatMap((file: { name?: unknown }) => typeof file?.name === "string" ? [file.name] : []).join(", ");
  return !names ? answer : answer ? `${answer}, with ${names}` : names;
}

const MAX_VISIBLE_TOOLS = 100;

/** One invocation stays at its first observation, even when completion arrives later. */
export function turnTranscript(messages: ChatMessage[], events: RunEvent[], run: Run, options?: { reasoning?: ReasoningSummary }) {
  const calls = new Map<string, ToolObservation>();
  const notes: WorkNote[] = [];
  /* What a person answered, by the tool call it was for. An older record names only the request. */
  const answers = new Map<string, { note: WorkNote; outcome: "once" | "session" | "denied" }>();
  const requested = new Map<string, string>();
  const settled = SETTLED_STATUSES.includes(run.status) || Boolean(run.completedAt);
  for (const event of events) {
    if (event.runId !== run.id) continue;
    const nested = event.data?.data;
    const data: Record<string, unknown> = { ...(nested && typeof nested === "object" ? nested : {}), ...event.data };
    const stream = String(data.streamKind ?? event.type);
    if (!/^(tool|command|patch)(?:[._-]|$)/u.test(stream)) {
      const note = workNote(event, data, stream, settled, options?.reasoning ?? "visible");
      if (note && !(note.kind === "notice" && notes.some((other) => other.kind === "notice" && other.text === note.text))) notes.push(note);
      const request = event.type === "approval.requested" ? data.approval as { id?: unknown; details?: { toolCallId?: unknown } } | undefined : undefined;
      if (typeof request?.id === "string" && typeof request.details?.toolCallId === "string") requested.set(request.id, request.details.toolCallId);
      if (note && isAnswer(note)) {
        const call = typeof data.toolCallId === "string" ? data.toolCallId : requested.get(String(data.approvalId));
        if (call) answers.set(call, { note, outcome: note.outcome === "denied" ? "denied" : note.outcome === "allowed-session" ? "session" : "once" });
      }
      continue;
    }
    const callId = typeof data.toolCallId === "string" && data.toolCallId ? data.toolCallId : undefined;
    // A completion without an invocation ID cannot safely be counted as a new call.
    if (!callId && /\.(completed|failed|done)$/u.test(event.type)) continue;
    const id = callId ?? event.id;
    const previous = calls.get(id);
    const text = typeof data.title === "string" ? data.title : previous?.title || event.message || (typeof data.text === "string" ? data.text : "");
    const title = cleanActivityDetail(text) ?? previous?.title ?? "Tool activity";
    const status = String(data.status ?? event.type.split(".")[1] ?? "");
    const reported = status === "failed" ? "failed"
      : /^(completed|done)$/u.test(status) ? "completed"
        : /^(in_progress|running)$/u.test(status) ? "running"
          : status === "pending" ? "waiting" : previous?.status ?? "reported";
    const command = data.kind === "execute" || stream === "command" || previous?.command === true
      || /^(execute|run|ran|exec|bash|shell|sh|git|gh|ls|rg|grep)\b/iu.test(title);
    const inferred = toolKindFrom(data.kind, title, command);
    const next = readToolActivityDetails(data);
    // New output replaces the old whole: a tail from an earlier snapshot must not hang off a later head.
    const kept = next.output === undefined ? previous?.details : { ...previous?.details, outputTail: undefined, omittedLines: undefined };
    calls.set(id, {
      id, timestamp: previous?.timestamp ?? event.timestamp, title, command,
      kind: inferred !== "other" ? inferred : previous?.kind ?? inferred,
      status: reported,
      details: { ...kept, ...next },
    });
  }
  const partial = calls.size > MAX_VISIBLE_TOOLS || events.some((event) => event.runId === run.id && event.data?.earlierEvents);
  const tools = [...calls.values()].slice(-MAX_VISIBLE_TOOLS).map((tool): ToolObservation => {
    const outcome = answers.get(tool.id)?.outcome;
    if (!outcome) return tool;
    return outcome !== "denied" ? { ...tool, allowed: outcome } : tool.status === "completed" ? tool : { ...tool, status: "denied" };
  });
  /* The tool a request was for is listed already, so the answer is told there.
     A refusal always shows somewhere; what was allowed is the ordinary case and
     needs a row only from an agent that reports no tools. */
  const told = new Set(tools.filter((tool) => tool.allowed || tool.status === "denied").map((tool) => answers.get(tool.id)!.note));
  const shown = notes.filter((note) => !told.has(note) && !(isAnswer(note) && note.outcome !== "denied" && tools.length));
  const entries = [
    ...messages.map((message, order) => ({ kind: "message" as const, message, time: Date.parse(message.createdAt), order })),
    ...tools.map((tool, order) => ({ kind: "tool" as const, tool, time: Date.parse(tool.timestamp), order: messages.length + order })),
    ...shown.map((note, order) => ({ kind: "note" as const, note, time: Date.parse(note.timestamp), order: messages.length + tools.length + order })),
  ];
  // Legacy rows without timestamps stay in input order at the end. Mixing a
  // pairwise fallback with chronological order would make the sort unstable.
  const sortableTime = (time: number) => Number.isFinite(time) ? time : Number.MAX_VALUE;
  entries.sort((a, b) => sortableTime(a.time) - sortableTime(b.time) || a.order - b.order);
  const rows: TranscriptRow[] = [];
  for (const entry of entries) {
    if (entry.kind === "message") rows.push({ kind: "message", id: entry.message.id, message: entry.message });
    else if (entry.kind === "note") {
      // Reasoning streams in pieces and a compaction can report its start and end: each stretch is one row.
      const last = rows.at(-1);
      if (last?.kind === "note" && last.note.kind === "reasoning" && entry.note.kind === "reasoning") last.note = { ...last.note, text: last.note.text + entry.note.text };
      else if (last?.kind === "note" && last.note.kind === "compaction" && entry.note.kind === "compaction") last.note = { ...entry.note, id: last.note.id };
      else rows.push({ kind: "note", id: `note:${entry.note.id}`, note: entry.note });
    } else {
      const last = rows.at(-1);
      if (last?.kind === "activity") last.tools.push(entry.tool);
      else rows.push({ kind: "activity", id: `activity:${entry.tool.id}`, tools: [entry.tool] });
    }
  }
  return { rows, partial, hasActivity: tools.length > 0 };
}

export function toolObservationState(tool: ToolObservation, run: Run, stopping = false): string {
  if (tool.status === "failed") return "Failed";
  if (tool.status === "denied") return "Denied";
  if (tool.status === "completed") return "Completed";
  if (run.status === "cancelled") return "Stopped";
  if (run.completedAt || ["completed", "failed", "blocked"].includes(run.status)) return "Completion not reported";
  if (stopping) return "Stopping";
  if (run.status === "approval_required") return "Waiting";
  return tool.status === "running" ? "Running" : tool.status === "waiting" ? "Waiting" : "Reported";
}

export function toolKindFrom(kind: unknown, title: string, command: boolean): ToolKind {
  const reported = typeof kind === "string" ? kind.toLowerCase() : "";
  if (reported === "read") return "read";
  if (reported === "edit") return "edit";
  if (reported === "delete") return "delete";
  if (reported === "move") return "move";
  if (reported === "switch_mode") return "switch_mode";
  if (reported === "search") return "search";
  if (reported === "execute") return "execute";
  if (reported === "think") return "think";
  if (reported === "fetch") return "fetch";
  if (command) return "execute";
  const text = title.toLowerCase();
  if (text.includes("todo") || /\bplan\b/.test(text)) return "todo";
  if (/^read\b|\bread_file\b|\bfileread\b/.test(text)) return "read";
  if (/\b(edit|write|patch|strreplace|apply_patch)\b/.test(text)) return "edit";
  if (/\b(grep|glob|search|find|websearch)\b/.test(text)) return "search";
  if (/\b(web|fetch|webfetch|http|browse)\b/.test(text)) return "fetch";
  if (/\b(bash|shell|exec|command|terminal)\b/.test(text)) return "execute";
  if (/\bthink\b/.test(text)) return "think";
  if (/\b(delete|unlink)\b/.test(text)) return "delete";
  if (/\b(move|rename)\b/.test(text)) return "move";
  return "other";
}

export function toolKindOrder(tools: ToolObservation[]): ToolKind[] {
  const seen = new Set<ToolKind>();
  const order: ToolKind[] = [];
  for (const tool of tools) {
    if (seen.has(tool.kind)) continue;
    seen.add(tool.kind);
    order.push(tool.kind);
  }
  return order;
}
