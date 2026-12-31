import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { query, type Query, type ModelInfo, type SDKMessage, type SDKResultMessage, type SDKUserMessage, type CanUseTool, type HookCallback, type PermissionResult, type PermissionMode, type OnElicitation, type ElicitationResult, type ModelUsage, type SDKAPIRetryMessage, type SDKModelRefusalFallbackMessage, type SDKRateLimitInfo, type FastModeDisabledReason, type FastModeState } from "@anthropic-ai/claude-agent-sdk";
import { endLeftovers, spawnCommand, stopChild } from "@capsule/process";
import { AgentAuthRequiredError, AgentTimeoutError, MANAGED_MCP, withDeadline, type DirectAcpEvents, type DirectAcpOptions, type DirectAgentSession, type SteerTranscript } from "@capsule/acp";
import type { BackgroundTask, ContextBreakdown } from "@capsule/shared";
import { changeBetween, changeFromHunks, changesAsText, isAgentCommand, drasticCommand, drasticPowerShell, formatResetTime, mcpElicitationRefusal, ownToolLabel, permissionSubject, readableToolName, readDelegationDetails, sanitizeDisplayText, readMcpElicitation, readRequestReason, subagentTitle, type PermissionSubject, type ToolFileChange, readToolQuestions, toolAnswerPayload, type AgentQuestionAnswers, readClaudePlanUsage, readClaudeSubscriptionUsage, readPlanEntries, readReportedContextUsage, readReportedTurnUsage, readToolActivityDetails, type AcpModelCatalog, type AgentCapabilityReport, type AgentCommand, type AgentPromptBlock, type ProviderSubscriptionUsage, type ReportedContextUsage, returnedPictures } from "@capsule/shared";
import { confirmsGoal, goalProgress, localReply, reportedGoal, savedOutcome, type ClaudeGoal } from "./goal.js";
import { ClaudePlan } from "./plan.js";
import { ClaudeInput } from "./input.js";
import { sameRepository } from "./worktree.js";
import { isClaudeEffort, isClaudePermission, isClaudeTurnMode, MODE_CHOICES, permissionChoices, type ClaudeTurnMode } from "./configuration.js";
import { claudeMcpServers } from "./mcp.js";
import { readSteers } from "./read-steers.js";
import { configFolder, hasSavedSession } from "./saved-session.js";

const EXIT_PLAN = "ExitPlanMode";
/** A suggested next message longer than this is not one line in the message box. */
const MAX_SUGGESTION = 300;
const SPEED_CHOICES = [{ value: "default", name: "Standard" }, { value: "fast", name: "Fast" }];
/** The reasons Claude gives that a person can do something about. */
const FAST_REFUSALS: Partial<Record<FastModeDisabledReason, string>> = {
  free: "this plan does not include it", extra_usage_disabled: "usage credits are turned off for this account", not_first_party: "this sign-in does not support it",
  model_not_allowed: "this model does not have it", disabled_by_env: "it is turned off on this computer", network_error: "it could not check whether it may",
};
/** The tools Claude runs commands with. On Windows it can use PowerShell, and Monitor watches what a command prints. */
const SHELLS: ReadonlySet<string> = new Set(["Bash", "PowerShell", "Monitor"]);
/** `/clear` and its aliases: Claude keeps running but moves to a new session. */
/** One of Claude's own commands, or the person's. */
const CLEARS = /^\s*\/(?:clear|reset|new)(?:\s|$)/;
/** Opening waits for the CLI's own MCP servers and a saved conversation, which can take minutes; a setting never does. */
const START_TIMEOUT_MS = 180_000;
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
  /** Opened only to put a request to the person, such as a background subagent's. Its answer ends it. */
  asking?: boolean;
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

