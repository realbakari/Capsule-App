import {
  isAcpCancelNotice, isAcpStatusNotice, parseUnifiedDiff, readToolStep, tasksFromRunEvents, toolLabel,
  type AgentQuestionAnswers, type ApprovalRequest, type ChatMessage, type CommandExpansion, type CommandList, type FileEntry, type FollowUps, type GitStatus,
  type HarnessDiscovery, type HarnessLiveStatus, type Project, type Run, type RunEvent, type RunTask, type Session, type ToolObservation, type TurnMode,
} from "@capsule/shared";
import { CommandError, type Client } from "./client.js";
import { composer, ends, keys, menu, type MenuItem } from "./composer.js";
import { choices, diffText, finishedPart, layout, lineCount, notice, panel, permission, permissionText, question, reply, shortPath, stepText, steps, turnEnd, unseen, userMessage, type Choice, type Layout, type Reading } from "./conversation.js";
import { Editor } from "./editor.js";
import { isReady, isWorking, shortId, tilde, type AgentChoice } from "./folder.js";
import type { Key } from "./keys.js";
import { flow, FLOW_MS, mark, MARK_MS, markSize } from "./mark.js";
import type { Paint } from "./palette.js";
import { Picker, Reader, type Item, type Overlay } from "./picker.js";
import type { Frame, Screen } from "./screen.js";
import { ago, clean, cleanLine, duration, truncate, width, wrap } from "./text.js";

export interface ChatStart {
  client: Client;
  project: Project;
  folder: string;
  agents: AgentChoice[];
  agent: AgentChoice;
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
const PERMISSION: readonly Choice[] = [{ key: "y", label: "Allow once" }, { key: "a", label: "Allow for this conversation" }, { key: "n", label: "Don't allow" }];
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
  { name: "help", hint: "Keys and commands" },
  { name: "quit", hint: "Leave. The agent keeps working" },
];

export class Chat {
  private client: Client;
  private session?: Session;
  private run?: Run;
  private agent: AgentChoice;
  private model?: string;
  private worktree: boolean;
  private turnMode: TurnMode = "act";
  private home: boolean;
  private readonly started = Date.now();
  private branch?: string;
  private recent: Session[] = [];
  /** The recent conversation the arrows have reached on the home screen, or -1 in the message box. */
  private recentAt = -1;
  private others = 0;

  private readonly editor = new Editor();
  private history: string[] = [];
  private historyAt = -1;
  private unsent = "";
  private commands: Array<MenuItem & { own?: boolean; review?: boolean }> = [];
  private files: { query: string; found: string[] } = { query: "", found: [] };
  private menuAt = 0;
  private menuClosedFor?: string;

  private printed: string[] = [];
  /** What was printed lately, kept to draw again when the window gets narrower. */
  private kept: Array<{ gap: boolean; make: (at: Layout) => readonly string[] }> = [];
  private resizing?: ReturnType<typeof setTimeout>;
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

