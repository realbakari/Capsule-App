import {
  isAcpCancelNotice, isAcpStatusNotice, parseUnifiedDiff, readToolStep, tasksFromRunEvents, toolLabel,
  type AgentQuestionAnswers, type ApprovalRequest, type ChatMessage, type CommandExpansion, type CommandList, type FileEntry, type FollowUps, type GitChange, type GitStatus,
  type HarnessDiscovery, type HarnessLiveStatus, type Project, type Run, type RunEvent, type RunTask, type Session, type ToolObservation, type TurnMode,
} from "@capsule/shared";
import { CommandError, startedFrom, type Client } from "./client.js";
import { composer, ends, keys, menu, type MenuItem } from "./composer.js";
import { choices, diffText, finishedPart, layout, lineCount, notice, panel, part, permission, permissionText, question, reply, shortPath, stepText, steps, turnEnd, unseen, userMessage, type Layout, type Reading } from "./conversation.js";
import { Editor } from "./editor.js";
import { isWorking, shortId, type AgentChoice } from "./folder.js";
import type { Key } from "./keys.js";
import { flow, FLOW_MS, mark, MARK_MS, markColumns } from "./mark.js";
import type { Paint } from "./palette.js";
import { Picker, Reader, type Item, type Overlay } from "./picker.js";
import type { Frame, Screen } from "./screen.js";
import { side, sideColumns } from "./side.js";
import { ago, clean, cleanLine, duration, pad, truncate, width, wrap } from "./text.js";
import { Transcript } from "./transcript.js";
import { tilde } from "./worktree.js";

export interface ChatStart {
  client: Client;
  project: Project;
  folder: string;
  agents: AgentChoice[];
  agent: AgentChoice;
  /** Why it is not the agent someone would expect. */
  note?: string;
  /** Where it runs, when that is not the folder it was started in. */
  place?: string;
  model?: string;
  worktree: boolean;
  session?: Session;
  prompt?: string;
}
interface Ask {
  approval: ApprovalRequest;
  title?: string;
  /** Keys count only once the person has paused, so nothing typed for the message answers a request that has just appeared. */
  since: number;
  /** For a question: which one, the row under the caret, what is ticked, and what is typed. */
  index: number; at: number; chosen: Set<number>; editor: Editor; answers: AgentQuestionAnswers;
}
const SETTLE_MS = 700;
/** How many of a conversation's messages are read when it opens. The app has the rest. */
const OPENED = 200;
const WHEEL_ROWS = 3;
/** The most conversations the first page lists. /resume has them all. */
const RECENT = 12;
const PERMISSION = [
  { key: "y", label: "Allow once", decision: "approved_once" }, { key: "a", label: "Allow for this conversation", decision: "approved_session" }, { key: "n", label: "Don't allow", decision: "denied" },
] as const;
/** The answers this request can take. */
const answersTo = ({ approval: { details } }: Ask) => PERMISSION.filter(({ key }) => key === "n" || (key === "y" ? details?.canApproveOnce : details?.canApproveSession) !== false);
const COMMANDS: ReadonlyArray<MenuItem & { busy?: boolean }> = [
  { name: "new", hint: "Start another conversation" },
  { name: "resume", hint: "Open an earlier conversation" },
  { name: "waiting", hint: "Answer any conversation that waits for you" },
  { name: "diff", hint: "Read what has changed" },
  { name: "steps", hint: "Read each step of the last turn, with its output" },
  { name: "agent", hint: "Choose the agent" },
  { name: "model", hint: "Choose the model" },
  { name: "plan", hint: "Switch between planning first and acting" },
  { name: "stop", hint: "Stop this turn", busy: true },
  { name: "app", hint: "Show this conversation in the Capsule app" },
  { name: "edit", hint: "Write the message in your own editor" },
  { name: "help", hint: "Keys and commands" },
  { name: "quit", hint: "Leave. The agent keeps working" },
];

export class Chat {
  private client: Client;
  private session?: Session;
  /** Made for a first message that has not been sent yet, so trying again does not make another. */
  private made?: Session;
  private run?: Run;
  private agent: AgentChoice;
  private model?: string;
  private worktree: boolean;
  private turnMode: TurnMode = "act";
  private home: boolean;
  private readonly started = Date.now();
  private branch?: string;
  /** What Git says has changed, for the column beside the conversation. */
  private changes: readonly GitChange[] = [];
  private looked = 0;
  private beside = false;
  private recent: Session[] = [];
  /** The recent conversation the arrows have reached on the home screen, or -1 in the message box. */
  private recentAt = -1;
  /** How many of them the window has room for. */
  private listed = 0;
  private others = 0;

  private readonly editor = new Editor();
  private history: string[] = [];
  private historyAt = -1;
  private unsent = "";
  private commands: Array<MenuItem & { own?: boolean; review?: boolean }> = [];
  private files: { query: string; found: string[] } = { query: "", found: [] };
  private menuAt = 0;
  private menuClosedFor?: string;

  private transcript = new Transcript();
  /** The first row of the window that shows the transcript. */
  private transcriptAt = 0;
  private lastBlock: "text" | "steps" | "none" = "none";
  private readonly seen = new Set<string>();
  private readonly ended = new Set<string>();
  private group: ToolObservation[] = [];
  private turnSteps: ToolObservation[] = [];
  /** The agent's own list for this turn, and the calls that only write it. */
  private plan: RunTask[] = [];
  private readonly planCalls = new Set<string>();
  private live = "";
  private shown = "";
  private status = "";
  private queue: FollowUps = { queue: [] };
  private sending = false;
  private sentTime = 0;
  /** Counts the conversations shown, so an answer meant for one is never drawn in the next. */
  private view = 0;
  private stopping = false;
  private asks: Ask[] = [];
  private overlay?: Overlay;
  private hint?: { text: string; until: number };
  private leaving = 0;
  private lastKey = 0;
  private focused = true;
  private offline = false;
  private timer?: ReturnType<typeof setTimeout>;
  private drawing = false;
  private finish: (code: number) => void = () => {};

  constructor(private readonly start: ChatStart, private readonly screen: Screen, private readonly paint: Paint, private readonly options: { still: boolean; reconnect: () => Promise<Client>; edit: (text: string) => Promise<string> }) {
    this.client = start.client;
    this.agent = start.agent;
    this.model = start.model;
    this.worktree = start.worktree;
    this.session = start.session;
    this.home = !start.session && !start.prompt;
  }

  async open(): Promise<number> {
    const done = new Promise<number>((resolve) => { this.finish = resolve; });
    this.listen();
    this.screen.start();
    if (this.session) await this.show(this.session);
    this.title();
    this.draw();
    void this.lookAround();
    // The first page keeps it above the message box.
    const notes = [this.home ? undefined : this.start.place, this.start.note && `${this.start.note}. /agent changes it`].filter(Boolean);
    if (notes.length) this.flash(notes.join(". "), 15_000);
    if (this.start.prompt) void this.send(this.start.prompt);
    return done;
  }

  // What the app says

  private listen(): void {
    this.client.onEvent = (event, payload) => { this.heard(event.replace("capsule:event:", ""), payload); this.draw(); };
    this.client.onClose = () => { void this.reconnect(); };
  }

  private async reconnect(): Promise<void> {
    this.offline = true;
    this.draw();
    for (let wait = 500; ; wait = Math.min(wait * 1.5, 5_000)) {
      await new Promise((resolve) => { setTimeout(resolve, wait); });
      try { this.client = await this.options.reconnect(); break; }
      // Only a version that no longer matches is worth leaving for. Anything else may pass.
      catch (error) { if (error instanceof CommandError && /updated|older/u.test(error.message)) { this.leave(error.message); return; } }
    }
    this.offline = false;
    this.listen();
    await this.catchUp();
    this.draw();
  }