/** Keeps what a later message refers back to. In a very long turn the oldest makes room: what is under way is the newest. */
function remember<T>(map: Map<string, T>, id: string, value: T): void {
  if (map.size >= 4096 && !map.has(id)) map.delete(map.keys().next().value!);
  map.set(id, value);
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
  /** The plan's limit is reached and paid credits carry on, which the person has been told. */
  private onCredits = false;
  private serversTold = false;
  private modelRows: ModelInfo[] = [];
  private selectedModel?: string;
  private effort?: string;
  /** The person asked for fast mode. */
  private fast = false;
  /** What Claude last said about it, so that each change is told once. */
  private fastState?: FastModeState;
  /** The permission an Act turn runs with; kept while a plan turn holds Claude in plan mode. */
  private permissions: PermissionMode = "default";
  private mode: ClaudeTurnMode = "default";
  private commands?: AgentCommand[];
  private context?: ReportedContextUsage;
  /** The model `context` was measured for. */
  private contextModel?: string;
  /** Where Claude compacts by itself, which the person can set below the model's own window. Unknown until it says. */
  private compactsAt?: number;
  private windowAsked = false;
  private turn?: Turn;
  /** What the latest background task reported, naming the turn Claude starts about it. */
  private wakeDetail?: string;
  /** Tasks Claude runs between turns, by its own ids. */
  private readonly background = new Map<string, { name: string; subagent: boolean }>();
  private setting = false;
  /** The `/goal clear` in flight, and what Claude said to it. */
  private clearing?: { uuid: string; reply?: string; done(): void };
  /** Claude discarded the conversation; the next new id it reports is this session's. */
  private reset = false;
  private stderr = "";
  private readonly approvals = new Set<{ cancel(): void; outlives: boolean }>();
  /** Subagents by the id Claude gives each: what they are, and the call that started them. */
  private readonly helpers = new Map<string, { name?: string; call?: string; title?: string }>();
  /** Everything this session has used, as Claude counts it up. Unknown until it says, for a resumed conversation. */
  private spent?: ReturnType<typeof totalUsage>;
  private subscriptionUsage?: ProviderSubscriptionUsage;
  /** When Claude was last asked for its limits. */
  private limitsAskedAt = 0;
  /** Subagents worked since the last count. */
  private helped = false;
  private readonly streamed = new Set<string>();
  private streamId?: string;
  private readonly tools = new Map<string, string>();
  private readonly plan = new ClaudePlan();
  /** Where Claude last said it works. */
  private folder?: string;
  /** Where the next command starts. Claude keeps a `cd` from one command to the next. */
  private shellFolder?: string;
  /** The message whose text is arriving and has not been confirmed whole. */
  private speaking?: string;

  constructor(private readonly options: DirectAcpOptions & { model?: string }) { this.selectedModel = options.model; }
  on<K extends keyof DirectAcpEvents>(event: K, handler: DirectAcpEvents[K]): () => void {
    this.emitter.on(event, handler); return () => { this.emitter.off(event, handler); };
  }
  get busy() { return Boolean(this.turn); }
  get reportedSubscriptionUsage() { return this.closed ? undefined : this.subscriptionUsage; }
  get backgroundTasks() { return this.background.size; }
  get backgroundList(): readonly BackgroundTask[] { return [...this.background].map(([id, { name }]) => ({ id, name })); }
  get subagentsAtWork() { return [...this.background.values()].filter((task) => task.subagent).length; }
  get running() { return this.ready && !this.closed; }
  get sessionId() { return this.nativeId; }
  get reportedCommands() { return this.commands; }
  get reportedContext() { return this.context; }
  get models(): AcpModelCatalog {
    return { currentModelId: this.selectedModel, startingModelId: this.startingModel?.value, availableModels: this.modelRows.map((row) => ({ modelId: row.value, name: row.displayName })) };
  }
  /** Claude names its model only once a turn has begun. Until then it is about to use its default, which it lists first. */
  private get startingModel() { return this.selectedModel ? undefined : this.modelRows.find((row) => row.value === "default") ?? this.modelRows[0]; }
  private get model() { return this.modelRows.find((row) => row.value === this.selectedModel || row.resolvedModel === this.selectedModel); }
  get reportedCapabilities(): AgentCapabilityReport {
    const runs = this.model ?? this.startingModel;
    return { name: "Claude Code", version: this.version, images: true, embeddedContext: true, httpMcp: true, resumeSession: true,
      configOptions: [
        ...(this.modelRows.length ? [{ id: "model", category: "model", name: "Model", currentValue: this.selectedModel,
          choices: this.modelRows.map((row) => ({ value: row.value, name: row.displayName })) }] : []),
        ...(runs?.supportsEffort && runs.supportedEffortLevels?.length ? [{ id: "effort", category: "thought_level", name: "Reasoning effort", currentValue: this.effort,
          choices: runs.supportedEffortLevels.map((value) => ({ value, name: value === "xhigh" ? "Extra high" : value[0]!.toUpperCase() + value.slice(1) })) }] : []),
        ...(runs?.supportsFastMode ? [{ id: "speed", category: "speed", name: "Speed", currentValue: this.fast ? "fast" : "default", choices: SPEED_CHOICES,
          description: "Fast gives quicker replies at a higher price, paid from usage credits and not from your plan. Applies to the next turn." }] : []),
        { id: "permissions", category: "permissions", name: "Permissions", currentValue: this.permissions, choices: permissionChoices(runs) },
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
    if (!resumeSessionId) this.spent = totalUsage({});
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
    const { projectConfig } = this.options, managed = existsSync(MANAGED_MCP);
    // The person's own --settings holds what they want, and Claude reads only one.
    const settled = this.options.args.some((arg) => arg.startsWith("--settings"));
    this.connection = query({ prompt: this.input, options: {
      pathToClaudeCodeExecutable: this.options.command, cwd: this.options.cwd,
      // Newer models get no tools for a plan unless the app shows one, as this one does. A server left running is not stopped
      // after half an hour either, since the person is here as in a terminal. Their own choice wins.
      env: { CLAUDE_CODE_ENABLE_TODO_TOOLS: "1", BASH_DEFAULT_BACKGROUND_TIMEOUT_MS: "86400000", ...(this.options.env ?? process.env), ...(probe ? { ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_AUTO_CONNECT_IDE: "0" } : {}) },
      persistSession: !probe, ...(resume ? { resume } : this.nativeId ? { sessionId: this.nativeId } : {}),
      model: this.options.model, permissionMode: "default", allowDangerouslySkipPermissions: !probe,
      includePartialMessages: true, settingSources: probe ? ["user"] : ["user", "project", "local"],
      // Claude reuses what it has already read for this. A person who turned it off in Claude's own settings gets none.
      ...(probe ? {} : { promptSuggestions: true }),
      ...(probe ? { settings: { disableAllHooks: true }, tools: [], ...(managed ? {} : { mcpServers: {}, strictMcpConfig: true }) }
        : this.options.mcpServers?.length && !managed ? { mcpServers: claudeMcpServers(this.options.mcpServers) } : {}),
      // Left out, Claude Code runs without its own instructions, and newer models keep their reasoning to themselves.
      ...(probe ? {} : { systemPrompt: { type: "preset", preset: "claude_code" }, extraArgs: { "thinking-display": "summarized" } }),
      // While planning, a command that could change something is put to the person and not to Claude's own review.
      ...(probe || settled && !projectConfig ? {} : { settings: { useAutoModeDuringPlan: false, ...(projectConfig ? { permissions: { deny: projectConfig.deny, ask: projectConfig.ask } } : {}) } }),
      ...(projectConfig && !probe ? { projectConfigRoot: projectConfig.root } : {}),
      canUseTool: this.approve, onElicitation: this.elicited, ...(probe ? {} : { hooks: { PreToolUse: [{ hooks: [this.floor] }] } }),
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
      const init = await this.control(this.connection.initializationResult(), START_TIMEOUT_MS);
      if (!Array.isArray(init.models) || !Array.isArray(init.commands)) throw new Error("This Claude installation does not report compatible session controls. Update the Claude CLI and retry.");
      this.version = init.claude_code_version;
      this.modelRows = init.models.slice(0, 256).filter((row) => typeof row.value === "string" && row.value.length > 0 && row.value.length <= 4096)
        .map((row) => ({ ...row, displayName: row.displayName.slice(0, 128), supportedEffortLevels: row.supportedEffortLevels?.filter(isClaudeEffort).slice(0, 5) }));
      // "Default" says nothing about what runs, so it takes the name of the model it stands for.
      const byDefault = this.modelRows.find((row) => row.value === "default" && row.resolvedModel);
      const named = byDefault && this.modelRows.find((row) => row !== byDefault && row.resolvedModel === byDefault.resolvedModel);
      if (byDefault && named) byDefault.displayName = `${named.displayName} (default)`;
      this.commands = init.commands.slice(0, 128).map((row) => ({ name: row.name, description: row.description, inputHint: row.argumentHint }));
      if (this.selectedModel && !this.model) throw new Error("The selected model is not reported by this Claude installation. Choose a reported model or its default.");
      if (this.closed) throw new Error(this.stderr || "Claude exited during initialization.");
      this.ready = true;
      this.emitter.emit("configuration");
      if (!probe) void this.askLimits();
    } catch (error) {
      await this.close();
      if (this.stderr.includes("--thinking-display")) throw new Error("This version of Claude Code is too old for Capsule. Update Claude Code, then send again.");
      if (this.stderr.includes("--project-config-root")) throw new Error("This project brings Claude settings that can run commands, and this version of Claude Code cannot leave them out. Update Claude Code, then send again.");
      throw error;
    }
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
        await this.control(this.connection.setModel(value)); this.selectedModel = value; this.effort = undefined; this.forgetWindow();
        // Left on, it would come back by itself with the next model that has it.
        if (this.fast && !next?.supportsFastMode) await this.setFast(false);
      } else if (configId === "effort" && isClaudeEffort(value)) {
        await this.control(this.connection.applyFlagSettings({ effortLevel: value })); this.effort = value;
      } else if (configId === "speed") {
        await this.setFast(value === "fast");
      } else if (configId === "permissions" && isClaudePermission(value)) {
        // In plan mode the choice waits for the next Act turn.
        if (this.mode !== "plan") await this.control(this.connection.setPermissionMode(value));
        this.permissions = value;
      } else if (configId === "mode" && isClaudeTurnMode(value)) {
        await this.control(this.connection.setPermissionMode(value === "plan" ? "plan" : this.permissions)); this.mode = value;
      } else throw new Error("Unsupported agent setting.");
    } finally { this.setting = false; this.emitter.emit("configuration"); }
  }

  /** Why the person answers for a command even while Claude reviews its own actions. */
  private drastic(tool: string, input: unknown): string | undefined {
    const command = SHELLS.has(tool) && this.permissions === "auto" ? (input as { command?: unknown } | null)?.command : undefined;
    // Relative paths start where Claude works now, which can be a worktree of its own.
    const folder = this.folder ?? this.options.cwd ?? process.cwd();
    return typeof command === "string" ? (tool === "PowerShell" ? drasticPowerShell : drasticCommand)(command, folder) : undefined;
  }

  /** Asked before every tool, since Claude never mentions what it allows itself: reading a file, or whatever its review passes. */
  private readonly floor: HookCallback = async (event) => {
    if (event.hook_event_name !== "PreToolUse") return {};
    this.shellFolder = event.cwd;
    const say = (permissionDecision: "deny" | "ask", permissionDecisionReason: string) => ({ hookSpecificOutput: { hookEventName: "PreToolUse" as const, permissionDecision, permissionDecisionReason } });
    try {
      const input = (event.tool_input ?? {}) as Record<string, unknown>;
      const ruling = await this.options.ruling?.(ruleSubject(event.tool_name, input, undefined), event.cwd);
      if (ruling) return say(ruling.decision, ruling.reason);
      const why = this.drastic(event.tool_name, input);
      return why ? say("ask", why) : {};
    } catch { return say("ask", "Capsule could not check this against your rules."); }
  };

  /** Stop judging actions alone, even in the middle of a turn: from here every one is asked about. */
  async tighten(): Promise<void> {
    if (!this.connection || !this.running || this.permissions !== "auto") return;
    if (this.mode !== "plan") await this.control(this.connection.setPermissionMode("default"));
    this.permissions = "default";
    this.emitter.emit("configuration");
  }

  /** `relayed` says that the words are not all the person's, so that Claude does not take another agent's for theirs. */
  async prompt(input: string | AgentPromptBlock[], goal?: { objective: string }, relayed = false): Promise<{ stopReason?: string }> {
    if (!this.running || !this.nativeId) throw new Error("This agent session is not running.");
    if (this.turn || this.setting) throw new Error("This agent already has an active operation.");
    // Claude looks for a command only in the last text it is given, and still reads what comes before that.
    const command = typeof input === "string" ? undefined : input.find((block) => block.type === "text" && isAgentCommand(block.text));
    if (command && typeof input !== "string") input = [...input.filter((block) => block !== command), command];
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
    this.streamed.clear(); this.tools.clear(); this.streamId = undefined; this.speaking = undefined;
    return new Promise((resolve, reject) => {
      let settle!: () => void;
      const finished = new Promise<void>((done) => { settle = done; });
      const uuid = randomUUID();
      this.turn = { uuid, resolve, reject, finished, settle, cancelling: false, hasText: false, handed: new Set(), ...(goal ? { goal: { objective: goal.objective, setAt: Date.now(), checks: 0 } } : {}), clears: CLEARS.test(typeof input === "string" ? input : command?.type === "text" ? command.text : "") };
      try { this.input.push({ type: "user", uuid, session_id: this.nativeId, parent_tool_use_id: null, ...(relayed ? { isSynthetic: true, client_composed: true } : { origin: { kind: "human" } }), message: { role: "user", content } }); }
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
    if (!turn || this.closed || !this.nativeId || turn.cancelling || turn.planned || turn.clears || turn.goal || isAgentCommand(text)) throw new Error("Claude cannot take this message during its turn.");
    const uuid = randomUUID();
    this.input.push({ type: "user", uuid, session_id: this.nativeId, parent_tool_use_id: null, priority: "next", origin: { kind: "human" }, message: { role: "user", content: text } });
    (turn.steers ??= new Map()).set(uuid, { text, read: false });
    this.reportSteers(turn);
  }

  /** Which messages still wait, so that a restart during this turn can hand them back. */
  private reportSteers(turn: Turn): void {
    const waiting = [...turn.steers ?? []].filter(([, steer]) => !steer.read);
    const transcript = waiting.length ? this.steerTranscript(waiting.map(([uuid]) => uuid)) : undefined;
    this.emitter.emit("steers", { unread: waiting.map(([, steer]) => steer.text), ...(transcript ? { transcript } : {}) });
  }

  /** Where Claude saves that it read these, for when the connection ends before it says so. */
  private steerTranscript(ids: string[]): SteerTranscript | undefined {
    return this.nativeId ? { projects: path.join(configFolder(this.options.env ?? process.env, this.options.cwd ?? process.cwd()), "projects"), sessionId: this.nativeId, ids } : undefined;
  }

  /** Stop means stop: what Claude has not read yet is withdrawn and handed back, never run afterwards. */
  private async interrupt(connection: Query, turn: Turn): Promise<void> {
    // The SDK takes this option and Claude documents it; only the declared signature lacks it. An older Claude ignores it.
    const stop = connection.interrupt.bind(connection) as (options: { cancelQueued: boolean }) => ReturnType<Query["interrupt"]>;
    const receipt = await this.control(stop({ cancelQueued: true }));
    await this.control(turn.finished);
    const unread = [...turn.steers ?? []].filter(([, steer]) => !steer.read);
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
    if (!this.connection) return;
    // Between turns the only thing to stop is what was left running.
    if (!turn) { const { connection } = this; await Promise.all([...this.background.keys()].map((id) => this.control(connection.stopTask(id)))); return; }
    turn.cancelling = true; this.cancelApprovals();
    // Nothing but a subagent's request was open, and refusing it ended the turn.
    if (this.turn !== turn) return;
    try { await this.interrupt(this.connection, turn); }
    catch (error) { await this.close(); throw error; }
  }
  async stopBackground(id: string): Promise<void> {
    if (this.connection && this.background.has(id)) await this.inTime(this.connection.stopTask(id));
  }
  async contextBreakdown(): Promise<ContextBreakdown> {
    if (!this.connection) throw new Error("Claude is not running.");
    const { categories, memoryFiles } = await this.inTime(this.connection.getContextUsage({ detail: "summary" }));
    // What is loaded only when asked for takes no room, and neither does the room that is left.
    const parts = categories.filter((part) => part.kind === "used" && part.tokens > 0).sort((a, b) => b.tokens - a.tokens);
    return { parts: parts.slice(0, 12).map(({ name, tokens }) => ({ name: name.slice(0, 80), tokens })),
      files: memoryFiles.slice(0, 50).map(({ path: file, tokens }) => ({ path: file, tokens })) };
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
    const ended = child.exitCode !== null || child.signalCode !== null;
    const deadline = Date.now() + 3000;
    const force = setTimeout(() => stopChild(child, "SIGKILL", true), 3000);
    try { await this.deadline(this.exited, 10_000, "Claude did not exit. Its process may still be running."); }
    finally { clearTimeout(force); }
    if (!ended) { stopChild(child, "SIGTERM", true); await endLeftovers(child, deadline); }
    await this.reading;
  }
  private deadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return withDeadline(promise, ms, () => new AgentTimeoutError(message));
  }
  private inTime<T>(promise: Promise<T>, ms = 25_000): Promise<T> {
    return this.deadline(promise, this.options.timeoutMs ?? ms, "Claude did not confirm the operation in time.");
  }
  private async control<T>(promise: Promise<T>, ms?: number): Promise<T> {
    return this.inTime(promise, ms).catch((error: unknown) => {
      // An unacknowledged setting must never be followed by a prompt on ambiguous state.
      if (error instanceof AgentTimeoutError) void this.close().catch(() => undefined);
      throw error;
    });
  }
  /** `goesOn` when Claude answers what it had not read straight after, as a turn of its own. */
  private finish(error?: Error, stopReason = "end_turn", goesOn = false): void {
    const turn = this.turn; this.turn = undefined;
    const cutShort = Boolean(error) || stopReason === "cancelled";
    // A subagent in the background works on after the reply, so what it asked still wants an answer.
    this.cancelApprovals(cutShort); this.streamed.clear(); this.tools.clear();
    if (!turn) return;
    this.emitter.emit("message-end");
    let waiting = [...turn.steers ?? []].filter(([, steer]) => !steer.read);
    const reported = waiting.length > 0;
    const transcript = reported && cutShort && !goesOn ? this.steerTranscript(waiting.map(([uuid]) => uuid)) : undefined;
    if (transcript) { const read = readSteers(transcript); waiting = waiting.filter(([uuid]) => !read.has(uuid)); }
    const unread = waiting.map(([, steer]) => steer);
    if (unread.length && cutShort && !goesOn) this.emitter.emit("unread", { texts: unread.map((steer) => steer.text) });
    if (reported) this.emitter.emit("steers", { unread: [] });
    turn.settle();
    if (error) turn.reject(error);
    else turn.resolve({ stopReason });
    void this.askLimits();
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
        const echoed = echoedPrompts(message);
        if (!echoed.length || echoed.includes(this.clearing.uuid)) { this.clearing.reply ??= message.subtype === "success" ? message.result : undefined; this.clearing.done(); }
      }
      if (message.type === "result" || message.type === "assistant" || message.type === "stream_event" || (message.type === "system" && message.subtype === "init")) return;
    }
    // The reset may arrive after the new id it announces; that move is then already made.
    if (message.type === "conversation_reset" && !(this.turn?.clears && this.turn.movedFrom)) this.reset = true;
    if ("session_id" in message && message.session_id) this.follow(message.session_id);
    if (message.type === "system" && message.subtype === "init") {
      this.reportServers(message.mcp_servers);
      if ((this.nativeId && message.session_id !== this.nativeId) || !this.worksIn(message.cwd)) {
        this.finish(new Error("Claude opened a different session or working folder. The connection was closed.")); void this.close().catch(() => undefined); return;
      }
      this.selectedModel = this.modelRows.find((row) => row.value === message.model || row.resolvedModel === message.model)?.value ?? message.model;
      if (message.permissionMode === "plan") this.mode = "plan";
      else { this.mode = "default"; this.permissions = message.permissionMode; }
      // Left out by a CLI that does not report it here, which is not the same as none.
      if (message.effort !== undefined) this.effort = message.effort ?? undefined;
      this.emitter.emit("configuration"); return;
    }
    if ("session_id" in message && message.session_id !== this.nativeId && message.session_id !== this.turn?.movedFrom) return;
    // /clear empties the window; a compaction shrinks it to what Claude reports, or to an unknown size.
    if (message.type === "conversation_reset") { this.plan.clear(); this.resetContext(0); return; }
    if (message.type === "system" && message.subtype === "compact_boundary") {
      this.resetContext(message.compact_metadata.post_tokens);
      const before = message.compact_metadata.pre_tokens;
      this.emitter.emit("compaction", { trigger: message.compact_metadata.trigger, ...(Number.isFinite(before) ? { tokensBefore: before } : {}) });
      return;
    }
    if (message.type === "system" && message.subtype === "background_tasks_changed") {
      // The whole list each time, not a change to it.
      this.background.clear();
      // Claude's own housekeeping is not work the person is waiting on.
      for (const task of message.tasks) if (!task.ambient) {
        this.background.set(task.task_id, { name: task.description.trim().slice(0, 200) || "A task", subagent: task.task_type === "local_agent" });
      }
      this.emitter.emit("configuration");
      return;
    }
    if (message.type === "system" && message.subtype === "task_notification") {
      if (this.background.delete(message.task_id)) this.emitter.emit("configuration");
      this.wakeDetail = message.summary || undefined;
      const helper = this.helpers.get(message.task_id);
      this.helperStep(message.tool_use_id ?? helper?.call, { totalTokens: message.usage?.total_tokens, finished: true, ...(message.status === "completed" ? {} : { error: message.summary }) }, message.status === "completed" ? "completed" : "failed", helper?.title);
      return;
    }
    if (message.type === "system" && message.subtype === "task_started") {
      if (message.subagent_type || message.task_type === "local_agent") {
        this.helped = true;
        remember(this.helpers, message.task_id, { name: message.subagent_type, call: message.tool_use_id, title: this.tools.get(message.tool_use_id ?? "") });
        // Claude can put one in the background without being asked to; its call then ends before it does.
        if (message.is_backgrounded) this.helperStep(message.tool_use_id, { background: true });
      }
      return;
    }
    if (message.type === "system" && message.subtype === "task_progress") { this.helperStep(message.tool_use_id, { totalTokens: message.usage.total_tokens }); return; }
    // Claude refused this itself. The person was never asked, so they are told.
    if (message.type === "system" && message.subtype === "permission_denied") {
      const why = (message.decision_reason ?? message.message).replace(/\s+/gu, " ").trim();
      // A subagent's steps are not listed, so there is no row to say it on.
      if (message.agent_id) this.emitter.emit("notice", { text: `Claude blocked ${readableToolName(message.tool_name)}${why ? `: ${why.slice(0, 300)}` : "."}` });
      else this.emitter.emit("tool", { toolCallId: message.tool_use_id, title: message.tool_name, kind: TOOL_KINDS[message.tool_name], status: "failed", details: readToolActivityDetails({ details: { blocked: why || "Claude gave no reason.", output: why } }) });
      return;
    }
    if (message.type === "system" && message.subtype === "api_retry") { this.emitter.emit("notice", { text: retryNotice(message), waiting: true }); return; }
    // A goal reads these too, and says what happened to it itself.
    if (message.type === "system" && message.subtype === "informational" && !this.turn?.goal) {
      const line = message.level === "warning" || message.prevent_continuation ? message.content.trim().split("\n")[0]!.slice(0, 300) : "";
      if (line) this.emitter.emit("notice", { text: line });
      return;
    }
    if (message.type === "prompt_suggestion") {
      // One that comes after the next message was sent is about a turn that is no longer the last.
      const text = this.turn ? "" : sanitizeDisplayText(message.suggestion).replace(/\s+/gu, " ").trim();
      if (text && text.length <= MAX_SUGGESTION) this.emitter.emit("suggestion", { text });
      return;
    }
    if (message.type === "rate_limit_event") { this.limited(message.rate_limit_info); return; }
    if (message.type === "system" && message.subtype === "model_refusal_fallback") { this.moved(message); return; }
    // A subagent's own words are for the agent that started it. The person sees which step it is at.
    if ("parent_tool_use_id" in message && message.parent_tool_use_id) {
      this.helped = true;
      const step = message.type === "assistant" ? message.message.content.filter((block) => block.type === "tool_use").at(-1) : undefined;
      if (step) this.helperStep(message.parent_tool_use_id, { step: helperStep(step.name, step.input) });
      return;
    }
    if (message.type === "result" && this.foreignResult(message)) return;
    if (this.turn?.steers) for (const uuid of echoedPrompts(message)) {
      const steer = this.turn.steers.get(uuid);
      if (steer && !steer.read) { steer.read = true; this.reportSteers(this.turn); }
    }
    const starts = (message.type === "stream_event" && message.event.type === "message_start") || message.type === "assistant";
    const turn = this.turn ?? (starts ? this.wake() : undefined);
    if (!turn) return;
    if (starts) turn.asking = false;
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
        if (!thought && text) {
          turn.hasText = true;
          this.restarted(this.streamId);
          this.speaking = this.streamId;
        }
        this.emitter.emit("text", { text, thought });
      }
    } else if (message.type === "assistant") {
      if (message.error === "authentication_failed") turn.signedOut = true;
      const usage = message.message.usage;
      const synthetic = message.message.model === "<synthetic>";
      if (!synthetic && message.message.content.some((block) => block.type === "text" || block.type === "tool_use")) { this.restarted(message.message.id); this.speaking = undefined; }
      if (usage) turn.request = { model: message.message.model, tokens: usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + usage.output_tokens };
      for (const block of message.message.content) {
        // Claude Code's own words for why the turn is about to fail; the failure says them.
        if (block.type === "text" && message.error && message.message.model === "<synthetic>") continue;
        if (block.type === "text" && !this.streamed.has(message.message.id)) { turn.hasText = true; this.emitter.emit("text", { text: block.text, thought: false }); }
        if (block.type === "thinking" && !this.streamed.has(message.message.id)) this.emitter.emit("text", { text: block.thinking, thought: true });
        if (block.type === "tool_use") {
          remember(this.tools, block.id, block.name);
          this.plan.call(block.id, block.name, block.input);
          if (block.name === EXIT_PLAN) continue;
          const delegation = block.name === "Task" || block.name === "Agent" ? readDelegationDetails({ rawInput: { subagent_type: "general-purpose", ...(block.input as object) } }) : undefined;
          this.emitter.emit("tool", { toolCallId: block.id, title: block.name, kind: TOOL_KINDS[block.name], status: "in_progress", ...(delegation ? { delegation } : {}), details: readToolActivityDetails({ rawInput: block.input, locations: namedFiles(block.input) }) });
          if (block.name === "TodoWrite" && block.input && typeof block.input === "object" && "todos" in block.input) {
            const entries = readPlanEntries(block.input.todos); if (entries) this.emitter.emit("plan", { entries });
          }
        }
      }
      // Only the thinking of a second attempt so far: what the first one wrote may still be all there is.
      if (this.speaking && !synthetic && this.speaking !== message.message.id) return;
      this.speaking = undefined;
      this.emitter.emit("message-end");
    } else if (message.type === "user" && Array.isArray(message.message.content)) {
      // The structured result belongs to the message, so it can only be told apart when the message answers one call.
      const alone = message.message.content.filter((block) => block.type === "tool_result").length === 1;
      const written = alone ? fileChanges(message.tool_use_result) : undefined;
      for (const block of message.message.content) if (block.type === "tool_result" && this.tools.get(block.tool_use_id) !== EXIT_PLAN) {
        const text = typeof block.content === "string" ? block.content : block.content?.filter((row) => row.type === "text").map((row) => row.text).join("\n");
        const entries = this.plan.result(block.tool_use_id, Boolean(block.is_error), text, message.tool_use_result);
        if (entries) this.emitter.emit("plan", { entries });
        const pictures = returnedPictures(block.content);
        // A failed shell command's result opens with "Exit code N"; the status belongs on the row, not in the output.
        const exit = SHELLS.has(this.tools.get(block.tool_use_id) ?? "") && block.is_error ? /^Exit code (\d+)\n?/u.exec(text ?? "") : null;
        const output = (alone ? savedOutput(message.tool_use_result) : undefined) ?? (exit ? text!.slice(exit[0].length) : text);
        this.emitter.emit("tool", { toolCallId: block.tool_use_id, title: this.tools.get(block.tool_use_id) ?? "Tool result", kind: TOOL_KINDS[this.tools.get(block.tool_use_id) ?? ""], status: block.is_error ? "failed" : "completed", ...(pictures.length ? { pictures } : {}), details: readToolActivityDetails({ ...(written && !block.is_error ? { changes: written } : { rawOutput: output }), ...(exit ? { exitCode: Number(exit[1]) } : {}) }) });
      }
    } else if (message.type === "result") {
      this.noteSpeed(message.fast_mode_state, message.fast_mode_disabled_reason);
      const reported = readReportedTurnUsage(this.turnUsage(message));
      // result.usage sums every request in the turn, so it overstates what the window holds.
      const window = turn.request && message.modelUsage[turn.request.model]?.contextWindow;
      const context = turn.request && readReportedContextUsage({ used: turn.request.tokens, size: window && Math.min(window, this.compactsAt ?? window) });
      const changed = context && JSON.stringify(context) !== JSON.stringify(this.context);
      if (changed) { this.context = context; this.contextModel = turn.request?.model; }
      this.emitter.emit("usage", { turn: reported, ...(changed ? { context, model: this.contextModel } : {}) });
      if (!this.windowAsked) this.readWindow();
      // A message that came as the turn was ending: Claude goes straight on to it, and so does this turn.
      if (!turn.cancelling && message.subtype === "success" && !message.is_error && message.queued_turn_count && [...turn.steers?.values() ?? []].some((steer) => !steer.read)) {
        this.emitter.emit("message-end"); this.streamed.clear(); this.streamId = undefined; this.speaking = undefined; return;
      }
      const conclude = () => {
        if (this.turn !== turn) return;
        if (turn.cancelling) this.finish(undefined, "cancelled");
        else if (turn.planned) this.finish();
        // Claude names a refusal the same way: signed in, but the plan or organization has no access. Signing in again cannot help, and its own words say what would.
        else if (turn.signedOut && !(message.subtype === "success" && message.api_error_status === 403) && (message.subtype !== "success" || message.is_error)) this.finish(new AgentAuthRequiredError(this.options.name ?? "Claude Code"));
        else if (message.subtype !== "success" || message.is_error) this.finish(new Error(message.subtype === "success" ? message.result : message.errors.join("\n")), undefined, Boolean(message.queued_turn_count));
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

  /**
   * Whether Claude is where this conversation may work. It can move into a
   * worktree of its own, which every later turn and restart then names, and
   * that is still this repository. The person is told, because Files and
   * Review stay with the conversation's folder.
   */
  private worksIn(reported: string): boolean {
    const home = realpathSync(this.options.cwd ?? process.cwd());
    const folder = realpathSync(reported);
    if (folder !== home && !sameRepository(home, folder)) return false;
    if (folder !== (this.folder ?? home)) this.emitter.emit("notice", { text: folder === home ? "Claude is back in this conversation's folder."
      : `Claude now works in a worktree of its own, ${path.relative(home, folder).startsWith("..") ? folder : path.relative(home, folder)}. Files and Review still show this conversation's folder.` });
    this.folder = folder;
    return true;
  }

  private forgetWindow(): void { this.compactsAt = undefined; this.windowAsked = false; }

  /**
   * Asked once for each model, when a turn has ended. Claude reads nothing else
   * until it has answered, so asked before a message this would hold that
   * message up. One that cannot say leaves the model's own window as the limit.
   */
  private readWindow(): void {
    const { connection, selectedModel } = this;
    this.windowAsked = true;
    void connection?.getContextUsage({ detail: "summary" }).then(({ maxTokens, isAutoCompactEnabled }) => {
      if (this.selectedModel !== selectedModel || isAutoCompactEnabled === false || !(maxTokens > 0)) return;
      this.compactsAt = maxTokens;
      if (!this.context?.size || this.context.size <= maxTokens) return;
      this.context = { ...this.context, size: maxTokens };
      this.emitter.emit("usage", { context: this.context, model: this.contextModel });
    }).catch(() => undefined);
  }

  private async setFast(fast: boolean): Promise<void> {
    await this.control(this.connection!.applyFlagSettings({ fastMode: fast })); this.fast = fast; this.fastState = undefined;
  }

  /** Says once when fast mode was asked for and Claude replied without it, since the person would only see a slower reply. */
  private noteSpeed(state: FastModeState | undefined, reason: FastModeDisabledReason | undefined): void {
    if (!this.fast || !state || state === this.fastState || reason === "pending") return;
    this.fastState = state;
    if (state === "cooldown") this.emitter.emit("notice", { text: "Fast mode is paused after a rate limit. Claude replies at standard speed until it is back." });
    if (state === "off") {
      const why = reason && FAST_REFUSALS[reason];
      this.emitter.emit("notice", { text: `Claude did not use fast mode${why ? `, because ${why}` : ""}. It replied at standard speed.` });
    }
  }

  /** Claude lost the connection partway and is answering again from the start, as another message: the first attempt is not part of the reply. */
  private restarted(next: string | undefined): void {
    if (this.speaking && next && this.speaking !== next) this.emitter.emit("text-withdrawn");
  }

  private cancelApprovals(all = true): void { for (const approval of [...this.approvals]) if (all || !approval.outlives) { approval.cancel(); this.approvals.delete(approval); } }

  /*
   * Claude starts turns of its own: a background task finishes and Claude
   * reports on it. Dropping those lost the report and denied its approvals,
   * so it becomes a turn here, handed to whoever records turns.
   */
  private wake(): Turn {
    let resolve!: Turn["resolve"], reject!: Turn["reject"], settle!: () => void;
    const outcome = new Promise<{ stopReason?: string }>((done, fail) => { resolve = done; reject = fail; });
    const finished = new Promise<void>((done) => { settle = done; });
    this.streamed.clear(); this.tools.clear(); this.streamId = undefined; this.speaking = undefined;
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
    if (!this.turn && !this.closed && !options.signal.aborted) { this.wake(); this.turn!.asking = Boolean(options.agentID); }
    if (!this.turn || this.turn.cancelling || this.closed || options.signal.aborted || this.approvals.size >= 64) return Promise.resolve({ behavior: "deny", message: "No active user turn can approve this action.", interrupt: true });
    // A file attached to an answer was handed over to be read. Only that file, only to read, only this turn.
    if (name === "Read" && typeof input.file_path === "string" && this.turn.handed.has(input.file_path)) return Promise.resolve({ behavior: "allow", updatedInput: input });
    if (name === EXIT_PLAN && this.mode === "plan") {
      // Capsule owns the handoff: the plan is the reply, and Act is the user's next turn.
      const plan = typeof input.plan === "string" ? input.plan.trim() : "";
      if (plan) { this.emitter.emit("text", { text: `${this.turn.hasText ? "\n\n" : ""}${plan}`, thought: false }); this.turn.hasText = true; }
      this.turn.planned = true;
      return Promise.resolve({ behavior: "deny", message: "The user reviews this plan in Capsule and switches to Act when ready. End this turn now.", interrupt: true });
    }
    return new Promise<PermissionResult>((resolve) => {
      let answered = false;
      let settle!: () => void;
      let settled = new Promise<void>((done) => { settle = done; });
      // A subagent that is refused goes on without it. Only the main agent's own turn can be ended here.
      const child = options.agentID;
      const conclude = (result: PermissionResult) => {
        if (answered) return; answered = true; this.approvals.delete(open); options.signal.removeEventListener("abort", cancel); settle();
        resolve(result);
        this.answered();
      };
      const answer = (allow: boolean, interrupt = false) => conclude(allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "The user did not approve this action.", interrupt: interrupt && !child });
      const cancel = () => answer(false, true);
      const open = { cancel, outlives: Boolean(child) };
      this.approvals.add(open); options.signal.addEventListener("abort", cancel, { once: true });
      /** Shown again in a turn of Claude's own, once the turn it was shown in is over. */
      const present = (request: Omit<Parameters<DirectAcpEvents["permission"]>[0], "settled" | "cancel" | "carry">) => {
        if (!this.emitter.emit("permission", { ...request, cancel, settled, ...(child ? { carry: () => {
          if (answered || this.closed) return;
          settle(); settled = new Promise<void>((done) => { settle = done; });
          if (!this.turn) { this.wake(); this.turn!.asking = true; }
          present(request);
        } } : {}) })) cancel();
      };
      const asks = (title: string) => child ? subagentTitle(title, this.helpers.get(child)?.name) : title;
      const questions = name === "AskUserQuestion" ? readToolQuestions(input) : [];
      if (questions.length > 0) {
        present({ title: "The agent has a question", canApproveOnce: true,
          details: { toolCallId: options.toolUseID, kind: "question", locations: [], truncated: false, canApproveOnce: true, questions },
          allow: () => answer(false),
          deny: () => conclude({ behavior: "deny", message: "The user chose not to answer. Continue with your best judgement, or ask again in your reply." }),
          answer: (answers: AgentQuestionAnswers, files: readonly string[] = []) => {
            if (!answered) for (const file of files) this.turn?.handed.add(file);
            conclude({ behavior: "allow", updatedInput: { ...input, answers: toolAnswerPayload(questions, answers) } });
          },
        });
        return;
      }
      const preview = readableInput(input);
      const drastic = this.drastic(name, input);
      const reason = drastic ?? readRequestReason(input.description);
      present({ title: asks(options.title ?? `Allow ${name}?`), canApproveOnce: true,
        details: { toolCallId: options.toolUseID, kind: REQUEST_KINDS[name] ?? "other", locations: [...new Set([...(options.blockedPath ? [options.blockedPath] : []), ...namedFiles(input)])], ...exactOperation(name, input), ...(SHELLS.has(name) && this.shellFolder ? { folder: this.shellFolder } : {}), subject: ruleSubject(name, input, options.blockedPath), insists: Boolean(drastic) || mustAsk(input, options), ...(this.permissions === "bypassPermissions" && this.mode !== "plan" && SHELLS.has(name) && !options.matchedAskRule && !input.dangerouslyDisableSandbox ? { wipes: true } : {}), preview: preview.slice(0, 8000), truncated: preview.length > 8000, canApproveOnce: true, ...(reason ? { reason } : {}) },
        allow: () => answer(true), deny: () => answer(false),
      });
    });
  };

  /** A turn opened only to show a subagent's request is over once it is answered. */
  private answered(): void {
    if (this.turn?.asking && !this.approvals.size) this.finish(undefined, this.turn.cancelling ? "cancelled" : undefined);
  }

  /** An MCP server asking the person through Claude: a yes or no, or a short form. */
  private readonly elicited: OnElicitation = (request, { signal }) => {
    const asked = readMcpElicitation(request);
    if (asked && !this.turn && !this.closed && !signal.aborted) { this.wake(); this.turn!.asking = true; }
    if (!this.turn || this.turn.cancelling || this.closed || signal.aborted || this.approvals.size >= 64) return Promise.resolve({ action: "cancel" });
    if (!asked) { this.emitter.emit("notice", { text: mcpElicitationRefusal(request) }); return Promise.resolve({ action: "cancel" }); }
    return new Promise<ElicitationResult>((resolve) => {
      let answered = false;
      let settle!: () => void;
      const settled = new Promise<void>((done) => { settle = done; });
      const conclude = (result: ElicitationResult) => {
        if (answered) return; answered = true; this.approvals.delete(open); signal.removeEventListener("abort", cancel); settle(); resolve(result); this.answered();
      };
      const cancel = () => conclude({ action: "cancel" });
      const open = { cancel, outlives: false };
      this.approvals.add(open); signal.addEventListener("abort", cancel, { once: true });
      const deny = () => conclude({ action: "decline" });
      const form = asked.questions.length > 0;
      const title = form ? "The agent has a question" : `Allow what ${asked.server} asks?`;
      if (!this.emitter.emit("permission", { title, canApproveOnce: true, settled, cancel, deny,
        details: { kind: form ? "question" : "other", locations: [], truncated: false, canApproveOnce: true, ...(form ? { questions: asked.questions } : { preview: asked.message, insists: true, subject: permissionSubject({ kind: "other", title }) }) },
        allow: form ? deny : () => conclude({ action: "accept", content: {} }),
        ...(form ? { answer: (answers: AgentQuestionAnswers) => {
          const content = asked.content(answers);
          if (content) { conclude({ action: "accept", content: content as ElicitationResult["content"] }); return; }
          this.emitter.emit("notice", { text: `An answer didn't fit what ${asked.server} asked for, so nothing was sent.` }); cancel();
        } } : {}) })) cancel();
    });
  };

  /** Where a subagent is, on the row of the call that started it. `started` is that call's title, for one that outlived its turn. */
  private helperStep(call: string | undefined, { step, totalTokens, error, finished, background }: { step?: string; totalTokens?: number; error?: string; finished?: boolean; background?: boolean }, status?: "completed" | "failed", started?: string): void {
    const title = call && (this.tools.get(call) ?? started);
    if (!title || (!step && totalTokens === undefined && !status && !background)) return;
    this.emitter.emit("tool", { toolCallId: call, title, ...(status ? { status } : {}),
      delegation: { ...(step ? { step } : {}), ...(totalTokens !== undefined ? { totalTokens } : {}), ...(error ? { error: error.slice(0, 300) } : {}), ...(finished ? { finished } : {}), ...(background ? { background } : {}) } });
  }

  /** Says once that tools the person set up did not arrive, which otherwise only shows as an agent that never uses them. */
  private reportServers(servers: ReadonlyArray<{ name: string; status: string }> | undefined): void {
    if (this.serversTold || !this.options.mcpServers?.length) return;
    this.serversTold = true;
    if (existsSync(MANAGED_MCP)) { this.emitter.emit("notice", { text: "Your organization sets Claude's tool servers on this computer, so Capsule's own tools are not available to it." }); return; }
    const given = new Set(this.options.mcpServers.map((server) => server.name));
    const missing = (status: string) => (servers ?? []).filter((server) => given.has(server.name) && server.status === status).map((server) => server.name).join(", ");
    const failed = missing("failed"), signIn = missing("needs-auth");
    if (failed) this.emitter.emit("notice", { text: `Claude could not connect to ${failed}, so it works without those tools. Test it in Settings > MCP servers.` });
    if (signIn) this.emitter.emit("notice", { text: `${signIn} needs you to sign in before Claude can use it.` });
  }

  /** Claude names its limits by itself only when one is near, so it is asked: once it runs and after a turn, a minute apart at least. */
  private async askLimits(): Promise<void> {
    if (!this.connection || !this.running || Date.now() - this.limitsAskedAt < 60_000) return;
    this.limitsAskedAt = Date.now();
    try {
      // The SDK may still change this call. Without it, or for an account with no plan, only what Claude reports by itself is shown.
      const report = readClaudePlanUsage(await this.inTime(this.connection.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })), Date.now());
      if (report && !this.closed) { this.subscriptionUsage = report; this.emitter.emit("subscription-usage"); }
    } catch { /* The limits are a courtesy: a turn never waits for them or fails with them. */ }
  }

  /** A limit that stops Claude now. One it is only near does not, nor one that paid credits cover, which is said once. */
  private limited(info: SDKRateLimitInfo): void {
    const report = readClaudeSubscriptionUsage(info, this.subscriptionUsage, Date.now());
    if (report) { this.subscriptionUsage = report; this.emitter.emit("subscription-usage"); }
    if (info.isUsingOverage || info.overageInUse) {
      if (!this.onCredits) this.emitter.emit("notice", { text: "Your Claude plan's limit is reached. Claude is now using paid usage credits." });
      this.onCredits = true;
      return;
    }
    this.onCredits = false;
    if (info.status !== "rejected" || info.overageStatus === "allowed" || info.overageStatus === "allowed_warning") return;
    const until = typeof info.resetsAt === "number" && Number.isFinite(info.resetsAt) ? formatResetTime(new Date(info.resetsAt * 1000)) : undefined;
    this.emitter.emit("notice", { text: `Claude is at its usage limit${until ? ` until ${until}` : ""}.`, waiting: true });
  }

  /** Claude moved the conversation to another model by itself, and stays there. */
  private moved(message: SDKModelRefusalFallbackMessage): void {
    if (message.scope === "local" || message.original_model === message.fallback_model) return;
    const row = (model: string) => this.modelRows.find((item) => item.value === model || item.resolvedModel === model);
    const name = (model: string) => row(model)?.displayName ?? model.slice(0, 128);
    this.selectedModel = row(message.fallback_model)?.value ?? message.fallback_model; this.forgetWindow();
    this.emitter.emit("notice", { text: `Claude moved this conversation from ${name(message.original_model)} to ${name(message.fallback_model)} on its own.` });
    this.emitter.emit("configuration");
  }

  /**
   * What the turn used. Claude's own count for a turn is the main agent's
   * alone, so with subagents it is what the session's running total grew by.
   */
  private turnUsage(message: SDKResultMessage): Record<string, number> {
    const now = totalUsage(message.modelUsage); const before = this.spent;
    this.spent = Object.keys(message.modelUsage).length ? now : before;
    const helped = this.helped; this.helped = false;
    const grown = before && Object.fromEntries(Object.entries(now).map(([key, value]) => [key, value - before[key as keyof typeof now]]));
    // A total that went down was started again, by /clear.
    if (helped && grown && Object.values(grown).every((value) => value >= 0) && Object.values(grown).some((value) => value > 0)) return grown;
    const { usage } = message;
    return { inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, cachedReadTokens: usage.cache_read_input_tokens, cachedWriteTokens: usage.cache_creation_input_tokens };
  }
}