  constructor(private readonly start: ChatStart, private readonly screen: Screen, private readonly paint: Paint, private readonly options: { still: boolean; reconnect: () => Promise<Client> }) {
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
    if (this.home) this.screen.enterFull();
    if (this.session) await this.show(this.session);
    this.title();
    this.draw();
    void this.lookAround();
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
      catch (error) { if (error instanceof CommandError && /again|older/u.test(error.message)) { this.say(error.message, "red"); this.draw(); this.finish(1); return; } }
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
      this.block((at) => userMessage(message.content, (message.attachments ?? []).map((file) => file.name), at, this.paint), "text");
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
      if (next.status !== "running" && next.status !== "waiting") this.changed();
    } else if (event.type === "notice" && "waiting" in data) this.status = data.waiting === true ? cleanLine(event.message) : "";
    else if (stream === "thinking") this.status = "Thinking";
  }

  private follow(run: Run): void {
    if (this.ended.has(run.id)) return;
    if (this.run?.id !== run.id) { this.turnSteps = []; this.plan = []; this.stopping = false; this.status = ""; }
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

  // Printing

  private get at(): Layout { return layout(this.screen.columns); }

  private block(make: (at: Layout) => readonly string[], kind: "text" | "steps"): void {
    const lines = make(this.at);
    if (!lines.length) return;
    const gap = !(kind === "steps" && this.lastBlock === "steps");
    if (gap) this.printed.push("");
    this.printed.push(...lines);
    this.kept.push({ gap, make });
    if (this.kept.length > 200) this.kept.splice(0, 50);
    this.lastBlock = kind;
  }
  private say(text: string, tone: "muted" | "red" | "yellow" | "green" = "muted"): void { this.block((at) => notice(text, at, this.paint, tone), "text"); }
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

  /** Opens a conversation: its name, its latest messages, then whatever it is doing now. */
  private async show(session: Session): Promise<void> {
    const shown = 12;
    this.view++;
    this.sending = false;
    this.session = session;
    this.run = undefined;
    this.asks = [];
    this.group = [];
    this.turnSteps = [];
    this.plan = [];
    this.live = this.shown = this.status = "";
    this.agent = this.start.agents.find((agent) => agent.id === (session.harnessId ?? session.agentId)) ?? this.agent;
    this.model = session.modelOverride;
    this.turnMode = session.turnMode ?? "act";
    const [messages, runs] = await Promise.all([this.client.call<ChatMessage[]>("listMessages", session.id), this.client.call<Run[]>("listRuns", session.id)]);
    this.history = messages.filter((message) => message.role === "user").map((message) => message.content);
    const last = [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    this.block((at) => [`${" ".repeat(at.margin)}${this.paint.green("⠿")} ${this.paint.bold(truncate(cleanLine(session.title), at.inner))}`], "text");
    const earlier = messages.length - shown;
    if (earlier > 0) this.say(`${earlier} earlier ${earlier === 1 ? "message is" : "messages are"} in the Capsule app: /app`);
    for (const message of messages.slice(0, Math.max(0, earlier))) this.seen.add(message.id);
    for (const message of messages.slice(-shown)) this.message(message);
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
    this.recent = sessions.filter((session) => session.state === "active" && !session.temporary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3);
    await Promise.all([this.refreshBranch(), this.refreshCommands(), this.countWaiting()]);
    this.draw();
  }
  private async refreshBranch(): Promise<void> {
    const git = await this.client.call<GitStatus>("gitStatus", this.start.project.id, this.session?.id).catch(() => undefined);
    this.branch = git?.isRepo ? cleanLine(git.branch ?? "") : undefined;
    this.draw();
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
      const told = asked.map((item) => item.secret ? "a private answer" : (ask.answers[item.id] ?? []).join(", "));
      this.say(`You answered: ${told.join(" · ")}`, "green");
    } else await this.refreshAsks();
    void this.countWaiting();
  }
  private askKey(ask: Ask, key: Key): boolean {
    const asked = ask.approval.details?.questions;
    if (!asked?.length) {
      if (key.name !== "text") return ["enter", "newline", "tab", "back-tab", "escape", "up", "down"].includes(key.name);
      const once = ask.approval.details?.canApproveOnce !== false;
      if (key.text === "y" && once) void this.decide(ask, "approved_once");
      else if (key.text === "a") void this.decide(ask, "approved_session");
      else if (key.text === "n") void this.decide(ask, "denied");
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
    if (this.home && this.editor.empty && this.recent.length) {
      const chosen = this.recent[this.recentAt];
      if (key.name === "down") { this.recentAt = Math.min(this.recentAt + 1, this.recent.length - 1); return; }
      if (key.name === "up" && this.recentAt >= 0) { this.recentAt--; return; }
      if (key.name === "enter" && chosen) { void this.reopen(chosen); return; }
      this.recentAt = -1;
    }
    switch (key.name) {
      case "enter": this.submit(); return;
      case "back-tab": void this.togglePlan(); return;
      case "end-of-input": if (this.editor.empty) this.leave(); else this.editor.delete(); return;
      case "redraw": this.screen.resized(); return;
      case "details": void this.readSteps(); return;
      case "up":
        if (this.editor.empty && this.historyAt === -1 && this.queue.queue.length) void this.takeBack();
        else if (!this.editor.up()) this.recall(1);
        return;
      case "down": if (!this.editor.down()) this.recall(-1); return;
      default: edit(this.editor, key); this.historyAt = -1; this.menuAt = 0;
    }
    void this.lookForFiles();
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
    this.files = { query, found: found.filter((entry) => entry.type === "file").slice(0, 30).map((entry) => entry.path) };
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
    if (this.home) { this.home = false; this.screen.leaveFull(); }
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
        session = await this.client.call<Session>("createSession", { projectId: this.start.project.id, agentId: this.agent.id, title: "New conversation", ...(this.worktree ? { workspaceMode: "worktree" } : {}) });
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
    this.commitLive();
    if (this.busy) this.say("That conversation keeps working. /resume opens it again.");
    this.view++;
    this.session = undefined;
    this.run = undefined;
    this.queue = { queue: [] };
    this.asks = [];
    this.live = this.shown = this.status = "";
    this.sending = false;
    if (!this.home) this.block((at) => [`${" ".repeat(at.margin)}${this.paint.green("⠿")} ${this.paint.bold("New conversation")}`], "text");
    this.title();
    this.draw();
  }

  private pick<T>(title: string, items: readonly Item<T>[], empty: string, current?: T): Promise<T | undefined> {
    return new Promise((resolve) => {
      this.overlay = new Picker<T>({ title, items, empty, current, done: (value) => { this.closeOverlay(); resolve(value); } });
      this.screen.enterFull();
      this.draw();
    });
  }
  private closeOverlay(): void {
    this.overlay = undefined;
    if (!this.home) this.screen.leaveFull();
    // Whatever waits has only now come back into view.
    if (this.asks[0]) this.asks[0].since = Date.now();
  }
  private reader(title: string, text: (columns: number) => Reading, note?: string): Reader {
    const reader = new Reader({ title, note, text, done: () => this.closeOverlay() });
    this.overlay = reader;
    this.screen.enterFull();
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
      // Read again only to be looked at: nothing of it is printed.
      const before = { group: this.group, printed: this.printed, kept: this.kept, lastBlock: this.lastBlock };
      this.ended.delete(run.id);
      this.printed = [];
      this.kept = [];
      for (const event of events ?? []) if (event.type !== "assistant") this.step(event);
      Object.assign(this, before, { status: "" });
      this.ended.add(run.id);
    }
    const { turnSteps, plan } = this;
    if (!turnSteps.length && !plan.length) { this.flash("No steps to read yet"); return; }
    this.reader(turnSteps.length ? `${turnSteps.length} ${turnSteps.length === 1 ? "step" : "steps"}` : "The plan", (columns) => ({ lines: stepText(turnSteps, plan, columns, this.paint, this.root) }));
  }

  private async chooseAgent(): Promise<void> {
    const items = [...this.start.agents].sort((a, b) => Number(isReady(b)) - Number(isReady(a)))
      .map((agent): Item<AgentChoice> => ({ value: agent, label: agent.name, disabled: !isReady(agent), note: agent.why && !agent.ready ? agent.why : "", search: agent.id }));
    const agent = await this.pick("Choose an agent", items, "No agents yet. Add one in the Capsule app.", this.agent);
    if (agent && agent.id !== this.agent.id) {
      if (this.session) this.fresh();
      this.agent = agent;
      this.model = undefined;
    }
    this.draw();
  }

  private async chooseModel(): Promise<void> {
    this.flash(`Asking ${this.agent.name} which models it has`, 15_000);
    const found = await this.client.call<HarnessDiscovery>("discoverHarness", this.start.project.id, this.agent.id, undefined, this.session?.id).catch(() => undefined);
    this.hint = undefined;
    if (!found) { this.flash(`${this.agent.name} did not list its models`); return; }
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
    this.commitLive();
    if (this.home) { this.home = false; this.screen.leaveFull(); }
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
      this.paint.bold("Keys"), ...rows([["enter", "Send, or add to the queue while the agent works"], ["ctrl+j", "New line"], ["shift+tab", "Plan first, or act"], ["@", "Name a file"], ["/", "Commands"], ["up, down", "Earlier messages. While some wait in the queue, up takes the last one back"], ["ctrl+o", "Read each step of the last turn, with its output"], ["ctrl+c", "Clear the message, then stop the turn, then leave"], ["ctrl+d", "Leave. The agent keeps working"], ["ctrl+z", "Back to the shell for now. fg returns"]], 14),
      "", this.paint.bold("Commands"), ...rows([...COMMANDS, ...this.commands].map((item) => [`/${item.name}`, item.hint ?? ""] as const), 14),
      "", this.paint.muted("Your terminal scrolls, selects and searches the conversation as it does any other text."),
    ] }));
  }

  private flash(text: string, ms = 3_000): void { this.hint = { text, until: Date.now() + ms }; setTimeout(() => this.draw(), ms + 20); this.draw(); }

  private leave(): void {
    clearTimeout(this.timer);
    clearTimeout(this.resizing);
    this.commitLive();
    if (this.session) {
      if (this.busy) this.say(`${this.agent.name} keeps working.`);
      const id = shortId(this.session.id);
      this.block((at) => [`${" ".repeat(at.margin + 2)}${this.paint.muted("Come back with")} capsule -s ${id}`], this.busy ? "steps" : "text");
    }
    this.screen.leaveFull();
    if (this.printed.length) this.screen.draw({ lines: [""] }, this.printed.splice(0));
    this.finish(0);
  }

  // Drawing

  private title(): void {
    const name = this.session ? cleanLine(this.session.title) : cleanLine(this.start.project.name);
    this.screen.title(`${this.asks.length ? "● " : this.busy ? "⠿ " : ""}${name.slice(0, 80)}`);
  }

  /** Back from the shell, with the terminal given to someone else in between. */
  returned(): void {
    if (this.home || this.overlay) this.screen.enterFull();
    this.draw();
  }

  draw(): void {
    if (this.drawing) return;
    this.drawing = true;
    setImmediate(() => { this.drawing = false; this.now(); });
  }

  private now(): void {
    clearTimeout(this.timer);
    const elapsed = Date.now() - this.started;
    if (this.overlay) this.screen.paint(this.overlay.render(this.screen.columns, this.screen.rows, this.paint));
    else if (this.home) this.screen.paint(this.homeFrame(this.options.still ? MARK_MS : elapsed));
    else if (this.resizing) return;
    else if (this.screen.narrowed) this.redraw();
    else this.screen.draw(this.liveFrame(), this.printed.splice(0));
    const moving = this.home && !this.overlay ? !this.options.still && elapsed < MARK_MS : !this.overlay && this.busy;
    if (moving) this.timer = setTimeout(() => this.now(), this.home ? 33 : this.options.still ? 1_000 : FLOW_MS);
  }

  /** The window's size changed. A drag sends many of these, and the conversation is drawn again once it rests. */
  resized(): void {
    this.screen.resized();
    clearTimeout(this.resizing);
    if (this.screen.narrowed) this.resizing = setTimeout(() => { this.resizing = undefined; this.now(); }, 120);
    else { this.resizing = undefined; this.draw(); }
  }
  private redraw(): void {
    const frame = this.liveFrame();
    const lines = this.kept.flatMap((block) => [...(block.gap ? [""] : []), ...block.make(this.at)]);
    // What does not fit is in the scrollback already, unless this starts below what the shell had printed.
    const shown = this.screen.restart() ? lines.slice(-Math.max(1, this.screen.rows - frame.lines.length)) : lines;
    this.printed = [];
    this.screen.draw(frame, shown);
  }

  private writing(at: Layout): Frame {
    return composer(this.editor, {
      placeholder: this.busy ? "Add what comes next" : this.session ? "Reply" : this.turnMode === "plan" ? "What should we plan?" : "What should we build?",
      agent: this.agent.name, model: this.model, badges: [...(this.worktree && !this.session ? ["Worktree"] : []), ...(this.turnMode === "plan" ? ["Plan"] : [])],
    }, at, this.paint);
  }
  private place(columns: number): string {
    const folder = this.session?.workingDirectory ?? this.start.folder;
    const branch = this.branch ? truncate(this.branch, 24) : "";
    return this.paint.muted(`${shortPath(tilde(cleanLine(folder)), Math.max(12, Math.min(40, columns - width(branch) - 2)))}${branch ? `  ${branch}` : ""}`);
  }
  private below(at: Layout): string[] {
    const { paint } = this;
    const open = this.menu();
    if (open) { this.menuAt = Math.min(this.menuAt, open.items.length - 1); return menu(open.items, this.menuAt, open.kind === "file" ? "@" : "/", at, paint); }
    if (this.hint && this.hint.until > Date.now()) return [ends(this.hint.text, "", at)];
    const waiting = this.others ? `${paint.yellow("●")} ${this.others} other${this.others === 1 ? " waits" : "s wait"} for you ${paint.muted("/waiting")}` : "";
    const right = keys(paint, this.busy ? [["ctrl+c", "stop"], ["/", "commands"]] : [["/", "commands"], ["@", "files"], ["shift+tab", this.turnMode === "plan" ? "act" : "plan"]], at.inner - Math.max(22, width(waiting) + 2));
    return [ends(this.offline ? paint.yellow("Capsule closed. Waiting for it to open again") : waiting || this.place(at.inner - width(right) - 4), right, at)];
  }

  private homeFrame(elapsed: number): Frame {
    const { paint, screen } = this;
    const { columns, rows } = screen;
    const size = Math.min(78, columns - (columns < 60 ? 2 : 8));
    const at: Layout = { margin: Math.floor((columns - size) / 2), width: size, inner: size - 4 };
    const written = this.writing(at);
    const under = this.below(at);
    const open = Boolean(this.menu());
    const recent = open || rows < 22 ? [] : this.recent.map((session, index) => {
      const chosen = index === this.recentAt;
      const title = truncate(cleanLine(session.title), size - 24);
      return " ".repeat(at.margin) + paint.row(ends(`${paint.muted(index ? "      " : "Recent")}  ${chosen ? paint.bold(title) : title}`, paint.muted(chosen ? "enter to open" : ago(session.updatedAt)), { ...at, margin: 0 }), at.width, chosen);
    });
    const kind = rows >= 30 && columns >= 40 ? "large" as const : rows >= 20 && columns >= 30 ? "small" as const : undefined;
    const drawn = kind ? mark(kind, paint, elapsed).map((line) => " ".repeat(Math.floor((columns - markSize(kind).columns) / 2)) + line) : [];
    // The box keeps its place whatever opens under it.
    const fixed = drawn.length + (drawn.length ? 2 : 0) + 5 + 2 + 4;
    const top = Math.max(0, Math.floor((rows - fixed) / 2));
    const lines = [...Array<string>(top).fill(""), ...drawn, ...(drawn.length ? ["", ""] : [])];
    const caret = written.cursor!;
    const cursor = { row: lines.length + caret.row, column: caret.column };
    lines.push(...written.lines, ...under, ...(recent.length ? ["", ...recent] : []));
    if (!open && lines.length < rows - 1) {
      while (lines.length < rows - 1) lines.push("");
      const version = `Capsule ${this.client.version}`;
      lines.push(`${" ".repeat(Math.max(0, columns - version.length - 2))}${paint.muted(version)}`);
    }
    return { lines, cursor: this.recentAt < 0 ? cursor : undefined };
  }

  private liveFrame(): Frame {
    const { paint, at } = this;
    const lines: string[] = [];
    const lead = " ".repeat(at.margin);
    const rows = this.screen.rows;
    const ask = this.asks[0];
    if (this.live.trim()) { const text = reply(this.live, at, paint); lines.push("", ...text.slice(-Math.max(3, rows - 14))); }
    if (this.busy && !ask) {
      const running = this.group.filter((tool) => tool.status === "running" || tool.status === "waiting").at(-1);
      const before = this.group.filter((tool) => tool !== running);
      if (before.length) lines.push(...(this.lastBlock === "steps" && !this.live.trim() ? [] : [""]), ...steps(before, at, paint, this.root).slice(-6));
      const elapsed = Date.now() - (this.run && !this.sending ? Date.parse(this.run.createdAt) : this.sentTime);
      const task = this.plan.find((item) => item.status === "inProgress");
      const step = this.status || (running ? toolLabel(running) : this.live.trim() ? "Writing" : this.sending ? `Starting ${this.agent.name}` : "Working");
      const done = this.plan.filter((item) => item.status === "completed").length;
      const about = [...(this.plan.length ? [`${Math.min(done + (task ? 1 : 0), this.plan.length)} of ${this.plan.length}`] : []), duration(elapsed)].join("  ");
      const doing = this.stopping ? "Stopping" : task?.content ?? step;
      lines.push("", `${lead}${flow(paint, elapsed, this.options.still)}  ${truncate(cleanLine(doing), at.width - 12 - about.length)}  ${paint.muted(about)}`);
      // Under the task it is on: the step it takes now, or what comes after.
      const next = task && this.plan.slice(this.plan.indexOf(task) + 1).find((item) => item.status === "pending");
      const second = this.stopping || !task ? "" : running || this.status || this.live.trim() ? step : next ? `Next: ${next.content}` : "";
      if (second && rows > 14) lines.push(`${lead}       ${paint.muted(truncate(cleanLine(second), at.width - 9))}`);
    }
    for (const [index, item] of this.queue.queue.slice(0, 3).entries()) lines.push(...(index ? [] : [""]), `${lead}${paint.line("↳")} ${paint.muted(truncate(`${cleanLine(item.content)}`, at.inner - 8))}${index ? "" : `  ${paint.muted("next")}`}`);
    if (this.queue.queue.length > 3) lines.push(`${lead}  ${paint.muted(`${this.queue.queue.length - 3} more`)}`);
    if (this.queue.queue.length && (this.queue.held ?? this.queue.blocked)) lines.push(...notice(this.queue.held ?? this.queue.blocked!, at, paint, "yellow"));
    lines.push("");
    if (!ask) {
      const written = this.writing(at);
      const cursor = { row: lines.length + written.cursor!.row, column: written.cursor!.column };
      lines.push(...written.lines, ...this.below(at));
      return { lines, cursor };
    }
    return this.askFrame(ask, lines, at);
  }

  private askFrame(ask: Ask, lines: string[], at: Layout): Frame {
    const { paint } = this;
    const asked = ask.approval.details?.questions;
    const more = this.asks.length > 1 ? `${this.asks.length - 1} more after this` : "";
    const draft = this.editor.empty ? "" : "Your message is kept";
    const foot = ends(paint.muted([more, draft].filter(Boolean).join(" · ")) || this.place(at.inner - 16), keys(paint, this.busy ? [["ctrl+c", "stop"]] : []), at);
    if (!asked?.length) {
      const offered = PERMISSION.filter((item) => item.key !== "y" || ask.approval.details?.canApproveOnce !== false);
      lines.push(...permission(ask.approval, { title: ask.title, choices: offered, rows: this.screen.rows, root: this.root }, at, paint), foot);
      return { lines };
    }
    const item = asked[ask.index]!;
    const writes = item.allowOther || !item.options.length;
    const typing = writes && ask.at === item.options.length;
    const rows = question(item, { who: ask.approval.agentName, title: ask.title, index: ask.index, count: asked.length, chosen: ask.chosen, at: ask.at, typing }, at, paint);
    let cursor: Frame["cursor"];
    if (writes) {
      const shown = new Editor();
      shown.set(item.secret ? "•".repeat([...ask.editor.text].length) : ask.editor.text);
      shown.cursor = ask.editor.cursor;
      const view = shown.rows(at.inner - 4);
      if (!item.options.length) rows.push("");
      const start = rows.length;
      if (ask.editor.empty) rows.push(`${typing ? paint.bold("›") : " "} ${paint.line("+")} ${paint.muted(item.options.length ? "Something else" : "Type your answer")}`);
      else rows.push(...view.rows.slice(-6).map((row, index) => `${index ? "    " : `${paint.bold("›")} ${paint.line("+")} `}${row}`));
      if (typing) cursor = { row: lines.length + 1 + start + view.row - Math.max(0, view.rows.length - 6), column: at.margin + 2 + 4 + view.column };
    }
    rows.push("", ...choices(item.multiSelect ? [{ key: "space", label: "tick" }, { key: "enter", label: "answer" }] : [{ key: "↑↓", label: "move" }, { key: "enter", label: "answer" }], at, paint));
    lines.push(...panel(rows, at, paint), foot);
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