  /** After a gap: what was missed, then whatever is still waiting. */
  private async catchUp(): Promise<void> {
    const { session } = this;
    if (!session) return;
    const [messages, runs] = await Promise.all([this.client.call<ChatMessage[]>("listMessages", session.id), this.client.call<Run[]>("listRuns", session.id)]);
    for (const message of messages) this.message(message);
    const last = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    if (last) this.follow(last);
    await Promise.all([this.refreshAsks(), this.refreshQueue()]);
  }

  private heard(event: string, payload: unknown): void {
    if (!payload || typeof payload !== "object") return;
    if (event === "message") { const message = payload as ChatMessage; if (message.sessionId === this.session?.id) this.message(message); }
    else if (event === "approval") {
      const approval = payload as ApprovalRequest;
      const mine = approval.sessionId ? approval.sessionId === this.session?.id : approval.runId === this.run?.id;
      if (approval.status !== "pending") this.asks = this.asks.filter((ask) => ask.approval.id !== approval.id);
      else if (mine) this.ask(approval);
      else void this.countWaiting();
    } else if (event === "run") {
      if ("prompt" in payload && "status" in payload) {
        const run = payload as Run;
        if (run.sessionId === this.session?.id) this.follow(run);
        else void this.countWaiting();
      } else {
        const item = payload as RunEvent;
        if (item.sessionId ? item.sessionId === this.session?.id : item.runId === this.run?.id) this.step(item);
      }
    } else if (event === "state") {
      const { command } = payload as { command?: string };
      if (command === "follow-ups-updated") void this.refreshQueue();
      if (command === "sessions-updated") void this.refreshSession();
    }
  }

  private message(message: ChatMessage): void {
    if (this.seen.has(message.id)) return;
    this.seen.add(message.id);
    if (message.role === "user") {
      this.commitLive();
      this.block((at) => userMessage(message.content, (message.attachments ?? []).map((file) => file.name), at, this.paint), "text", cleanLine(message.content));
      this.shown = "";
      return;
    }
    if (isAcpCancelNotice(message.content) || isAcpStatusNotice(message.content)) return;
    if (message.role === "system") { this.commitLive(); this.block((at) => notice(message.content, at, this.paint), "text"); return; }
    const rest = unseen(message.content, this.shown);
    this.live = "";
    this.shown = "";
    if (!rest.trim()) return;
    this.commitSteps();
    this.block((at) => reply(rest, at, this.paint), "text");
    if (message.contentTruncated) this.block((at) => notice("This reply is long. The Capsule app has all of it: /app", at, this.paint), "steps");
  }

  private step(event: RunEvent): void {
    if (this.ended.has(event.runId)) return;
    const nested = event.data?.data;
    const data: Record<string, unknown> = { ...(nested && typeof nested === "object" ? nested : {}), ...event.data };
    const stream = String(data.streamKind ?? event.type);
    const callId = typeof data.toolCallId === "string" && data.toolCallId ? data.toolCallId : undefined;
    const plan = tasksFromRunEvents([event]);
    if (plan.length) { this.plan = plan; if (callId) this.planCalls.add(callId); return; }
    if (callId && this.planCalls.has(callId)) return;
    if (event.type === "assistant") {
      this.commitSteps();
      this.status = "";
      this.live += event.message;
      const end = finishedPart(this.live);
      if (end) { this.printLive(this.live.slice(0, end)); this.live = this.live.slice(end); }
    } else if (/^(?:tool|command|patch)(?:[._-]|$)/u.test(stream)) {
      if (!callId && /\.(?:completed|failed|done)$/u.test(event.type)) return;
      this.commitText();
      const id = callId ?? event.id;
      const place = this.group.findIndex((tool) => tool.id === id);
      const known = this.turnSteps.findIndex((tool) => tool.id === id);
      const next = readToolStep(data, { id, type: event.type, timestamp: event.timestamp, message: event.message }, this.turnSteps[known]);
      if (place >= 0) this.group[place] = next; else if (known < 0) this.group.push(next);
      if (known >= 0) this.turnSteps[known] = next; else this.turnSteps.push(next);
      this.status = "";
      if (next.status !== "running" && next.status !== "waiting") { this.changed(); this.lookAtChanges(); }
    } else if (event.type === "notice" && "waiting" in data) this.status = data.waiting === true ? cleanLine(event.message) : "";
    else if (stream === "thinking") this.status = "Thinking";
  }

  private follow(run: Run): void {
    if (this.ended.has(run.id)) return;
    if (this.run?.id !== run.id) {
      this.turnSteps = []; this.plan = []; this.status = "";
      // Pressed while the message was on its way, Stop is meant for this turn.
      if (!this.sending) this.stopping = false;
    }
    this.run = run;
    if (isWorking(run.status) && !run.completedAt) {
      if (this.stopping) void this.call(() => this.client.call("stopRun", run.id));
      if (run.status === "approval_required") void this.refreshAsks();
      this.title();
      return;
    }
    this.ended.add(run.id);
    this.commitLive();
    const { turnSteps, plan } = this;
    this.block((at) => turnEnd(run, turnSteps, at, this.paint, plan), "text");
    this.asks = this.asks.filter((ask) => ask.approval.runId !== run.id);
    this.stopping = false;
    this.status = "";
    this.title();
    if (!this.focused) this.screen.bell();
    this.changed();
    void this.refreshBranch();
  }

  // What stays in the conversation

  /** The conversation's part of the window, beside the column a wide one has room for. */
  private get at(): Layout { return layout(this.screen.columns - this.sideColumns); }
  /** Taken only once there is something to put in it, and then kept so the conversation does not move back and forth. */
  private get sideColumns(): number {
    this.beside ||= this.plan.length > 0 || this.changes.length > 0;
    return !this.beside || this.screen.rows < 16 ? 0 : sideColumns(this.screen.columns);
  }

  private block(make: (at: Layout) => readonly string[], kind: "text" | "steps", user?: string): void {
    this.transcript.add(make, { gap: !(kind === "steps" && this.lastBlock === "steps"), user });
    this.lastBlock = kind;
  }
  private say(text: string, tone: "muted" | "red" | "yellow" | "green" = "muted"): void {
    // The first page has no conversation to say it in.
    if (this.home) this.flash(cleanLine(text), 6_000);
    else this.block((at) => notice(text, at, this.paint, tone), "text");
  }
  private printLive(text: string): void {
    this.shown += text;
    if (text.trim()) this.block((at) => reply(text, at, this.paint), "text");
  }
  private commitText(): void { if (this.live) { this.printLive(this.live); this.live = ""; } }
  private commitSteps(): void {
    if (!this.group.length) return;
    const { group, root } = this;
    this.block((at) => steps(group, at, this.paint, root), "steps");
    this.group = [];
  }
  private commitLive(): void { this.commitText(); this.commitSteps(); }
  private get root(): string | undefined { return this.session?.workingDirectory ?? this.start.project.workingDirectory; }

  /** Lets go of the conversation shown, for another or for none. */
  private reset(session?: Session): void {
    this.view++;
    this.transcript = new Transcript();
    this.beside = false;
    this.lastBlock = "none";
    this.sending = false;
    this.session = session;
    this.made = undefined;
    this.run = undefined;
    this.asks = [];
    this.group = [];
    this.turnSteps = [];
    this.plan = [];
    this.live = this.shown = this.status = "";
  }