function totalUsage(models: Record<string, ModelUsage>) {
  const total = { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cachedWriteTokens: 0 };
  for (const model of Object.values(models)) {
    total.inputTokens += model.inputTokens; total.outputTokens += model.outputTokens;
    total.cachedReadTokens += model.cacheReadInputTokens; total.cachedWriteTokens += model.cacheCreationInputTokens;
  }
  return total;
}

/** "Read src/a.ts", from the tool a subagent called and the first line of what it was given. */
function helperStep(name: string, input: unknown): string {
  const given = input && typeof input === "object" ? namedFiles(input)[0] ?? readableInput(input as Record<string, unknown>).split("\n")[0] : undefined;
  const own = ownToolLabel(name, undefined, given);
  return (own ?? `${readableToolName(name)}${given && given !== "{}" ? ` ${given}` : ""}`).slice(0, 160);
}

const RETRY_REASONS: Readonly<Record<string, string>> = { overloaded: "Claude is overloaded.", rate_limit: "Claude is getting too many requests.", server_error: "Claude's service had a problem." };
function retryNotice({ attempt, max_retries: most, retry_delay_ms: delay, error }: SDKAPIRetryMessage): string {
  const seconds = Math.max(1, Math.round(delay / 1000));
  return `${RETRY_REASONS[error] ?? "Claude didn't answer."} Trying again in ${seconds} ${seconds === 1 ? "second" : "seconds"} (attempt ${attempt} of ${most}).`;
}

