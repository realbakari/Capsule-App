import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import path from "node:path";
import { AgentBusyError, AgentElsewhereError, MAX_FRAME_BYTES, withDeadline, type AcpMcpServer, type DirectAcpEvents, type DirectAcpOptions, type DirectAgentSession } from "@capsule/acp";
import { mcpElicitationRefusal, readMcpElicitation, readRequestQuestions, requestAnswerPayload, subagentTitle, type AgentQuestionAnswers, type ReportedGoal, sanitizeDisplayText } from "@capsule/shared";
import type { BackgroundTask, AcpModelCatalog, AgentCapabilityReport, ApprovalToolDetails, AgentPromptBlock, ProviderSubscriptionUsage, ReportedContextUsage, AgentCommand } from "@capsule/shared";
import { readCodexSubscriptionUsage, readReportedTurnUsage, readRequestReason, readPlanEntries, permissionSubject, unwrapShell, holdMarker, replaceMarkers, ReportedAutomations, type PermissionSubject } from "@capsule/shared";
import { BackgroundCommands } from "./background-commands.js";
import { CodexRequestError, CodexTransport, object } from "./transport.js";
import { GOALS_UNSUPPORTED, goalsUnsupported, readGoal } from "./goal.js";
import { itemTitle, nativePictures, nativeToolDetails, toolTitle, proposedChanges } from "./tool-details.js";
import { clashingServers, codexMcpConfig } from "./mcp.js";
import { modeOption, permissionOption, PLAN_TURN_PERMISSIONS, readModelSettings, speedOption, STANDARD_SPEED, turnPermissions, type CodexTurnMode, type ModelSettings, type NativePermissions } from "./configuration.js";

const text = (value: unknown): string | undefined => typeof value === "string" ? value : undefined;
const id = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 4096 ? value : undefined;
type FileChanges = { paths: string[]; deleted: string[] };
/** Every file a proposed change touches, or none when one of them cannot be read, so the request is never judged on part of it. */
function readFileChanges(value: unknown): FileChanges {
  const changes = Array.isArray(value) ? value.map(object) : [];
  const paths = changes.flatMap((change) => [change.path, object(change.kind).move_path ?? change.path]);
  if (!paths.length || paths.length > 512 || !paths.every((item): item is string => typeof item === "string" && item.length > 0)) return { paths: [], deleted: [] };
  const deleted = changes.filter((change) => change.kind === "delete" || object(change.kind).type === "delete").map((change) => change.path as string);
  return { paths: [...new Set(paths)], deleted: [...new Set(deleted)] };
}

/** File changes as permission rules read them. Deleting comes first, and the files only written stay a separate edit. */
function changeSubjects(title: string, { paths, deleted }: FileChanges = { paths: [], deleted: [] }): PermissionSubject[] {
  const written = paths.filter((file) => !deleted.includes(file));
  return [
    ...(deleted.length ? [permissionSubject({ kind: "delete", title, locations: deleted })] : []),
    ...(written.length || !deleted.length ? [permissionSubject({ kind: "edit", title, locations: written })] : []),
  ];
}

type Turn = { id?: string; resolve(value: { stopReason?: string }): void; reject(error: Error): void; starting: Promise<unknown>; finished: Promise<void>; settle(): void; cancelling: boolean; early: Record<string, unknown>[]; earlyBytes: number; goal?: GoalTurn;
  /** Messages Codex took into this turn and has not said it read, by the id each was sent with. */
  unread: Map<string, string>;
  /** Those it read before it had even answered that it took them. */
  read: Set<string>;
  /** The reply being written. A message read meanwhile ends it without a word, and the next has another id. */
  speaking?: string;
  /** Codex lost the reply being written and is asking for it again. */
  retrying?: boolean;
  /** Asked only to compact. Codex names such a turn when it begins, not in its answer. */
  compacts?: { begun(started: unknown): void };
  /** Stopped or failed, so a message it had not read never will be. */
  cutShort?: boolean;
  /** Commands earlier turns had left running when this one began. */
  running: Promise<ReadonlySet<string>> };
type Child = { name?: string; /** What it was asked to do. */ task?: string; /** The turn it is in. Codex leaves it going when the reply ends. */ turnId?: string; step?: string; ranCommand?: boolean; status?: "in_progress" | "completed" | "failed"; /** The thread that started it. */ parent?: string; /** What it last said, bounded. */ said?: string; /** Told to stop, so how it ended is no news. */ stopped?: boolean };
/** A turn that lasts as long as its goal: Codex ends a step and starts the next one itself, moments later. */
type GoalTurn = {
  /** The goal is set but not active yet, so a step that ends now is not the end. */
  activating: boolean;
  /** Between two steps. The next one takes over this turn. */
  between: boolean;
  timer?: ReturnType<typeof setTimeout>;
};
const NEXT_STEP_MS = 5_000;
const CHILD_REPORT = 32_768;
const COMMANDS: readonly AgentCommand[] = [{ name: "compact", description: "Summarize the conversation so far into less context" }];

type Reply = { result: unknown } | { error: { code: number; message: string } };
type OpenRequest = { requestId: string | number; params: Record<string, unknown>; child?: Child };
const NO_ACCESS = { permissions: {}, scope: "turn" };
/** What each request hears when nobody can be asked. A server's own request is dismissed: the person did not refuse it. */
const REFUSALS: Readonly<Record<string, Record<string, unknown>>> = {
  "item/commandExecution/requestApproval": { decision: "decline" }, "item/fileChange/requestApproval": { decision: "decline" },
  "item/tool/requestUserInput": { answers: {} }, "item/permissions/requestApproval": NO_ACCESS, "mcpServer/elicitation/request": { action: "cancel" },
};

/** The access Codex asks for beyond the turn's own, or nothing when any of it cannot be named. */
function readAccess(value: unknown): { writes: string[]; reads: string[]; other: boolean; lines: string[] } | undefined {
  const files = object(object(value).fileSystem);
  // Everything asked for is granted together, so a part this does not know is not granted unseen.
  if (Object.keys(object(value)).some((key) => !["fileSystem", "network"].includes(key)) || Object.keys(files).some((key) => !["read", "write", "entries", "globScanMaxDepth"].includes(key))
    || Object.keys(object(object(value).network)).some((key) => key !== "enabled")) return undefined;
  const lists = (["write", "read"] as const).map((access) => {
    const listed = [...(Array.isArray(files[access]) ? files[access] : [])] as unknown[];
    for (const entry of Array.isArray(files.entries) ? files.entries.map(object) : []) if (entry.access === access) listed.push(object(entry.path).type === "path" ? object(entry.path).path : entry.path);
    return [...new Set(listed)];
  });
  const named = lists.map((list) => list.filter((item): item is string => typeof item === "string" && item.length > 0));
  const patterns = lists.map((list) => list.filter((item) => typeof item !== "string" && Object.keys(object(item)).length > 0));
  if (lists.some((list, index) => list.length !== named[index]!.length + patterns[index]!.length)) return undefined;
  if ((Array.isArray(files.entries) ? files.entries.map(object) : []).some((entry) => !["read", "write", "none", "deny"].includes(String(entry.access)))) return undefined;
  const network = object(object(value).network).enabled === true;
  const lines = [...["Write", "Read"].flatMap((verb, index) => [...named[index]!, ...patterns[index]!.map((item) => JSON.stringify(item))].map((item) => `${verb} ${item}`)), ...(network ? ["Use the network"] : [])];
  return lines.length ? { writes: named[0]!, reads: named[1]!, other: network || patterns.some((list) => list.length > 0), lines } : undefined;
}

