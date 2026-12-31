import type { BackgroundTask, ContextBreakdown } from "@capsule/shared";
import { EventEmitter } from "node:events";
import { homedir } from "node:os";
import path from "node:path";

import {
  AGENT_THREAD_ENV,
  PRESET_HARNESSES,
  parseAcpStatus,
  type HarnessId,
  type HarnessOptionKey,
  type Unsubscribe,
  type DirectSessionIdentity,
  type AgentPromptBlock,
  limitResetsAt,
  type ProviderSubscriptionUsage,
  type HarnessDiscovery,
  type AgentSignInMethod,
} from "@capsule/shared";

import { AgentAuthRequiredError, explainDirectFailure, readCliError } from "./errors.js";
import { runOneShot, type OneShotRequest } from "./one-shot.js";
import { DirectAcpSession, type DirectAcpOptions, type AcpMcpServer, type DirectAcpEvents, type SteerReport } from "./session.js";

/** Protocol-neutral surface used by the workspace; transports own their wire formats. */
export type DirectAgentSession = Pick<DirectAcpSession,
  "on" | "busy" | "running" | "sessionId" | "models" | "reportedCapabilities" |
  "reportedContext" | "reportedCommands" | "start" | "cancel" | "close" | "setConfig"> & {
    /** With a goal, the turn lasts until the agent is done with it, however many steps of its own that takes. */
    prompt(input: string | AgentPromptBlock[], goal?: { objective: string }, relayed?: boolean): Promise<{ stopReason?: string }>;
    /** Take back a goal the agent still holds, without a turn. Absent where the agent keeps none. With `keep`, one that can pause a goal does only that. */
    clearGoal?: (keep?: boolean) => Promise<void>;
    /** Put a message into the turn under way. Rejects when that turn cannot take it, and is absent where the agent never can. */
    steer?: (text: string) => Promise<void>;
    /** Ask about every action again, in the middle of a turn too. Absent where that waits for the next turn. */
    tighten?: () => Promise<void>;
    /** Offered servers the agent left out for its own of the same name. */
    readonly unusedServers?: readonly string[];
    readonly reportedSubscriptionUsage?: ProviderSubscriptionUsage;
    /** Tasks the agent still runs between turns, where it reports them. */
    readonly backgroundTasks?: number;
    /** False while that number may leave something out: the agent has not been asked since its turn, or cannot say. */
    readonly listsBackground?: boolean;
    /** What each of those is, for the person. */
    readonly backgroundList?: readonly BackgroundTask[];
    /** End one of them and leave the rest. */
    stopBackground?: (id: string) => Promise<void>;
    /** What fills the context, where the agent can say. */
    contextBreakdown?: () => Promise<ContextBreakdown>;
    /** How many of those are subagents, whose reports the agent still means to answer. */
    readonly subagentsAtWork?: number;
    discover?: () => Promise<void>;
    /** Close, and have the agent drop a session nobody used. */
    discard?: () => Promise<void>;
  };
export type NativeSessionFactory = (options: DirectAcpOptions & { model?: string; protocol: "msp" | "codex" | "claude" }) => DirectAgentSession;

export type DirectActivity =
  | { type: "subscription-usage"; sessionKey: string }
  | { type: "configuration"; sessionKey: string }
  | { type: "usage"; sessionKey: string; usage: Parameters<DirectAcpEvents["usage"]>[0] }
  | { type: "tool"; sessionKey: string; tool: Parameters<DirectAcpEvents["tool"]>[0] }
  | { type: "plan"; sessionKey: string; plan: Parameters<DirectAcpEvents["plan"]>[0] }
  | { type: "permission"; sessionKey: string; request: Parameters<DirectAcpEvents["permission"]>[0] }
  | { type: "wake"; sessionKey: string; wake: Parameters<DirectAcpEvents["wake"]>[0] }
  | { type: "goal"; sessionKey: string; goal: Parameters<DirectAcpEvents["goal"]>[0] }
  /** Messages sent into a turn that was stopped before the agent read them. */
  | { type: "unread"; sessionKey: string; texts: readonly string[] }
  /** Messages sent into the running turn that the agent has not read yet. */
  | { type: "steers"; sessionKey: string } & SteerReport
  | { type: "text-withdrawn"; sessionKey: string }
  /** The agent's process is gone. */
  | { type: "exit"; sessionKey: string }
  | { type: "notice"; sessionKey: string; notice: Parameters<DirectAcpEvents["notice"]>[0] }
  | { type: "suggestion"; sessionKey: string; text: string }
  | { type: "compaction"; sessionKey: string; compaction: Parameters<DirectAcpEvents["compaction"]>[0] };

/*
 * Direct mode.
 *
 * The Gateway route asks OpenClaw to spawn a CLI through acpx and relays the
 * conversation. This one spawns the CLI itself. It answers the same calls the
 * engine already makes for a coding turn and emits the same replies, so the
 * turn pipeline above it does not know or care which route carried it.
 *
 * Native non-ACP transports are supplied by core through a narrow factory.
 * This host owns their lifetime, but never translates or registers them as ACP.
 */

