import type { ChatMessage, ReasoningSummary, Run, RunEvent } from "@capsule/shared";
import { ENDED_RUN_STATUSES, readToolStep, reportsTarget, requestedTool, toolLabel, type ToolKind, type ToolObservation } from "@capsule/shared";

export { toolLabel, type ToolKind, type ToolObservation };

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

/** What the agent thought on the way, before the step at `at` in the row's tools. */
export interface Thought { at: number; note: Extract<WorkNote, { kind: "reasoning" }> }

export type TranscriptRow =
  | { kind: "message"; id: string; message: ChatMessage }
  /** All the work between two messages. Thoughts are part of it: a row for each left a long turn as a wall of rows. */
  | { kind: "activity"; id: string; tools: ToolObservation[]; thoughts: Thought[] }
  | { kind: "note"; id: string; note: WorkNote };

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** A note from one event, or nothing when the event is not one a person needs in the log. */
function workNote(event: RunEvent, data: Record<string, unknown>, stream: string, settled: boolean, reasoning: ReasoningSummary): WorkNote | undefined {
  const base = { id: event.id, timestamp: event.timestamp };
  if (stream === "thinking" || /^(think|thought|reason)/u.test(event.type)) {
    const body = event.message || text(data.text);
    return reasoning !== "hidden" && body ? { ...base, kind: "reasoning", text: data.segment === true ? `${body.trim()}\n\n` : body } : undefined;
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
      detail: answers.map((row) => `${row.question}${/[?:.]$/u.test(row.question) ? "" : ":"} ${row.answer}`).join("\n") };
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
export function turnTranscript(messages: ChatMessage[], events: RunEvent[], run: Run, options?: { reasoning?: ReasoningSummary; /** List every step there is, not only the latest. */ all?: boolean }) {
  const calls = new Map<string, ToolObservation>();
  const notes: WorkNote[] = [];
  /* What a person answered, by the tool call it was for. An older record names only the request. */
  const answers = new Map<string, { note: WorkNote; outcome: "once" | "session" | "denied" }>();
  const requested = new Map<string, string>();
  const settled = ENDED_RUN_STATUSES.has(run.status) || Boolean(run.completedAt);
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
    calls.set(id, readToolStep(data, { id, type: event.type, timestamp: event.timestamp, message: event.message }, previous));
  }
  const limit = options?.all ? Infinity : MAX_VISIBLE_TOOLS;
  const partial = calls.size > limit || events.some((event) => event.runId === run.id && event.data?.earlierEvents);
  const asked = new Set(requested.values());
  const tools = [...calls.values()].slice(-limit).map((tool): ToolObservation => {
    const outcome = answers.get(tool.id)?.outcome;
    // Stopped, or over, while it still waited for an answer: it never ran, whatever its agent calls that.
    if (!outcome) return settled && !["completed", "denied"].includes(tool.status) && asked.has(tool.id) ? { ...tool, status: "denied", unanswered: true } : tool;
    return outcome !== "denied" ? { ...tool, allowed: outcome } : tool.status === "completed" ? tool : { ...tool, status: "denied", details: { ...tool.details, blocked: undefined } };
  });
  /* The tool a request was for is listed already, so the answer is told there.
     A refusal always shows somewhere; what was allowed is the ordinary case and
     needs a row only from an agent that reports no tools. */
  const told = new Set(tools.filter((tool) => tool.allowed || tool.status === "denied").map((tool) => answers.get(tool.id)?.note));
  // Until the turn takes its first step, the live steps card is where its reasoning shows.
  const shown = notes.filter((note) => !told.has(note) && (note.kind !== "reasoning" || settled || tools.length > 0) && !(isAnswer(note) && note.outcome !== "denied" && tools.length));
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
      const last = rows.at(-1), { note } = entry;
      if (note.kind === "reasoning" && last?.kind === "activity" && !last.tools[0]!.details?.blocked) {
        const before = last.thoughts.at(-1);
        if (before?.at === last.tools.length) before.note = { ...before.note, text: before.note.text + note.text };
        else last.thoughts.push({ at: last.tools.length, note });
      } else if (last?.kind === "note" && last.note.kind === "reasoning" && note.kind === "reasoning") last.note = { ...last.note, text: last.note.text + note.text };
      else if (last?.kind === "note" && last.note.kind === "compaction" && note.kind === "compaction") last.note = { ...note, id: last.note.id };
      else rows.push({ kind: "note", id: `note:${note.id}`, note });
    } else {
      const last = rows.at(-1);
      // One the agent was stopped from is news, so it stands on its own rather than being counted with the rest.
      const alone = Boolean(entry.tool.details?.blocked);
      if (last?.kind === "activity" && !alone && !last.tools[0]!.details?.blocked) last.tools.push(entry.tool);
      else {
        const thoughts = !alone && last?.kind === "note" && last.note.kind === "reasoning" ? [{ at: 0, note: last.note }] : [];
        if (thoughts.length) rows.pop();
        rows.push({ kind: "activity", id: `activity:${entry.tool.id}`, tools: [entry.tool], thoughts });
      }
    }
  }
  return { rows, partial, hasActivity: tools.length > 0 };
}

export function toolObservationState(tool: ToolObservation, run: Run, stopping = false): string {
  if (tool.status === "failed") return "Failed";
  if (tool.status === "denied") return tool.unanswered ? "Not answered" : tool.details?.blocked ? "Blocked" : "Denied";
  if (tool.status === "completed") return "Completed";
  if (run.status === "cancelled") return "Stopped";
  if (run.completedAt || ["completed", "failed", "blocked"].includes(run.status)) return "Completion not reported";
  if (stopping) return "Stopping";
  if (run.status === "approval_required") return "Waiting";
  return tool.status === "running" ? "Running" : tool.status === "waiting" ? "Waiting" : "Reported";
}

export function toolKindOrder(tools: ToolObservation[]): ToolKind[] {
  return [...new Set(tools.map((tool) => tool.kind))];
}