/** "Reconnecting... 2/5" is what Codex says; only the count is worth repeating. */
function retryNotice(message: string | undefined): string {
  const count = /\b(\d{1,3})\s*\/\s*(\d{1,3})\b/u.exec(message ?? "");
  return `Codex lost its connection. Trying again${count ? ` (attempt ${count[1]} of ${count[2]})` : ""}.`;
}

/** Native app-server client. The installed CLI owns authentication, tools and the agent loop. */
export class DirectCodexSession implements DirectAgentSession {
  private readonly emitter = new EventEmitter();
  private readonly transport: CodexTransport;
  private threadId?: string;
  private catalog: AcpModelCatalog = { availableModels: [] };
  private context?: ReportedContextUsage;
  private turn?: Turn;
  /** Open requests: how each is marked over, and how a subagent's, which the turn's end does not answer, is refused. */
  private approvals = new Map<string | number, { settle(): void; refuse?(): void }>();
  /** Threads this conversation's agent started, directly or through another. */
  private children = new Map<string, Child>();
  private streamed = new Set<string>();
  /** The start of a code for Codex's own app, until the rest arrives. */
  private heldText = "";
  private readonly automations = new ReportedAutomations("Codex");
  private filePreviews = new Map<string, string>();
  private fileChanges = new Map<string, FileChanges>();
  private selectedModel?: string;
  private modelSettings = new Map<string, ModelSettings>();
  private effort?: string;
  /** Unknown when Codex runs at a speed it does not list, which is then left as it is. */
  private speed?: string;
  private permissions: NativePermissions = "supervised";
  private mode: CodexTurnMode = "default";
  private closing = false;
  /** The goal Codex holds for this conversation, as it last said. */
  private goal?: ReportedGoal;
  private announced?: string;
  /** Reading the goal of a conversation just loaded; a step Codex began meanwhile. */
  private quieting = false;
  private unasked?: string;
  private subscriptionUsage?: ProviderSubscriptionUsage;
  private readonly commands: BackgroundCommands;
  /** What the next turn says about how the conversation was opened. */
  private readonly unsaid: string[] = [];

  constructor(private readonly options: DirectAcpOptions & { model?: string; goalStepMs?: number; commandLookMs?: number }) {
    this.selectedModel = options.model;
    this.transport = new CodexTransport(options, (message) => this.receive(message), (error, code) => {
      this.finish(error); this.emitter.emit("exit", { code, stderr: this.closing ? "" : error.message });
    });
    this.commands = new BackgroundCommands(this.transport, () => [...(this.threadId ? [this.threadId] : []), ...[...this.children].filter(([, child]) => child.ranCommand).map(([threadId]) => threadId)],
      () => this.emitter.emit("configuration"), options.commandLookMs);
  }

  on<K extends keyof DirectAcpEvents>(event: K, handler: DirectAcpEvents[K]): () => void {
    this.emitter.on(event, handler); return () => { this.emitter.off(event, handler); };
  }
  /** Servers Capsule offered whose names already belong to the person's own, which Codex uses instead. */
  unusedServers: readonly string[] = [];
  get busy() { return Boolean(this.turn); }
  get running() { return this.transport.running; }
  get sessionId() { return this.threadId; }
  get models() { return this.catalog; }
  get reportedContext() { return this.context; }
  get reportedCommands() { return [...COMMANDS]; }
  get reportedSubscriptionUsage() { return this.running && !this.closing ? this.subscriptionUsage : undefined; }
  private get speeds() { return this.selectedModel ? this.modelSettings.get(this.selectedModel)?.speeds : undefined; }
  get reportedCapabilities(): AgentCapabilityReport {
    const settings = this.selectedModel ? this.modelSettings.get(this.selectedModel) : undefined;
    return { name: "Codex", images: true, embeddedContext: true, httpMcp: true, resumeSession: true,
      configOptions: [
        ...(this.catalog.availableModels.length ? [{ id: "model", category: "model", name: "Model", currentValue: this.catalog.currentModelId,
          choices: this.catalog.availableModels.map((model) => ({ value: model.modelId, name: model.name })) }] : []),
        ...(settings?.efforts.length ? [{ id: "reasoning_effort", category: "thought_level", name: "Reasoning effort", currentValue: this.effort,
          description: "Applies to the next turn. Choices depend on the selected model.", choices: settings.efforts }] : []),
        ...(settings?.speeds.length ? [speedOption(settings.speeds, this.speed)] : []),
        permissionOption(this.permissions),
        modeOption(this.mode),
      ] };
  }

  async discover(): Promise<void> {
    this.transport.start();
    try {
      await this.transport.request("initialize", { clientInfo: { name: "capsule", title: "Capsule", version: "0.1.0" },
        // Listing and ending the commands it left running is offered only to a client that says this.
        capabilities: { experimentalApi: true } });
      this.transport.send({ method: "initialized", params: {} });
      const models: AcpModelCatalog["availableModels"] = [];
      let cursor: string | undefined;
      const cursors = new Set<string>();
      do {
        const page = object(await this.transport.request("model/list", { limit: 100, ...(cursor ? { cursor } : {}) }));
        for (const candidate of Array.isArray(page.data) ? page.data : []) {
          const row = object(candidate);
          const modelId = id(row.model) ?? id(row.id);
          if (modelId && row.hidden !== true && !models.some((model) => model.modelId === modelId)) {
            models.push({ modelId, name: text(row.displayName)?.slice(0, 128) ?? modelId });
            this.modelSettings.set(modelId, readModelSettings(row));
            if (!this.selectedModel && row.isDefault === true) this.selectedModel = modelId;
          }
        }
        cursor = id(page.nextCursor);
        if (cursor && cursors.has(cursor)) throw new Error("The agent returned a repeated model catalog page.");
        if (cursor) cursors.add(cursor);
      } while (cursor && cursors.size < 10);
      this.catalog = { availableModels: models };
      if (this.selectedModel && !models.some((model) => model.modelId === this.selectedModel)) throw new Error("The selected model is not reported by this Codex installation. Choose its default model or update the CLI.");
      this.catalog.currentModelId = this.selectedModel;
      this.effort = this.selectedModel ? this.modelSettings.get(this.selectedModel)?.defaultEffort : undefined;
      this.speed = STANDARD_SPEED;
    } catch (error) { await this.close(); throw error; }
  }