export interface DirectSpawnInput {
  /** Capsule thread identity, not the native agent's ACP session id. */
  threadId?: string;
  harnessId: HarnessId;
  cwd?: string;
  sessionKey?: string;
  model?: string;
  resume?: DirectSessionIdentity;
  projectConfig?: DirectAcpOptions["projectConfig"];
  ruling?: DirectAcpOptions["ruling"];
}

export type DirectMcpOffer = AcpMcpServer[] | ((input: DirectSpawnInput) => {
  servers: AcpMcpServer[];
  dispose(): void;
});

export interface AcpReply {
  sessionKey?: string;
  text?: string;
  /** The current message ended. Run completion is carried separately. */
  done?: boolean;
  control?: boolean;
}

/** The key a direct session is known by, so it cannot be mistaken for a Gateway one. */
export function directSessionKey(harnessId: string, id: string, protocol = "acp"): string {
  return `direct:${protocol}:${harnessId}:${id}`;
}

export function isDirectSessionKey(key: string | undefined): boolean {
  return Boolean(key?.startsWith("direct:acp:") || key?.startsWith("direct:msp:") || key?.startsWith("direct:codex:") || key?.startsWith("direct:claude:"));
}

/** Whether this harness can be driven without the Gateway. */
export function supportsDirectMode(harnessId: string): boolean {
  const preset = PRESET_HARNESSES.find((preset) => preset.id === harnessId);
  return Boolean(preset?.directCommand || preset?.acpxCommand || preset?.nativeCommand);
}

/**
 * The launch identity a new direct session of this harness records, for a
 * session Capsule did not start itself (an import) to be resumable here.
 */
export function directLaunchSignature(harnessId: string): string | undefined {
  const preset = PRESET_HARNESSES.find((preset) => preset.id === harnessId);
  const command = preset?.nativeCommand ?? preset?.directCommand ?? preset?.acpxCommand;
  return command ? JSON.stringify(command) : undefined;
}

/**
 * Text cut at a length can end in half an emoji. An agent that reads strictly
 * drops the whole message for it and never answers, so the half goes.
 */
const wellFormed = (text: string) => text.replace(/\p{Surrogate}/gu, "\uFFFD");

export class DirectAcpHost {
  constructor(
    private readonly nativeSession?: NativeSessionFactory,
    private readonly executable: (command: string, harnessId?: HarnessId) => string = (command) => command,
    /** The user's extra arguments and environment for this agent, added to every process Capsule starts for it. */
    private readonly extras: (harnessId: HarnessId) => { args: string[]; env?: Record<string, string> } = () => ({ args: [] }),
  ) {}

  private launchEnv(harnessId: HarnessId, threadId?: string): NodeJS.ProcessEnv | undefined {
    const env = this.extras(harnessId).env;
    return env || threadId ? { ...process.env, ...env, ...(threadId ? { [AGENT_THREAD_ENV]: threadId } : {}) } : undefined;
  }
  /*
   * MCP servers offered to every agent this host spawns. Set by the
   * application once its servers are listening, because the URL has to exist
   * before an agent can be told about it.
   */
  private mcpServers: DirectMcpOffer = [];
  private mcpDisposers = new Map<string, () => void>();

  /** Replaces the set offered to agents started from now on. */
  offerMcpServers(servers: DirectMcpOffer): void {
    this.mcpServers = servers;
  }

  private readonly emitter = new EventEmitter();
  private readonly sessions = new Map<string, DirectAgentSession>();
  private readonly harnessBySession = new Map<string, HarnessId>();
  private readonly openCalls = new Map<string, Set<string>>();
  /** Tasks put in the background by an agent that never says when one ends, by the call that began each. */
  private readonly launches = new Map<string, Map<string, string>>();
  /** Turns agents started themselves, until they end. Neither a prompt nor a setting goes in beside one. */
  private readonly wakes = new Map<string, Promise<void>>();
  private counter = 0;
  private closing?: Promise<void>;
  private readonly discoveries = new Set<DirectAgentSession>();
  /** Sign-ins waiting on a browser, one per agent. A wait of minutes must not use up the slots for quick checks. */
  private readonly signIns = new Map<HarnessId, DirectAcpSession>();
  /** Sign-ins given up on whose process is still going down; quitting waits for them too. */
  private readonly endingSignIns = new Set<DirectAcpSession>();
  /** One-off questions being answered; quitting stops them. */
  private readonly questions = new Map<AbortController, Promise<unknown>>();

