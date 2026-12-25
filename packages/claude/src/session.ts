import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import { query, type Query, type ModelInfo, type SDKMessage, type SDKResultMessage, type SDKUserMessage, type CanUseTool, type PermissionResult, type PermissionMode } from "@anthropic-ai/claude-agent-sdk";
import { spawnCommand, stopChild } from "@capsule/process";
import { AgentAuthRequiredError, type DirectAcpEvents, type DirectAcpOptions, type DirectAgentSession } from "@capsule/acp";
import { changeBetween, changeFromHunks, permissionSubject, type PermissionSubject, type ToolFileChange, readToolQuestions, toolAnswerPayload, type AgentQuestionAnswers, readPlanEntries, readReportedContextUsage, readReportedTurnUsage, readToolActivityDetails, type AcpModelCatalog, type AgentCapabilityReport, type AgentCommand, type AgentPromptBlock, type ReportedContextUsage } from "@capsule/shared";
import { confirmsGoal, goalProgress, localReply, reportedGoal, savedOutcome, type ClaudeGoal } from "./goal.js";
import { ClaudeInput } from "./input.js";
import { isClaudeEffort, isClaudePermission, isClaudeTurnMode, MODE_CHOICES, permissionChoices, type ClaudeTurnMode } from "./configuration.js";
import { claudeMcpServers } from "./mcp.js";
import { hasSavedSession } from "./saved-session.js";

const EXIT_PLAN = "ExitPlanMode";
/** `/clear` and its aliases: Claude keeps running but moves to a new session. */
const CLEARS = /^\s*\/(?:clear|reset|new)(?:\s|$)/;
const SESSION_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type Turn = {
  uuid: string; resolve(value: { stopReason?: string }): void; reject(error: Error): void;
  finished: Promise<void>; settle(): void; cancelling: boolean; hasText: boolean;
  /** Files the person attached to an answer this turn. */
  handed: Set<string>;
  /** Claude asked to leave plan mode; its plan is the reply and the turn ends there. */
  planned?: boolean;
  /** The latest root request: its prompt plus reply is what the context window holds now. */
  request?: { model: string; tokens: number };
  /** Claude started this turn itself; no prompt of the user's is waiting on it. */
  wake?: boolean;
  /** Claude said the account's sign-in failed; the turn's error is a sign-in, not prose. */
  signedOut?: boolean;
  /** This turn is a `/clear`, which moves Claude to a new session. */
  clears?: boolean;
  /** The session this turn began in, when Claude has moved to another since. */
  movedFrom?: string;
  /** Messages sent into this turn, by the id Claude echoes once it has read one. */
  steers?: Map<string, { text: string; read: boolean }>;
  /** The goal this turn lasts as long as. */
  goal?: ClaudeGoal;
  /** Claude confirmed the goal, so it holds it until it is met or taken back. */
  goalSet?: boolean;
};

/**
 * Listeners report their own failures, such as a disk too full to save a reply;
 * one never ends the agent or its turn. A permission nobody could be shown is
 * different: it has to fail, or Claude would wait for an answer that cannot come.
 */
class SessionEvents extends EventEmitter {
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    if (event === "permission") return super.emit(event, ...args);
    try { return super.emit(event, ...args); }
    catch { return true; }
  }
}

/** The SDK owns the protocol; the installed CLI owns authentication, tools and execution. */
export class DirectClaudeSession implements DirectAgentSession {
  private readonly emitter = new SessionEvents();
  private readonly input = new ClaudeInput();
  private connection?: Query;
  private child?: ChildProcess;
  private exited?: Promise<void>;
  private reading?: Promise<void>;
  private closing?: Promise<void>;
  private cancelling?: Promise<void>;
  private closed = false;
  private ready = false;
  private nativeId?: string;
  private version?: string;
  private modelRows: ModelInfo[] = [];
  private selectedModel?: string;
  private effort?: string;
  /** The permission an Act turn runs with; kept while a plan turn holds Claude in plan mode. */
  private permissions: PermissionMode = "default";
  private mode: ClaudeTurnMode = "default";
  private commands?: AgentCommand[];
  private context?: ReportedContextUsage;
  private turn?: Turn;
  /** What the latest background task reported, naming the turn Claude starts about it. */
  private wakeDetail?: string;
  /** Tasks Claude runs between turns, by its own ids. */
  private readonly background = new Set<string>();
  private setting = false;
  /** The `/goal clear` in flight, and what Claude said to it. */
  private clearing?: { uuid: string; reply?: string; done(): void };
  /** Claude discarded the conversation; the next new id it reports is this session's. */
  private reset = false;
  private stderr = "";
  private readonly approvals = new Set<() => void>();
  private readonly streamed = new Set<string>();
  private streamId?: string;
  private readonly tools = new Map<string, string>();