  async start(resumeSessionId?: string): Promise<string> {
    await this.discover();
    try {
      const servers = await this.offeredServers();
      const openThread = (excludeTurns = true) => this.transport.request(resumeSessionId ? "thread/resume" : "thread/start", {
        // Capsule keeps its own transcript. A long conversation's turns can be larger than any message it reads.
        ...(resumeSessionId ? { threadId: resumeSessionId, ...(excludeTurns ? { excludeTurns: true } : {}) } : {}), cwd: this.options.cwd ?? process.cwd(),
        // Never inherit a saved session's full-access policy or automatic reviewer.
        approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "read-only",
        ...(this.options.model ? { model: this.options.model } : {}),
        ...(servers.length ? { config: codexMcpConfig(servers) } : {}),
      });
      const open = () => openThread().catch((error: unknown) => {
        // A Codex from before this option rejects it by name; ask again without it.
        if (resumeSessionId && error instanceof CodexRequestError && /excludeTurns|exclude_turns/u.test(error.message)) return openThread(false);
        throw error;
      });
      let response: unknown;
      try { response = await open(); }
      catch (error) {
        if (resumeSessionId && error instanceof CodexRequestError && /\bactive writer\b/iu.test(error.message)) {
          throw new AgentElsewhereError("This conversation is open in Codex somewhere else. Quit Codex there", { cause: error });
        }
        if (!resumeSessionId || !(error instanceof CodexRequestError)
          || !/\bsession \S+ is archived\b|\bcodex unarchive\b/i.test(error.message)) throw error;
        // Only an explicit archived-session rejection permits this one retry.
        await this.transport.request("thread/unarchive", { threadId: resumeSessionId });
        response = await open();
      }
      const result = object(response);
      const threadId = id(object(result.thread).id);
      if (!threadId || (resumeSessionId && threadId !== resumeSessionId)) throw new Error("Codex did not resume the requested conversation. The recorded history is unchanged.");
      if (typeof result.cwd === "string" && path.resolve(result.cwd) !== path.resolve(this.options.cwd ?? process.cwd())) throw new Error("Codex opened a different working folder than requested.");
      const thread = object(result.thread);
      // The status covers a turn in progress when the turns themselves were left out.
      const active = object(thread.status).type === "active" || (Array.isArray(thread.turns) && thread.turns.some((turn) => object(turn).status === "inProgress"));
      const refusal = "This saved Codex session is not idle and durable. Resolve its active work in the CLI before resuming here.";
      if (active) throw new AgentBusyError(refusal);
      if (thread.ephemeral === true || object(thread.status).type === "systemError") throw new Error(refusal);
      this.threadId = threadId;
      this.catalog.currentModelId = id(result.model) ?? this.selectedModel;
      this.selectedModel = this.catalog.currentModelId;
      const settings = this.selectedModel ? this.modelSettings.get(this.selectedModel) : undefined;
      this.effort = settings?.efforts.some((choice) => choice.value === result.reasoningEffort) ? text(result.reasoningEffort) : settings?.defaultEffort;
      const speed = text(result.serviceTier) ?? STANDARD_SPEED;
      this.speed = speed === STANDARD_SPEED || settings?.speeds.some((choice) => choice.value === speed) ? speed : undefined;
      if (resumeSessionId) await this.quietGoal();
      this.emitter.emit("configuration");
      return threadId;
    } catch (error) { await this.close(); throw error; }
  }

  async setConfig(configId: string, value: string | boolean): Promise<void> {
    if (!this.threadId || !this.running) throw new Error("Start this agent before changing its settings.");
    if (this.busy) throw new Error("Wait for this turn to finish before changing agent settings.");
    if (configId === "model" && typeof value === "string" && this.catalog.availableModels.some((model) => model.modelId === value)) {
      this.selectedModel = value; this.catalog.currentModelId = value;
      const settings = this.modelSettings.get(value);
      if (!settings?.efforts.some((choice) => choice.value === this.effort)) this.effort = settings?.defaultEffort;
      if (this.speed && !settings?.speeds.some((choice) => choice.value === this.speed)) this.speed = STANDARD_SPEED;
    } else if (configId === "reasoning_effort" && typeof value === "string" && this.selectedModel && this.modelSettings.get(this.selectedModel)?.efforts.some((choice) => choice.value === value)) {
      this.effort = value;
    } else if (configId === "speed" && typeof value === "string" && this.speeds?.length && (value === STANDARD_SPEED || this.speeds.some((choice) => choice.value === value))) {
      this.speed = value;
    } else if (configId === "permissions" && (value === "supervised" || value === "auto" || value === "full-access")) {
      this.permissions = value;
    } else if (configId === "mode" && (value === "default" || value === "plan")) {
      this.mode = value;
    } else throw new Error("This setting or value is not reported by the installed agent.");
    // app-server has no session config setter: these validated overrides are
    // submitted atomically with the next turn, whose rejection remains visible.
    this.emitter.emit("configuration");
  }

  /**
   * Codex goes back to an active goal as soon as its conversation is loaded.
   * Nobody sent that turn and nothing here records it, so the goal is paused.
   */
  private async quietGoal(): Promise<void> {
    this.quieting = true;
    try {
      this.goal = readGoal(object(await this.transport.request("thread/goal/get", { threadId: this.threadId })).goal);
      if (this.goal?.status === "active") await this.pauseGoal();
    } catch (error) { if (!(error instanceof CodexRequestError)) throw error; }
    finally { this.quieting = false; }
    // It may have begun before the goal was even read. Paused first, or another would follow.
    if (this.unasked && this.goal) this.stopUnasked(this.unasked);
    this.unasked = undefined;
  }

  private stopUnasked(turnId: string): void {
    void this.transport.request("turn/interrupt", { threadId: this.threadId, turnId }).catch(() => undefined);
  }

  private async pauseGoal(): Promise<void> {
    this.noteGoal(object(await this.transport.request("thread/goal/set", { threadId: this.threadId, status: "paused", origin: "user" })).goal);
  }

  /** The servers this conversation gets, without any that would keep Codex from starting. */
  private async offeredServers(): Promise<readonly AcpMcpServer[]> {
    const servers = this.options.mcpServers ?? [];
    if (!servers.length) return servers;
    const read = await this.transport.request("config/read", { cwd: this.options.cwd ?? process.cwd(), includeLayers: false }).catch((error: unknown) => {
      // An older Codex cannot say, and is opened as before.
      if (error instanceof CodexRequestError) return undefined;
      throw error;
    });
    const clashes = clashingServers(servers, object(object(read).config).mcp_servers);
    this.unusedServers = clashes;
    for (const name of clashes) this.unsaid.push(`Codex already has its own MCP server named ${name}, set up differently, so it uses that one. Rename one of them to use both.`);
    return servers.filter((server) => !clashes.includes(server.name));
  }

  private noteGoal(value: unknown): void {
    const goal = readGoal(value);
    if (!goal) return;
    this.goal = goal;
    this.announceGoal();
    if (this.turn?.goal?.between && !this.turn.goal.activating && goal.status !== "active") this.finish(undefined, this.turn.cancelling ? "cancelled" : undefined);
  }

  private announceGoal(): void {
    // While a goal is being set it is paused on purpose, which is not how it stands.
    if (!this.goal || this.turn?.goal?.activating) return;
    const now = `${this.goal.status} ${this.goal.objective}`;
    if (now === this.announced) return;
    this.announced = now;
    this.emitter.emit("goal", this.goal);
  }