  /**
   * One question, one structured answer, no conversation. The person's extra
   * launch arguments stay out: they can hand tools back.
   */
  async ask(harnessId: HarnessId, request: OneShotRequest): Promise<unknown> {
    if (this.closing) throw new Error("The agent host is shutting down.");
    const preset = PRESET_HARNESSES.find((item) => item.id === harnessId);
    const native = preset?.nativeCommand;
    if (!native || native.protocol === "msp") throw new Error(`${preset?.name ?? harnessId} cannot answer without a conversation.`);
    const stop = new AbortController();
    const signal = request.signal ? AbortSignal.any([request.signal, stop.signal]) : stop.signal;
    const env = this.launchEnv(harnessId);
    const answer = runOneShot({ protocol: native.protocol, command: this.executable(native.command, harnessId), name: preset.name, ...(env ? { env } : {}) }, { ...request, signal });
    this.questions.set(stop, answer);
    try { return await answer; } finally { this.questions.delete(stop); }
  }

  /** A bounded, prompt-free handshake; never creates a Capsule conversation. */
  async discover(harnessId: HarnessId, cwd: string, model?: string, legacyAcp = false): Promise<HarnessDiscovery> {
    if (this.closing) throw new Error("The agent host is shutting down.");
    if (this.discoveries.size >= 4) throw new Error("Model discovery is busy. Try again shortly.");
    const preset = PRESET_HARNESSES.find((item) => item.id === harnessId);
    const native = legacyAcp ? undefined : preset?.nativeCommand;
    const command = native ?? preset?.directCommand ?? preset?.acpxCommand;
    if (!command) throw new Error("This harness does not support local model discovery.");
    if (native && !this.nativeSession) throw new Error("The native session transport is unavailable.");
    const env = this.launchEnv(harnessId);
    const options = { command: this.executable(command.command, harnessId), ...(preset ? { name: preset.name } : {}), args: [...(command.args ?? []), ...this.extras(harnessId).args], cwd, timeoutMs: 15_000, ...(preset?.withheld ? { withheld: preset.withheld } : {}), ...(env ? { env } : {}) };
    const session: DirectAgentSession = native && this.nativeSession
      ? this.nativeSession({ ...options, protocol: native.protocol, model })
      : new DirectAcpSession(options);
    this.discoveries.add(session);
    try {
      if (session.discover) await session.discover();
      else {
        await session.start();
        if (model) {
          const option = session.reportedCapabilities?.configOptions?.find((item) => item.category === "model" || item.id === "model");
          if (!option) throw new Error("This agent does not report a model selector.");
          await session.setConfig(option.id, model);
        }
      }
      return structuredClone({ models: session.models, reported: session.reportedCapabilities });
    } finally { await (session.discard?.() ?? session.close()); this.discoveries.delete(session); }
  }

  /*
   * Signing in. Each call is its own short-lived process in the home folder:
   * initialize, the one request, close. No conversation is opened. Native
   * presets sign in through their own CLI, so they get no ACP handshake.
   */
  async signInOptions(harnessId: HarnessId): Promise<{ methods: AgentSignInMethod[]; canSignOut: boolean }> {
    const launch = this.signInLaunch(harnessId);
    if (!launch) return { methods: [], canSignOut: false };
    const auth = await this.withSignInSession(launch, (session) => session.reportedAuth!);
    // ACP: terminal auth relaunches the same program, which a Windows script shim cannot do safely.
    const script = /\.(cmd|bat)$/i.test(launch.command);
    const methods = auth.methods.flatMap((method): AgentSignInMethod[] => {
      const label = { id: method.id, name: method.name, ...(method.description ? { description: method.description } : {}) };
      if (method.type === "agent") return [{ kind: "agent", ...label }];
      if (script) return [];
      return [{ kind: "terminal", ...label, argv: [launch.command, ...launch.args, ...method.args], ...(Object.keys(method.env).length ? { env: method.env } : {}) }];
    });
    return { methods, canSignOut: auth.logout };
  }

  async authenticate(harnessId: HarnessId, methodId: string): Promise<void> {
    const launch = this.requireSignInLaunch(harnessId);
    if (this.closing) throw new Error("The agent host is shutting down.");
    const session = new DirectAcpSession({ ...launch, cwd: homedir(), timeoutMs: 15_000 });
    // Asking again means the earlier browser page was given up on.
    const earlier = this.signIns.get(harnessId);
    this.signIns.set(harnessId, session);
    try {
      await this.endSignIn(earlier);
      // Cancelled, replaced or quit while the earlier one was ending.
      if (this.closing || this.signIns.get(harnessId) !== session) throw new Error("Sign-in was cancelled.");
      await session.handshake();
      await session.authenticate(methodId);
    } catch (error) {
      throw this.signIns.get(harnessId) === session ? error : new Error("Sign-in was cancelled.");
    } finally {
      if (this.signIns.get(harnessId) === session) this.signIns.delete(harnessId);
      await this.endSignIn(session);
    }
  }

  /** End a sign-in still waiting on its browser, and the process behind it. */
  async cancelSignIn(harnessId: HarnessId): Promise<void> {
    const session = this.signIns.get(harnessId);
    this.signIns.delete(harnessId);
    await this.endSignIn(session);
  }