  /** Opens a conversation: its name, its latest messages, then whatever it is doing now. */
  private async show(session: Session): Promise<void> {
    this.reset(session);
    // Opened before, its messages are to be shown again.
    this.seen.clear();
    this.agent = this.start.agents.find((agent) => agent.id === (session.harnessId ?? session.agentId)) ?? this.agent;
    this.model = session.modelOverride;
    this.turnMode = session.turnMode ?? "act";
    const [messages, runs] = await Promise.all([this.client.call<ChatMessage[]>("listMessages", session.id), this.client.call<Run[]>("listRuns", session.id)]);
    this.history = messages.filter((message) => message.role === "user").map((message) => message.content);
    const last = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    const earlier = messages.length - OPENED;
    if (earlier > 0) this.say(`${earlier} earlier ${earlier === 1 ? "message is" : "messages are"} in the Capsule app: /app`);
    for (const message of messages.slice(0, Math.max(0, earlier))) this.seen.add(message.id);
    for (const message of messages.slice(-OPENED)) this.message(message);
    if (last && isWorking(last.status)) {
      const events = await this.client.call<RunEvent[]>("listRunEvents", last.id);
      this.follow(last);
      // Its text so far is not in a message yet, but what it already said in full is.
      for (const event of events) if (event.type !== "assistant") this.step(event);
      if (last.result) this.live = unseen(last.result, messages.filter((message) => message.runId === last.id && message.role === "assistant").map((message) => message.content).join("\n"));
    } else if (last) { this.run = last; this.ended.add(last.id); }
    await Promise.all([this.refreshAsks(), this.refreshQueue(), this.refreshBranch()]);
    void this.refreshCommands();
  }

  // Asking the app