  async clearGoal(): Promise<void> {
    if (this.turn) throw new Error("Stop this turn before clearing its goal.");
    this.goal = undefined; this.announced = undefined;
    await this.transport.request("thread/goal/clear", { threadId: this.threadId, origin: "user" }).catch((error: unknown) => {
      if (!goalsUnsupported(error)) throw error;
    });
  }

  /** The goal waits, paused, until this turn has started; otherwise Codex would start one of its own first. */
  private async setGoal(objective: string): Promise<void> {
    try {
      await this.transport.request("thread/goal/clear", { threadId: this.threadId, origin: "user" });
      this.goal = readGoal(object(await this.transport.request("thread/goal/set", { threadId: this.threadId, objective, status: "paused", origin: "user" })).goal);
      this.announced = undefined;
    } catch (error) { throw goalsUnsupported(error) ? new Error(GOALS_UNSUPPORTED) : error; }
  }

  private async activateGoal(turn: Turn): Promise<void> {
    try {
      if (turn.cancelling || this.turn !== turn) return;
      const set = object(await this.transport.request("thread/goal/set", { threadId: this.threadId, status: "active", origin: "user" })).goal;
      if (turn.goal) turn.goal.activating = false;
      this.noteGoal(set);
      // Stopped while that was on its way.
      if ((turn.cancelling || this.turn !== turn) && this.goal?.status === "active") await this.pauseGoal();
    } catch (error) {
      if (this.turn === turn) this.finish(error instanceof Error ? error : new Error(String(error)));
    } finally {
      if (turn.goal) turn.goal.activating = false;
      if (this.turn === turn && turn.goal?.between) this.awaitNextStep(turn);
    }
  }

  private awaitNextStep(turn: Turn): void {
    if (!turn.goal) return;
    turn.goal.between = true;
    if (turn.goal.activating) return;
    if (this.goal?.status !== "active") { this.finish(undefined, turn.cancelling ? "cancelled" : undefined); return; }
    clearTimeout(turn.goal.timer);
    turn.goal.timer = setTimeout(() => {
      // Codex kept the goal and started nothing. It must not start later, with no turn here to show it.
      void this.pauseGoal().catch(() => undefined).finally(() => { if (this.turn === turn && turn.goal?.between) this.finish(); });
    }, this.options.goalStepMs ?? NEXT_STEP_MS);
  }

  async prompt(input: string | AgentPromptBlock[], goal?: { objective: string }): Promise<{ stopReason?: string }> {
    if (!this.threadId || !this.running) throw new Error("Start the agent before sending a message.");
    if (this.turn) throw new Error("This agent is already running a turn.");
    const blocks = (typeof input === "string" ? [{ type: "text" as const, text: input }] : input).map((block) => {
      if (block.type === "text") return { type: "text", text: block.text, text_elements: [] };
      if (block.type === "image") return { type: "image", url: `data:${block.mimeType};base64,${block.data}` };
      if ("text" in block.resource) return { type: "text", text: `${block.resource.uri}\n${block.resource.text}`, text_elements: [] };
      throw new Error("This agent cannot accept a binary resource. Attach an image or text file instead.");
    });
    this.streamed.clear();
    return new Promise((resolve, reject) => {
      let settle!: () => void;
      const finished = new Promise<void>((resolve) => { settle = resolve; });
      const turn: Turn = { resolve, reject, cancelling: false, starting: Promise.resolve(), running: this.commands.known(), finished, settle, early: [], earlyBytes: 0, unread: new Map(), read: new Set(), ...(goal ? { goal: { activating: true, between: false } } : {}) };
      this.turn = turn;
      for (const text of this.unsaid.splice(0)) this.emitter.emit("notice", { text });
      const start = () => this.transport.request("turn/start", { threadId: this.threadId, input: blocks,
        ...(this.mode === "plan" ? PLAN_TURN_PERMISSIONS : turnPermissions(this.permissions)), ...(this.selectedModel ? { model: this.selectedModel } : {}), ...(this.effort ? { effort: this.effort } : {}),
        // Codex keeps a speed for the turns after it, so standard has to be asked for too. One that lists no speeds is not told.
        ...(this.speed && [...this.modelSettings.values()].some((model) => model.speeds.length) ? { serviceTier: this.speed } : {}) });
      const compacts = !goal && blocks.length === 1 && blocks[0]!.type === "text" && blocks[0]!.text?.trim() === "/compact";
      turn.starting = compacts ? this.startCompacting(turn) : goal ? this.setGoal(goal.objective).then(start) : start();
      void turn.starting.then((value) => {
        if (this.turn !== turn) return;
        const turnId = id(object(object(value).turn).id);
        if (!turnId || (turn.id && turn.id !== turnId)) { this.finish(new Error("Codex returned an inconsistent turn identity.")); void this.close().catch(() => undefined); }
        else {
          turn.id = turnId;
          const early = turn.early.splice(0); turn.earlyBytes = 0;
          for (const message of early) {
            try { this.receive(message); }
            catch { /* As when it is read: something listening to it failed, so the turn carries on. */ }
          }
          if (goal) void this.activateGoal(turn);
        }
      }).catch((error: unknown) => { if (this.turn === turn) this.finish(error instanceof Error ? error : new Error(String(error))); });
    });
  }

  /** Answers like the start of any turn, once Codex has begun the one that compacts. */
  private async startCompacting(turn: Turn): Promise<unknown> {
    const started = new Promise<unknown>((resolve) => { turn.compacts = { begun: resolve }; });
    await this.transport.request("thread/compact/start", { threadId: this.threadId }).catch((error: unknown) => {
      throw error instanceof CodexRequestError && error.code === -32601 ? new Error("This version of Codex can't compact a conversation when asked. Update Codex to use this.") : error;
    });
    return withDeadline(started, this.options.timeoutMs ?? NEXT_STEP_MS, () => {
      const error = new Error("Codex did not start compacting. The agent was closed, and starts again with your next message.");
      if (this.turn === turn) this.finish(error);
      // It could still begin, with no turn here to show it.
      void this.close().catch(() => undefined);
      return error;
    });
  }

  /** A message for the turn under way. Codex refuses it by name when that turn has just ended, and it waits its turn instead. */
  async steer(text: string): Promise<void> {
    const turn = this.turn;
    await turn?.starting;
    if (!turn || this.turn !== turn || !turn.id || turn.cancelling || turn.goal) throw new Error("Codex cannot take this message during its turn.");
    const messageId = randomUUID();
    await this.transport.request("turn/steer", { threadId: this.threadId, expectedTurnId: turn.id, clientUserMessageId: messageId, input: [{ type: "text", text, text_elements: [] }] });
    if (turn.read.has(messageId)) return;
    if (turn.cutShort) throw new Error("The turn ended before Codex read this message.");
    if (this.turn !== turn) return;
    turn.unread.set(messageId, text);
    this.reportSteers(turn);
  }

  /** Which messages still wait, so that a restart during this turn can hand them back. */
  private reportSteers(turn: Turn): void {
    this.emitter.emit("steers", { unread: [...turn.unread.values()] });
  }

