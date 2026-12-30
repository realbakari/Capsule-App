import { once } from "node:events";
import { fstatSync } from "node:fs";
import type { Readable } from "node:stream";
import { setTimeout } from "node:timers/promises";
import type { ApprovalRequest, ChatMessage, Project, Run, RunEvent, Session } from "@capsule/shared";
import { LOCAL_MAX_LINE, readToolStep, REPORT_GRACE_MS, toolLabel, type HarnessLiveStatus } from "@capsule/shared";
import { UsageError } from "./args.js";
import { CommandError, startedFrom, type Client } from "./client.js";
import { shortId, type AgentChoice } from "./folder.js";
import { clean, cleanLine, reveal } from "./text.js";

export const EXIT = { done: 0, failed: 1, usage: 2, waiting: 3, interrupted: 130 } as const;

export interface RunOptions { client: Client; project: Project; session?: Session; agent: AgentChoice; model?: string; worktree: boolean; prompt: string; json: boolean; wait: boolean }
interface Output { answer(text: string): void; note(text: string): void }

/**
 * One turn, for scripts. The answer is the only thing on standard output;
 * progress and questions go to standard error. It never answers a request
 * itself: it says what is asked and where to answer, and waits or leaves.
 */
export async function runOnce(options: RunOptions, output: Output, interrupted: (stop: () => void) => void): Promise<number> {
  const { client, json } = options;
  const line = (value: Record<string, unknown>) => { if (json) output.answer(`${JSON.stringify(value)}\n`); };
  const note = (text: string) => { if (!json) output.note(`${text}\n`); };
  let session = options.session;
  let run: Run | undefined = undefined;
  let closed = false;
  /** The turn that ended while subagents work on. What they report comes as the agent's own next turn. */
  let paused: Run | undefined;
  const turns = new Set<string>();
  let sending = false;
  let stopped = false;
  const answered = new Set<string>();
  const told = new Set<string>();
  const said = new Set<string>();
  const early: Array<[string, unknown]> = [];
  let settle: (code: number) => void = () => {};
  const over = new Promise<number>((resolve) => { settle = resolve; });

  const asked = (approval: ApprovalRequest) => {
    if (approval.status !== "pending" || approval.runId !== run?.id || told.has(approval.id)) return;
    told.add(approval.id);
    const question = approval.details?.questions?.[0]?.question;
    const what = cleanLine(reveal(question ?? approval.details?.command ?? approval.target));
    line({ type: "waiting", kind: question ? "question" : "permission", text: reveal(question ?? approval.details?.command ?? approval.target), session: session!.id });
    note(`${question ? "The agent asks" : `${cleanLine(approval.agentName)} asks to use ${cleanLine(approval.action)}`}: ${what}`);
    if (options.wait) note(`Answer in Capsule, on your phone, or with: capsule -s ${shortId(session!.id)}`);
    else settle(EXIT.waiting);
  };
  const ended = (next: Run) => {
    if (next.status === "queued" || next.status === "running" || next.status === "waiting" || next.status === "approval_required" || closed) return;
    closed = true;
    // The reply is saved a moment before or after the turn closes; reading it back settles which.
    void client.call<ChatMessage[]>("listMessages", next.sessionId).then((messages) => { for (const message of messages) wrote(message); }, () => undefined).then(async () => {
      if (!answered.has(next.id) && next.result?.trim()) {
        if (json) line({ type: "answer", text: next.result });
        else output.answer(`${clean(next.result).trim()}\n`);
      }
      const more = next.status === "completed" && !stopped && await subagents();
      if (run?.id !== next.id) return;
      if (!more) { finish(next); return; }
      note("Subagents are still working. Waiting for what they report.");
      paused = next;
    });
  };
  const finish = (last: Run) => {
    const ok = last.status === "completed";
    line({ type: "end", status: last.status, session: last.sessionId, ...(last.error ? { error: last.error } : {}) });
    if (!ok) note(last.status === "cancelled" ? "Stopped." : cleanLine(last.error ?? "") || "The turn did not finish.");
    settle(ok ? EXIT.done : stopped ? EXIT.interrupted : EXIT.failed);
  };
  /** Only an agent Capsule itself runs says so. Asking through the Gateway would send it a command. */
  const subagents = async () => {
    const [{ openclawSessionKey } = {} as Partial<Session>] = (await client.call<Session[]>("listSessions", options.project.id).catch(() => [])).filter((item) => item.id === session!.id);
    if (!openclawSessionKey?.startsWith("direct:")) return 0;
    return (await client.call<HarnessLiveStatus>("harnessStatus", session!.id).catch(() => undefined))?.parsed?.subagentsAtWork ?? 0;
  };
  /** The last subagent may end without the agent saying anything more. */
  const workChanged = async () => {
    const last = paused;
    if (!last || await subagents()) return;
    await setTimeout(REPORT_GRACE_MS);
    if (paused !== last || await subagents() || paused !== last) return;
    paused = undefined;
    finish(last);
  };
  const follow = (next: Run) => { run = next; turns.add(next.id); closed = false; paused = undefined; };
  const wrote = (message: ChatMessage) => {
    if (message.role !== "assistant" || !turns.has(message.runId ?? "") || said.has(message.id)) return;
    said.add(message.id);
    if (json) line({ type: "answer", text: message.content });
    else output.answer(`${answered.size ? "\n" : ""}${clean(message.content).trim()}\n`);
    answered.add(message.runId!);
  };
  const steps = new Map<string, string>();
  const heard = (event: string, payload: unknown) => {
    if (!payload || typeof payload !== "object") return;
    // Events that arrive before the app has named this turn are read once it has.
    if (!run) { early.push([event, payload]); return; }
    if (event === "message") wrote(payload as ChatMessage);
    else if (event === "approval") asked(payload as ApprovalRequest);
    else if (event === "state") void workChanged();
    else if (event === "run") {
      if ("prompt" in payload) {
        const next = payload as Run;
        // A turn nobody wrote a message for is the agent's own.
        if (closed && next.sessionId === run.sessionId && !next.prompt && !turns.has(next.id)) follow(next);
        if (next.id === run.id) ended(next);
        return;
      }
      const item = payload as RunEvent;
      const id = item.data?.toolCallId;
      if (item.runId !== run.id || item.type !== "tool" || typeof id !== "string") return;
      const step = readToolStep(item.data!, { id, type: item.type, timestamp: item.timestamp, message: item.message });
      if (step.status === "running" || steps.get(id) === step.status) return;
      steps.set(id, step.status);
      if (!["completed", "failed", "denied"].includes(step.status)) return;
      line({ type: "step", text: toolLabel(step), status: step.status, kind: step.kind });
      note(`${step.status === "completed" ? "·" : "✕"} ${cleanLine(toolLabel(step))}`);
    }
  };
  client.onEvent = (event, payload) => heard(event.replace("capsule:event:", ""), payload);
  client.onClose = () => { note("Capsule closed before the turn finished."); line({ type: "error", error: "Capsule closed before the turn finished." }); settle(EXIT.failed); };
  const stop = (id: string) => { void client.call("stopRun", id).catch(() => settle(EXIT.interrupted)); };
  interrupted(() => {
    const leave = stopped || !sending || paused;
    stopped = true;
    if (leave) {
      if (sending && !run) note("The agent may still start. Stop it in Capsule.");
      settle(EXIT.interrupted);
      return;
    }
    note("Stopping.");
    // A message on its way has no turn to stop yet. It is stopped once the app names it.
    if (run) stop(run.id);
  });
  /** The app's answer, or nothing once this command has ended. */
  const reply = <T>(work: Promise<T>): Promise<T | undefined> => Promise.race([work, over.then(() => undefined)]);

  session ??= await reply(client.call<Session>("createSession", { projectId: options.project.id, agentId: options.agent.id, title: "New conversation", ...startedFrom(), ...(options.worktree ? { workspaceMode: "worktree" } : {}) }));
  if (!session) return over;
  if (options.model) await reply(client.call("setSessionModel", session.id, options.model));
  if (stopped) return over;
  line({ type: "start", session: session.id, project: options.project.name, agent: options.agent.id });
  sending = true;
  const sent = await reply(client.call<{ run: Run }>("sendMessage", { sessionId: session.id, content: options.prompt }));
  if (!sent) return over;
  run = sent.run;
  turns.add(run.id);
  if (stopped) stop(run.id);
  for (const [event, payload] of early.splice(0)) heard(event, payload);
  for (const approval of await client.call<ApprovalRequest[]>("listApprovals", "pending")) asked(approval);
  // It may have ended while those were read.
  const now = await client.call<Run | undefined>("getRun", run.id);
  if (now) ended(now);
  const code = await over;
  if (code === EXIT.done || code === EXIT.waiting) note(`capsule -s ${shortId(session.id)} continues this conversation.`);
  return code;
}