  private async endSignIn(session: DirectAcpSession | undefined): Promise<void> {
    if (!session) return;
    this.endingSignIns.add(session);
    await session.close();
    this.endingSignIns.delete(session);
  }

  async logout(harnessId: HarnessId): Promise<void> {
    await this.withSignInSession(this.requireSignInLaunch(harnessId), (session) => session.logout());
  }

  private signInLaunch(harnessId: HarnessId): { command: string; args: string[]; name: string; env?: NodeJS.ProcessEnv } | undefined {
    const preset = PRESET_HARNESSES.find((item) => item.id === harnessId);
    const command = preset && !preset.nativeCommand ? preset.directCommand ?? preset.acpxCommand : undefined;
    const env = this.launchEnv(harnessId);
    return command && preset ? { command: this.executable(command.command, harnessId), args: [...(command.args ?? []), ...this.extras(harnessId).args], name: preset.name, ...(env ? { env } : {}) } : undefined;
  }

  private requireSignInLaunch(harnessId: HarnessId) {
    const launch = this.signInLaunch(harnessId);
    if (!launch) throw new Error(`${PRESET_HARNESSES.find((item) => item.id === harnessId)?.name ?? harnessId} signs in with its own login command, not through Capsule.`);
    return launch;
  }

  private async withSignInSession<T>(launch: { command: string; args: string[]; name: string; env?: NodeJS.ProcessEnv }, use: (session: DirectAcpSession) => T | Promise<T>): Promise<T> {
    if (this.closing) throw new Error("The agent host is shutting down.");
    if (this.discoveries.size >= 4) throw new Error("Another agent check is running. Try again shortly.");
    const session = new DirectAcpSession({ ...launch, cwd: homedir(), timeoutMs: 15_000 });
    // Tracked with discoveries so quitting Capsule stops it.
    this.discoveries.add(session);
    try {
      await session.handshake();
      return await use(session);
    } finally { await session.close(); this.discoveries.delete(session); }
  }

  isRunning(key: string): boolean { return this.sessions.get(key)?.running === true; }
  /** Whether closing this agent would cut something off: a turn, or work it left going after one. */
  working(key: string): boolean {
    const session = this.sessions.get(key);
    if (session?.busy || session?.backgroundTasks) return true;
    // A call can be left open for good, so an agent that lists what it runs is believed over it.
    const listed = session?.backgroundTasks !== undefined && session.listsBackground !== false;
    return !listed && Boolean(this.openCalls.get(key)?.size);
  }
  /** How many tasks the agent says it still runs. Zero for one that does not say. */
  backgroundTasks(key: string): number { return this.sessions.get(key)?.backgroundTasks ?? 0; }
  subagentsAtWork(key: string): number { return this.sessions.get(key)?.subagentsAtWork ?? 0; }
  backgroundNames(key: string): readonly string[] { return this.sessions.get(key)?.backgroundList?.map((task) => task.name) ?? []; }
  async stopBackground(key: string, id: string): Promise<void> { await this.sessions.get(key)?.stopBackground?.(id); }
  async contextBreakdown(key: string): Promise<ContextBreakdown | undefined> { return this.sessions.get(key)?.contextBreakdown?.(); }
  /** What an agent that does not say what it runs has put in the background. Any of it may be over. */
  launchedNames(key: string): readonly string[] {
    const open = this.openCalls.get(key);
    // Until the call that begins it is answered, nothing has started.
    return [...this.launches.get(key) ?? []].filter(([id]) => !open?.has(id)).map(([, name]) => name);
  }
  /** Resolves once the agent is not in a turn it started itself. */
  async whenIdle(key: string): Promise<void> {
    for (let wake = this.wakes.get(key); wake; wake = this.wakes.get(key)) await wake;
  }
  /** The agent's own id for this conversation; it changes when the agent clears it. */
  sessionId(key: string): string | undefined { return this.sessions.get(key)?.sessionId; }
  /** The slash commands a running agent says it has. */
  commandNames(key: string): string[] { return this.sessions.get(key)?.reportedCommands?.map((command) => command.name) ?? []; }
  capabilities(key: string) { return this.sessions.get(key)?.reportedCapabilities; }

  /** Snapshot only: never spawns a session or asks a provider for fresh data. */
  subscriptionUsage(): Array<{ sessionKey: string; report: ProviderSubscriptionUsage }> {
    const reports: Array<{ sessionKey: string; report: ProviderSubscriptionUsage }> = [];
    for (const [sessionKey, session] of this.sessions) {
      const report = session.running ? session.reportedSubscriptionUsage : undefined;
      if (report) reports.push({ sessionKey, report });
    }
    return reports;
  }

  /** When the account behind a session that is out of allowance has some again, if its agent said. */
  limitResetsAt(key: string): number | undefined { return limitResetsAt(this.sessions.get(key)?.reportedSubscriptionUsage, Date.now()); }