/** What an edit or a write did, from the structured result Claude attaches; its prose result only says that it worked. */
function fileChanges(value: unknown): ToolFileChange[] | undefined {
  const result = value && typeof value === "object" ? value as { filePath?: unknown; structuredPatch?: unknown; type?: unknown; content?: unknown; staged?: unknown } : {};
  if (typeof result.filePath !== "string" || !Array.isArray(result.structuredPatch) || result.staged === true) return undefined;
  if (result.type === "create" && typeof result.content === "string") return [changeBetween(result.filePath, "", result.content)];
  return [changeFromHunks(result.filePath, result.structuredPatch)];
}

/** A command's whole output, when it was so long that Claude was only told where it is. */
function savedOutput(value: unknown): string | undefined {
  const { stdout, persistedOutputPath: file, persistedOutputSize: size } = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (typeof stdout !== "string" || typeof file !== "string") return undefined;
  try { if (typeof size === "number" && size <= 2_000_000) return readFileSync(file, "utf8"); } catch { /* What Claude passed on is shown. */ }
  return `${stdout}\n[The rest is in ${file}]`;
}

/** The messages Claude says this frame answers. */
function echoedPrompts(message: SDKMessage): string[] {
  if (message.type !== "result" && message.type !== "assistant" && message.type !== "stream_event") return [];
  return message.user_message_uuids ?? (message.user_message_uuid ? [message.user_message_uuid] : []);
}