/** Whether standard input was handed over on purpose, with `|` or `<`. */
export function isPipeOrFile(descriptor: number): boolean {
  const kind = fstatSync(descriptor);
  return kind.isFIFO() || kind.isFile();
}

/**
 * All of standard input. A program that starts this one often leaves its own
 * input attached and never closes it, so with `optional` one that stays silent is left alone.
 */
export async function pipedIn(input: Readable, optional: boolean, gaveUp: () => void = () => undefined, patience = 1000): Promise<string> {
  // Before anything arrives, so what is already waiting is not decoded a second time.
  input.setEncoding("utf8");
  if (optional && await Promise.race([once(input, "readable"), setTimeout(patience, "silent")]) === "silent") {
    input.destroy();
    gaveUp();
    return "";
  }
  let text = "";
  for await (const chunk of input) {
    text += chunk as string;
    if (text.length > 1024 * 1024) throw new CommandError("That is more than 1 MB to read. Save it to a file and name the file instead.");
  }
  return text;
}

/** Room for the call around the text, and for how JSON writes line breaks and quotes. */
const MAX_PROMPT = LOCAL_MAX_LINE - 1024;

/** What to send: the words given, then whatever was piped in. */
export function fullPrompt(words: string | undefined, piped: string): string {
  const text = [words?.trim() ?? "", piped.trim() ? piped.trimEnd() : ""].filter(Boolean).join("\n\n");
  if (!text) throw new UsageError('Say what to do, such as: capsule run "Fix the failing test"');
  // Before a conversation is made for it: the app hangs up on a longer line.
  if (JSON.stringify(text).length > MAX_PROMPT) throw new UsageError("That is too much text for one message (4 MB at most). Save it in the project folder and name the file instead.");
  return text;
}