  /** Subagents that said they began and have not said they ended. */
  private get working(): Array<[string, Child]> { return this.running ? [...this.children].filter(([, child]) => child.turnId) : []; }
  get backgroundTasks() { return this.backgroundList.length; }
  get subagentsAtWork() { return this.working.length; }
  get listsBackground() { return this.commands.listed; }
  get backgroundList(): readonly BackgroundTask[] { return [...this.working.map(([id, child]) => ({ id, name: child.name ?? "Subagent" })), ...this.commands.list]; }
  async stopBackground(id: string): Promise<void> {
    if (this.children.has(id)) await this.stopChildren(id);
    else await this.commands.stop((key) => key === id);
  }

  async cancel(): Promise<void> {
    const turn = this.turn;
    // One that would not stop is no reason to leave the other going.
    if (!turn) { const [children, commands] = await Promise.allSettled([this.stopChildren(), this.commands.stop()]); for (const end of [children, commands]) if (end.status === "rejected") throw end.reason; return; }
    if (turn.cancelling) return;
    await this.stopTurn(turn);
    // One that would not stop is still named as running, with a Stop of its own.
    await this.stopChildren().catch(() => undefined);
    if (this.running) { const earlier = await turn.running; await this.commands.stop((key) => !earlier.has(key)).catch(() => undefined); }
  }

  /** Stopping the reply leaves its subagents going, so each is told. */
  private async stopChildren(only?: string): Promise<void> {
    await Promise.all(this.working.filter(([id]) => !only || id === only).map(async ([threadId, child]) => {
      const { turnId } = child;
      child.stopped = true;
      try { await this.transport.request("turn/interrupt", { threadId, turnId }); }
      catch { if (this.children.get(threadId)?.turnId === turnId && this.running) throw new Error("Codex couldn't stop a subagent. Close the agent to end it."); }
    }));
  }

  private async stopTurn(turn: Turn): Promise<void> {
    turn.cancelling = true;
    try {
      await turn.starting;
      if (this.turn !== turn) return;
      if (!turn.id) throw new Error("The agent has not identified its current turn.");
      if (turn.goal) {
        // First the goal, or Codex would start its next step as soon as this one stopped.
        if (this.goal?.status === "active") await this.pauseGoal();
        if (this.turn !== turn) return;
        if (turn.goal.between) { this.finish(undefined, "cancelled"); return; }
      }
      await this.transport.request("turn/interrupt", { threadId: this.threadId, turnId: turn.id }).catch((error: unknown) => {
        // The step ended by itself just before it was told to stop.
        if (this.turn === turn) throw error;
      });
      await withDeadline(turn.finished, this.options.timeoutMs ?? 5000, () => new Error("Codex did not confirm the interrupted turn. The connection was closed before another turn could start."));
    } catch (error) { await this.close(); throw error; }
  }

  close(): Promise<void> { this.closing = true; this.commands.close(); return this.transport.close(); }

  private finish(error?: Error, stopReason = "end_turn"): void {
    const turn = this.turn; this.turn = undefined;
    for (const { settle, refuse } of [...this.approvals.values()]) { if (refuse && this.running) refuse(); else settle(); }
    this.approvals.clear(); this.streamed.clear(); this.filePreviews.clear(); this.fileChanges.clear();
    if (!turn) return;
    clearTimeout(turn.goal?.timer);
    if (this.running) void this.commands.read();
    // However this turn ended, no step may follow it unseen.
    if (this.goal?.status === "active" && this.running) void this.pauseGoal().catch(() => undefined);
    // A turn that ended well read what it was sent, whether or not this Codex says so.
    turn.cutShort = Boolean(error) || stopReason === "cancelled";
    if (turn.cutShort && turn.unread.size) this.emitter.emit("unread", { texts: [...turn.unread.values()] });
    if (turn.unread.size) this.emitter.emit("steers", { unread: [] });
    turn.settle();
    if (error) turn.reject(error);
    else turn.resolve({ stopReason });
  }

  /**
   * Whether a message is about a thread not known here. While a turn's first messages are held, one of them may be
   * what says the thread is a subagent, so the message waits behind them instead of being refused as a stranger's.
   */
  private fromUnknown(params: Record<string, unknown>): boolean {
    const thread = id(params.threadId) ?? id(object(params.thread).parentThreadId);
    return Boolean(thread) && thread !== this.threadId && !this.children.has(thread!);
  }

