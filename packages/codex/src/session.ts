import { EventEmitter } from "node:events";
import path from "node:path";
import { AgentBusyError, MAX_FRAME_BYTES, type DirectAcpEvents, type DirectAcpOptions, type DirectAgentSession } from "@capsule/acp";
import { readRequestQuestions, requestAnswerPayload, type AgentQuestionAnswers, type ReportedGoal } from "@capsule/shared";
import type { AcpModelCatalog, AgentCapabilityReport, AgentPromptBlock, ReportedContextUsage } from "@capsule/shared";
import { readReportedTurnUsage, readPlanEntries, permissionSubject, unwrapShell, type PermissionSubject } from "@capsule/shared";
import { CodexRequestError, CodexTransport, object } from "./transport.js";
import { GOALS_UNSUPPORTED, goalsUnsupported, readGoal } from "./goal.js";
import { nativeToolDetails } from "./tool-details.js";
import { codexMcpConfig } from "./mcp.js";
import { modeOption, permissionOption, PLAN_TURN_PERMISSIONS, readModelSettings, turnPermissions, type CodexTurnMode, type ModelSettings, type NativePermissions } from "./configuration.js";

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

type Turn = { id?: string; resolve(value: { stopReason?: string }): void; reject(error: Error): void; starting: Promise<unknown>; finished: Promise<void>; settle(): void; cancelling: boolean; early: Record<string, unknown>[]; earlyBytes: number; goal?: GoalTurn };
/** A turn that lasts as long as its goal: Codex ends a step and starts the next one itself, moments later. */
type GoalTurn = {
  /** The goal is set but not active yet, so a step that ends now is not the end. */
  activating: boolean;
  /** Between two steps. The next one takes over this turn. */
  between: boolean;
  timer?: ReturnType<typeof setTimeout>;
};
const NEXT_STEP_MS = 5_000;

/** Native app-server client. The installed CLI owns authentication, tools and the agent loop. */
export class DirectCodexSession implements DirectAgentSession {
  private readonly emitter = new EventEmitter();
  private readonly transport: CodexTransport;
  private threadId?: string;
  private catalog: AcpModelCatalog = { availableModels: [] };
  private context?: ReportedContextUsage;
  private turn?: Turn;
  private approvals = new Map<string | number, () => void>();
  private streamed = new Set<string>();
  private filePreviews = new Map<string, string>();
  private fileChanges = new Map<string, FileChanges>();
  private selectedModel?: string;
  private modelSettings = new Map<string, ModelSettings>();
  private effort?: string;
  private permissions: NativePermissions = "supervised";
  private mode: CodexTurnMode = "default";
  private closing = false;
  /** The goal Codex holds for this conversation, as it last said. */
  private goal?: ReportedGoal;
  private announced?: string;
  /** Reading the goal of a conversation just loaded; a step Codex began meanwhile. */
  private quieting = false;
  private unasked?: string;

  constructor(private readonly options: DirectAcpOptions & { model?: string; goalStepMs?: number }) {
    this.selectedModel = options.model;
    this.transport = new CodexTransport(options, (message) => this.receive(message), (error, code) => {
      this.finish(error); this.emitter.emit("exit", { code, stderr: this.closing ? "" : error.message });
    });
  }

  on<K extends keyof DirectAcpEvents>(event: K, handler: DirectAcpEvents[K]): () => void {
    this.emitter.on(event, handler); return () => { this.emitter.off(event, handler); };
  }
  get busy() { return Boolean(this.turn); }
  get running() { return this.transport.running; }
  get sessionId() { return this.threadId; }
  get models() { return this.catalog; }
  get reportedContext() { return this.context; }
  get reportedCommands() { return undefined; }
  get reportedCapabilities(): AgentCapabilityReport {
    const settings = this.selectedModel ? this.modelSettings.get(this.selectedModel) : undefined;
    return { name: "Codex", images: true, embeddedContext: true, httpMcp: false, resumeSession: true,
      configOptions: [
        ...(this.catalog.availableModels.length ? [{ id: "model", category: "model", name: "Model", currentValue: this.catalog.currentModelId,
          choices: this.catalog.availableModels.map((model) => ({ value: model.modelId, name: model.name })) }] : []),
        ...(settings?.efforts.length ? [{ id: "reasoning_effort", category: "thought_level", name: "Reasoning effort", currentValue: this.effort,
          description: "Applies to the next turn. Choices depend on the selected model.", choices: settings.efforts }] : []),
        permissionOption(this.permissions),
        modeOption(this.mode),
      ] };
  }