  constructor(private readonly options: DirectAcpOptions & { model?: string }) { this.selectedModel = options.model; }
  on<K extends keyof DirectAcpEvents>(event: K, handler: DirectAcpEvents[K]): () => void {
    this.emitter.on(event, handler); return () => { this.emitter.off(event, handler); };
  }
  get busy() { return Boolean(this.turn); }
  get backgroundTasks() { return this.background.size; }
  get running() { return this.ready && !this.closed; }
  get sessionId() { return this.nativeId; }
  get reportedCommands() { return this.commands; }
  get reportedContext() { return this.context; }
  get models(): AcpModelCatalog {
    return { currentModelId: this.selectedModel, availableModels: this.modelRows.map((row) => ({ modelId: row.value, name: row.displayName })) };
  }
  private get model() { return this.modelRows.find((row) => row.value === this.selectedModel || row.resolvedModel === this.selectedModel); }
  get reportedCapabilities(): AgentCapabilityReport {
    return { name: "Claude Code", version: this.version, images: true, embeddedContext: true, httpMcp: false, resumeSession: true,
      configOptions: [
        ...(this.modelRows.length ? [{ id: "model", category: "model", name: "Model", currentValue: this.selectedModel,
          choices: this.modelRows.map((row) => ({ value: row.value, name: row.displayName })) }] : []),
        ...(this.model?.supportsEffort && this.model.supportedEffortLevels?.length ? [{ id: "effort", category: "thought_level", name: "Reasoning effort", currentValue: this.effort,
          choices: this.model.supportedEffortLevels.map((value) => ({ value, name: value === "xhigh" ? "Extra high" : value[0]!.toUpperCase() + value.slice(1) })) }] : []),
        { id: "permissions", category: "permissions", name: "Permissions", currentValue: this.permissions, choices: permissionChoices(this.model) },
        { id: "mode", category: "mode", name: "Mode", currentValue: this.mode, choices: MODE_CHOICES },
      ] };
  }

  async discover(): Promise<void> { await this.open(true); }
  async start(resumeSessionId?: string): Promise<string> {
    if (resumeSessionId) {
      if (!SESSION_ID.test(resumeSessionId)) throw new Error("The saved Claude session identifier is invalid.");
      this.requireFolder();
      if (!await hasSavedSession(resumeSessionId, this.options.cwd ?? process.cwd(), this.options.env ?? process.env)) {
        throw new Error("The saved Claude conversation was not found in this folder. Start a new conversation; its recorded history is unchanged.");
      }
    }
    this.nativeId = resumeSessionId ?? randomUUID();
    await this.open(false, resumeSessionId);
    return this.nativeId;
  }

  /** A missing folder fails the launch exactly like a missing CLI, so it is named first. */
  private requireFolder(): void {
    const { cwd } = this.options;
    if (cwd && !statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`The working folder is missing: ${cwd}`);
  }

  private async open(probe: boolean, resume?: string): Promise<void> {
    if (this.connection || this.closed) throw new Error("This agent connection cannot be started again.");
    this.requireFolder();
    this.connection = query({ prompt: this.input, options: {
      pathToClaudeCodeExecutable: this.options.command, cwd: this.options.cwd,
      env: { ...(this.options.env ?? process.env), ...(probe ? { ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_AUTO_CONNECT_IDE: "0" } : {}) },
      persistSession: !probe, ...(resume ? { resume } : this.nativeId ? { sessionId: this.nativeId } : {}),
      model: this.options.model, permissionMode: "default", allowDangerouslySkipPermissions: !probe,
      includePartialMessages: true, settingSources: ["user", "project", "local"],
      ...(probe ? { settings: { disableAllHooks: true }, tools: [], mcpServers: {}, strictMcpConfig: true }
        : this.options.mcpServers?.length ? { mcpServers: claudeMcpServers(this.options.mcpServers) } : {}),
      canUseTool: this.approve,
      spawnClaudeCodeProcess: (spawnOptions) => {
        const child = spawnCommand(spawnOptions.command, [...this.options.args, ...spawnOptions.args], {
          cwd: spawnOptions.cwd, env: spawnOptions.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
          detached: process.platform !== "win32",
        });
        this.child = child;
        if (!child.stdin || !child.stdout || !child.stderr) { stopChild(child, "SIGKILL", true); throw new Error("Claude's process streams are unavailable."); }
        child.stderr.on("data", (chunk: Buffer) => { this.stderr = (this.stderr + chunk.toString()).slice(-8192); });
        this.exited = new Promise((resolve) => child.once("close", () => resolve()));
        child.on("error", () => { /* SDK reports spawn failures through its request/iterator. */ });
        return Object.assign(child, { stdin: child.stdin, stdout: child.stdout });
      },
    } });
    this.reading = this.read(this.connection);
    try {
      const init = await this.control(this.connection.initializationResult());
      if (!Array.isArray(init.models) || !Array.isArray(init.commands)) throw new Error("This Claude installation does not report compatible session controls. Update the Claude CLI and retry.");
      this.version = init.claude_code_version;
      this.modelRows = init.models.slice(0, 256).filter((row) => typeof row.value === "string" && row.value.length > 0 && row.value.length <= 4096)
        .map((row) => ({ ...row, displayName: row.displayName.slice(0, 128), supportedEffortLevels: row.supportedEffortLevels?.filter(isClaudeEffort).slice(0, 5) }));
      this.commands = init.commands.slice(0, 128).map((row) => ({ name: row.name, description: row.description, inputHint: row.argumentHint }));
      if (this.selectedModel && !this.model) throw new Error("The selected model is not reported by this Claude installation. Choose a reported model or its default.");
      if (this.closed) throw new Error(this.stderr || "Claude exited during initialization.");
      this.ready = true;
      this.emitter.emit("configuration");
    } catch (error) { await this.close(); throw error; }
  }