  onAcpReply(handler: (payload: AcpReply) => void): Unsubscribe {
    this.emitter.on("acp-reply", handler);
    return () => this.emitter.off("acp-reply", handler);
  }

  onActivity(handler: (payload: DirectActivity) => void): Unsubscribe {
    this.emitter.on("activity", handler);
    return () => this.emitter.off("activity", handler);
  }

  /** What a user would run to get the same thing in a terminal. */
  acpCommandFor(harnessId: HarnessId): string {
    const preset = PRESET_HARNESSES.find((item) => item.id === harnessId);
    const command = preset?.nativeCommand ?? preset?.directCommand ?? preset?.acpxCommand;
    return command ? [command.command, ...(command.args ?? [])].join(" ") : "";
  }

  async spawnAcpSession(
    input: DirectSpawnInput,
  ): Promise<{ sessionKey: string; usedSlashCommand: boolean; command: string; directSession?: DirectSessionIdentity }> {
    if (this.closing) throw new Error("The direct agent host is shutting down.");
    const preset = PRESET_HARNESSES.find((item) => item.id === input.harnessId);
    const legacy = Boolean(preset?.nativeCommand && preset.directCommand && (
      input.sessionKey?.startsWith("direct:acp:") || input.resume?.launchSignature === JSON.stringify(preset.directCommand)
    ));
    const native = legacy ? undefined : preset?.nativeCommand;
    const command = native ?? preset?.directCommand ?? preset?.acpxCommand;
    if (!command) {
      throw new Error(
        `${preset?.name ?? input.harnessId} has no ACP mode of its own, so direct mode cannot drive it. Switch this thread to the OpenClaw Gateway, or pick an agent that does.`,
      );
    }

    // A key that is still live is the session; re-spawning would strand it.
    if (input.sessionKey && this.sessions.get(input.sessionKey)?.running) {
      if (this.harnessBySession.get(input.sessionKey) !== input.harnessId) throw new Error("This running session belongs to another harness. Close it before switching agents.");
      return {
        sessionKey: input.sessionKey,
        usedSlashCommand: false,
        command: this.acpCommandFor(input.harnessId),
      };
    }

    if (native && !this.nativeSession) throw new Error("The native session transport is unavailable.");
    const args = [...(command.args ?? []), ...this.extras(input.harnessId).args];
    const env = this.launchEnv(input.harnessId, input.threadId);
    const cwd = path.resolve(input.cwd ?? process.cwd());
    const launchSignature = JSON.stringify(command);
    if (input.resume && (typeof input.resume.sessionId !== "string" || !input.resume.sessionId.trim() || input.resume.sessionId.length > 4096)) {
      throw new Error("The saved agent session identity is invalid. Start a new conversation; Capsule will not silently replace its history.");
    }
    if (input.resume && (input.resume.harnessId !== input.harnessId || input.resume.cwd !== cwd || input.resume.launchSignature !== launchSignature)) {
      throw new Error("The saved agent session belongs to a different harness, working folder or launch command. Start a new conversation; Capsule will not resume it in another workspace.");
    }
    // A model asked for at spawn time wins over the preset's own choice.
    if (input.model && !input.resume && !native && !preset?.directCommand) {
      const flag = args.indexOf("--model");
      if (flag >= 0) args[flag + 1] = input.model;
      else args.push("--model", input.model);
    }

    /*
     * Whatever the host wants this agent to be able to reach: Capsule's own
     * tools and the servers in the settings files. A native session takes
     * what its own session API accepts and ignores the rest.
     */
    const offer = typeof this.mcpServers === "function" ? this.mcpServers(input) : { servers: this.mcpServers, dispose: () => {} };
    const options = {
      command: this.executable(command.command, input.harnessId),
      ...(preset ? { name: preset.name } : {}),
      args,
      cwd,
      ...(env ? { env } : {}),
      ...(offer.servers.length > 0 && !preset?.withheld?.servers ? { mcpServers: offer.servers } : {}),
      ...(preset?.withheld ? { withheld: preset.withheld } : {}),
      ...(preset?.ownServersWin ? { ownServersWin: true as const } : {}),
      ...(input.projectConfig ? { projectConfig: input.projectConfig } : {}),
      ...(input.ruling ? { ruling: input.ruling } : {}),
    };
    const session = native
      ? this.nativeSession!({ ...options, protocol: native.protocol, model: input.resume ? undefined : input.model })
      : new DirectAcpSession(options);

    const key = directSessionKey(input.harnessId, `${Date.now().toString(36)}${this.counter++}`, native?.protocol);
    this.mcpDisposers.set(key, offer.dispose);
    this.wire(key, session);
    // Track ownership before the handshake: Quit must also close a process
    // that has started but has not answered initialize/session-new yet.
    this.sessions.set(key, session);
    this.harnessBySession.set(key, input.harnessId);
    let configuration = input.resume?.configuration;
    try {
      await session.start(input.resume?.sessionId);
      if (this.closing) throw new Error("The direct agent host is shutting down.");
      if (configuration) configuration = await this.applyConfiguration(session, configuration);
      // Local adapters have different launch flags. Their reported protocol
      // selector is authoritative; never invent a --model CLI argument.
      if (!native && preset?.directCommand && input.model && !input.resume) {
        const option = session.reportedCapabilities?.configOptions.find((item) => item.type !== "boolean" && item.category === "model")
          ?? session.reportedCapabilities?.configOptions.find((item) => item.type !== "boolean" && item.id === "model");
        if (!option) throw new Error("This agent does not report a mutable model option. Start it with its default model or update its adapter.");
        await session.setConfig(option.id, input.model);
      }
    } catch (error) {
      await this.closeAcp(key);
      throw error;
    }

    return {
      sessionKey: key,
      usedSlashCommand: false,
      command: [command.command, ...args].join(" "),
      directSession: { sessionId: session.sessionId!, harnessId: input.harnessId, cwd, launchSignature,
        ...(configuration ? { configuration } : {}) },
    };
  }

