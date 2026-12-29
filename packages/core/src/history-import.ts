import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { directLaunchSignature } from "@capsule/acp";
import type { CapsuleRepositories } from "@capsule/database";
import { createSessionRecord, titleFromPrompt } from "@capsule/sessions";
import {
  IMPORT_AGENT_IDS,
  createId,
  importContinuation,
  nowIso,
  type ChatMessage,
  type ImportAgentId,
  type ImportListing,
  type ImportSessionInput,
  type ImportableSession,
  type Project,
  type ReportedContextUsage,
  type Session,
} from "@capsule/shared";
import { historyLines } from "./history-lines.js";
import { HISTORY_SOURCES, type HistorySource, type ParsedHistory } from "./history-parsers.js";

/** What the engine lends history import. */
export interface HistoryImportHost {
  repos: CapsuleRepositories;
  env: NodeJS.ProcessEnv;
  assertWorkAllowed(): void;
  requireProject(id: string): Project;
  /** The route a new thread on this agent would take right now. */
  route(agent: ImportAgentId): "direct" | "gateway" | "mock";
  permissionProfile(project: Project): Session["permissionProfile"];
  emit(command: "sessions-updated"): void;
  log(message: string): void;
}

/**
 * Reads coding agents' own session histories for a project folder and turns
 * one into a Capsule thread. The agent's files are only ever read.
 */
export class HistoryImport {
  /** What the list last read from each file, so opening it again reads only what changed. */
  private readonly listed = new Map<string, { mtimeMs: number; size: number; history?: ParsedHistory }>();

  constructor(private readonly host: HistoryImportHost) {}