  async setConfig(configId: string, value: string | boolean): Promise<void> {
    if (!this.connection || !this.running || !this.nativeId) throw new Error("This agent session is not running.");
    if (this.busy || this.setting) throw new Error("Wait for the current operation before changing agent settings.");
    const option = this.reportedCapabilities.configOptions.find((row) => row.id === configId);
    if (!option?.choices.some((row) => row.value === value)) throw new Error("Choose a value reported by this agent.");
    this.setting = true;
    try {
      if (configId === "model" && typeof value === "string") {
        // Tighten Auto before moving to a model that cannot classify permissions.
        const next = this.modelRows.find((row) => row.value === value);
        if (this.permissions === "auto" && !next?.supportsAutoMode) {
          if (this.mode !== "plan") await this.control(this.connection.setPermissionMode("default"));
          this.permissions = "default";
        }
        await this.control(this.connection.setModel(value)); this.selectedModel = value; this.effort = undefined;
      } else if (configId === "effort" && isClaudeEffort(value)) {
        await this.control(this.connection.applyFlagSettings({ effortLevel: value })); this.effort = value;
      } else if (configId === "permissions" && isClaudePermission(value)) {
        // In plan mode the choice waits for the next Act turn.
        if (this.mode !== "plan") await this.control(this.connection.setPermissionMode(value));
        this.permissions = value;
      } else if (configId === "mode" && isClaudeTurnMode(value)) {
        await this.control(this.connection.setPermissionMode(value === "plan" ? "plan" : this.permissions)); this.mode = value;
      } else throw new Error("Unsupported agent setting.");
    } finally { this.setting = false; this.emitter.emit("configuration"); }
  }