/** What each of Claude's own tools does. A tool from an MCP server is never one of these. */
const REQUEST_KINDS: Readonly<Record<string, string>> = {
  Bash: "execute", PowerShell: "execute", Monitor: "execute", Edit: "edit", MultiEdit: "edit", Write: "edit", NotebookEdit: "edit", WebFetch: "fetch", WebSearch: "search",
};

/** The same for its steps and for permission rules. Looking at files asks a person like any other request, but a rule can name it. */
const TOOL_KINDS: Readonly<Record<string, string>> = { ...REQUEST_KINDS, Read: "read", NotebookRead: "read", Glob: "search", Grep: "search", LS: "search" };
function ruleSubject(name: string, input: Record<string, unknown>, blockedPath: string | undefined): PermissionSubject {
  return permissionSubject({ kind: TOOL_KINDS[name], title: name, rawInput: input, locations: blockedPath ? [blockedPath] : [] });
}

/** The command or address in full. One too long to keep whole is left out rather than cut. */
function exactOperation(name: string, input: Record<string, unknown>): { command?: string; url?: string } {
  const whole = (value: unknown) => typeof value === "string" && value.length <= 4096 ? value : undefined;
  if (SHELLS.has(name)) return { command: whole(input.command) };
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
  const files = namedFiles(input);
  const written = files.length ? ["new_string", "content", "new_source"].find((key) => typeof input[key] === "string") : undefined;
  const before = written === "new_string" && typeof input.old_string === "string" ? input.old_string : "";
  const change = written && !subject ? changesAsText([changeBetween(files[0]!, before, input[written] as string)]) : "";
  // What is said elsewhere: the reason and the file have places of their own on the request.
  const said = [subject, ...(subject ? ["description"] : []), ...(change ? [written, "old_string", "file_path", "notebook_path"] : [])];
  const rest = Object.entries(input).filter(([key, value]) => !said.includes(key) && value !== undefined && !((subject || change) && value === false));
  return [...(subject ? [input[subject] as string] : change ? [change] : []), ...rest.map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)].join("\n");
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