  private receive(message: Record<string, unknown>): void {
    const method = text(message.method);
    const params = object(message.params);
    if (this.turn && !this.turn.id && (params.threadId === this.threadId || (this.turn.early.length && this.fromUnknown(params)))) {
      this.turn.earlyBytes += Buffer.byteLength(JSON.stringify(message));
      if (this.turn.early.length >= 256 || this.turn.earlyBytes > MAX_FRAME_BYTES) {
        this.finish(new Error("The agent sent too much activity before acknowledging the turn.")); void this.close().catch(() => undefined); return;
      }
      this.turn.early.push(message);
      if (method === "turn/started" && params.threadId === this.threadId) this.turn.compacts?.begun(params);
      return;
    }
    if (typeof message.id === "number" || typeof message.id === "string") {
      this.serverRequest(message.id, method, params); return;
    }
    if (method === "thread/started") { this.noteChild(object(params.thread)); return; }
    if (method === "serverRequest/resolved") {
      const requestId = params.requestId;
      if ((typeof requestId === "number" || typeof requestId === "string") && (params.threadId === this.threadId || this.children.has(String(params.threadId)))) {
        this.approvals.get(requestId)?.settle(); this.approvals.delete(requestId);
      }
      return;
    }
    if (method === "account/rateLimits/updated") {
      const report = readCodexSubscriptionUsage(params.rateLimits, this.subscriptionUsage, Date.now());
      if (report) { this.subscriptionUsage = report; this.emitter.emit("subscription-usage"); }
      return;
    }
    if (method === "item/started" || method === "item/completed") this.noteSpawned(params);
    if (this.children.has(String(params.threadId))) { this.noteChildWork(String(params.threadId), method, params); return; }
    if (params.threadId !== this.threadId) return;
    if (method === "thread/goal/updated") { this.noteGoal(params.goal); return; }
    if (method === "thread/goal/cleared") { this.goal = undefined; return; }
    if (method === "turn/started") {
      const started = id(object(params.turn).id);
      if (this.turn?.goal?.between && started) {
        clearTimeout(this.turn.goal.timer);
        this.turn.goal.between = false; this.turn.id = started; this.streamed.clear();
      } else if (!this.turn && started) {
        if (this.quieting) this.unasked = started;
        // A step begun as its turn was ending. Its goal is paused already.
        else if (this.goal) this.stopUnasked(started);
      }
      return;
    }
    if (!this.turn) {
      const item = object(params.item);
      if (method === "item/completed" && item.type === "commandExecution") {
        // An older Codex has no list to show that it ended, so the call it began as is closed here.
        if (!this.commands.listed) this.emitter.emit("tool", { toolCallId: id(item.id), kind: "execute", title: (text(item.command) ?? "Command").slice(0, 512), status: "completed" });
        void this.commands.read();
      }
      return;
    }
    const turnId = id(params.turnId) ?? id(object(params.turn).id);
    if (turnId && this.turn.id && turnId !== this.turn.id) {
      const item = object(params.item), toolCallId = id(item.id);
      // A command an earlier turn left running. A Codex with no list of them says only here that it ended.
      if (method === "item/completed" && item.type === "commandExecution" && toolCallId) this.emitter.emit("call-ended", { toolCallId });
      return;
    }
    if (method === "item/agentMessage/delta" || method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") {
      if (typeof params.delta !== "string") return;
      const itemId = id(params.itemId);
      if (itemId && this.streamed.size < 4096) this.streamed.add(itemId);
      if (method === "item/agentMessage/delta") {
        this.leaveReply(this.turn, itemId);
        this.turn.speaking = itemId;
      }
      if (method === "item/agentMessage/delta") this.say(params.delta);
      else this.emitter.emit("text", { text: params.delta, thought: true });
    } else if (method === "item/started" || method === "item/completed") {
      const item = object(params.item); const itemId = id(item.id); const completed = method === "item/completed";
      if (item.type === "fileChange" && itemId) {
        if (!this.filePreviews.has(itemId) && this.filePreviews.size >= 256) {
          // Codex asks about a change soon after proposing it, so the oldest is the one to forget.
          const oldest = this.filePreviews.keys().next().value!;
          this.filePreviews.delete(oldest); this.fileChanges.delete(oldest);
        }
        this.filePreviews.set(itemId, proposedChanges(item.changes).slice(0, 8001));
        this.fileChanges.set(itemId, readFileChanges(item.changes));
      }
      if (item.type === "mcpToolCall" && completed) this.automations.note(item.tool, item.result);
      if (item.type === "agentMessage" && completed) {
        this.leaveReply(this.turn, itemId);
        this.turn.speaking = undefined;
        if (itemId && !this.streamed.has(itemId) && typeof item.text === "string") this.say(item.text);
        this.heldText = "";
        this.emitter.emit("message-end");
      } else if (item.type === "userMessage") this.noteRead(this.turn, item);
      else if (item.type === "contextCompaction") { if (completed) this.emitter.emit("compaction", { trigger: this.turn.compacts ? "manual" : "auto" }); }
      // The subagents it opened, waits for and closes have rows of their own.
      else if (item.type === "subAgentActivity" || (item.type === "collabAgentToolCall" && item.status !== "failed")) return;
      else if (typeof item.type === "string" && !["reasoning", "agentMessage"].includes(item.type)) {
        this.emitter.emit("tool", { toolCallId: itemId, kind: item.type === "commandExecution" ? "execute" : item.type === "fileChange" ? "edit" : item.type === "webSearch" ? "search" : "other", title: (text(item.command) ?? toolTitle(item) ?? itemTitle(item) ?? item.type).slice(0, 512),
          status: completed ? (item.status === "failed" || item.status === "declined" || (item.type === "imageGeneration" && item.failure)
            || (typeof item.exitCode === "number" && item.exitCode !== 0) ? "failed" : "completed") : "in_progress",
          details: nativeToolDetails(item), ...(completed ? nativePictures(item) : {}) });
      }
    } else if (method === "error") {
      if (params.willRetry === true) this.turn.retrying = true;
      if (params.willRetry === true) this.emitter.emit("notice", { text: retryNotice(text(object(params.error).message)), waiting: true });
    } else if (method === "hook/completed") {
      this.noteHook(object(params.run));
    } else if (method === "model/rerouted") {
      const name = (value: unknown) => this.catalog.availableModels.find((model) => model.modelId === value)?.name ?? text(value)?.slice(0, 128);
      const [from, to] = [name(params.fromModel), name(params.toModel)];
      if (from && to && from !== to) this.emitter.emit("notice", { text: `Codex moved this turn from ${from} to ${to} on its own.` });
    } else if (method === "turn/plan/updated" && Array.isArray(params.plan)) {
      const entries = readPlanEntries(params.plan.slice(0, 32).map((entry) => ({ content: object(entry).step, status: object(entry).status })));
      if (entries) this.emitter.emit("plan", { entries });
    } else if (method === "thread/tokenUsage/updated") {
      const usage = object(params.tokenUsage); const last = object(usage.last);
      if (typeof last.totalTokens === "number" && Number.isSafeInteger(last.totalTokens) && last.totalTokens >= 0 && typeof usage.modelContextWindow === "number" && Number.isSafeInteger(usage.modelContextWindow) && usage.modelContextWindow > 0) this.context = { source: "agent", used: last.totalTokens, size: usage.modelContextWindow };
      const turn = readReportedTurnUsage({ ...last, cachedReadTokens: last.cachedInputTokens, cachedWriteTokens: last.cacheWriteInputTokens, thoughtTokens: last.reasoningOutputTokens });
      this.emitter.emit("usage", { context: this.context, turn });
    } else if (method === "turn/completed") {
      const turn = object(params.turn);
      if (turn.status === "failed") this.finish(new Error(text(object(turn.error).message) ?? "The agent turn failed."));
      else if (turn.status === "interrupted") this.finish(undefined, "cancelled");
      else if (turn.status === "completed" && this.turn.goal) {
        if (this.turn.cancelling) this.finish(undefined, "cancelled");
        else this.awaitNextStep(this.turn);
      } else if (turn.status === "completed") this.finish();
      else this.finish(new Error("The agent returned an unknown completion status."));
    }
  }

  /** Text of the reply. A code Codex writes for its own app is put into words once all of it has arrived. */
  private say(delta: string): void {
    const { ready, held } = holdMarker(this.heldText + delta);
    this.heldText = held;
    const text = replaceMarkers(ready, this.automations.show);
    if (text) this.emitter.emit("text", { text, thought: false });
  }

  /** A thread Codex opened. Only one that this conversation, or a subagent of it, started is this conversation's. */
  private noteChild(thread: Record<string, unknown>): void {
    const threadId = id(thread.id);
    const spawn = object(object(object(thread.source).subAgent).thread_spawn);
    const parent = id(thread.parentThreadId) ?? id(spawn.parent_thread_id);
    if (threadId && parent) this.addChild(parent, threadId, text(thread.agentNickname) ?? text(spawn.agent_nickname) ?? text(thread.agentRole) ?? text(spawn.agent_role));
  }

  /** Some versions say what was started only in the call that started it. */
  private noteSpawned(params: Record<string, unknown>): void {
    const item = object(params.item); const parent = id(params.threadId);
    if (!parent) return;
    if (item.type === "collabAgentToolCall" && Array.isArray(item.receiverThreadIds)) for (const child of item.receiverThreadIds.slice(0, 64)) { if (id(child)) this.addChild(parent, child as string, undefined, item.receiverThreadIds.length === 1 ? text(item.prompt) : undefined); }
    if (item.type === "subAgentActivity" && id(item.agentThreadId)) this.addChild(parent, item.agentThreadId as string, text(item.agentPath)?.split("/").filter(Boolean).at(-1));
  }