  /** Put saved controls on a running session, e.g. a fresh one after edit-from-here. Returns what it accepted. */
  async reapplyConfiguration(sessionKey: string, configuration: Record<string, string | boolean>): Promise<Record<string, string | boolean>> {
    const session = this.sessions.get(sessionKey);
    if (!session) throw new Error("That agent is no longer running. Start it again.");
    return this.applyConfiguration(session, configuration);
  }

  /*
   * Model first: it determines which reasoning settings are valid. A setting
   * the agent no longer accepts (a model an upgrade removed, a mode it stopped
   * reporting) is skipped, not fatal: failing here failed every later resume
   * and the thread could never continue. Skipped keys leave the saved set.
   */
  private async applyConfiguration(session: DirectAgentSession, configuration: Record<string, string | boolean>): Promise<Record<string, string | boolean>> {
    const entries = Object.entries(configuration);
    if (entries.length > 128) throw new Error("Too many saved agent settings. Start a new conversation.");
    const modelId = session.reportedCapabilities?.configOptions.find((option) => option.category === "model")?.id ?? "model";
    entries.sort(([a], [b]) => Number(b === modelId) - Number(a === modelId));
    const kept: Record<string, string | boolean> = {};
    for (const [configId, value] of entries) {
      try {
        await session.setConfig(configId, value);
        kept[configId] = value;
      } catch (error) {
        if (this.closing) throw new Error("The direct agent host is shutting down.");
        // Still accepted, once someone signs in. Skipped, the choice would be lost.
        if (error instanceof AgentAuthRequiredError) throw error;
      }
    }
    return kept;
  }

  /** Send a turn. The reply arrives through `onAcpReply`, as the Gateway's does. */
  /*
   * Returns how the turn ended. The caller decides what that means for the
   * run: a prompt that resolves has not necessarily produced an answer.
   */
  async send(sessionKey: string, prompt: string | AgentPromptBlock[], goal?: { objective: string }, relayed?: boolean): Promise<{ stopReason?: string }> {
    const session = this.sessions.get(sessionKey);
    if (!session) throw new Error("That agent is no longer running. Start it again.");
    if (session.busy) throw new Error("This agent already has an active turn. Stop it or wait before sending again.");
    if (goal && !session.clearGoal) throw new Error("This agent doesn't keep goals.");
    try {
      return await session.prompt(typeof prompt === "string" ? wellFormed(prompt) : prompt.map((block) => block.type === "text" ? { ...block, text: wellFormed(block.text) } : block), goal && { objective: wellFormed(goal.objective) }, relayed);
    } finally {
      this.emitter.emit("acp-reply", { sessionKey, done: true });
    }
  }

  /** Take back a goal a running agent still holds. An agent that is not running has nothing to work with. */
  async clearGoal(sessionKey: string, keep = false): Promise<void> {
    const session = this.sessions.get(sessionKey);
    if (session?.running && !session.busy) await session.clearGoal?.(keep);
  }

  canSteer(sessionKey: string): boolean {
    const session = this.sessions.get(sessionKey);
    return Boolean(session?.running && session.busy && session.steer);
  }

  async steerAcp(sessionKey: string, instruction: string): Promise<void> {
    const session = this.sessions.get(sessionKey);
    if (!session?.running || !session.steer) throw new Error("This agent cannot take a message during its turn. Stop the turn or wait, then send a follow-up.");
    await session.steer(wellFormed(instruction));
  }

  async cancelAcp(sessionKey: string, _runId?: string): Promise<void> {
    // What was under way ends with the turn. A call that never says so would count as work for good.
    this.openCalls.delete(sessionKey);
    this.forgetLaunches(sessionKey);
    await this.sessions.get(sessionKey)?.cancel();
  }