  async list(projectId: string): Promise<ImportListing> {
    const cwd = this.folder(this.host.requireProject(projectId));
    const imported = this.importedIds(projectId);
    const sessions: ImportableSession[] = [];
    const sources = await Promise.all(IMPORT_AGENT_IDS.map(async (agent) => {
      const source = HISTORY_SOURCES[agent];
      const root = source.root(this.host.env);
      if (!cwd || !existsSync(root)) return { agent, found: existsSync(root) };
      const { histories, unreadable } = await this.read(source, root, cwd);
      for (const parsed of histories) {
        const firstPrompt = parsed.turns[0]!.prompt;
        sessions.push({
          agent,
          nativeSessionId: parsed.nativeSessionId,
          cwd: parsed.cwd,
          title: parsed.title?.trim() || titleFromPrompt(firstPrompt),
          firstPrompt: firstPrompt.slice(0, 280),
          turnCount: parsed.turnCount,
          lastActivity: parsed.lastActivity,
          ...this.continuation(agent, parsed),
          ...(parsed.archived ? { archived: true } : {}),
          ...(imported.has(`${agent}:${parsed.nativeSessionId}`) ? { importedAs: imported.get(`${agent}:${parsed.nativeSessionId}`) } : {}),
        });
      }
      return { agent, found: true, ...(unreadable ? { unreadable } : {}) };
    }));
    sessions.sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : -1));
    return { sessions, sources };
  }

  /** Import one session as a thread. Importing it again opens the thread made the first time. */
  async import(input: ImportSessionInput): Promise<Session> {
    this.host.assertWorkAllowed();
    const project = this.host.requireProject(input.projectId);
    const cwd = this.folder(project);
    if (!cwd) throw new Error("Attach a folder to this project first. Sessions are matched to the folder they ran in.");
    const existing = this.importedIds(project.id).get(`${input.agent}:${input.nativeSessionId}`);
    if (existing) return this.host.repos.getSession(existing)!;
    const source = HISTORY_SOURCES[input.agent];
    const parsed = (await this.read(source, source.root(this.host.env), cwd, input.nativeSessionId)).histories[0];
    if (!parsed) throw new Error("That session is no longer in the agent's history for this folder.");

    const { continuation, reason } = this.continuation(input.agent, parsed);
    const launchSignature = directLaunchSignature(input.agent);
    const session = createSessionRecord(project, {
      projectId: project.id,
      title: parsed.title?.trim() || titleFromPrompt(parsed.turns[0]!.prompt),
      mode: "code",
      workspaceMode: "local",
    }, input.agent);
    session.harnessId = input.agent;
    session.permissionProfile = this.host.permissionProfile(project);
    const resumes = continuation === "resume" && launchSignature !== undefined;
    const context = resumes ? this.context(input.agent, parsed.context) : undefined;
    if (resumes) {
      session.directSession = { sessionId: parsed.nativeSessionId, harnessId: input.agent, cwd, launchSignature };
      session.carryOver = { route: "direct" };
    } else {
      session.carryOver = { replayTranscript: true };
    }
    session.origin = {
      kind: "import",
      agent: input.agent,
      nativeSessionId: parsed.nativeSessionId,
      continuation: resumes ? "resume" : "replay",
      ...(resumes ? {} : { reason: reason ?? "This agent has no direct mode to reopen the session in." }),
      importedAt: nowIso(),
      ...(context ? { context } : {}),
    };
    this.host.repos.insertSession(session);
    for (const message of transcript(session.id, parsed)) this.host.repos.insertMessage(message);
    this.host.log(`Imported a ${input.agent} session (${parsed.turns.length} turn${parsed.turns.length === 1 ? "" : "s"}) into ${session.id}.`);
    this.host.emit("sessions-updated");
    return this.host.repos.getSession(session.id) ?? session;
  }

  private continuation(agent: ImportAgentId, parsed: ParsedHistory): ReturnType<typeof importContinuation> {
    const decision = importContinuation(this.host.route(agent));
    return parsed.archived && decision.continuation === "resume" ? { continuation: "replay", reason: "The agent has archived this session, so it cannot be reopened." } : decision;
  }

  /** Claude Code's log has no limit, so it is the one Claude last reported for that model. Without one, or past it, how full it is stays unknown. */
  private context(agent: ImportAgentId, held: ParsedHistory["context"]): ReportedContextUsage | undefined {
    const size = held?.size ?? (held?.model ? this.host.repos.lastContextSize(agent, held.model) : undefined);
    return held && size && held.used <= size ? { source: "agent", used: held.used, size } : undefined;
  }

  private folder(project: Project): string | undefined {
    return project.workingDirectory ? path.resolve(project.workingDirectory) : undefined;
  }

  private importedIds(projectId: string): Map<string, string> {
    const ids = new Map<string, string>();
    for (const session of this.host.repos.listSessions(projectId)) {
      if (session.origin?.kind === "import") ids.set(`${session.origin.agent}:${session.origin.nativeSessionId}`, session.id);
    }
    return ids;
  }

  private async read(source: HistorySource, root: string, cwd: string, only?: string): Promise<{ histories: ParsedHistory[]; unreadable: number }> {
    const files = (await source.files(root, cwd).catch(() => [])).filter((file) => !only || path.basename(file).includes(only));
    const parsed: ParsedHistory[] = [];
    let unreadable = 0;
    for (const file of files) {
      let history: ParsedHistory | undefined;
      try {
        history = only ? await this.parse(source, file, false) : await this.brief(source, file);
      } catch (error) {
        unreadable++;
        this.host.log(`Could not read ${path.basename(file)}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      if (!history || history.cwd !== cwd || (only && history.nativeSessionId !== only)) continue;
      if (history.skipped) this.host.log(`Skipped ${history.skipped} unreadable line${history.skipped === 1 ? "" : "s"} in ${path.basename(file)}.`);
      parsed.push(history);
    }
    return { histories: parsed, unreadable };
  }

  private async brief(source: HistorySource, file: string): Promise<ParsedHistory | undefined> {
    const { mtimeMs, size } = await stat(file);
    const known = this.listed.get(file);
    if (known && known.mtimeMs === mtimeMs && known.size === size) return known.history;
    const history = await this.parse(source, file, true);
    this.listed.set(file, { mtimeMs, size, history });
    return history;
  }

  private async parse(source: HistorySource, file: string, brief: boolean): Promise<ParsedHistory | undefined> {
    const reader = source.reader(file, brief);
    for await (const line of historyLines(file)) reader.line(line);
    return reader.result();
  }
}

/** Prompts and final replies, timestamped in order so the thread reads as it happened. */
function transcript(sessionId: string, parsed: ParsedHistory): ChatMessage[] {
  const messages: ChatMessage[] = [];
  let previous = 0;
  const next = (at: string | undefined) => {
    const parsedAt = at ? Date.parse(at) : Number.NaN;
    previous = Math.max(Number.isFinite(parsedAt) ? parsedAt : previous + 1, previous + 1);
    return new Date(previous).toISOString();
  };
  for (const turn of parsed.turns) {
    messages.push({ id: createId("msg"), sessionId, role: "user", content: turn.prompt, createdAt: next(turn.at) });
    if (turn.reply) messages.push({ id: createId("msg"), sessionId, role: "assistant", content: turn.reply, createdAt: next(undefined) });
  }
  return messages;
}