  private addChild(parent: string, child: string, name?: string, task?: string): void {
    if (child === this.threadId || (parent !== this.threadId && !this.children.has(parent))) return;
    const known = this.children.get(child);
    if (!known && this.children.size >= 256) {
      // One that finished is added again when it is next given work.
      const finished = [...this.children].find(([id, { status, turnId }]) => id !== parent && !turnId && status !== "in_progress");
      if (!finished) return;
      this.children.delete(finished[0]);
    }
    const next: Child = { ...known, parent: known?.parent ?? parent, name: known?.name ?? (name?.trim() ? name.trim().slice(0, 80) : undefined), task: known?.task ?? task?.trim().split("\n")[0]?.slice(0, 160) };
    this.children.set(child, next);
    if (!known) this.showChild(child, next, "in_progress");
    else if ((next.name !== known.name || next.task !== known.task) && next.status) this.showChild(child, next, next.status);
  }

  /** What a subagent is doing. While a turn is open its words are for the agent that started it, and the person sees its step. */
  private noteChildWork(threadId: string, method: string | undefined, params: Record<string, unknown>): void {
    const child = this.children.get(threadId)!;
    const began = method === "turn/started" ? id(object(params.turn).id) : method === "item/started" ? id(params.turnId) : undefined;
    if (began && began !== child.turnId) { child.turnId = began; this.emitter.emit("configuration"); }
    if (child.turnId && (method === "turn/completed" || method === "thread/closed" || (method === "thread/status/changed" && object(params.status).type !== "active"))) {
      child.turnId = undefined; this.emitter.emit("configuration");
    }
    if (method === "turn/started") { child.said = undefined; child.stopped = false; }
    if (method === "item/completed" && object(params.item).type === "agentMessage") child.said = text(object(params.item).text)?.trim().slice(0, CHILD_REPORT) || child.said;
    if (method === "turn/started") { if (child.status !== "in_progress") this.showChild(threadId, child, "in_progress"); }
    else if (method === "turn/completed") {
      const turn = object(params.turn); const error = text(object(turn.error).message)?.slice(0, 300);
      this.showChild(threadId, child, turn.status === "completed" ? "completed" : "failed", error ? { error } : {});
      if (!this.turn && child.parent === this.threadId && !child.stopped && turn.status !== "interrupted") this.reportChild(child, turn.status === "completed" ? undefined : error ?? "It gave no reason.");
    }
    else if (method === "item/started") {
      const item = object(params.item);
      if (item.type === "commandExecution") child.ranCommand = true;
      const step = (text(item.command) ?? text(item.query) ?? text(item.tool) ?? (item.type === "fileChange" ? "Edit files" : undefined))?.split("\n")[0]!.slice(0, 160);
      if (!step || step === child.step) return;
      child.step = step; this.showChild(threadId, child, "in_progress", { step });
    }
  }

  /** It ended after the reply did. Codex starts nothing to say so, so its own last words become a turn here. */
  private reportChild(child: Child, failure?: string): void {
    const name = child.name ? `The subagent ${child.name}` : "A subagent";
    this.emitter.emit("wake", { finished: Promise.resolve({ stopReason: "end_turn" }), detail: child.task ?? `${name} ${failure ? "failed" : "finished"}` });
    this.emitter.emit("text", { text: failure ? `${name} stopped before it finished: ${failure}` : child.said ? `${name} finished:\n\n${child.said}` : `${name} finished without a report.`, thought: false });
    this.emitter.emit("message-end");
  }

  private showChild(threadId: string, child: Child, status: NonNullable<Child["status"]>, detail: { step?: string; error?: string } = {}): void {
    child.status = status;
    this.emitter.emit("tool", { toolCallId: `agent:${threadId}`, title: "Subagent", kind: "other", status, delegation: { role: child.name ?? "Subagent", ...(child.task ? { title: child.task } : {}), ...detail } });
  }

  /** Another reply begins while one was still being written: written again after a lost connection, or cut off by a message. */
  private leaveReply(turn: Turn, next: string | undefined): void {
    if (next !== turn.speaking) this.heldText = "";
    if (turn.speaking !== undefined && next !== turn.speaking) this.emitter.emit(turn.retrying ? "text-withdrawn" : "message-end");
    turn.retrying = false;
  }

  /** What a hook of the person's own said, and why it ended the turn if it did. */
  private noteHook(run: Record<string, unknown>): void {
    const said = (kind: string) => (Array.isArray(run.entries) ? run.entries.map(object) : []).filter((entry) => entry.kind === kind)
      .map((entry) => sanitizeDisplayText(text(entry.text) ?? "").trim().split("\n")[0]!.slice(0, 300)).filter(Boolean).slice(0, 8);
    for (const line of said("warning")) this.emitter.emit("notice", { text: line });
    if (run.status === "stopped") this.emitter.emit("notice", { text: `A hook stopped this turn${said("stop")[0] ? `: ${said("stop")[0]}` : "."}` });
  }

  private noteRead(turn: Turn, item: Record<string, unknown>): void {
    const sent = id(item.clientId);
    if (sent) {
      turn.read.add(sent);
      if (turn.unread.delete(sent)) this.reportSteers(turn);
      return;
    }
    const said = (Array.isArray(item.content) ? item.content : []).map((block) => text(object(block).text) ?? "").join("");
    const match = [...turn.unread].find(([, unread]) => unread === said)?.[0];
    if (match && turn.unread.delete(match)) this.reportSteers(turn);
  }