  async prompt(input: string | AgentPromptBlock[], goal?: { objective: string }): Promise<{ stopReason?: string }> {
    if (!this.running || !this.nativeId) throw new Error("This agent session is not running.");
    if (this.turn || this.setting) throw new Error("This agent already has an active operation.");
    // Claude Code takes a goal only as a message that is nothing else.
    const content: SDKUserMessage["message"]["content"] = goal ? `/goal ${goal.objective}` : typeof input === "string" ? input : input.map((block) => {
      if (block.type === "text") return { type: "text", text: block.text };
      if (block.type === "resource" && "text" in block.resource) return { type: "text", text: `${block.resource.uri}\n${block.resource.text}` };
      if (block.type === "image" && (block.mimeType === "image/png" || block.mimeType === "image/jpeg" || block.mimeType === "image/gif" || block.mimeType === "image/webp")) return { type: "image", source: { type: "base64", media_type: block.mimeType, data: block.data } };
      if (block.type === "resource" && "blob" in block.resource && block.resource.mimeType === "application/pdf") {
        return { type: "document", title: attachmentName(block.resource.uri), source: { type: "base64", media_type: "application/pdf", data: block.resource.blob } };
      }
      throw new Error("Claude Code accepts text files, PDFs and PNG, JPEG, GIF or WebP images, not this attachment type.");
    });
    if (Buffer.byteLength(JSON.stringify(content)) > 4 * 1024 * 1024) throw new Error("The prompt is too large. Use smaller attachments.");
    this.streamed.clear(); this.tools.clear(); this.streamId = undefined;
    return new Promise((resolve, reject) => {
      let settle!: () => void;
      const finished = new Promise<void>((done) => { settle = done; });
      const uuid = randomUUID();
      this.turn = { uuid, resolve, reject, finished, settle, cancelling: false, hasText: false, handed: new Set(), ...(goal ? { goal: { objective: goal.objective, setAt: Date.now(), checks: 0 } } : {}), clears: CLEARS.test(typeof input === "string" ? input : input.find((block) => block.type === "text")?.text ?? "") };
      try { this.input.push({ type: "user", uuid, session_id: this.nativeId, parent_tool_use_id: null, origin: { kind: "human" }, message: { role: "user", content } }); }
      catch (error) { this.finish(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  /**
   * A message for the turn under way. Claude reads it at its next step. One
   * that is a command of its own, or comes while a goal decides how long the
   * turn lasts, is refused so that it waits its turn instead.
   */
  async steer(text: string): Promise<void> {
    const turn = this.turn;
    if (!turn || this.closed || !this.nativeId || turn.cancelling || turn.planned || turn.clears || turn.goal || text.startsWith("/")) throw new Error("Claude cannot take this message during its turn.");
    const uuid = randomUUID();
    this.input.push({ type: "user", uuid, session_id: this.nativeId, parent_tool_use_id: null, priority: "next", origin: { kind: "human" }, message: { role: "user", content: text } });
    (turn.steers ??= new Map()).set(uuid, { text, read: false });
  }

  /** Stop means stop: what Claude has not read yet is withdrawn and handed back, never run afterwards. */
  private async interrupt(connection: Query, turn: Turn): Promise<void> {
    // The SDK takes this option and Claude documents it; only the declared signature lacks it. An older Claude ignores it.
    const stop = connection.interrupt.bind(connection) as (options: { cancelQueued: boolean }) => ReturnType<Query["interrupt"]>;
    const receipt = await this.control(stop({ cancelQueued: true }));
    await this.control(turn.finished);
    const unread = [...turn.steers ?? []].filter(([, steer]) => !steer.read);
    if (unread.length) this.emitter.emit("unread", { texts: unread.map(([, steer]) => steer.text) });
    // It would still answer one of them as a turn of its own. The next message resumes the conversation.
    if (unread.some(([uuid]) => receipt?.still_queued.includes(uuid))) await this.close();
  }

  /**
   * Claude keeps a goal until it is met, so a stopped one would come back to
   * life with the next message. Capsule takes it back when its turn ends.
   */
  private async takeGoalBack(): Promise<string | undefined> {
    const uuid = randomUUID();
    let done!: () => void;
    const answered = new Promise<void>((resolve) => { done = resolve; });
    const clearing: NonNullable<DirectClaudeSession["clearing"]> = { uuid, done };
    this.clearing = clearing;
    try {
      this.input.push({ type: "user", uuid, session_id: this.nativeId, parent_tool_use_id: null, origin: { kind: "human" }, message: { role: "user", content: "/goal clear" } });
      await this.control(answered);
      return clearing.reply;
    } finally { this.clearing = undefined; }
  }

  async clearGoal(): Promise<void> {
    if (!this.running) return;
    if (this.turn || this.setting) throw new Error("Stop this turn before clearing its goal.");
    // Held as busy, so no message goes in between.
    this.setting = true;
    try { await this.takeGoalBack(); } finally { this.setting = false; }
  }

  /** How the goal stands now that Claude has stopped, leaving Claude without it either way. */
  private async settleGoal(turn: Turn): Promise<void> {
    const goal = turn.goal!;
    if (!turn.goalSet || this.closed) return;
    if (goal.dropped) { this.emitter.emit("goal", reportedGoal(goal, "blocked", goal.dropped)); return; }
    const reply = await this.takeGoalBack();
    // Claude still had it: the turn ended first, by Stop or because Claude chose to wait.
    if (reply?.startsWith("Goal cleared: ")) { this.emitter.emit("goal", reportedGoal(goal, "paused")); return; }
    const outcome = this.nativeId ? await savedOutcome(goal, this.nativeId, this.options.cwd ?? process.cwd(), this.options.env ?? process.env) : undefined;
    if (!outcome) this.emitter.emit("goal", reportedGoal(goal, turn.cancelling ? "paused" : "ended"));
    else this.emitter.emit("goal", reportedGoal(goal, outcome.met ? "complete" : "blocked", outcome.reason));
  }

  cancel(): Promise<void> {
    return this.cancelling ??= this.cancelTurn().finally(() => { this.cancelling = undefined; });
  }
  private async cancelTurn(): Promise<void> {
    const turn = this.turn;
    if (!turn || !this.connection) return;
    turn.cancelling = true; this.cancelApprovals();
    try { await this.interrupt(this.connection, turn); }
    catch (error) { await this.close(); throw error; }
  }
  close(): Promise<void> {
    return this.closing ??= this.closeOwned().catch((error: unknown) => { this.closing = undefined; throw error; });
  }
  private async closeOwned(): Promise<void> {
    this.closed = true; this.ready = false; this.cancelApprovals(); this.input.close();
    this.finish(new Error("The Claude connection was closed."));
    this.connection?.close();
    const child = this.child;
    if (!child || !this.exited) return;
    const force = setTimeout(() => stopChild(child, "SIGKILL", true), 3000);
    try { await this.deadline(this.exited, 10_000, "Claude did not exit. Its process may still be running."); }
    finally { clearTimeout(force); }
    await this.reading;
  }
  private async deadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]); }
    finally { clearTimeout(timer); }
  }
  private async control<T>(promise: Promise<T>): Promise<T> {
    return this.deadline(promise, this.options.timeoutMs ?? 25_000, "Claude did not confirm the operation in time.").catch((error: unknown) => {
      // An unacknowledged setting must never be followed by a prompt on ambiguous state.
      if (error instanceof Error && error.message === "Claude did not confirm the operation in time.") void this.close().catch(() => undefined);
      throw error;
    });
  }
  private finish(error?: Error, stopReason = "end_turn"): void {
    const turn = this.turn; this.turn = undefined;
    this.cancelApprovals(); this.streamed.clear(); this.tools.clear();
    if (!turn) return;
    this.emitter.emit("message-end"); turn.settle();
    if (error) turn.reject(error);
    else { this.emitter.emit("done", { stopReason }); turn.resolve({ stopReason }); }
  }
  private async read(connection: Query): Promise<void> {
    try {
      for await (const message of connection) this.receive(message);
      if (!this.closed) this.finish(new Error("Claude stopped before finishing its response."));
    } catch (error) {
      if (!this.closed) this.finish(error instanceof Error ? error : new Error(String(error)));
    } finally {
      const expected = this.closed; this.closed = true; this.ready = false;
      this.emitter.emit("exit", { code: this.child?.exitCode ?? null, stderr: expected ? "" : this.stderr || "Claude disconnected." });
      if (!expected) void this.close().catch(() => undefined);
    }
  }
  private receive(message: SDKMessage): void {
    if (this.closed) return;
    if (this.clearing) {
      this.clearing.reply = localReply(message) ?? this.clearing.reply;
      if (message.type === "result") {
        const echoed = message.user_message_uuids ?? (message.user_message_uuid ? [message.user_message_uuid] : []);
        if (!echoed.length || echoed.includes(this.clearing.uuid)) { this.clearing.reply ??= message.subtype === "success" ? message.result : undefined; this.clearing.done(); }
      }
      if (message.type === "result" || message.type === "assistant" || message.type === "stream_event" || (message.type === "system" && message.subtype === "init")) return;
    }
    // The reset may arrive after the new id it announces; that move is then already made.
    if (message.type === "conversation_reset" && !(this.turn?.clears && this.turn.movedFrom)) this.reset = true;
    if ("session_id" in message && message.session_id) this.follow(message.session_id);
    if (message.type === "system" && message.subtype === "init") {
      if ((this.nativeId && message.session_id !== this.nativeId) || realpathSync(message.cwd) !== realpathSync(this.options.cwd ?? process.cwd())) {
        this.finish(new Error("Claude opened a different session or working folder. The connection was closed.")); void this.close().catch(() => undefined); return;
      }
      this.selectedModel = this.modelRows.find((row) => row.value === message.model || row.resolvedModel === message.model)?.value ?? message.model;
      if (message.permissionMode === "plan") this.mode = "plan";
      else { this.mode = "default"; this.permissions = message.permissionMode; }
      this.effort = message.effort ?? undefined;
      this.emitter.emit("configuration"); return;
    }
    if ("session_id" in message && message.session_id !== this.nativeId && message.session_id !== this.turn?.movedFrom) return;
    // /clear empties the window; a compaction shrinks it to what Claude reports, or to an unknown size.
    if (message.type === "conversation_reset") { this.resetContext(0); return; }
    if (message.type === "system" && message.subtype === "compact_boundary") {
      this.resetContext(message.compact_metadata.post_tokens);
      const before = message.compact_metadata.pre_tokens;
      this.emitter.emit("compaction", { trigger: message.compact_metadata.trigger, ...(Number.isFinite(before) ? { tokensBefore: before } : {}) });
      return;
    }
    if (message.type === "system" && message.subtype === "background_tasks_changed") {
      // The whole list each time, not a change to it.
      this.background.clear();
      for (const task of message.tasks) this.background.add(task.task_id);
      return;
    }
    if (message.type === "system" && message.subtype === "task_notification") {
      this.background.delete(message.task_id);
       this.wakeDetail = message.summary || undefined; return; }
    if ("parent_tool_use_id" in message && message.parent_tool_use_id) return;
    if (message.type === "result" && this.foreignResult(message)) return;
    if (this.turn?.steers) for (const uuid of echoedPrompts(message)) { const steer = this.turn.steers.get(uuid); if (steer) steer.read = true; }
    const starts = (message.type === "stream_event" && message.event.type === "message_start") || message.type === "assistant";
    const turn = this.turn ?? (starts ? this.wake() : undefined);
    if (!turn) return;
    if (turn.goal) {
      if (confirmsGoal(message)) { turn.goalSet = true; this.emitter.emit("goal", reportedGoal(turn.goal, "active")); return; }
      const progress = turn.goalSet ? goalProgress(turn.goal, message) : undefined;
      if (progress) { turn.goal = progress; if (!progress.dropped) this.emitter.emit("goal", reportedGoal(progress, "active")); return; }
    }
    if (message.type === "stream_event") {
      const event = message.event;
      if (event.type === "message_start") this.streamId = event.message.id;
      if (event.type === "content_block_delta" && (event.delta.type === "text_delta" || event.delta.type === "thinking_delta")) {
        if (this.streamId && this.streamed.size < 4096) this.streamed.add(this.streamId);
        const thought = event.delta.type === "thinking_delta";
        const text = event.delta.type === "text_delta" ? event.delta.text : event.delta.thinking;
        if (!thought && text) turn.hasText = true;
        this.emitter.emit("text", { text, thought });
      }
    } else if (message.type === "assistant") {
      if (message.error === "authentication_failed") turn.signedOut = true;
      const usage = message.message.usage;
      if (usage) turn.request = { model: message.message.model, tokens: usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + usage.output_tokens };
      for (const block of message.message.content) {
        if (block.type === "text" && !this.streamed.has(message.message.id)) { turn.hasText = true; this.emitter.emit("text", { text: block.text, thought: false }); }
        if (block.type === "thinking" && !this.streamed.has(message.message.id)) this.emitter.emit("text", { text: block.thinking, thought: true });
        if (block.type === "tool_use") {
          if (this.tools.size < 256) this.tools.set(block.id, block.name);
          if (block.name === EXIT_PLAN) continue;
          this.emitter.emit("tool", { toolCallId: block.id, title: block.name, status: "in_progress", details: readToolActivityDetails({ rawInput: block.input, locations: namedFiles(block.input) }) });
          if (block.name === "TodoWrite" && block.input && typeof block.input === "object" && "todos" in block.input) {
            const entries = readPlanEntries(block.input.todos); if (entries) this.emitter.emit("plan", { entries });
          }
        }
      }
      this.emitter.emit("message-end");
    } else if (message.type === "user" && Array.isArray(message.message.content)) {
      // The structured result belongs to the message, so it can only be told apart when the message answers one call.
      const written = message.message.content.filter((block) => block.type === "tool_result").length === 1 ? fileChanges(message.tool_use_result) : undefined;
      for (const block of message.message.content) if (block.type === "tool_result" && this.tools.get(block.tool_use_id) !== EXIT_PLAN) {
        const text = typeof block.content === "string" ? block.content : block.content?.filter((row) => row.type === "text").map((row) => row.text).join("\n");
        // A failed shell command's result opens with "Exit code N"; the status belongs on the row, not in the output.
        const exit = this.tools.get(block.tool_use_id) === "Bash" && block.is_error ? /^Exit code (\d+)\n?/u.exec(text ?? "") : null;
        const output = exit ? text!.slice(exit[0].length) : text;
        this.emitter.emit("tool", { toolCallId: block.tool_use_id, title: this.tools.get(block.tool_use_id) ?? "Tool result", status: block.is_error ? "failed" : "completed", details: readToolActivityDetails({ ...(written && !block.is_error ? { changes: written } : { rawOutput: output }), ...(exit ? { exitCode: Number(exit[1]) } : {}) }) });
      }
    } else if (message.type === "result") {
      const usage = message.usage;
      const reported = readReportedTurnUsage({ inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cachedReadTokens: usage.cache_read_input_tokens, cachedWriteTokens: usage.cache_creation_input_tokens });
      // result.usage sums every request in the turn, so it overstates what the window holds.
      const window = turn.request && message.modelUsage[turn.request.model]?.contextWindow;
      const context = turn.request && readReportedContextUsage({ used: turn.request.tokens, size: window });
      const changed = context && JSON.stringify(context) !== JSON.stringify(this.context);
      if (changed) this.context = context;
      this.emitter.emit("usage", { turn: reported, ...(changed ? { context } : {}) });
      // A message that came as the turn was ending: Claude goes straight on to it, and so does this turn.
      if (!turn.cancelling && message.subtype === "success" && !message.is_error && message.queued_turn_count && [...turn.steers?.values() ?? []].some((steer) => !steer.read)) {
        this.emitter.emit("message-end"); this.streamed.clear(); this.streamId = undefined; return;
      }
      const conclude = () => {
        if (this.turn !== turn) return;
        if (turn.cancelling) this.finish(undefined, "cancelled");
        else if (turn.planned) this.finish();
        else if (turn.signedOut && (message.subtype !== "success" || message.is_error)) this.finish(new AgentAuthRequiredError(this.options.name ?? "Claude Code"));
        else if (message.subtype !== "success" || message.is_error) this.finish(new Error(message.subtype === "success" ? message.result : message.errors.join("\n")));
        else {
          if (!turn.hasText && message.result && !turn.goalSet) this.emitter.emit("text", { text: message.result, thought: false });
          this.finish(undefined, message.stop_reason === "max_tokens" ? "max_tokens" : "end_turn");
        }
      };
      if (turn.goal) void this.settleGoal(turn).catch(() => undefined).finally(conclude);
      else conclude();
    }
  }
  /**
   * After a `/clear` the same process continues under a new session id. That
   * id is the one to send with and to resume later; without a reset, another
   * id is still a foreign session.
   */
  private follow(sessionId: string): void {
    if (sessionId === this.nativeId || !this.nativeId || !SESSION_ID.test(sessionId)) return;
    if (sessionId === this.turn?.movedFrom || !(this.reset || this.turn?.clears)) return;
    if (this.turn) this.turn.movedFrom = this.nativeId;
    this.nativeId = sessionId; this.reset = false;
    this.emitter.emit("configuration");
  }

  private cancelApprovals(): void { for (const cancel of this.approvals) cancel(); this.approvals.clear(); }

  /*
   * Claude starts turns of its own: a background task finishes and Claude
   * reports on it. Dropping those lost the report and denied its approvals,
   * so it becomes a turn here, handed to whoever records turns.
   */
  private wake(): Turn {
    let resolve!: Turn["resolve"], reject!: Turn["reject"], settle!: () => void;
    const outcome = new Promise<{ stopReason?: string }>((done, fail) => { resolve = done; reject = fail; });
    const finished = new Promise<void>((done) => { settle = done; });
    this.streamed.clear(); this.tools.clear(); this.streamId = undefined;
    const turn: Turn = { uuid: randomUUID(), resolve, reject, finished, settle, cancelling: false, hasText: false, handed: new Set(), wake: true };
    this.turn = turn;
    if (!this.emitter.emit("wake", { finished: outcome, ...(this.wakeDetail ? { detail: this.wakeDetail } : {}) })) outcome.catch(() => undefined);
    this.wakeDetail = undefined;
    return turn;
  }

  /**
   * A result that ends none of the user's turns: one answering another
   * prompt, a turn Claude started itself, or a background task's empty
   * bookkeeping result, which precedes the turn that reports on it.
   */
  private foreignResult(message: SDKResultMessage): boolean {
    if (message.origin?.kind === "task-notification" && message.num_turns === 0 && message.subtype === "success" && !message.is_error && !message.result) return true;
    const turn = this.turn;
    if (!turn || turn.wake) return false;
    const echoed = echoedPrompts(message);
    if (echoed.length) return !echoed.some((uuid) => uuid === turn.uuid || turn.steers?.has(uuid));
    return message.origin !== undefined && message.origin.kind !== "human";
  }

  private resetContext(used: number | undefined): void {
    if (this.turn) this.turn.request = undefined;
    const context = used !== undefined && this.context ? readReportedContextUsage({ used, size: this.context.size }) : undefined;
    if (JSON.stringify(context) === JSON.stringify(this.context)) return;
    this.context = context;
    // Unknown leaves no reading at all, so a meter hides rather than show the old number.
    if (context) this.emitter.emit("usage", { context });
  }
  private readonly approve: CanUseTool = (name, input, options) => {
    // Claude asks only while it runs a turn, even one it started itself.
    if (!this.turn && !this.closed && !options.signal.aborted) this.wake();
    if (!this.turn || this.turn.cancelling || this.closed || options.signal.aborted || this.approvals.size >= 64) return Promise.resolve({ behavior: "deny", message: "No active user turn can approve this action.", interrupt: true });
    // A file attached to an answer was handed over to be read. Only that file, only to read, only this turn.
    if (name === "Read" && typeof input.file_path === "string" && this.turn.handed.has(input.file_path)) return Promise.resolve({ behavior: "allow", updatedInput: input });
    if (name === EXIT_PLAN && this.mode === "plan") {
      // Capsule owns the handoff: the plan is the reply, and Act is the user's next turn.
      const plan = input && typeof input === "object" && "plan" in input && typeof input.plan === "string" ? input.plan.trim() : "";
      if (plan) { this.emitter.emit("text", { text: `${this.turn.hasText ? "\n\n" : ""}${plan}`, thought: false }); this.turn.hasText = true; }
      this.turn.planned = true;
      return Promise.resolve({ behavior: "deny", message: "The user reviews this plan in Capsule and switches to Act when ready. End this turn now.", interrupt: true });
    }
    return new Promise<PermissionResult>((resolve) => {
      let answered = false;
      let settle!: () => void;
      const settled = new Promise<void>((done) => { settle = done; });
      const answer = (allow: boolean, interrupt = false) => {
        if (answered) return; answered = true; this.approvals.delete(cancel); options.signal.removeEventListener("abort", cancel); settle();
        resolve(allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "The user did not approve this action.", interrupt });
      };
      const cancel = () => answer(false, true);
      this.approvals.add(cancel); options.signal.addEventListener("abort", cancel, { once: true });
      const questions = name === "AskUserQuestion" ? readToolQuestions(input) : [];
      if (questions.length > 0) {
        const handled = this.emitter.emit("permission", { title: "The agent has a question", canApproveOnce: true, settled,
          details: { toolCallId: options.toolUseID, kind: "question", locations: [], truncated: false, canApproveOnce: true, questions },
          allow: () => answer(false), cancel,
          deny: () => {
            if (answered) return; answered = true; this.approvals.delete(cancel); options.signal.removeEventListener("abort", cancel); settle();
            resolve({ behavior: "deny", message: "The user chose not to answer. Continue with your best judgement, or ask again in your reply." });
          },
          answer: (answers: AgentQuestionAnswers, files: readonly string[] = []) => {
            if (answered) return; answered = true; this.approvals.delete(cancel); options.signal.removeEventListener("abort", cancel); settle();
            for (const file of files) this.turn?.handed.add(file);
            resolve({ behavior: "allow", updatedInput: { ...input, answers: toolAnswerPayload(questions, answers) } });
          },
        });
        if (!handled) cancel();
        return;
      }
      const preview = readableInput(input);
      const handled = this.emitter.emit("permission", { title: options.title ?? `Allow ${name}?`, canApproveOnce: true, settled,
        details: { toolCallId: options.toolUseID, kind: REQUEST_KINDS[name] ?? "other", locations: [...new Set([...(options.blockedPath ? [options.blockedPath] : []), ...namedFiles(input)])], ...exactOperation(name, input), subject: ruleSubject(name, input, options.blockedPath), insists: mustAsk(input, options), preview: preview.slice(0, 8000), truncated: preview.length > 8000, canApproveOnce: true },
        allow: () => answer(true), deny: () => answer(false), cancel,
      });
      if (!handled) cancel();
    });
  };
}