  async discover(): Promise<void> {
    this.transport.start();
    try {
      await this.transport.request("initialize", { clientInfo: { name: "capsule", title: "Capsule", version: "0.1.0" } });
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
    } catch (error) { await this.close(); throw error; }
  }

  async start(resumeSessionId?: string): Promise<string> {
    await this.discover();
    try {
      const openThread = (excludeTurns = true) => this.transport.request(resumeSessionId ? "thread/resume" : "thread/start", {
        // Capsule keeps its own transcript. A long conversation's turns can be larger than any message it reads.
        ...(resumeSessionId ? { threadId: resumeSessionId, ...(excludeTurns ? { excludeTurns: true } : {}) } : {}), cwd: this.options.cwd ?? process.cwd(),
        // Never inherit a saved session's full-access policy or automatic reviewer.
        approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "read-only",
        ...(this.options.model ? { model: this.options.model } : {}),
        ...(this.options.mcpServers?.length ? { config: codexMcpConfig(this.options.mcpServers) } : {}),
      });
      const open = () => openThread().catch((error: unknown) => {
        // A Codex from before this option rejects it by name; ask again without it.
        if (resumeSessionId && error instanceof CodexRequestError && /excludeTurns|exclude_turns/u.test(error.message)) return openThread(false);
        throw error;
      });
      let response: unknown;
      try { response = await open(); }
      catch (error) {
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
    } else if (configId === "reasoning_effort" && typeof value === "string" && this.selectedModel && this.modelSettings.get(this.selectedModel)?.efforts.some((choice) => choice.value === value)) {
      this.effort = value;
    } else if (configId === "permissions" && (value === "supervised" || value === "full-access")) {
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
      const turn: Turn = { resolve, reject, cancelling: false, starting: Promise.resolve(), finished, settle, early: [], earlyBytes: 0, ...(goal ? { goal: { activating: true, between: false } } : {}) };
      this.turn = turn;
      const start = () => this.transport.request("turn/start", { threadId: this.threadId, input: blocks,
        ...(this.mode === "plan" ? PLAN_TURN_PERMISSIONS : turnPermissions(this.permissions)), ...(this.selectedModel ? { model: this.selectedModel } : {}), ...(this.effort ? { effort: this.effort } : {}) });
      turn.starting = goal ? this.setGoal(goal.objective).then(start) : start();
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

  /** A message for the turn under way. Codex refuses it by name when that turn has just ended, and it waits its turn instead. */
  async steer(text: string): Promise<void> {
    const turn = this.turn;
    await turn?.starting;
    if (!turn || this.turn !== turn || !turn.id || turn.cancelling || turn.goal) throw new Error("Codex cannot take this message during its turn.");
    await this.transport.request("turn/steer", { threadId: this.threadId, expectedTurnId: turn.id, input: [{ type: "text", text, text_elements: [] }] });
  }

  async cancel(): Promise<void> {
    const turn = this.turn;
    if (!turn || turn.cancelling) return;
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
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([turn.finished, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Codex did not confirm the interrupted turn. The connection was closed before another turn could start.")), this.options.timeoutMs ?? 5000);
        })]);
      } finally { clearTimeout(timer); }
    } catch (error) { await this.close(); throw error; }
  }

  close(): Promise<void> { this.closing = true; return this.transport.close(); }

  private finish(error?: Error, stopReason = "end_turn"): void {
    const turn = this.turn; this.turn = undefined;
    for (const settle of this.approvals.values()) settle();
    this.approvals.clear(); this.streamed.clear(); this.filePreviews.clear(); this.fileChanges.clear();
    if (!turn) return;
    clearTimeout(turn.goal?.timer);
    // However this turn ended, no step may follow it unseen.
    if (this.goal?.status === "active" && this.running) void this.pauseGoal().catch(() => undefined);
    turn.settle();
    if (error) turn.reject(error);
    else { this.emitter.emit("done", { stopReason }); turn.resolve({ stopReason }); }
  }

  private receive(message: Record<string, unknown>): void {
    const method = text(message.method);
    const params = object(message.params);
    if (this.turn && !this.turn.id && params.threadId === this.threadId) {
      this.turn.earlyBytes += Buffer.byteLength(JSON.stringify(message));
      if (this.turn.early.length >= 256 || this.turn.earlyBytes > MAX_FRAME_BYTES) {
        this.finish(new Error("The agent sent too much activity before acknowledging the turn.")); void this.close().catch(() => undefined); return;
      }
      this.turn.early.push(message); return;
    }
    if (typeof message.id === "number" || typeof message.id === "string") {
      this.serverRequest(message.id, method, params); return;
    }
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
    if (!this.turn) return;
    if (method === "serverRequest/resolved") {
      const requestId = params.requestId;
      if (typeof requestId === "number" || typeof requestId === "string") { this.approvals.get(requestId)?.(); this.approvals.delete(requestId); }
      return;
    }
    const turnId = id(params.turnId) ?? id(object(params.turn).id);
    if (turnId && this.turn.id && turnId !== this.turn.id) return;
    if (method === "item/agentMessage/delta" || method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta") {
      if (typeof params.delta !== "string") return;
      const itemId = id(params.itemId);
      if (itemId && this.streamed.size < 4096) this.streamed.add(itemId);
      this.emitter.emit("text", { text: params.delta, thought: method !== "item/agentMessage/delta" });
    } else if (method === "item/started" || method === "item/completed") {
      const item = object(params.item); const itemId = id(item.id); const completed = method === "item/completed";
      if (item.type === "fileChange" && itemId && this.filePreviews.size < 256) {
        this.filePreviews.set(itemId, JSON.stringify(item.changes ?? []).slice(0, 8001));
        this.fileChanges.set(itemId, readFileChanges(item.changes));
      }
      if (item.type === "agentMessage" && completed) {
        if (itemId && !this.streamed.has(itemId) && typeof item.text === "string") this.emitter.emit("text", { text: item.text, thought: false });
        this.emitter.emit("message-end");
      } else if (typeof item.type === "string" && !["userMessage", "reasoning", "agentMessage"].includes(item.type)) {
        this.emitter.emit("tool", { toolCallId: itemId, kind: item.type === "commandExecution" ? "execute" : item.type === "fileChange" ? "edit" : item.type === "webSearch" ? "search" : "other", title: (text(item.command) ?? text(item.tool) ?? item.type).slice(0, 512),
          status: completed ? (item.status === "failed" || item.status === "declined"
            || (typeof item.exitCode === "number" && item.exitCode !== 0) ? "failed" : "completed") : "in_progress",
          details: nativeToolDetails(item) });
      }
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

  private serverRequest(requestId: string | number, method: string | undefined, params: Record<string, unknown>): void {
    // A request with no readable question still ends the turn as unsupported below.
    if (method === "item/tool/requestUserInput" && readRequestQuestions(params).length > 0) { this.userInputRequest(requestId, params); return; }
    const approval = method === "item/commandExecution/requestApproval" || method === "item/fileChange/requestApproval";
    if (!approval) {
      this.transport.send({ id: requestId, error: { code: -32601, message: "This client does not support this interactive request." } });
      if (params.threadId === this.threadId && this.turn) {
        this.finish(new Error("The agent requested an unsupported interaction. Continue this task in its CLI.")); void this.close().catch(() => undefined);
      }
      return;
    }
    if (!this.turn || params.threadId !== this.threadId || (this.turn.id && params.turnId !== this.turn.id)) {
      this.transport.send({ id: requestId, result: { decision: "cancel" } }); return;
    }
    if (this.approvals.size >= 64) { this.transport.send({ id: requestId, result: { decision: "cancel" } }); return; }
    let settle!: () => void;
    let answered = false;
    const settled = new Promise<void>((resolve) => { settle = () => { answered = true; resolve(); }; });
    const answer = (decision: "accept" | "decline" | "cancel") => {
      if (answered) return;
      settle(); this.approvals.delete(requestId); this.transport.send({ id: requestId, result: { decision } });
    };
    this.approvals.set(requestId, settle);
    if (!this.emitter.listenerCount("permission")) { answer("cancel"); return; }
    const canApproveOnce = !Array.isArray(params.availableDecisions) || params.availableDecisions.includes("accept");
    const itemId = id(params.itemId);
    const preview = [text(params.command), text(params.reason), text(params.grantRoot), itemId ? this.filePreviews.get(itemId) : undefined,
      params.networkApprovalContext ? JSON.stringify(params.networkApprovalContext) : undefined].filter(Boolean).join("\n");
    const files = method === "item/fileChange/requestApproval";
    const changes = files && itemId ? this.fileChanges.get(itemId) : undefined;
    const cwd = typeof params.cwd === "string" ? [params.cwd] : [];
    const title = files ? "Allow proposed file changes?" : "Allow this command?";
    const command = !files && typeof params.command === "string" && params.command.length <= 4096 ? unwrapShell(params.command) : undefined;
    const parts = files ? changeSubjects(title, changes) : [permissionSubject({ kind: "execute", title, rawInput: { command: command ?? "" } })];
    this.emitter.emit("permission", { title, canApproveOnce, settled,
      details: { toolCallId: id(params.itemId), kind: !files ? "execute" : changes?.deleted.length ? "delete" : "edit", locations: files ? changes?.paths ?? [] : cwd,
        ...(command !== undefined ? { command } : {}), subject: parts[0]!, ...(parts.length > 1 ? { parts } : {}),
        insists: Boolean(params.networkApprovalContext || params.additionalPermissions || params.grantRoot || (files && !changes?.paths.length)), preview: preview.slice(0, 8000), truncated: preview.length > 8000, canApproveOnce },
      allow: () => answer(canApproveOnce ? "accept" : "decline"), deny: () => answer("decline"), cancel: () => answer("cancel") });
  }

  /*
   * The agent's request_user_input: questions with choices or free text. It
   * used to end the turn as an unsupported interaction; now it reaches the
   * question card and the answers go back keyed by question id.
   */
  private userInputRequest(requestId: string | number, params: Record<string, unknown>): void {
    const questions = readRequestQuestions(params);
    if (!this.turn || params.threadId !== this.threadId || this.approvals.size >= 64 || !this.emitter.listenerCount("permission")) {
      this.transport.send({ id: requestId, error: { code: -32603, message: "No one is available to answer right now." } });
      return;
    }
    let answered = false;
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => { settle = () => { answered = true; resolve(); }; });
    const reply = (message: Record<string, unknown>) => {
      if (answered) return;
      settle(); this.approvals.delete(requestId); this.transport.send({ id: requestId, ...message });
    };
    this.approvals.set(requestId, settle);
    const decline = () => reply({ result: { answers: {} } });
    this.emitter.emit("permission", { title: "The agent has a question", canApproveOnce: true, settled,
      details: { toolCallId: id(params.itemId), kind: "question", locations: [], truncated: false, canApproveOnce: true, questions },
      allow: decline, deny: decline,
      cancel: () => reply({ error: { code: -32800, message: "The question was cancelled." } }),
      answer: (answers: AgentQuestionAnswers) => reply({ result: { answers: requestAnswerPayload(answers) } }) });
  }
}