  private serverRequest(requestId: string | number, method: string | undefined, params: Record<string, unknown>): void {
    const refusal = REFUSALS[method ?? ""];
    const refuse = (message?: string) => {
      this.transport.send({ id: requestId, ...(refusal ? { result: refusal } : { error: { code: -32601, message: "This client does not support this request." } }) });
      if (message) this.emitter.emit("notice", { text: message });
    };
    const asker = id(params.threadId);
    const child = asker ? this.children.get(asker) : undefined;
    // Not about any conversation, such as a question from Codex to its host.
    if (!asker) { refuse(); return; }
    if (asker !== this.threadId && !child) { refuse("Something outside this conversation asked Codex for approval, so it was declined."); return; }
    // Refusing leaves the turn to go on. Nothing Capsule cannot show is a reason to end it.
    if (!this.turn || (!child && this.turn.id && id(params.turnId) && params.turnId !== this.turn.id) || this.approvals.size >= 64 || !this.emitter.listenerCount("permission")) {
      const stops = !child && (method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval");
      if (stops) this.transport.send({ id: requestId, result: { decision: "cancel" } });
      else refuse(child && !this.turn ? `${child.name ? `The subagent ${child.name}` : "A subagent"} asked for approval after the reply had ended, so it was declined.` : undefined);
      return;
    }
    const open: OpenRequest = { requestId, params, child };
    if (method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval") this.changeRequest(open, method === "item/fileChange/requestApproval");
    else if (method === "item/tool/requestUserInput") { if (!this.userInputRequest(open)) refuse("Codex asked a question Capsule couldn't read, so it was declined."); }
    else if (method === "item/permissions/requestApproval") { if (!this.accessRequest(open)) refuse("Codex asked for more access without saying what for, so it was declined."); }
    else if (method === "mcpServer/elicitation/request") { if (!this.serverQuestion(open)) refuse(mcpElicitationRefusal(params)); }
    else refuse("Codex asked for something Capsule can't show, so it was declined.");
  }

  /** Puts one request to the person. Whatever they choose is sent once. */
  private ask({ requestId, child }: OpenRequest, request: { title: string; canApproveOnce: boolean; details: ApprovalToolDetails; allow: Reply; deny: Reply; cancel: Reply; answer?(answers: AgentQuestionAnswers): Reply }): void {
    let settle!: () => void;
    let answered = false;
    const settled = new Promise<void>((resolve) => { settle = () => { answered = true; resolve(); }; });
    const reply = (message: Reply) => {
      if (answered) return;
      settle(); this.approvals.delete(requestId); this.transport.send({ id: requestId, ...message });
    };
    // Cancelling refuses what a subagent asked and leaves the subagent to go on.
    const cancel = () => reply(child ? request.deny : request.cancel);
    this.approvals.set(requestId, { settle, ...(child ? { refuse: cancel } : {}) });
    const { answer } = request;
    this.emitter.emit("permission", { title: child ? subagentTitle(request.title, child.name) : request.title, canApproveOnce: request.canApproveOnce, settled, details: request.details,
      allow: () => reply(request.allow), deny: () => reply(request.deny), cancel,
      ...(answer ? { answer: (answers: AgentQuestionAnswers) => reply(answer(answers)) } : {}) });
  }

  private changeRequest(open: OpenRequest, files: boolean): void {
    const { params } = open;
    const canApproveOnce = !Array.isArray(params.availableDecisions) || params.availableDecisions.includes("accept");
    const itemId = id(params.itemId);
    const reason = readRequestReason(params.reason);
    const preview = [text(params.command), text(params.grantRoot), itemId ? this.filePreviews.get(itemId) : undefined,
      params.networkApprovalContext ? JSON.stringify(params.networkApprovalContext) : undefined,
      params.additionalPermissions ? readAccess(params.additionalPermissions)?.lines.join("\n") ?? JSON.stringify(params.additionalPermissions) : undefined].filter(Boolean).join("\n");
    const changes = files && itemId ? this.fileChanges.get(itemId) : undefined;
    const cwd = typeof params.cwd === "string" ? [params.cwd] : [];
    const title = files ? "Allow proposed file changes?" : "Allow this command?";
    const command = !files && typeof params.command === "string" && params.command.length <= 4096 ? unwrapShell(params.command) : undefined;
    const parts = files ? changeSubjects(title, changes) : [permissionSubject({ kind: "execute", title, rawInput: { command: command ?? "" } })];
    this.ask(open, { title, canApproveOnce,
      details: { toolCallId: itemId, kind: !files ? "execute" : changes?.deleted.length ? "delete" : "edit", locations: files ? changes?.paths ?? [] : cwd,
        ...(command !== undefined ? { command, ...(cwd[0] ? { folder: cwd[0] } : {}) } : {}), subject: parts[0]!, ...(parts.length > 1 ? { parts } : {}),
        insists: Boolean(params.networkApprovalContext || params.additionalPermissions || params.grantRoot || (files && !changes?.paths.length)), preview: preview.slice(0, 8000), truncated: preview.length > 8000, canApproveOnce, ...(reason ? { reason } : {}) },
      allow: { result: { decision: canApproveOnce ? "accept" : "decline" } }, deny: { result: { decision: "decline" } }, cancel: { result: { decision: "cancel" } } });
  }

  /** The agent's request_user_input: questions with choices or free text, answered by question id. */
  private userInputRequest(open: OpenRequest): boolean {
    const questions = readRequestQuestions(open.params);
    if (!questions.length) return false;
    this.ask(open, { title: "The agent has a question", canApproveOnce: true,
      details: { toolCallId: id(open.params.itemId), kind: "question", locations: [], truncated: false, canApproveOnce: true, questions },
      allow: { result: { answers: {} } }, deny: { result: { answers: {} } }, cancel: { error: { code: -32800, message: "The question was cancelled." } },
      answer: (answers) => ({ result: { answers: requestAnswerPayload(answers, questions) } }) });
    return true;
  }

  /** More access than the turn has. All of it is named, all of it is granted or none, and only until the turn ends. */
  private accessRequest(open: OpenRequest): boolean {
    const access = readAccess(open.params.permissions);
    if (!access) return false;
    const title = "Allow more access?";
    const parts = [...(access.writes.length ? [permissionSubject({ kind: "edit", title, locations: access.writes })] : []),
      ...(access.reads.length ? [permissionSubject({ kind: "read", title, locations: access.reads })] : []),
      ...(access.other ? [permissionSubject({ kind: "other", title })] : [])];
    const reason = readRequestReason(open.params.reason);
    const preview = access.lines.join("\n");
    // Longer than the card can show is not something to agree to.
    if (preview.length > 8000) return false;
    this.ask(open, { title, canApproveOnce: true,
      details: { toolCallId: id(open.params.itemId), kind: access.writes.length ? "edit" : "other", locations: [...access.writes, ...access.reads], subject: parts[0]!, ...(parts.length > 1 ? { parts } : {}),
        insists: true, preview, truncated: false, canApproveOnce: true, ...(reason ? { reason } : {}) },
      allow: { result: { permissions: open.params.permissions, scope: "turn" } }, deny: { result: NO_ACCESS }, cancel: { result: NO_ACCESS } });
    return true;
  }

  /** An MCP server asking through Codex: whether one of its tools may run, or a short form of its own. */
  private serverQuestion(open: OpenRequest): boolean {
    const asked = readMcpElicitation(open.params);
    if (!asked) return false;
    const refusals = { deny: { result: { action: "decline" } }, cancel: { result: { action: "cancel" } } };
    if (asked.questions.length) {
      this.ask(open, { title: "The agent has a question", canApproveOnce: true, ...refusals, allow: refusals.deny,
        details: { kind: "question", locations: [], truncated: false, canApproveOnce: true, questions: asked.questions },
        answer: (answers) => {
          const content = asked.content(answers);
          if (content) return { result: { action: "accept", content } };
          this.emitter.emit("notice", { text: `An answer didn't fit what ${asked.server} asked for, so nothing was sent.` });
          return refusals.cancel;
        } });
      return true;
    }
    const title = asked.tool ? `Allow ${asked.tool} from ${asked.server}?` : `Allow what ${asked.server} asks?`;
    const input = asked.toolInput === undefined ? "" : JSON.stringify(asked.toolInput, null, 2);
    const preview = [asked.message, input].filter(Boolean).join("\n");
    this.ask(open, { title, canApproveOnce: true, ...refusals,
      // A rule about the server's tools answers for a tool, never for something else the server asks.
      details: { kind: asked.tool ? "mcp" : "other", locations: [], insists: !asked.tool, preview: preview.slice(0, 8000), truncated: preview.length > 8000, canApproveOnce: true,
        subject: permissionSubject({ kind: "other", title: asked.tool ? `mcp__${asked.server}__${asked.tool}` : title }) },
      allow: { result: { action: "accept", content: {} } } });
    return true;
  }
}