/** What an edit or a write did, from the structured result Claude attaches; its prose result only says that it worked. */
function fileChanges(value: unknown): ToolFileChange[] | undefined {
  const result = value && typeof value === "object" ? value as { filePath?: unknown; structuredPatch?: unknown; type?: unknown; content?: unknown; staged?: unknown } : {};
  if (typeof result.filePath !== "string" || !Array.isArray(result.structuredPatch) || result.staged === true) return undefined;
  if (result.type === "create" && typeof result.content === "string") return [changeBetween(result.filePath, "", result.content)];
  return [changeFromHunks(result.filePath, result.structuredPatch)];
}

/** The messages Claude says this frame answers. */
function echoedPrompts(message: SDKMessage): string[] {
  if (message.type !== "result" && message.type !== "assistant" && message.type !== "stream_event") return [];
  return message.user_message_uuids ?? (message.user_message_uuid ? [message.user_message_uuid] : []);
}

/** What each of Claude's own tools does. A tool from an MCP server is never one of these. */
const REQUEST_KINDS: Readonly<Record<string, string>> = {
  Bash: "execute", Edit: "edit", MultiEdit: "edit", Write: "edit", NotebookEdit: "edit", WebFetch: "fetch", WebSearch: "search",
};

/** The request as permission rules read it. Looking at files asks a person like any other request, but a rule can name it. */
const RULE_KINDS: Readonly<Record<string, string>> = { ...REQUEST_KINDS, Read: "read", NotebookRead: "read", Glob: "search", Grep: "search", LS: "search" };
function ruleSubject(name: string, input: Record<string, unknown>, blockedPath: string | undefined): PermissionSubject {
  return permissionSubject({ kind: RULE_KINDS[name], title: name, rawInput: input, locations: blockedPath ? [blockedPath] : [] });
}