  async closeAcp(sessionKey: string): Promise<void> {
    const session = this.sessions.get(sessionKey);
    this.mcpDisposers.get(sessionKey)?.();
    this.mcpDisposers.delete(sessionKey);
    try {
      await session?.close();
      this.sessions.delete(sessionKey);
      this.openCalls.delete(sessionKey);
      this.launches.delete(sessionKey);
      this.harnessBySession.delete(sessionKey);
    } finally {
      // A failed process cleanup must not keep a closed source's quota visible.
      if (session && "reportedSubscriptionUsage" in session) {
        this.emitter.emit("activity", { type: "subscription-usage", sessionKey });
      }
    }
  }

  closeAll(): Promise<void> {
    this.closing ??= this.closeOwnedSessions();
    return this.closing;
  }

  private async closeOwnedSessions(): Promise<void> {
    const keys = [...this.sessions.keys()];
    for (const stop of this.questions.keys()) stop.abort();
    await Promise.allSettled(this.questions.values());
    const results = await Promise.allSettled([...keys.map((key) => this.closeAcp(key)), ...[...this.signIns.keys()].map((id) => this.cancelSignIn(id)), ...[...this.endingSignIns].map((session) => this.endSignIn(session)), ...[...this.discoveries].map(async (session) => {
      await session.close(); this.discoveries.delete(session);
    })]);
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length) throw new AggregateError(failures.map((result) => result.reason), "Some agent processes could not close.");
  }

  async statusAcp(sessionKey: string): Promise<{ text: string; parsed: ReturnType<typeof parseAcpStatus> }> {
    const session = this.sessions.get(sessionKey);
    const harnessId = this.harnessBySession.get(sessionKey);
    const text = session?.running
      ? `backend: direct\nstate: ${session.busy ? "running" : "idle"}\nmode: persistent${harnessId ? `\nbackend-agent: ${harnessId}` : ""}`
      : "state: closed";
    /*
     * The agent named its models when the session opened, so hand them over —
     * the composer's picker reads exactly this. Parsing them back out of the
     * text above would be inventing a format to immediately re-read.
     */
    const models = session?.models;
    return {
      text,
      parsed: {
        ...parseAcpStatus(text),
        reported: session?.reportedCapabilities,
        configOptions: session?.reportedCapabilities?.configOptions,
        contextUsage: session?.reportedContext,
        availableCommands: session?.reportedCommands,
        ...(session?.backgroundList?.length ? { background: [...session.backgroundList] } : {}),
        ...(session?.subagentsAtWork ? { subagentsAtWork: session.subagentsAtWork } : {}),
        ...(models ? { models, ...(models.currentModelId ? { model: models.currentModelId } : {}) } : {}),
      },
    };
  }

  async doctorAcp(sessionKey: string): Promise<string> {
    const session = this.sessions.get(sessionKey);
    return session?.running
      ? "Direct mode: the agent is running on this computer and answering."
      : "Direct mode: no agent is running for this thread.";
  }

  /** Map only model/mode categories; permission profiles are not interchangeable. */
  async setAcpOption(sessionKey: string, key: HarnessOptionKey, value: string): Promise<string> {
    const session = this.sessions.get(sessionKey);
    if (!session?.running) throw new Error("That agent is no longer running. Start it again.");
    if (key !== "model" && key !== "mode") throw new Error(`Direct mode does not map ${key} to an agent setting. Use the exact reported option in Agent settings.`);
    const option = session.reportedCapabilities?.configOptions.find((item) => item.type !== "boolean" && (item.category === key || item.id === key));
    if (!option) throw new Error(`This agent does not report a mutable ${key} option. Start it again with the desired CLI configuration.`);
    await this.setConfig(sessionKey, option.id, value);
    return `Updated ${option.name}.`;
  }

  async setConfig(sessionKey: string, configId: string, value: string | boolean): Promise<void> {
    await this.whenIdle(sessionKey);
    const session = this.sessions.get(sessionKey);
    if (!session) throw new Error("That agent is no longer running. Start it again.");
    if (session.busy) throw new Error("Wait for this turn to finish before changing agent settings.");
    await session.setConfig(configId, value);
  }

  /** Whether this name, in a request from the agent, means the server it was offered rather than one of its own. */
  usesOfferedServer(sessionKey: string, name: string): boolean {
    return !this.sessions.get(sessionKey)?.unusedServers?.includes(name);
  }

  /** Have an agent that judges its own actions ask about each one again, now. False when it can change only between turns. */
  async tighten(sessionKey: string): Promise<boolean> {
    const session = this.sessions.get(sessionKey);
    if (!session?.tighten) return false;
    await session.tighten();
    return true;
  }

  /** Calls an agent started and has not finished. One still open after the turn is running in the background. */
  private trackCall(key: string, tool: Parameters<DirectAcpEvents["tool"]>[0]): void {
    if (!tool.toolCallId) return;
    const open = this.openCalls.get(key) ?? new Set<string>();
    this.openCalls.set(key, open);
    // A delegated background task is answered at once, while it goes on. Unless the agent says when it ends, or reports on it, assume it has not.
    if (tool.delegation?.background && this.sessions.get(key)?.backgroundTasks === undefined) {
      open.add(`background:${tool.toolCallId}`);
      const launches = this.launches.get(key) ?? new Map<string, string>();
      this.launches.set(key, launches);
      if (launches.size < 1024) launches.set(tool.toolCallId, tool.delegation.title ?? "Subagent");
    }
    if (/^(?:pending|in_progress)$/u.test(tool.status ?? "")) { if (open.size < 1024) open.add(tool.toolCallId); }
    else if (tool.status) {
      open.delete(tool.toolCallId);
      // One that could not begin, or said it has ended, leaves nothing behind.
      if (tool.status === "failed" || tool.delegation?.finished) {
        open.delete(`background:${tool.toolCallId}`);
        if (this.launches.get(key)?.delete(tool.toolCallId)) this.emitter.emit("activity", { type: "configuration", sessionKey: key });
      } else if (this.launches.get(key)?.has(tool.toolCallId)) this.emitter.emit("activity", { type: "configuration", sessionKey: key });
    }
  }

  private forgetLaunches(key: string): void {
    if (this.launches.delete(key)) this.emitter.emit("activity", { type: "configuration", sessionKey: key });
  }

  private wire(key: string, session: DirectAgentSession): void {
    session.on("subscription-usage", () => this.emitter.emit("activity", { type: "subscription-usage", sessionKey: key }));
    session.on("configuration", () => this.emitter.emit("activity", { type: "configuration", sessionKey: key }));
    session.on("message-end", () => this.emitter.emit("acp-reply", { sessionKey: key, done: true }));
    session.on("text-withdrawn", () => this.emitter.emit("activity", { type: "text-withdrawn", sessionKey: key }));
    session.on("usage", (usage) => this.emitter.emit("activity", { type: "usage", sessionKey: key, usage }));
    session.on("tool", (tool) => {
      this.trackCall(key, tool);
      this.emitter.emit("activity", { type: "tool", sessionKey: key, tool });
    });
    session.on("call-ended", ({ toolCallId }) => { this.openCalls.get(key)?.delete(toolCallId); });
    session.on("plan", (plan) => this.emitter.emit("activity", { type: "plan", sessionKey: key, plan }));
    session.on("goal", (goal) => this.emitter.emit("activity", { type: "goal", sessionKey: key, goal }));
    session.on("compaction", (compaction) => this.emitter.emit("activity", { type: "compaction", sessionKey: key, compaction }));
    session.on("notice", (notice) => this.emitter.emit("activity", { type: "notice", sessionKey: key, notice }));
    session.on("suggestion", ({ text }) => this.emitter.emit("activity", { type: "suggestion", sessionKey: key, text }));
    session.on("unread", ({ texts }) => this.emitter.emit("activity", { type: "unread", sessionKey: key, texts }));
    session.on("steers", (report) => this.emitter.emit("activity", { type: "steers", sessionKey: key, ...report }));
    session.on("wake", (wake) => {
      const over = () => { if (this.wakes.get(key) === ended) this.wakes.delete(key); };
      const ended: Promise<void> = wake.finished.then(over, over);
      this.wakes.set(key, ended);
      const open = this.openCalls.get(key);
      for (const id of open ?? []) if (id.startsWith("background:")) open!.delete(id);
      this.forgetLaunches(key);
      // Nobody listening still lets the agent finish; its turn is simply not recorded.
      if (!this.emitter.emit("activity", { type: "wake", sessionKey: key, wake })) wake.finished.catch(() => undefined);
    });
    session.on("permission", (request) => {
      if (!this.emitter.emit("activity", { type: "permission", sessionKey: key, request })) request.cancel();
    });
    session.on("text", ({ text, thought }) => {
      // A thought is shown as it streams but is not part of the reply, so it
      // does not get folded into the message the turn produced.
      this.emitter.emit("acp-reply", { sessionKey: key, text, control: thought });
    });
    session.on("exit", ({ stderr }) => {
      this.mcpDisposers.get(key)?.();
      this.mcpDisposers.delete(key);
      const harnessId = this.harnessBySession.get(key);
      this.sessions.delete(key);
      this.openCalls.delete(key);
      this.launches.delete(key);
      this.harnessBySession.delete(key);
      this.emitter.emit("activity", { type: "exit", sessionKey: key });
      if ("reportedSubscriptionUsage" in session) {
        this.emitter.emit("activity", { type: "subscription-usage", sessionKey: key });
      }
      // One sentence: the line that says what broke and, where known, what to do.
      const detail = readCliError(stderr);
      const label = PRESET_HARNESSES.find((preset) => preset.id === harnessId)?.name ?? "The agent";
      this.emitter.emit("acp-reply", {
        sessionKey: key,
        text: detail ? `\n${explainDirectFailure(detail, label)}` : undefined,
        done: true,
      });
    });
  }
}