  private async call<T>(work: () => Promise<T>): Promise<T | undefined> {
    try { return await work(); }
    catch (error) { this.say(error instanceof Error ? error.message : String(error), "red"); this.draw(); return undefined; }
  }
  private async lookAround(): Promise<void> {
    const sessions = await this.client.call<Session[]>("listSessions", this.start.project.id).catch(() => []);
    this.recent = sessions.filter((session) => session.state === "active" && !session.temporary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, RECENT);
    await Promise.all([this.refreshBranch(), this.refreshCommands(), this.countWaiting()]);
    this.draw();
  }
  private async refreshBranch(): Promise<void> {
    const git = await this.client.call<GitStatus>("gitStatus", this.start.project.id, this.session?.id).catch(() => undefined);
    this.branch = git?.isRepo ? cleanLine(git.branch ?? "") : undefined;
    this.changes = git?.isRepo ? git.files ?? [] : [];
    this.draw();
  }
  /** While the agent works, now and then: only a wide window shows it. */
  private lookAtChanges(): void {
    if (!sideColumns(this.screen.columns) || Date.now() - this.looked < 2_000) return;
    this.looked = Date.now();
    void this.refreshBranch();
  }
  private async refreshCommands(): Promise<void> {
    const [own, live] = await Promise.all([
      this.client.call<CommandList>("commandsList", this.start.project.id).catch(() => undefined),
      this.session ? this.client.call<HarnessLiveStatus>("harnessStatus", this.session.id).catch(() => undefined) : undefined,
    ]);
    const known = new Set(COMMANDS.map((item) => item.name));
    this.commands = [
      ...(own?.commands ?? []).map((item) => ({ name: item.name, hint: item.description, argument: item.argumentHint, own: true, review: item.send === "review" })),
      ...(live?.parsed?.availableCommands ?? []).map((item) => ({ name: item.name.replace(/^\//u, ""), hint: item.description })),
    ].filter((item) => !known.has(item.name) && known.add(item.name));
  }
  private async refreshSession(): Promise<void> {
    if (!this.session) return;
    const id = this.session.id;
    const found = (await this.client.call<Session[]>("listSessions", this.start.project.id).catch(() => [])).find((session) => session.id === id);
    if (found && this.session?.id === id) { this.session = found; this.turnMode = found.turnMode ?? "act"; this.title(); this.draw(); }
  }
  private async refreshQueue(): Promise<void> {
    if (!this.session) return;
    this.queue = await this.client.call<FollowUps>("getFollowUps", this.session.id).catch(() => this.queue);
    this.draw();
  }
  private async pending(): Promise<ApprovalRequest[]> { return this.client.call<ApprovalRequest[]>("listApprovals", "pending").catch(() => []); }
  private async refreshAsks(): Promise<void> {
    const pending = await this.pending();
    for (const approval of pending) if (approval.sessionId === this.session?.id || (this.run && approval.runId === this.run.id)) this.ask(approval);
    this.draw();
  }
  private async countWaiting(): Promise<void> {
    const pending = await this.pending();
    this.others = new Set(pending.filter((item) => item.sessionId && item.sessionId !== this.session?.id).map((item) => item.sessionId)).size;
    this.draw();
  }

  // Requests that wait for the person

  private ask(approval: ApprovalRequest, title?: string, first = false): void {
    if (this.asks.some((ask) => ask.approval.id === approval.id)) return;
    this.commitLive();
    const ask: Ask = { approval, title, since: Date.now(), index: 0, at: 0, chosen: new Set(), editor: new Editor(), answers: {} };
    if (first) this.asks.unshift(ask); else this.asks.push(ask);
    if (!this.focused) this.screen.bell();
    this.title();
    setTimeout(() => this.draw(), SETTLE_MS + 20);
  }
  private ready(ask: Ask): boolean { return Date.now() - Math.max(ask.since, this.lastKey) >= SETTLE_MS; }
  private settled(ask: Ask): void {
    this.asks = this.asks.filter((other) => other !== ask);
    const next = this.asks[0];
    // The next one has only just come into view.
    if (next) { next.since = Date.now(); setTimeout(() => this.draw(), SETTLE_MS + 20); }
    this.title();
  }
  private async decide(ask: Ask, decision: "approved_once" | "approved_session" | "denied"): Promise<void> {
    this.settled(ask);
    // Said before the answer is sent, or the end of the turn it stops would come first.
    if (decision === "denied") this.say(`You did not allow ${cleanLine(ask.approval.details?.command ?? ask.approval.target).slice(0, 200)}`);
    const done = await this.call(async () => { await this.client.call("resolveApproval", ask.approval.id, decision); return true; });
    if (!done) { await this.refreshAsks(); return; }
    void this.countWaiting();
  }
  private async answer(ask: Ask, values: string[]): Promise<void> {
    const asked = ask.approval.details!.questions!;
    ask.answers[asked[ask.index]!.id] = values;
    if (ask.index + 1 < asked.length) { ask.index++; ask.at = 0; ask.chosen = new Set(); ask.editor = new Editor(); ask.since = Date.now(); return; }
    this.settled(ask);
    if (await this.call(async () => { await this.client.call("answerAgentQuestion", ask.approval.id, ask.answers); return true; })) {
      const told = asked.map((item) => `${item.question} ${item.secret ? "a private answer" : (ask.answers[item.id] ?? []).join(", ")}`);
      this.say(`You answered: ${told.join(" · ")}`, "green");
    } else await this.refreshAsks();
    void this.countWaiting();
  }
  private askKey(ask: Ask, key: Key): boolean {
    const asked = ask.approval.details?.questions;
    if (!asked?.length) {
      if (key.name !== "text") return ["enter", "newline", "tab", "back-tab", "escape", "up", "down"].includes(key.name);
      const choice = answersTo(ask).find((item) => item.key === key.text);
      if (choice) void this.decide(ask, choice.decision);
      else if (key.text === "v") this.read("What the agent asks", permissionText(ask.approval));
      return true;
    }
    const item = asked[ask.index]!;
    const last = item.options.length;
    const writes = item.allowOther || !last;
    const typing = writes && ask.at === last;
    const pick = (index: number) => {
      if (!item.multiSelect) { void this.answer(ask, [item.options[index]!.label]); return; }
      if (!ask.chosen.delete(index)) ask.chosen.add(index);
    };
    const submit = () => {
      const typed = ask.editor.text.trim();
      const values = [...[...ask.chosen].sort((a, b) => a - b).map((index) => item.options[index]!.label), ...(typed ? [typed] : [])];
      if (values.length) void this.answer(ask, values);
    };
    const count = last + (writes ? 1 : 0);
    if (key.name === "up" && !(typing && ask.editor.up())) ask.at = (ask.at + count - 1) % count;
    else if (key.name === "down" && !(typing && ask.editor.down())) ask.at = (ask.at + 1) % count;
    else if (key.name === "tab") ask.at = (ask.at + 1) % count;
    else if (typing) {
      if (key.name === "enter") submit();
      else if (key.name === "escape") ask.at = 0;
      else edit(ask.editor, key);
    } else if (key.name === "enter") { if (item.multiSelect && ask.chosen.size) submit(); else pick(ask.at); }
    else if (key.name === "text" && key.text === " ") pick(ask.at);
    else if (key.name === "text" && /^[1-9]$/u.test(key.text) && Number(key.text) <= last) { ask.at = Number(key.text) - 1; pick(ask.at); }
    else if (key.name === "text" && writes) { ask.at = last; edit(ask.editor, key); }
    else return ["escape", "back-tab", "newline", "text", "paste"].includes(key.name);
    return true;
  }

  // Keys

  key(key: Key): void {
    if (key.name === "focus" || key.name === "blur") { this.focused = key.name === "focus"; return; }
    if (this.overlay) { this.overlay.key(key); this.draw(); return; }
    if (this.reach(key)) { this.draw(); return; }
    const ask = this.asks[0];
    const settled = ask && this.ready(ask);
    this.lastKey = Date.now();
    if (key.name === "interrupt") { this.interrupt(); this.draw(); return; }
    this.leaving = 0;
    if (ask) {
      if (settled) { if (this.askKey(ask, key)) { this.lastKey = 0; this.draw(); return; } }
      // Still typing when it appeared: those keys belong to the message, and the request waits.
      else { if (key.name === "text" || key.name === "paste" || key.name === "backspace") edit(this.editor, key); setTimeout(() => this.draw(), SETTLE_MS + 20); this.draw(); return; }
    }
    this.write(key);
    this.draw();
  }

  /** Moving through the conversation, which works whatever waits below it. */
  private reach(key: Key): boolean {
    if (this.home) return key.name === "mouse";
    const { transcript } = this;
    if (key.name === "page-up") transcript.scroll(-transcript.page);
    else if (key.name === "page-down") transcript.scroll(transcript.page);
    else if (key.name === "previous") transcript.jump(-1);
    else if (key.name === "next") transcript.jump(1);
    else if (key.name === "mouse") {
      if (key.does === "wheel-up") transcript.scroll(-WHEEL_ROWS);
      else if (key.does === "wheel-down") transcript.scroll(WHEEL_ROWS);
      else if (key.does === "press") transcript.press(key.row - this.transcriptAt, key.column);
      else if (key.does === "drag") transcript.drag(key.row - this.transcriptAt, key.column);
      else { const text = transcript.release(); if (text) { this.screen.copy(text); this.flash("Copied"); } }
    } else return false;
    return true;
  }

  private interrupt(): void {
    // Cleared, not lost: Up brings it back.
    if (!this.editor.empty) { if (this.historyAt === -1) this.history.push(this.editor.text); this.editor.set(""); this.historyAt = -1; return; }
    if (this.busy && !this.stopping) { this.stop(); return; }
    if (Date.now() - this.leaving < 2_000) { this.leave(); return; }
    this.leaving = Date.now();
    this.hint = { text: "Press Ctrl+C again to leave", until: Date.now() + 2_000 };
    setTimeout(() => this.draw(), 2_020);
  }

  private write(key: Key): void {
    const open = this.menu();
    if (open) {
      const count = open.items.length;
      if (key.name === "up") { this.menuAt = (this.menuAt + count - 1) % count; return; }
      if (key.name === "down") { this.menuAt = (this.menuAt + 1) % count; return; }
      if (key.name === "escape") { this.menuClosedFor = this.editor.text; return; }
      if (key.name === "tab" || key.name === "enter") {
        const item = open.items[this.menuAt]!;
        if (open.kind === "file") this.editor.replaceBefore([...open.query].length + 1, `@${item.name} `);
        else if (key.name === "enter" && !item.argument) { this.editor.set(""); void this.command(item.name, ""); }
        else this.editor.set(`/${item.name} `);
        this.menuAt = 0;
        return;
      }
    }
    if (this.home && this.editor.empty && this.listed) {
      const chosen = this.recent[this.recentAt];
      // The list is above the box. Up enters it at its end, unless there is a message to bring back.
      if (key.name === "down") { this.recentAt = this.recentAt + 1 < this.listed ? this.recentAt + 1 : -1; return; }
      if (key.name === "up" && (this.recentAt >= 0 || !this.history.length)) { this.recentAt = this.recentAt < 0 ? this.listed - 1 : this.recentAt - 1; return; }
      if (key.name === "enter" && chosen) { void this.reopen(chosen); return; }
      this.recentAt = -1;
    }
    switch (key.name) {
      case "escape": if (!this.transcript.unselect()) this.transcript.toEnd(); return;
      case "end": if (this.editor.empty) this.transcript.toEnd(); else this.editor.end(); return;
      case "enter": this.submit(); return;
      case "back-tab": void this.togglePlan(); return;
      case "end-of-input": if (this.editor.empty) this.leave(); else this.editor.delete(); return;
      case "redraw": this.screen.redraw(); return;
      case "details": void this.readSteps(); return;
      case "edit": void this.editElsewhere(this.editor.text); return;
      case "up":
        if (this.editor.empty && this.historyAt === -1 && this.queue.queue.length) void this.takeBack();
        else if (!this.editor.up()) this.recall(1);
        return;
      case "down": if (!this.editor.down()) this.recall(-1); return;
      default: edit(this.editor, key); this.historyAt = -1; this.menuAt = 0;
    }
    void this.lookForFiles();
  }

  private async editElsewhere(text: string): Promise<void> {
    try { this.editor.set(await this.options.edit(text)); }
    catch (error) { this.editor.set(text); this.flash(error instanceof Error ? error.message : String(error)); }
    this.draw();
  }

  /** The last message in the queue, back in the box to change or drop. */
  private async takeBack(): Promise<void> {
    const last = this.queue.queue.at(-1);
    const { session } = this;
    if (!last || !session) return;
    if (last.attachments.length || last.skillId) { this.flash("That message has more than text. Change it in the Capsule app: /app"); return; }
    const next = await this.call(() => this.client.call<FollowUps>("updateFollowUps", session.id, { type: "remove", id: last.id }));
    if (!next) return;
    this.queue = next;
    if (this.editor.empty) this.editor.set(last.content); else this.history.push(last.content);
    this.draw();
  }

  private recall(direction: 1 | -1): void {
    const next = this.historyAt + direction;
    if (next < -1 || next >= this.history.length) return;
    if (this.historyAt === -1) this.unsent = this.editor.text;
    this.historyAt = next;
    this.editor.set(next === -1 ? this.unsent : this.history[this.history.length - 1 - next]!);
    this.menuClosedFor = this.editor.text;
  }

  private menu(): { kind: "command" | "file"; query: string; items: MenuItem[] } | undefined {
    const { text } = this.editor;
    if (text === this.menuClosedFor) return undefined;
    const before = this.editor.before();
    const command = /^\/(\S*)$/u.exec(before);
    if (command && before === text) {
      const query = command[1]!.toLowerCase();
      const all = [...COMMANDS.filter((item) => !item.busy || this.busy), ...this.commands];
      const items = [...all.filter((item) => item.name.toLowerCase().startsWith(query)), ...(query ? all.filter((item) => !item.name.toLowerCase().startsWith(query) && item.name.toLowerCase().includes(query)) : [])];
      return items.length ? { kind: "command", query, items } : undefined;
    }
    const file = /(?:^|\s)@([^\s@]*)$/u.exec(before);
    if (file && this.files.query === file[1] && this.files.found.length) return { kind: "file", query: file[1]!, items: this.files.found.map((name) => ({ name })) };
    return undefined;
  }
  private async lookForFiles(): Promise<void> {
    const query = /(?:^|\s)@([^\s@]*)$/u.exec(this.editor.before())?.[1];
    if (query === undefined || query === this.files.query) return;
    const found = await this.client.call<FileEntry[]>("searchFiles", this.start.project.id, query).catch(() => []);
    // Only the answer to what is typed now is worth showing.
    if (/(?:^|\s)@([^\s@]*)$/u.exec(this.editor.before())?.[1] !== query) return;
    this.files = { query, found: found.filter((entry) => entry.type === "file" && !entry.line).slice(0, 30).map((entry) => entry.path) };
    this.menuAt = 0;
    this.draw();
  }

  // Doing things

  private get busy(): boolean { return this.sending || Boolean(this.run && !this.ended.has(this.run.id) && isWorking(this.run.status)); }

  private submit(): void {
    const text = this.editor.text.trim();
    if (!text) return;
    const typed = /^\/(\S+)(?:\s+([\s\S]*))?$/u.exec(text);
    if (typed && [...COMMANDS, ...this.commands].some((item) => item.name === typed[1])) { this.editor.set(""); void this.command(typed[1]!, typed[2] ?? ""); return; }
    this.editor.set("");
    this.historyAt = -1;
    void this.send(text);
  }

  private async send(text: string): Promise<void> {
    if (this.history.at(-1) !== text) this.history.push(text);
    this.home = false;
    this.transcript.toEnd();
    if (this.offline) { this.editor.set(text); this.say("Capsule is not connected. Your message is still here.", "red"); return; }
    if (this.session && this.busy) {
      const { session } = this;
      const next = await this.call(() => this.client.call<FollowUps>("updateFollowUps", session.id, { type: "add", prompt: { content: text, attachments: [] } }));
      if (next) this.queue = next; else if (this.editor.empty) this.editor.set(text);
      this.draw();
      return;
    }
    this.sending = true;
    this.sentTime = Date.now();
    this.stopping = false;
    this.draw();
    const here = this.view;
    let { session } = this;
    const sent = await this.call(async () => {
      if (!session) {
        session = this.made ?? await this.client.call<Session>("createSession", { projectId: this.start.project.id, agentId: this.agent.id, title: "New conversation", ...startedFrom(), ...(this.worktree ? { workspaceMode: "worktree" } : {}) });
        if (here === this.view) this.made = session;
        if (this.model) session = await this.client.call<Session>("setSessionModel", session.id, this.model);
        if (this.turnMode === "plan") await this.client.call("setSessionTurnMode", session.id, "plan");
        else this.turnMode = session.turnMode ?? "act";
        if (here === this.view) this.session = session;
      }
      const { run, userMessage: message } = await this.client.call<{ run: Run; userMessage: ChatMessage }>("sendMessage", { sessionId: session.id, content: text });
      if (here !== this.view) return true;
      this.message(message);
      if (this.run?.id !== run.id) this.follow(run);
      return true;
    });
    if (here !== this.view) return;
    this.sending = false;
    if (!sent && this.editor.empty) this.editor.set(text);
    void this.refreshCommands();
    void this.refreshBranch();
    this.draw();
  }

  private stop(): void {
    this.stopping = true;
    const { run } = this;
    if (run && !this.ended.has(run.id)) void this.call(() => this.client.call("stopRun", run.id));
  }

  private async togglePlan(): Promise<void> {
    const next: TurnMode = this.turnMode === "plan" ? "act" : "plan";
    if (this.session) {
      const { session } = this;
      if (!await this.call(() => this.client.call("setSessionTurnMode", session.id, next))) return;
    }
    this.turnMode = next;
    this.draw();
  }

  private async command(name: string, rest: string): Promise<void> {
    switch (name) {
      case "quit": this.leave(); return;
      case "help": this.help(); return;
      case "stop": if (this.busy) this.stop(); return;
      case "edit": await this.editElsewhere(rest); return;
      case "plan": await this.togglePlan(); return;
      case "new": this.fresh(); if (rest.trim()) await this.send(rest.trim()); return;
      case "app": await this.call(() => this.client.call("showInApp", this.session?.id)); return;
      case "diff": await this.diff(); return;
      case "steps": await this.readSteps(); return;
      case "agent": await this.chooseAgent(); return;
      case "model": await this.chooseModel(); return;
      case "resume": await this.resume(); return;
      case "waiting": await this.waiting(); return;
      default: {
        const typed = `/${name}${rest ? ` ${rest}` : ""}`;
        const known = this.commands.find((item) => item.name === name);
        const expanded = known?.own
          ? await this.client.call<CommandExpansion>("commandsExpand", { text: typed, projectId: this.start.project.id, ...(this.session ? { sessionId: this.session.id } : {}) }).catch(() => undefined) : undefined;
        for (const problem of expanded?.problems ?? []) this.say(problem, "yellow");
        // One the agent itself knows goes to it as typed.
        if (expanded?.text && known?.review) this.editor.set(expanded.text);
        else await this.send(expanded?.text || typed);
      }
    }
  }

  private fresh(): void {
    const working = this.busy;
    this.reset();
    this.queue = { queue: [] };
    this.home = true;
    this.recentAt = -1;
    this.title();
    void this.lookAround();
    if (working) this.flash("That conversation keeps working. /resume opens it again", 5_000);
    this.draw();
  }

  private pick<T>(title: string, items: readonly Item<T>[], empty: string, current?: T): Promise<T | undefined> {
    return new Promise((resolve) => {
      this.overlay = new Picker<T>({ title, items, empty, current, done: (value) => { this.closeOverlay(); resolve(value); } });
      this.draw();
    });
  }
  private closeOverlay(): void {
    this.overlay = undefined;
    // Whatever waits has only now come back into view.
    if (this.asks[0]) this.asks[0].since = Date.now();
  }
  private reader(title: string, text: (columns: number) => Reading, note?: string): Reader {
    const reader = new Reader({ title, note, text, done: () => this.closeOverlay() });
    this.overlay = reader;
    this.draw();
    return reader;
  }
  private read(title: string, text: string): void { this.reader(title, (columns) => ({ lines: clean(text).split("\n").flatMap((line) => line ? wrap(line, columns) : [""]) })); }

  private async diff(): Promise<void> {
    const read = async () => {
      const files = parseUnifiedDiff(await this.client.call<string>("gitDiff", this.start.project.id, undefined, this.session?.id));
      const sum = (of: "additions" | "deletions") => files.reduce((total, file) => total + file[of], 0);
      return { files, title: `${files.length} changed ${files.length === 1 ? "file" : "files"}`, note: lineCount(sum("additions"), sum("deletions"), this.paint), text: (columns: number) => diffText(files, columns, this.paint) };
    };
    const first = await this.call(read);
    if (!first) return;
    if (!first.files.length) { this.flash("Nothing has changed here"); return; }
    const reader = this.reader(first.title, first.text, first.note);
    // Read again soon after the agent does something, and now and then for edits made elsewhere, for as long as it is open.
    let timer: ReturnType<typeof setTimeout>;
    let due = Infinity;
    const again = (ms: number) => {
      if (this.overlay !== reader || Date.now() + ms >= due) return;
      clearTimeout(timer);
      due = Date.now() + ms;
      timer = setTimeout(() => {
        void read().then((next) => { if (this.overlay === reader) { reader.update(next); this.draw(); } }, () => undefined).finally(() => { due = Infinity; again(4_000); });
      }, ms);
    };
    this.changed = () => again(500);
    again(4_000);
  }
  /** A step or a turn ended, so changes that are open are worth reading again. */
  private changed: () => void = () => {};

  /** Each step of the turn that runs or ran last, with what it was given and what came back. */
  private async readSteps(): Promise<void> {
    const { run } = this;
    if (run && !this.turnSteps.length && this.ended.has(run.id)) {
      const events = await this.call(() => this.client.call<RunEvent[]>("listRunEvents", run.id));
      if (this.run?.id !== run.id) return;
      // Read again only to be looked at: nothing of it is added to the conversation.
      const before = { group: this.group, transcript: this.transcript, lastBlock: this.lastBlock };
      this.ended.delete(run.id);
      this.transcript = new Transcript();
      for (const event of events ?? []) if (event.type !== "assistant") this.step(event);
      Object.assign(this, before, { status: "" });
      this.ended.add(run.id);
    }
    const { turnSteps, plan } = this;
    if (!turnSteps.length && !plan.length) { this.flash("No steps to read yet"); return; }
    this.reader(turnSteps.length ? `${turnSteps.length} ${turnSteps.length === 1 ? "step" : "steps"}` : "The plan", (columns) => ({ lines: stepText(turnSteps, plan, columns, this.paint, this.root) }));
  }

  private async chooseAgent(): Promise<void> {
    const items = [...this.start.agents].sort((a, b) => Number(b.ready) - Number(a.ready))
      .map((agent): Item<AgentChoice> => ({ value: agent, label: agent.name, disabled: !agent.ready, note: agent.why && !agent.ready ? agent.why : "", search: agent.id }));
    const agent = await this.pick("Choose an agent", items, "No agents yet. Add one in the Capsule app.", this.agent);
    if (agent && agent.id !== this.agent.id) {
      if (this.session) this.fresh();
      this.agent = agent;
      this.made = undefined;
      this.model = undefined;
    }
    this.draw();
  }

  private async chooseModel(): Promise<void> {
    this.flash(`Asking ${this.agent.name} which models it has`, 15_000);
    let why = `${this.agent.name} did not list its models. Try again`;
    const found = await this.client.call<HarnessDiscovery>("discoverHarness", this.start.project.id, this.agent.id, undefined, this.session?.id).catch((error: unknown) => {
      if (error instanceof Error && /not signed in|auth|log.?in/iu.test(error.message)) why = `${this.agent.name} is not signed in. Sign in from the Capsule app`;
      return undefined;
    });
    this.hint = undefined;
    if (!found) { this.flash(`${why}, or use /agent`, 10_000); return; }
    const models = found.models?.availableModels ?? [];
    const now = this.model ?? found.models?.currentModelId;
    const model = await this.pick("Choose a model", models.map((item) => ({ value: item.modelId, label: item.name, search: item.modelId, note: item.modelId === now ? "Now" : "" })), `${this.agent.name} does not list its models.`, now);
    if (model) {
      if (this.session) { const { session } = this; const next = await this.call(() => this.client.call<Session>("setSessionModel", session.id, model)); if (next) { this.session = next; this.model = model; } }
      else this.model = model;
    }
    this.draw();
  }

  private async resume(): Promise<void> {
    const [sessions, runs, pending] = await Promise.all([this.client.call<Session[]>("listSessions", this.start.project.id).catch(() => []), this.client.call<Run[]>("listLatestRuns").catch(() => []), this.pending()]);
    const items = sessionItems(sessions, runs, pending).filter((item) => item.value.id !== this.session?.id);
    const session = await this.pick("Open a conversation", items, "No conversations in this project yet.");
    if (session) await this.reopen(session); else this.draw();
  }
  private async reopen(session: Session): Promise<void> {
    this.home = false;
    await this.call(() => this.show(session));
    this.title();
    this.draw();
  }

  /** Every request that waits, whatever project it is in. It is answered here, without leaving this conversation. */
  private async waiting(): Promise<void> {
    const [pending, sessions] = await Promise.all([this.pending(), this.client.call<Session[]>("listSessions").catch(() => [])]);
    const titles = new Map(sessions.map((session) => [session.id, session.title]));
    const others = pending.filter((item) => !this.asks.some((ask) => ask.approval.id === item.id));
    if (!others.length) { this.flash(this.asks.length ? "Only this conversation waits for you" : "Nothing waits for you"); return; }
    const approval = await this.pick("Waiting for you", others.map((item): Item<ApprovalRequest> => ({
      value: item, label: titles.get(item.sessionId ?? "") ?? "A conversation", detail: item.details?.questions?.[0]?.question ?? item.details?.command ?? item.target, note: ago(item.createdAt), tone: "yellow",
    })), "Nothing waits for you.");
    if (approval) this.ask(approval, titles.get(approval.sessionId ?? "") ?? "another conversation", true);
    this.draw();
  }

  private help(): void {
    const rows = (pairs: ReadonlyArray<readonly [string, string]>, size: number) => pairs.map(([left, right]) => `  ${this.paint.bold(left)}${" ".repeat(Math.max(2, size - width(left)))}${this.paint.muted(right)}`);
    this.reader("Capsule in your terminal", () => ({ lines: [
      this.paint.bold("Keys"), ...rows([["enter", "Send, or add to the queue while the agent works"], ["ctrl+j", "New line"], ["shift+tab", "Plan first, or act"], ["@", "Name a file"], ["/", "Commands"], ["up, down", "Earlier messages. While some wait in the queue, up takes the last one back"], ["page up, page down", "Move through the conversation, as the wheel does. escape goes back to the end"], ["shift+up, shift+down", "The message before, or the next one"], ["ctrl+o", "Read each step of the last turn, with its output"], ["ctrl+g", "Write the message in your own editor"], ["ctrl+c", "Clear the message, then stop the turn, then leave"], ["ctrl+d", "Leave. The agent keeps working"], ["ctrl+z", "Back to the shell for now. fg returns"]], 23),
      "", this.paint.bold("Commands"), ...rows([...COMMANDS, ...this.commands].map((item) => [`/${item.name}`, item.hint ?? ""] as const), 23),
      "", this.paint.muted("Drag over the conversation to copy from it."),
    ] }));
  }

  private flash(text: string, ms = 3_000): void { this.hint = { text, until: Date.now() + ms }; setTimeout(() => this.draw(), ms + 20); this.draw(); }

  /** The shell's screen comes back as it was, with the last answer and the way back under it. */
  private leave(because = ""): void {
    clearTimeout(this.timer);
    this.commitLive();
    const lines: string[] = [];
    if (this.session && !this.home) {
      const { columns, rows } = this.screen;
      const at = { ...layout(columns), margin: columns < 60 ? 0 : 2 };
      const last = this.transcript.lastTurn(at, Math.max(6, rows - 8));
      lines.push("", ...last, ...(last.length ? [""] : []));
      if (this.busy && !because) lines.push(...notice(`${this.agent.name} keeps working.`, at, this.paint));
      lines.push(`${" ".repeat(at.margin + 2)}${this.paint.muted("Come back with")} capsule -s ${shortId(this.session.id)}`, "");
    }
    if (because) lines.push(...notice(because, { ...layout(this.screen.columns), margin: 0 }, this.paint, "red"));
    this.screen.leave(lines);
    this.finish(because ? 1 : 0);
  }

  // Drawing

  private title(): void {
    const name = this.session ? cleanLine(this.session.title) : cleanLine(this.start.project.name);
    this.screen.title(`${this.asks.length ? "● " : this.busy ? "⠿ " : ""}${name.slice(0, 80)}`);
  }

  draw(): void {
    if (this.drawing) return;
    this.drawing = true;
    setImmediate(() => { this.drawing = false; this.now(); });
  }

  private now(): void {
    clearTimeout(this.timer);
    const elapsed = Date.now() - this.started;
    // Everywhere else the terminal scrolls and selects by itself.
    this.screen.mouse(!this.overlay && !this.home);
    this.screen.paint(this.overlay ? this.overlay.render(this.screen.columns, this.screen.rows, this.paint) : this.home ? this.homeFrame(this.options.still ? MARK_MS : elapsed) : this.conversation());
    const moving = this.home && !this.overlay ? !this.options.still && elapsed < MARK_MS : !this.overlay && this.busy;
    if (moving) this.timer = setTimeout(() => this.now(), this.home ? 33 : this.options.still ? 1_000 : FLOW_MS);
  }

  /** Everything is laid out again: the window has a new size, or the terminal was given to someone else in between. */
  redraw(): void { this.screen.redraw(); this.draw(); }

  private writing(at: Layout, tight = false): Frame {
    return composer(this.editor, {
      placeholder: this.busy ? "Add what comes next" : this.session ? "Reply" : this.turnMode === "plan" ? "What should we plan?" : "What should we build?",
      agent: this.agent.name, model: this.model, badges: [...(this.worktree && !this.session ? ["Worktree"] : []), ...(this.turnMode === "plan" ? ["Plan"] : [])], tight,
    }, at, this.paint);
  }
  private place(columns: number): string {
    const folder = this.session?.workingDirectory ?? this.start.folder;
    const branch = this.branch ? truncate(this.branch, 24) : "";
    return this.paint.muted(`${shortPath(tilde(cleanLine(folder)), Math.max(12, Math.min(40, columns - width(branch) - 2)))}${branch ? `  ${branch}` : ""}`);
  }
  private offered(at: Layout, room?: number): string[] {
    const open = this.menu();
    if (!open) return [];
    this.menuAt = Math.min(this.menuAt, open.items.length - 1);
    return menu(open.items, this.menuAt, open.kind === "file" ? "@" : "/", at, this.paint, room);
  }
  /** The row under the message box. `placed` is whether the folder is already shown beside the conversation. */
  private below(at: Layout, placed = false): string {
    const { paint } = this;
    if (this.hint && this.hint.until > Date.now()) return ends(this.hint.text, "", at);
    const waiting = this.others ? `${paint.yellow("●")} ${this.others} other${this.others === 1 ? " waits" : "s wait"} for you ${paint.muted("/waiting")}` : "";
    const right = keys(paint, this.busy ? [["ctrl+c", "stop"], ["/", "commands"]] : [["/", "commands"], ["@", "files"], ["shift+tab", this.turnMode === "plan" ? "act" : "plan"]], at.inner - Math.max(22, width(waiting) + 2));
    return ends(this.offline ? paint.yellow("Capsule closed. Waiting for it to open again") : waiting || (placed ? "" : this.place(at.inner - width(right) - 4)), right, at);
  }

  /** The first page: the message box where it stays in a conversation, what was worked on last above it, and the mark in the rest. */
  private homeFrame(elapsed: number): Frame {
    const { paint, screen } = this;
    const { columns, rows } = screen;
    const at = layout(columns);
    const tight = rows < 14;
    const written = this.writing(at, tight);
    const told = this.start.place ? wrap(this.start.place, at.inner - 2).map((line) => ends(paint.muted(line), "", at)) : [];
    if (told.length && !tight) told.push("");
    const foot = [...told, ...written.lines, this.below(at), ...(rows >= 24 ? [""] : [])];
    const box = Math.max(0, rows - foot.length);
    const kind = rows >= 30 && columns >= 40 ? "large" as const : rows >= 20 && columns >= 30 ? "small" as const : undefined;
    const drawn = kind ? mark(kind, paint, elapsed).map((line) => " ".repeat(Math.floor((columns - markColumns(kind)) / 2)) + line) : [];
    // The heading, the list's own title and the space around them and the mark.
    const listed = this.recent.slice(0, Math.max(0, box - drawn.length - 8));
    this.listed = listed.length;
    this.recentAt = Math.min(this.recentAt, listed.length - 1);
    const recent = listed.map((session, index) => {
      const chosen = index === this.recentAt;
      const title = cleanLine(session.title);
      return " ".repeat(at.margin) + paint.row(ends(chosen ? paint.bold(title) : title, paint.muted(chosen ? "enter to open" : ago(session.updatedAt)), { ...at, margin: 0 }), at.width, chosen);
    });
    const list = recent.length ? [ends(paint.bold("Recent"), "", at), "", ...recent, ""] : [];
    const top = rows < 10 ? [] : ["", ends(`${paint.green("⠿")} ${paint.bold(truncate(cleanLine(this.start.project.name), Math.floor(at.inner / 2)))}`, paint.muted(`Capsule ${this.client.version}`), { ...at, margin: at.margin - 2, inner: at.inner + 2 })];
    // Commands and files take the list's place, and the mark stays where it is.
    const menu = this.offered(at, box);
    const free = Math.max(0, box - top.length - list.length - drawn.length);
    const lines = [...top, ...Array<string>(Math.floor(free / 2)).fill(""), ...drawn, ...Array<string>(Math.ceil(free / 2)).fill(""), ...(menu.length ? list.map(() => "") : list)].slice(0, box);
    const offered = menu.length && menu.length < box ? ["", ...menu] : menu;
    lines.splice(box - offered.length, offered.length, ...offered);
    lines.push(...foot);
    const caret = written.cursor!;
    return { lines: lines.slice(0, rows), cursor: this.recentAt < 0 ? { row: box + told.length + caret.row, column: caret.column } : undefined };
  }

  /**
   * The whole window: whose conversation this is on top, the conversation as
   * far as it fits, and what a person acts on at the foot, which never moves
   * for anything above it.
   */
  private conversation(): Frame {
    const { paint, at, transcript } = this;
    const { rows, columns } = this.screen;
    const beside = this.sideColumns;
    const main = columns - beside;
    const top = rows < 10 ? [] : rows < 18 ? [this.heading(at)] : ["", this.heading(at), ""];
    const foot = this.foot(at, rows - top.length);
    const room = Math.max(0, rows - top.length - foot.lines.length);
    this.transcriptAt = top.length;
    const shown = transcript.view(at, this.unfinished(at), room);
    // Over the end of the conversation, so the box stays where it is.
    const lines = [...top, ...shown, ...foot.lines].slice(0, rows);
    const box = top.length + room + foot.box;
    const menu = this.asks.length ? [] : this.offered(at, box);
    const offered = menu.length && menu.length < box ? ["", ...menu] : menu;
    lines.splice(box - offered.length, offered.length, ...offered);
    if (beside) {
      const column = side({ project: this.start.project.name, folder: tilde(this.root ?? this.start.folder), branch: this.branch, tasks: this.plan, changes: this.changes }, beside, rows - 2, paint);
      for (let index = 0; index < column.length; index++) lines[index + 1] = `${pad(truncate(lines[index + 1] ?? "", main), main)}${column[index]!}`;
    }
    const cursor = foot.cursor && { row: top.length + room + foot.cursor.row, column: foot.cursor.column };
    return { lines, cursor };
  }

  /** The conversation's name, and the message being answered here once that has scrolled away. */
  private heading(at: Layout): string {
    const { paint } = this;
    const name = paint.bold(truncate(cleanLine(this.session?.title ?? "New conversation"), Math.max(12, Math.floor(at.inner * 0.45))));
    const { reading } = this.transcript;
    const start = `${paint.green("⠿")} ${name}${reading && this.transcript.scrolled ? `  ${paint.muted(reading)}` : ""}`;
    const under = this.transcript.scrolled ? this.transcript.below : 0;
    const right = under ? `${paint.muted(`${under} ${under === 1 ? "line" : "lines"} below`)}  ${paint.bold("esc")}` : this.sideColumns ? "" : paint.muted(truncate(cleanLine(this.start.project.name), 24));
    return ends(start, right, { ...at, margin: at.margin - 2, inner: at.inner + 2 });
  }

  /** What the agent is still writing or doing, after everything that is finished. */
  private unfinished(at: Layout): string[] {
    const { paint } = this;
    const lines: string[] = [];
    if (this.live.trim()) lines.push("", ...reply(this.live, at, paint));
    if (!this.busy || this.asks.length) return lines;
    const running = this.running;
    const before = this.group.filter((tool) => tool !== running);
    if (before.length) lines.push(...(this.lastBlock === "steps" && !this.live.trim() ? [] : [""]), ...steps(before, at, paint, this.root));
    return lines;
  }
  private get running(): ToolObservation | undefined { return this.group.filter((tool) => tool.status === "running" || tool.status === "waiting").at(-1); }

  /** What the agent does now, and for how long. */
  private activity(at: Layout, roomy: boolean): string[] {
    const { paint, running } = this;
    const lead = " ".repeat(at.margin);
    const elapsed = Date.now() - (this.run && !this.sending ? Date.parse(this.run.createdAt) : this.sentTime);
    const task = this.plan.find((item) => item.status === "inProgress");
    const step = this.status || (running ? toolLabel(running) : this.live.trim() ? "Writing" : this.sending ? `Starting ${this.agent.name}` : "Working");
    const done = this.plan.filter((item) => item.status === "completed").length;
    const about = [...(this.plan.length ? [`${Math.min(done + (task ? 1 : 0), this.plan.length)} of ${this.plan.length}`] : []), duration(elapsed)].join("  ");
    const doing = this.stopping ? "Stopping" : task?.content ?? step;
    const lines = [`${lead}${flow(paint, elapsed, this.options.still)}  ${truncate(cleanLine(doing), at.width - 12 - about.length)}  ${paint.muted(about)}`];
    // Under the task it is on: the step it takes now, or what comes after.
    const next = task && this.plan.slice(this.plan.indexOf(task) + 1).find((item) => item.status === "pending");
    const second = this.stopping || !task ? "" : running || this.status || this.live.trim() ? step : next ? `Next: ${next.content}` : "";
    if (second && roomy) lines.push(`${lead}       ${paint.muted(truncate(cleanLine(second), at.width - 9))}`);
    return lines;
  }

  private queued(at: Layout, most: number): string[] {
    const { paint } = this;
    const { queue, held, blocked } = this.queue;
    if (!queue.length) return [];
    const lead = " ".repeat(at.margin);
    const lines = queue.slice(0, most).map((item, index) => `${lead}${paint.line("↳")} ${paint.muted(truncate(cleanLine(item.content), at.inner - 8))}${index ? "" : `  ${paint.muted("next")}`}`);
    if (queue.length > most) lines.push(`${lead}  ${paint.muted(`${queue.length - most} more`)}`);
    if (held ?? blocked) lines.push(...notice((held ?? blocked)!, at, paint, "yellow").slice(0, 2));
    return lines;
  }

  /** The foot of the window, never higher than `rows`. */
  private foot(at: Layout, rows: number): Frame & { box: number } {
    const roomy = rows >= 15;
    const gap = rows >= 9 ? [""] : [];
    const ask = this.asks[0];
    if (ask) {
      const waiting = roomy ? this.queued(at, 1) : [];
      const lines = [...gap, ...waiting, ...(waiting.length ? gap : [])];
      // Some of the conversation stays in view, since that is what the request is about.
      const frame = this.askFrame(ask, lines, at, rows - lines.length - 2 - (rows >= 20 ? Math.min(8, Math.floor(rows / 4)) : 0));
      return { ...frame, lines: rows >= 24 ? [...frame.lines, ""] : frame.lines, box: 0 };
    }
    const lines = [...gap];
    if (this.busy) lines.push(...this.activity(at, roomy), ...gap);
    const queued = this.queued(at, roomy ? 3 : 1);
    if (queued.length) lines.push(...queued, ...gap);
    const written = this.writing(at, !roomy);
    const box = lines.length;
    const cursor = { row: lines.length + written.cursor!.row, column: written.cursor!.column };
    lines.push(...written.lines, this.below(at, this.sideColumns > 0), ...(rows >= 24 ? [""] : []));
    return { lines, cursor, box };
  }

  private askFrame(ask: Ask, lines: string[], at: Layout, room: number): Frame {
    const { paint } = this;
    const asked = ask.approval.details?.questions;
    const more = this.asks.length > 1 ? `${this.asks.length - 1} more after this` : "";
    const draft = this.editor.empty ? "" : "Your message is kept";
    const told = this.hint && this.hint.until > Date.now() ? this.hint.text : "";
    const foot = ends(told || paint.muted([more, draft].filter(Boolean).join(" · ")) || (this.sideColumns ? "" : this.place(at.inner - 16)), keys(paint, this.busy ? [["ctrl+c", "stop"]] : []), at);
    if (!asked?.length) {
      lines.push(...permission(ask.approval, { title: ask.title, choices: answersTo(ask), rows: room, root: this.root }, at, paint), foot);
      return { lines };
    }
    const item = asked[ask.index]!;
    const writes = item.allowOther || !item.options.length;
    const typing = writes && ask.at === item.options.length;
    const { head, rows, here } = question(item, { who: ask.approval.agentName, title: ask.title, index: ask.index, count: asked.length, chosen: ask.chosen, at: ask.at, typing }, at, paint);
    let caret: { row: number; column: number } | undefined;
    if (writes) {
      const shown = new Editor();
      shown.set(item.secret ? "•".repeat([...ask.editor.text].length) : ask.editor.text);
      shown.cursor = ask.editor.cursor;
      const view = shown.rows(at.inner - 4);
      if (typing) caret = { row: rows.length + view.row - Math.max(0, view.rows.length - 6), column: at.margin + 2 + 4 + view.column };
      if (ask.editor.empty) rows.push(`${typing ? paint.bold("›") : " "} ${paint.line("+")} ${paint.muted(item.options.length ? "Something else" : "Type your answer")}`);
      else rows.push(...view.rows.slice(-6).map((row, index) => `${index ? "    " : `${paint.bold("›")} ${paint.line("+")} `}${row}`));
    }
    const answers = choices(item.multiSelect ? [{ key: "space", label: "tick" }, { key: "enter", label: "answer" }] : [{ key: "↑↓", label: "move" }, { key: "enter", label: "answer" }], at, paint);
    // The answers matter more than the space around them, and the question more than its last lines.
    const airy = room >= 14;
    const gap = airy ? [""] : [];
    const least = Math.min(rows.length, 3);
    const said = head.slice(0, Math.max(2, room - least - (airy ? 4 + answers.length : 0)));
    const view = part(rows, caret?.row ?? here, room - said.length - (airy ? 4 + answers.length : 0), paint);
    const cursor = caret && { row: lines.length + (airy ? 1 : 0) + said.length + gap.length + caret.row - view.from, column: caret.column };
    lines.push(...panel([...said, ...gap, ...view.rows, ...(airy ? ["", ...answers] : [])], at, paint, airy), foot);
    return { lines, cursor };
  }
}

/** What every place a person types does with a key. */
export function edit(editor: Editor, key: Key): void {
  switch (key.name) {
    case "text": case "paste": editor.insert(key.text); break;
    case "newline": editor.insert("\n"); break;
    case "backspace": editor.backspace(); break;
    case "delete": editor.delete(); break;
    case "left": editor.left(); break;
    case "right": editor.right(); break;
    case "up": editor.up(); break;
    case "down": editor.down(); break;
    case "home": editor.home(); break;
    case "end": editor.end(); break;
    case "word-left": editor.wordLeft(); break;
    case "word-right": editor.wordRight(); break;
    case "delete-word": editor.deleteWord(); break;
    case "delete-to-start": editor.deleteToStart(); break;
    case "delete-to-end": editor.deleteToEnd(); break;
    default:
  }
}

/** Conversations as a list, those that want something first. */
export function sessionItems(sessions: readonly Session[], runs: readonly Run[], pending: readonly ApprovalRequest[]): Item<Session>[] {
  const latest = new Map(runs.map((run) => [run.sessionId, run]));
  const waits = new Set(pending.map((item) => item.sessionId));
  const rank = (session: Session) => waits.has(session.id) ? 0 : isWorking(latest.get(session.id)?.status ?? "completed") ? 1 : 2;
  return sessions.filter((session) => session.state === "active" && !session.temporary)
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
    .map((session) => {
      const place = rank(session);
      const failed = latest.get(session.id)?.status === "failed";
      return { value: session, label: session.title, note: place === 0 ? "Waits for you" : place === 1 ? "Working" : failed ? `Failed ${ago(session.updatedAt)}` : ago(session.updatedAt), tone: place === 0 ? "yellow" as const : place === 1 ? "green" as const : failed ? "red" as const : undefined, search: shortId(session.id) };
    });
}