/** The command or address in full. One too long to keep whole is left out rather than cut. */
function exactOperation(name: string, input: Record<string, unknown>): { command?: string; url?: string } {
  const whole = (value: unknown) => typeof value === "string" && value.length <= 4096 ? value : undefined;
  if (name === "Bash") return { command: whole(input.command) };
  return name === "WebFetch" ? { url: whole(input.url) } : {};
}

/** Claude's own settings, a hook or a safety check wants a person, or the command would leave the sandbox. */
function mustAsk(input: Record<string, unknown>, options: Parameters<CanUseTool>[2]): boolean {
  return Boolean(options.matchedAskRule || options.defaultToNo || input.dangerouslyDisableSandbox)
    || /\b(?:rules?|hooks?|sensitive|safety|sandbox)\b/iu.test(options.decisionReason ?? "");
}

/** The field that says what a tool will do. */
const SUBJECTS = ["command", "url", "query"] as const;

/**
 * What a request would do, as a person reads it: the command itself and not
 * the object around it. Every other field Claude set is still shown under it,
 * because one of them can change what is being allowed.
 */
export function readableInput(input: Record<string, unknown>): string {
  const subject = SUBJECTS.find((key) => typeof input[key] === "string" && input[key].trim());
  if (!subject) return JSON.stringify(input);
  const rest = Object.entries(input).filter(([key, value]) => key !== subject && key !== "description" && value !== undefined && value !== false);
  return [input[subject] as string, ...rest.map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)].join("\n");
}

/** The file a tool names, so its row can say which one. */
function namedFiles(input: unknown): string[] {
  if (!input || typeof input !== "object") return [];
  const { file_path, notebook_path } = input as Record<string, unknown>;
  return [file_path, notebook_path].filter((item): item is string => typeof item === "string");
}

function attachmentName(uri: string): string {
  const name = path.posix.basename(uri);
  try { return decodeURIComponent(name); } catch { return name; }
}
