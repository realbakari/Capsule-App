import type {
  ProjectNote,
  Team,
  TeamMessage,
  TeamTask,
  MessageAttachment,
  ChannelPost,
  ThreadGroup,
  Agent,
  ApprovalRequest,
  Artifact,
  ChatMessage,
  ExecutionContract,
  HarnessSessionState,
  AcpMode,
  PolicyDecision,
  PolicyRule,
  RedoPoint,
  Project,
  Run,
  RunEvent,
  SearchResults,
  Session,
  Skill,
  Workspace,
} from "@capsule/shared";
import { clearToolOutput, findTerm, isHarnessId, isTurnMode, messageWords, promptStart, readPendingStart, readToolPictures, TextBudget, REPLY_BYTE_LIMIT } from "@capsule/shared";

const runTurnMode = (value: unknown) => isTurnMode(value) ? value : undefined;
import type { CapsuleDatabase } from "./database.js";
import { indexQuery } from "./message-search.js";
import { copyTranscript, parkRows, splitTranscript, unparkRows, type CopyTranscriptOptions, type TranscriptRows, type TranscriptSplit } from "./transcript-rows.js";

/** A restore as stored: what Redo needs to put the thread back. */
export interface RestorePointRecord extends RedoPoint {
  /** Snapshot of the folder just before the restore, under the thread's checkpoint refs. */
  filesRef?: string;
  filesCwd?: string;
  parkedRows: Partial<TranscriptRows>;
  /** The agent session the restore dropped. */
  agentBefore?: Pick<Session, "openclawSessionKey" | "directSession" | "harnessState" | "carryOver">;
}

/** A project as the named parameters its statements bind. */
function projectParameters(project: Project) {
  return {
    ...project,
    description: project.description ?? null,
    workingDirectory: project.workingDirectory ?? null,
    extraFolders: JSON.stringify(project.extraFolders ?? []),
    actions: JSON.stringify(project.actions ?? []),
    iconPath: project.iconPath ?? null,
    defaultAgentId: project.defaultAgentId ?? null,
    defaultWorkspaceMode: project.defaultWorkspaceMode ?? null,
    defaultWorktreeBaseRef: project.defaultWorktreeBaseRef ?? null,
    checkedBy: project.checkedBy ?? null,
    defaultSkillIds: JSON.stringify(project.defaultSkillIds),
  };
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** What a request asked for. Where that is lost, nobody can tell what allowing it would do, so it can only be denied. */
function approvalDetails(value: string): NonNullable<ApprovalRequest["details"]> {
  const details = parseJson<ApprovalRequest["details"] | null>(value, undefined);
  return details && typeof details === "object" ? details : { locations: [], truncated: true, canApproveOnce: false, insists: true, unreadable: true };
}

function optional(value: string | undefined | null): string | null {
  return value ? value : null;
}

function sessionParams(session: Session) {
  return {
    id: session.id,
    workspaceId: session.workspaceId,
    projectId: session.projectId,
    agentId: session.agentId,
    title: session.title,
    mode: session.mode,
    state: session.state,
    openclawSessionKey: session.openclawSessionKey ?? null,
    harnessId: optional(session.harnessId),
    harnessState: optional(session.harnessState),
    acpMode: optional(session.acpMode),
    permissionProfile: optional(session.permissionProfile),
    modelOverride: optional(session.modelOverride),
    directSession: session.directSession ? JSON.stringify(session.directSession) : null,
    carryOver: session.carryOver ? JSON.stringify(session.carryOver) : null,
    pendingStart: session.pendingStart ? JSON.stringify(session.pendingStart) : null,
    doneAt: session.doneAt ?? null,
    forkedFrom: session.forkedFrom ? JSON.stringify(session.forkedFrom) : null,
    groupId: session.groupId ?? null,
    origin: session.origin ? JSON.stringify(session.origin) : null,
    pinned: session.pinned ? 1 : 0,
    pinOrder: session.pinOrder ?? null,
    workingDirectory: session.workingDirectory ?? null,
    workspaceMode: session.workspaceMode ?? "local",
    worktreeBranch: session.worktreeBranch ?? null,
    turnMode: session.turnMode ?? null,
    worktreeBaseRef: session.worktreeBaseRef ?? null,
    profileId: session.profileId ?? null,
    automationId: session.automationId ?? null,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function readTags(value: string | null | undefined): string[] | undefined {
  const tags = parseJson<unknown>(value, undefined);
  return Array.isArray(tags) && tags.length ? tags.filter((tag): tag is string => typeof tag === "string") : undefined;
}

type SessionRow = Omit<Session, "directSession" | "carryOver" | "pendingStart" | "doneAt" | "forkedFrom" | "groupId" | "origin" | "pullRequest" | "paused" | "goal" | "tags"> & {
  goal?: string | null;
  tags?: string | null;
  groupId?: string | null;
  pullRequest?: string | null;
  paused?: string | null;
  origin?: string | null;
  directSession?: string | null;
  carryOver?: string | null;
  pendingStart?: string | null;
  doneAt?: string | null;
  forkedFrom?: string | null;
};

function normalizeSession(row: SessionRow): Session {
  const harnessId = isHarnessId(row.harnessId)
    ? row.harnessId
    : isHarnessId(row.agentId)
      ? row.agentId
      : undefined;
  return {
    ...row,
    harnessId,
    harnessState: (row.harnessState || undefined) as HarnessSessionState | undefined,
    acpMode: (row.acpMode || undefined) as AcpMode | undefined,
    permissionProfile: row.permissionProfile || undefined,
    modelOverride: row.modelOverride || undefined,
    profileId: row.profileId || undefined,
    automationId: row.automationId || undefined,
    directSession: parseJson<Session["directSession"]>(row.directSession, undefined),
    carryOver: parseJson<Session["carryOver"]>(row.carryOver, undefined),
    pendingStart: readPendingStart(row.pendingStart),
    doneAt: row.doneAt || undefined,
    forkedFrom: parseJson<Session["forkedFrom"]>(row.forkedFrom, undefined),
    groupId: row.groupId || undefined,
    origin: parseJson<Session["origin"]>(row.origin, undefined),
    pullRequest: parseJson<Session["pullRequest"]>(row.pullRequest, undefined),
    paused: parseJson<Session["paused"]>(row.paused, undefined),
    goal: parseJson<Session["goal"]>(row.goal, undefined),
    tags: readTags(row.tags),
    pinned: Boolean(row.pinned),
    pinOrder: typeof row.pinOrder === "number" ? row.pinOrder : undefined,
    openclawSessionKey: row.openclawSessionKey || undefined,
    workingDirectory: row.workingDirectory || undefined,
    workspaceMode: row.workspaceMode === "worktree" ? "worktree" : "local",
    worktreeBranch: row.worktreeBranch || undefined,
    turnMode: isTurnMode(row.turnMode) ? row.turnMode : undefined,
    lastViewedAt: row.lastViewedAt || undefined,
    settledAt: row.settledAt || undefined,
    snoozedUntil: row.snoozedUntil || undefined,
    muted: Boolean(row.muted) || undefined,
    worktreeBaseRef: row.worktreeBaseRef || undefined,
  };
}

const SESSION_COLUMNS = `id, workspace_id AS workspaceId, project_id AS projectId, agent_id AS agentId,
                title, mode, state, openclaw_session_key AS openclawSessionKey,
                harness_id AS harnessId, harness_state AS harnessState, acp_mode AS acpMode,
                permission_profile AS permissionProfile, model_override AS modelOverride,
                pinned, pin_order AS pinOrder, working_directory AS workingDirectory, workspace_mode AS workspaceMode,
                worktree_branch AS worktreeBranch, worktree_base_ref AS worktreeBaseRef, direct_session AS directSession, carry_over AS carryOver,
                pending_start AS pendingStart, done_at AS doneAt, forked_from AS forkedFrom, turn_mode AS turnMode, group_id AS groupId, origin, pull_request AS pullRequest, paused, goal, tags,
                profile_id AS profileId, automation_id AS automationId, created_at AS createdAt, updated_at AS updatedAt,
                last_viewed_at AS lastViewedAt, settled_at AS settledAt, snoozed_until AS snoozedUntil, muted`;
const SESSION_ORDER = "ORDER BY pinned DESC, COALESCE(pin_order, 2147483647) ASC, updated_at DESC";

/** What an agent runs beside its replies, and what stopped with it and has not been told to it yet. */
export interface BackgroundWorkRecord { running: string[]; stopped: string[] }

export type RunOutline = Pick<Run, "id" | "status" | "agentId" | "contractId" | "prompt" | "createdAt">;

export class CapsuleRepositories {
  constructor(private readonly db: CapsuleDatabase) {}

  getSetting(key: string): string | undefined {
    const row = this.db.sqlite
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string; } | undefined;
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    this.db.sqlite
      .prepare(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  deleteSetting(key: string): void {
    this.db.sqlite.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  /** Keys under a prefix, e.g. every conversation's stored follow-ups. */
  listSettingKeys(prefix: string): string[] {
    const rows = this.db.sqlite
      .prepare("SELECT key FROM settings WHERE substr(key, 1, ?) = ?")
      .all(prefix.length, prefix) as Array<{ key: string }>;
    return rows.map((row) => row.key);
  }

  insertWorkspace(workspace: Workspace): void {
    this.db.sqlite
      .prepare(
        "INSERT INTO workspaces (id, name, created_at, updated_at) VALUES (@id, @name, @createdAt, @updatedAt)",
      )
      .run(workspace);
  }

  listWorkspaces(): Workspace[] {
    return this.db.sqlite
      .prepare("SELECT id, name, created_at AS createdAt, updated_at AS updatedAt FROM workspaces")
      .all() as Workspace[];
  }

  insertProject(project: Project): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO projects (
          id, workspace_id, name, description, working_directory, extra_folders, project_actions, icon_path, default_agent_id,
          default_skill_ids, default_mode, default_workspace_mode, default_worktree_base_ref, checked_by, created_at, updated_at
        ) VALUES (
          @id, @workspaceId, @name, @description, @workingDirectory, @extraFolders, @actions, @iconPath, @defaultAgentId,
          @defaultSkillIds, @defaultMode, @defaultWorkspaceMode, @defaultWorktreeBaseRef, @checkedBy, @createdAt, @updatedAt
        )`,
      )
      .run(projectParameters(project));
  }

  listProjects(): Project[] {
    const rows = this.db.sqlite
      .prepare(
        `SELECT id, workspace_id AS workspaceId, name, description, working_directory AS workingDirectory,
                extra_folders AS extraFolders, project_actions AS actions, icon_path AS iconPath,
                default_agent_id AS defaultAgentId,
                default_skill_ids AS defaultSkillIds, default_mode AS defaultMode,
                default_workspace_mode AS defaultWorkspaceMode,
                default_worktree_base_ref AS defaultWorktreeBaseRef, checked_by AS checkedBy,
                created_at AS createdAt, updated_at AS updatedAt
         FROM projects ORDER BY sort_order IS NOT NULL, sort_order, created_at DESC, rowid DESC`,
      )
      .all() as Array<
      Omit<Project, "defaultSkillIds" | "extraFolders" | "actions"> & {
        defaultSkillIds: string;
        extraFolders: string;
        actions: string;
      }
    >;
    return rows.map((row) => {
      const extraFolders = parseJson<string[]>(row.extraFolders, []);
      const actions = parseJson<Project["actions"]>(row.actions, []);
      return {
        ...row,
        description: row.description || undefined,
        workingDirectory: row.workingDirectory || undefined,
        extraFolders: extraFolders.length > 0 ? extraFolders : undefined,
        actions: actions && actions.length > 0 ? actions : undefined,
        iconPath: row.iconPath || undefined,
        defaultAgentId: row.defaultAgentId || undefined,
        defaultWorkspaceMode: row.defaultWorkspaceMode || undefined,
        defaultWorktreeBaseRef: row.defaultWorktreeBaseRef || undefined,
        checkedBy: row.checkedBy || undefined,
        defaultSkillIds: parseJson<string[]>(row.defaultSkillIds, []),
      };
    });
  }

  getProject(id: string): Project | undefined {
    return this.listProjects().find((project) => project.id === id);
  }

  updateProject(project: Project): void {
    this.db.sqlite
      .prepare(
        `UPDATE projects SET name = @name, description = @description, working_directory = @workingDirectory,
         extra_folders = @extraFolders, project_actions = @actions, icon_path = @iconPath,
         default_agent_id = @defaultAgentId,
         default_skill_ids = @defaultSkillIds, default_mode = @defaultMode,
         default_workspace_mode = @defaultWorkspaceMode,
         default_worktree_base_ref = @defaultWorktreeBaseRef, checked_by = @checkedBy,
         updated_at = @updatedAt WHERE id = @id`,
      )
      .run(projectParameters(project));
  }

  insertSession(session: Session): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO sessions (
          id, workspace_id, project_id, agent_id, title, mode, state,
          openclaw_session_key, harness_id, harness_state, acp_mode,
          permission_profile, model_override, pinned, pin_order, working_directory, workspace_mode,
          worktree_branch, worktree_base_ref, direct_session, carry_over, pending_start, done_at, forked_from, turn_mode, group_id, origin, profile_id, automation_id, created_at, updated_at
        ) VALUES (
          @id, @workspaceId, @projectId, @agentId, @title, @mode, @state,
          @openclawSessionKey, @harnessId, @harnessState, @acpMode,
          @permissionProfile, @modelOverride, @pinned, @pinOrder, @workingDirectory, @workspaceMode,
          @worktreeBranch, @worktreeBaseRef, @directSession, @carryOver, @pendingStart, @doneAt, @forkedFrom, @turnMode, @groupId, @origin, @profileId, @automationId, @createdAt, @updatedAt
        )`,
      )
      .run(sessionParams(session));
  }

  updateSession(session: Session): void {
    this.db.sqlite
      .prepare(
        `UPDATE sessions SET title = @title, agent_id = @agentId, mode = @mode, state = @state,
         openclaw_session_key = @openclawSessionKey, harness_id = @harnessId,
         harness_state = @harnessState, acp_mode = @acpMode,
         permission_profile = @permissionProfile, model_override = @modelOverride,
         pinned = @pinned, pin_order = @pinOrder, working_directory = @workingDirectory, workspace_mode = @workspaceMode,
         worktree_branch = @worktreeBranch, worktree_base_ref = @worktreeBaseRef, direct_session = @directSession, carry_over = @carryOver, forked_from = @forkedFrom, turn_mode = @turnMode, profile_id = @profileId, automation_id = @automationId, updated_at = @updatedAt WHERE id = @id`,
      )
      .run(sessionParams(session));
  }

  /**
   * A card's draft prompt and done mark, written on their own. Turns update
   * their thread from objects read seconds earlier; if those writes carried
   * these columns, a turn finishing could undo a card marked done meanwhile.
   */
  updateSessionBoard(session: Pick<Session, "id" | "pendingStart" | "doneAt" | "settledAt" | "snoozedUntil" | "updatedAt">): void {
    this.db.sqlite
      .prepare("UPDATE sessions SET pending_start = ?, done_at = ?, settled_at = ?, snoozed_until = ?, updated_at = ? WHERE id = ?")
      .run(session.pendingStart ? JSON.stringify(session.pendingStart) : null, session.doneAt ?? null, session.settledAt ?? null, session.snoozedUntil ?? null, session.updatedAt, session.id);
  }

  /** Written on its own: a turn finishing must not put back a reading it loaded earlier. */
  setSessionPullRequest(sessionId: string, pullRequest: Session["pullRequest"]): void {
    this.db.sqlite.prepare("UPDATE sessions SET pull_request = ? WHERE id = ?").run(pullRequest ? JSON.stringify(pullRequest) : null, sessionId);
  }

  setSessionTags(sessionId: string, tags: readonly string[]): void {
    this.db.sqlite.prepare("UPDATE sessions SET tags = ? WHERE id = ?").run(tags.length ? JSON.stringify(tags) : null, sessionId);
  }

  setSessionPaused(sessionId: string, paused: Session["paused"]): void {
    this.db.sqlite.prepare("UPDATE sessions SET paused = ? WHERE id = ?").run(paused ? JSON.stringify(paused) : null, sessionId);
  }

  setSessionGoal(sessionId: string, goal: Session["goal"]): void {
    this.db.sqlite.prepare("UPDATE sessions SET goal = ? WHERE id = ?").run(goal ? JSON.stringify(goal) : null, sessionId);
  }

  /**
   * A comparison's conversation and the comparison with it, so neither is read
   * without the other. The link is written once: turn updates never carry it.
   */
  insertCandidate(session: Session, group: ThreadGroup): void {
    this.transaction(() => { this.insertSession(session); this.insertThreadGroup(group); });
  }

  /** Written again as each of its conversations is made. */
  insertThreadGroup(group: ThreadGroup): void {
    this.db.sqlite
      .prepare("INSERT INTO thread_groups (id, project_id, kind, prompt, candidates, winner_session_id, decided_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET candidates = excluded.candidates")
      .run(group.id, group.projectId, group.kind, group.prompt, JSON.stringify(group.candidates), group.winnerSessionId ?? null, group.decidedAt ?? null, group.createdAt);
  }

  listThreadGroups(): ThreadGroup[] {
    const rows = this.db.sqlite
      .prepare(`SELECT id, project_id AS projectId, kind, prompt, candidates, winner_session_id AS winnerSessionId, decided_at AS decidedAt, created_at AS createdAt
        FROM thread_groups ORDER BY created_at DESC`)
      .all() as Array<Record<string, string | null>>;
    return rows.map((row) => ({
      id: row.id!,
      projectId: row.projectId!,
      kind: "best-of-n",
      prompt: row.prompt!,
      candidates: parseJson<ThreadGroup["candidates"]>(row.candidates, []),
      createdAt: row.createdAt!,
      ...(row.winnerSessionId ? { winnerSessionId: row.winnerSessionId } : {}),
      ...(row.decidedAt ? { decidedAt: row.decidedAt } : {}),
    }));
  }

  getThreadGroup(id: string): ThreadGroup | undefined {
    return this.listThreadGroups().find((group) => group.id === id);
  }

  /** The kept candidate, or none when the keep was undone. */
  setThreadGroupWinner(id: string, winnerSessionId: string | undefined, decidedAt: string | undefined): void {
    this.db.sqlite
      .prepare("UPDATE thread_groups SET winner_session_id = ?, decided_at = ? WHERE id = ?")
      .run(winnerSessionId ?? null, decidedAt ?? null, id);
  }

  listProjectNotes(projectId: string): ProjectNote[] {
    const rows = this.db.sqlite
      .prepare("SELECT id, project_id AS projectId, text, state, source, created_at AS createdAt, updated_at AS updatedAt FROM project_notes WHERE project_id = ? ORDER BY updated_at DESC, id")
      .all(projectId) as Array<Record<string, string | null>>;
    return rows.map((row) => {
      const from = parseJson<ProjectNote["from"]>(row.source, undefined);
      return {
        id: row.id!, projectId: row.projectId!, text: row.text!, state: row.state === "kept" ? "kept" : "suggested",
        ...(from ? { from } : {}), createdAt: row.createdAt!, updatedAt: row.updatedAt!,
      };
    });
  }

  saveProjectNote(note: ProjectNote): void {
    this.db.sqlite
      .prepare(`INSERT INTO project_notes (id, project_id, text, state, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET text = excluded.text, state = excluded.state, updated_at = excluded.updated_at`)
      .run(note.id, note.projectId, note.text, note.state, note.from ? JSON.stringify(note.from) : null, note.createdAt, note.updatedAt);
  }

  deleteProjectNote(id: string): void {
    this.db.sqlite.prepare("DELETE FROM project_notes WHERE id = ?").run(id);
  }

  listTeams(): Team[] {
    const rows = this.db.sqlite.prepare("SELECT body FROM teams ORDER BY created_at DESC, id").all() as Array<{ body: string }>;
    return rows.map((row) => parseJson<Team | undefined>(row.body, undefined)).filter((team): team is Team => Boolean(team));
  }

  /** A channel's members come from many projects, so it belongs to none. */
  saveTeam(team: Team): void {
    this.db.sqlite
      .prepare("INSERT INTO teams (id, project_id, body, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body")
      .run(team.id, team.projectId, JSON.stringify(team), team.createdAt);
  }

  deleteTeam(id: string): void {
    this.transaction(() => {
      this.db.sqlite.prepare("DELETE FROM team_messages WHERE team_id = ?").run(id);
      this.db.sqlite.prepare("DELETE FROM teams WHERE id = ?").run(id);
    });
  }

  appendTeamMessage(message: Omit<TeamMessage, "seq">): TeamMessage {
    const { lastInsertRowid } = this.db.sqlite
      .prepare("INSERT INTO team_messages (team_id, author, text, mentions, created_at, thread, task, run_id, files) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(message.teamId, message.from, message.text, JSON.stringify(message.mentions), message.createdAt, message.thread ?? null, message.task ? JSON.stringify(message.task) : null, message.runId ?? null, message.files ? JSON.stringify(message.files) : null);
    return { ...message, seq: Number(lastInsertRowid) };
  }

  saveTeamTask(teamId: string, seq: number, task: TeamTask): void {
    this.db.sqlite.prepare("UPDATE team_messages SET task = ? WHERE team_id = ? AND seq = ?").run(JSON.stringify(task), teamId, seq);
  }

  /** Authors, recipients and task owners identify members by name even after they leave. */
  teamMessageNames(teamId: string): string[] {
    return this.db.sqlite.prepare(`
      SELECT author FROM team_messages WHERE team_id = ?
      UNION SELECT value FROM team_messages, json_each(mentions) WHERE team_id = ?
      UNION SELECT json_extract(task, '$.owner') FROM team_messages
        WHERE team_id = ? AND task IS NOT NULL AND json_type(task, '$.owner') = 'text'
    `).pluck().all(teamId, teamId, teamId) as string[]; // Each arm selects one stored member name.
  }

  /** Where the files put with a channel's messages are. */
  listTeamFiles(teamId: string): string[] {
    return this.teamMessages("team_id = ? AND files IS NOT NULL", teamId).flatMap((message) => message.files ?? []).map((file) => file.path);
  }

  /** The newest `limit` messages after `after`, oldest first. */
  listTeamMessages(teamId: string, after = 0, limit = 500): TeamMessage[] {
    return this.teamMessages("team_id = ? AND seq > ? ORDER BY seq DESC LIMIT ?", teamId, after, limit).reverse();
  }

  /** The message a thread began with, then the newest `limit` replies, oldest first. */
  listTeamThread(teamId: string, root: number, limit = 500): TeamMessage[] {
    return [...this.teamMessages("team_id = ? AND seq = ?", teamId, root), ...this.teamMessages("team_id = ? AND thread = ? ORDER BY seq DESC LIMIT ?", teamId, root, limit).reverse()];
  }

  /** The `limit` messages just before `before`, oldest first: of the whole channel, or of the thread that began with `root`. */
  listTeamMessagesBefore(teamId: string, before: number, limit: number, root?: number): TeamMessage[] {
    return (root === undefined
      ? this.teamMessages("team_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?", teamId, before, limit)
      : this.teamMessages("team_id = ? AND (seq = ? OR thread = ?) AND seq < ? ORDER BY seq DESC LIMIT ?", teamId, root, root, before, limit)).reverse();
  }

  /** How many messages there are before `before`, in the whole channel or in one thread. */
  countTeamMessagesBefore(teamId: string, before: number, root?: number): number {
    return (this.db.sqlite.prepare(`SELECT COUNT(*) AS count FROM team_messages WHERE team_id = ? AND seq < ?${root === undefined ? "" : " AND (seq = ? OR thread = ?)"}`)
      .get(teamId, before, ...(root === undefined ? [] : [root, root])) as { count: number }).count;
  }

  /** The oldest `limit` messages by others outside the `given` ranges, whose ends both count, and how many there are in all. */
  listTeamMessagesNotGiven(teamId: string, reader: string, given: ReadonlyArray<readonly [number, number]>, limit: number): { messages: TeamMessage[]; total: number } {
    const where = "team_id = ? AND author <> ? AND NOT EXISTS (SELECT 1 FROM json_each(?) AS range WHERE seq BETWEEN range.value ->> 0 AND range.value ->> 1)";
    const ranges = JSON.stringify(given);
    const { total } = this.db.sqlite.prepare(`SELECT COUNT(*) AS total FROM team_messages WHERE ${where}`).get(teamId, reader, ranges) as { total: number };
    return { messages: total ? this.teamMessages(`${where} ORDER BY seq LIMIT ?`, teamId, reader, ranges, limit) : [], total };
  }

  getTeamMessage(teamId: string, seq: number): TeamMessage | undefined {
    return this.teamMessages("team_id = ? AND seq = ?", teamId, seq)[0];
  }

  /** Open tasks, then the latest finished ones, newest first in each. */
  listTeamTasks(teamId: string, finished = 20): TeamMessage[] {
    const state = "json_extract(task, '$.state')";
    return [
      ...this.teamMessages(`team_id = ? AND task IS NOT NULL AND ${state} = 'open' ORDER BY seq DESC LIMIT 200`, teamId),
      ...this.teamMessages(`team_id = ? AND task IS NOT NULL AND ${state} <> 'open' ORDER BY seq DESC LIMIT ?`, teamId, finished),
    ];
  }

  /** The newest `limit` messages that begin a thread, oldest first, each with how many replies it has. */
  listTeamPosts(teamId: string, limit: number): ChannelPost[] {
    const posts = this.teamMessages("team_id = ? AND thread IS NULL ORDER BY seq DESC LIMIT ?", teamId, limit).reverse();
    const replies = new Map((this.db.sqlite
      .prepare("SELECT thread, COUNT(*) AS count, MAX(seq) AS seq, created_at AS at, author, substr(text, 1, 1200) AS text, run_id AS runId, files FROM team_messages WHERE team_id = ? AND thread >= ? GROUP BY thread")
      .all(teamId, posts[0]?.seq ?? 0) as Array<{ thread: number; count: number; seq: number; at: string; author: string; text: string; runId: string | null; files: string | null }>).map((row) => [row.thread, row]));
    return posts.map((post) => {
      const below = replies.get(post.seq);
      return below ? { ...post, replies: below.count, lastReply: { seq: below.seq, at: below.at, from: below.author, text: messageWords({ text: below.text, files: below.files ? parseJson<MessageAttachment[]>(below.files, []) : undefined }), ...(below.runId ? { runId: below.runId } : {}) } } : { ...post, replies: 0 };
    });
  }

  /** What others wrote after a place, and how much of it asks the person something. */
  countTeamUnread(teamId: string, after: number): { unread: number; asked: number } {
    return this.db.sqlite
      .prepare(`SELECT COUNT(*) AS unread, COUNT(CASE WHEN EXISTS (SELECT 1 FROM json_each(mentions) WHERE value = 'you') THEN 1 END) AS asked
        FROM team_messages WHERE team_id = ? AND seq > ? AND author <> 'you'`)
      .get(teamId, after) as { unread: number; asked: number };
  }

  private teamMessages(where: string, teamId: string, ...values: Array<number | string>): TeamMessage[] {
    const rows = this.db.sqlite
      .prepare(`SELECT seq, author, text, mentions, created_at AS createdAt, thread, task, run_id AS runId, files FROM team_messages WHERE ${where}`)
      .all(teamId, ...values) as Array<{ seq: number; author: string; text: string; mentions: string; createdAt: string; thread: number | null; task: string | null; runId: string | null; files: string | null }>;
    return rows.map((row) => {
      const task = row.task ? parseJson<TeamTask | undefined>(row.task, undefined) : undefined;
      const files = row.files ? parseJson<MessageAttachment[]>(row.files, []) : [];
      return { seq: row.seq, teamId, from: row.author, text: row.text, mentions: parseJson<string[]>(row.mentions, []), createdAt: row.createdAt, ...(row.thread ? { thread: row.thread } : {}), ...(task ? { task } : {}), ...(row.runId ? { runId: row.runId } : {}), ...(files.length ? { files } : {}) };
    });
  }

  /** All of it or none: a quit half way must not leave messages with no conversation to delete them from. */
  deleteSession(id: string): void {
    this.transaction(() => this.deleteSessionRows(id));
  }

  private deleteSessionRows(id: string): void {
    const runIds = (
      this.db.sqlite.prepare("SELECT id FROM runs WHERE session_id = ?").all(id) as Array<{ id: string; }>
    ).map((row) => row.id);
    this.deleteRuns(runIds);
    this.db.sqlite.prepare("DELETE FROM messages WHERE session_id = ?").run(id);
    this.db.sqlite.prepare("DELETE FROM artifacts WHERE session_id = ?").run(id);
    this.db.sqlite.prepare("DELETE FROM restore_points WHERE session_id = ?").run(id);
    this.db.sqlite.prepare("DELETE FROM background_work WHERE session_id = ?").run(id);
    const { groupId } = (this.db.sqlite.prepare("SELECT group_id AS groupId FROM sessions WHERE id = ?").get(id) ?? {}) as { groupId?: string | null };
    this.db.sqlite.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    // A comparison holds the prompt, so it goes with the last of its conversations.
    if (groupId) this.db.sqlite.prepare("DELETE FROM thread_groups WHERE id = ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE group_id = thread_groups.id)").run(groupId);
  }

  getBackgroundWork(sessionId: string): BackgroundWorkRecord | undefined {
    const row = this.db.sqlite.prepare("SELECT running, stopped FROM background_work WHERE session_id = ?").get(sessionId) as { running: string; stopped: string } | undefined;
    return row && { running: parseJson<string[]>(row.running, []), stopped: parseJson<string[]>(row.stopped, []) };
  }

  /** Kept only while there is something to keep. */
  setBackgroundWork(sessionId: string, work: BackgroundWorkRecord): void {
    if (!work.running.length && !work.stopped.length) { this.db.sqlite.prepare("DELETE FROM background_work WHERE session_id = ?").run(sessionId); return; }
    this.db.sqlite.prepare("INSERT INTO background_work (session_id, running, stopped) VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET running = excluded.running, stopped = excluded.stopped")
      .run(sessionId, JSON.stringify(work.running), JSON.stringify(work.stopped));
  }

  /** The conversations whose agent had something running when it was last heard from. */
  listBackgroundWork(): string[] {
    return (this.db.sqlite.prepare("SELECT session_id AS id FROM background_work WHERE running != '[]'").all() as Array<{ id: string }>).map((row) => row.id);
  }

  /** Where a thread splits at a message; see splitTranscript. */
  splitTranscript(sessionId: string, cutMessageId?: string): TranscriptSplit {
    return splitTranscript(this.db.sqlite, sessionId, cutMessageId);
  }

  /** Take turns out of a thread whole, for a restore point to keep. */
  parkTranscript(messageIds: string[], runIds: string[]): TranscriptRows {
    return parkRows(this.db.sqlite, messageIds, runIds);
  }

  unparkTranscript(rows: Partial<TranscriptRows>): void {
    unparkRows(this.db.sqlite, rows);
  }

  copyTranscript(options: CopyTranscriptOptions): Map<string, string> {
    return copyTranscript(this.db.sqlite, options);
  }

  insertRestorePoint(point: RestorePointRecord): void {
    this.db.sqlite.prepare(`INSERT INTO restore_points (id, session_id, target_run_id, scope, edit, files_ref, files_cwd, parked_rows, hidden_messages, agent_before, created_at)
      VALUES (@id, @sessionId, @targetRunId, @scope, @edit, @filesRef, @filesCwd, @parkedRows, @hiddenMessages, @agentBefore, @createdAt)`).run({
      id: point.id,
      sessionId: point.sessionId,
      targetRunId: point.targetRunId ?? null,
      scope: point.scope,
      edit: point.edit ? 1 : 0,
      filesRef: point.filesRef ?? null,
      filesCwd: point.filesCwd ?? null,
      parkedRows: JSON.stringify(point.parkedRows),
      hiddenMessages: point.hiddenMessages,
      agentBefore: point.agentBefore ? JSON.stringify(point.agentBefore) : null,
      createdAt: point.createdAt,
    });
  }

  /** The latest restore without the turns it holds, which can be a whole conversation. */
  latestRestorePoint(sessionId: string): Omit<RestorePointRecord, "parkedRows"> | undefined {
    return this.readRestorePoints(sessionId, "'{}'", "LIMIT 1")[0];
  }

  /** Newest first, each with the turns it holds. */
  listRestorePoints(sessionId: string): RestorePointRecord[] {
    return this.readRestorePoints(sessionId, "parked_rows", "");
  }

  private readRestorePoints(sessionId: string, parkedRows: "parked_rows" | "'{}'", limit: "LIMIT 1" | ""): RestorePointRecord[] {
    const rows = this.db.sqlite.prepare(`SELECT id, session_id AS sessionId, target_run_id AS targetRunId, scope, edit, files_ref AS filesRef, files_cwd AS filesCwd,
      ${parkedRows} AS parkedRows, hidden_messages AS hiddenMessages, agent_before AS agentBefore, created_at AS createdAt
      FROM restore_points WHERE session_id = ? ORDER BY created_at DESC, rowid DESC ${limit}`).all(sessionId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      sessionId: String(row.sessionId),
      targetRunId: typeof row.targetRunId === "string" ? row.targetRunId : undefined,
      scope: row.scope as RestorePointRecord["scope"],
      edit: Boolean(row.edit),
      filesRef: typeof row.filesRef === "string" ? row.filesRef : undefined,
      filesCwd: typeof row.filesCwd === "string" ? row.filesCwd : undefined,
      filesSaved: typeof row.filesRef === "string",
      parkedRows: parseJson<Partial<TranscriptRows>>(row.parkedRows as string, {}),
      hiddenMessages: Number(row.hiddenMessages) || 0,
      agentBefore: parseJson<RestorePointRecord["agentBefore"]>(row.agentBefore as string | null, undefined),
      createdAt: String(row.createdAt),
    }));
  }

  deleteRestorePoint(id: string): void {
    this.db.sqlite.prepare("DELETE FROM restore_points WHERE id = ?").run(id);
  }

  /** Whether anything was written to the thread after a moment: a new turn, a steer, a notice. */
  hasMessagesSince(sessionId: string, since: string): boolean {
    return Boolean(this.db.sqlite.prepare("SELECT 1 FROM messages WHERE session_id = ? AND created_at > ? LIMIT 1").get(sessionId, since)
      || this.db.sqlite.prepare("SELECT 1 FROM runs WHERE session_id = ? AND created_at > ? LIMIT 1").get(sessionId, since));
  }

  deleteProject(id: string): void {
    const sessions = this.listSessions(id);
    for (const session of sessions) this.deleteSession(session.id);
    this.db.sqlite.prepare("DELETE FROM thread_groups WHERE project_id = ?").run(id);
    this.db.sqlite.prepare("DELETE FROM project_notes WHERE project_id = ?").run(id);
    this.db.sqlite.prepare("DELETE FROM team_messages WHERE team_id IN (SELECT id FROM teams WHERE project_id = ?)").run(id);
    this.db.sqlite.prepare("DELETE FROM teams WHERE project_id = ?").run(id);
    this.db.sqlite.prepare("DELETE FROM projects WHERE id = ?").run(id);
  }

  private deleteRuns(runIds: string[]): void {
    for (const runId of runIds) {
      this.db.sqlite.prepare("DELETE FROM run_events WHERE run_id = ?").run(runId);
      this.db.sqlite.prepare("DELETE FROM artifacts WHERE run_id = ?").run(runId);
      this.db.sqlite.prepare("DELETE FROM approvals WHERE run_id = ?").run(runId);
      this.db.sqlite.prepare("DELETE FROM policy_decisions WHERE run_id = ?").run(runId);
      this.db.sqlite.prepare("DELETE FROM contracts WHERE run_id = ?").run(runId);
      this.db.sqlite.prepare("DELETE FROM runs WHERE id = ?").run(runId);
    }
  }

  /**
   * Run writes that must land together or not at all. The store is
   * synchronous, so `work` must be too.
   */
  transaction(work: () => void): void {
    this.db.sqlite.transaction(work)();
  }

  listSessions(projectId?: string): Session[] {
    const sql = projectId
      ? `SELECT ${SESSION_COLUMNS} FROM sessions WHERE project_id = ? ${SESSION_ORDER}`
      : `SELECT ${SESSION_COLUMNS} FROM sessions ${SESSION_ORDER}`;
    const rows = (
      projectId ? this.db.sqlite.prepare(sql).all(projectId) : this.db.sqlite.prepare(sql).all()
    ) as SessionRow[];
    return rows.map(normalizeSession);
  }

  /**
   * Triage is the person's bookkeeping, written apart from the row so that
   * reading a thread never bumps `updated_at` and reorders the sidebar.
   */
  updateSessionTriage(session: Pick<Session, "id" | "lastViewedAt" | "settledAt" | "snoozedUntil" | "doneAt" | "muted">): void {
    this.db.sqlite
      .prepare("UPDATE sessions SET last_viewed_at = ?, settled_at = ?, snoozed_until = ?, done_at = ?, muted = ? WHERE id = ?")
      .run(session.lastViewedAt ?? null, session.settledAt ?? null, session.snoozedUntil ?? null, session.doneAt ?? null, session.muted ? 1 : 0, session.id);
  }

  /** Places projects in this order; ones not named keep no position and list first. */
  setProjectOrder(orderedIds: readonly string[]): void {
    const update = this.db.sqlite.prepare("UPDATE projects SET sort_order = ? WHERE id = ?");
    this.db.sqlite.transaction(() => orderedIds.forEach((id, index) => update.run(index, id)))();
  }

  getSession(id: string): Session | undefined {
    const row = this.db.sqlite.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = ?`).get(id) as SessionRow | undefined;
    return row && normalizeSession(row);
  }

  /** The thread an agent session belongs to. Asked for every streamed frame, so it reads one row, not all of them. */
  getSessionByKey(sessionKey: string): Session | undefined {
    const row = this.db.sqlite.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE openclaw_session_key = ? ${SESSION_ORDER} LIMIT 1`).get(sessionKey) as SessionRow | undefined;
    return row && normalizeSession(row);
  }

  insertMessage(message: ChatMessage): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO messages (id, session_id, role, content, attachments, kind, run_id, created_at)
         VALUES (@id, @sessionId, @role, @content, @attachments, @kind, @runId, @createdAt)`,
      )
      .run({
        ...message,
        attachments: JSON.stringify(message.attachments ?? []),
        kind: message.kind ?? null,
        runId: message.runId ?? null,
      });
  }

  deleteMessage(id: string): void {
    this.db.sqlite.prepare("DELETE FROM messages WHERE id = ?").run(id);
  }

  getMessageAttachments(messageId: string): NonNullable<ChatMessage["attachments"]> {
    const row = this.db.sqlite.prepare("SELECT attachments FROM messages WHERE id = ?").get(messageId) as { attachments: string } | undefined;
    return row ? parseJson(row.attachments, []) : [];
  }

  /** Titling needs one bounded seed, not the entire transcript. */
  firstUserTitleSeed(sessionId: string): string | undefined {
    const row = this.db.sqlite.prepare(`
      SELECT substr(content, 1, 4096) AS content,
             CASE WHEN json_valid(attachments) THEN json_extract(attachments, '$[0].name') END AS attachmentName
      FROM messages WHERE session_id = ? AND role = 'user'
      ORDER BY created_at ASC, id ASC LIMIT 1
    `).get(sessionId) as { content: string; attachmentName: string | null } | undefined;
    return row ? row.content.trim() || row.attachmentName || "New conversation" : undefined;
  }

  listMessages(sessionId: string): ChatMessage[] {
    const rows = this.db.sqlite
      .prepare(
        `SELECT id, session_id AS sessionId, role, content, attachments, kind,
                run_id AS runId, created_at AS createdAt
         FROM messages WHERE session_id = ? ORDER BY created_at ASC, rowid ASC`,
      )
      .all(sessionId) as Array<Omit<ChatMessage, "attachments"> & { attachments: string; }>;
    return rows.map((row) => {
      const attachments = parseJson<NonNullable<ChatMessage["attachments"]>>(row.attachments, []);
      return { ...row, attachments: attachments.length > 0 ? attachments : undefined };
    });
  }

  /*
   * Keyset pagination over (created_at, rowid). OFFSET would re-scan the whole
   * conversation for every page, and created_at alone is not unique — two
   * messages written in the same millisecond would make a cursor skip or
   * repeat rows. The order they were written in breaks that tie, as it does
   * everywhere else. A cursor no longer there repeats its moment, skipping none.
   */
  listMessagesBefore(
    sessionId: string,
    limit: number,
    before?: { createdAt: string; id: string; },
  ): ChatMessage[] {
    return this.messageRows("DESC", sessionId, limit, before);
  }

  /** The page holding a message: what was said before it, itself, and what came next. Undefined when it is not in this conversation. */
  listMessagesAround(sessionId: string, id: string, before: number, after: number): ChatMessage[] | undefined {
    const at = this.db.sqlite.prepare("SELECT created_at AS createdAt FROM messages WHERE id = ? AND session_id = ?").get(id, sessionId) as { createdAt: string } | undefined;
    if (!at) return undefined;
    return [...this.messageRows("DESC", sessionId, before, { ...at, id }), ...this.messageRows("ASC", sessionId, after + 1, { ...at, id })];
  }

  /** In reading order either way. DESC reads back from a message and leaves it out; ASC reads on from it and includes it. */
  private messageRows(
    direction: "ASC" | "DESC",
    sessionId: string,
    limit: number,
    from?: { createdAt: string; id: string; },
  ): ChatMessage[] {
    const columns = `id, session_id AS sessionId, role,
                     substr(content, 1, 65536) AS content, length(content) > 65536 AS contentTruncated,
                     attachments, kind,
                     run_id AS runId, created_at AS createdAt`;
    type MessagePageRow = Omit<ChatMessage, "attachments" | "contentTruncated"> & {
      attachments: string;
      contentTruncated: number;
    };
    const rows = from
      ? (this.db.sqlite
          .prepare(
            `SELECT ${columns} FROM messages
             WHERE session_id = @sessionId
               AND (created_at, rowid) ${direction === "DESC" ? "<" : ">="} (@createdAt, COALESCE((SELECT rowid FROM messages WHERE id = @id), 9223372036854775807))
             ORDER BY created_at ${direction}, rowid ${direction} LIMIT @limit`,
          )
          .all({ sessionId, createdAt: from.createdAt, id: from.id, limit }) as MessagePageRow[])
      : (this.db.sqlite
          .prepare(
            `SELECT ${columns} FROM messages WHERE session_id = @sessionId
             ORDER BY created_at DESC, rowid DESC LIMIT @limit`,
          )
          .all({ sessionId, limit }) as MessagePageRow[]);
    // Query is newest-first so LIMIT takes the right end; callers want reading order.
    if (direction === "DESC") rows.reverse();
    return rows.map((row) => {
      const attachments = parseJson<NonNullable<ChatMessage["attachments"]>>(row.attachments, []);
      // SQLite returns 0/1, not booleans. Normalize before crossing IPC so a
      // false display flag cannot become a visible "0" in a React condition.
      return { ...row, contentTruncated: Boolean(row.contentTruncated), attachments: attachments.length > 0 ? attachments : undefined };
    });
  }

  /**
   * Messages holding every term, newest first, a few from each conversation so
   * a long one cannot fill the list. Terms are folded, as `searchTerms` makes
   * them. Archived conversations are left out.
   */
  searchMessages(terms: readonly string[], options: {
    /** The whole query folded, preferred as the match when a message has it word for word. */
    phrase?: string;
    projectIds?: readonly string[];
    excludeSession?: (sessionId: string) => boolean;
    /** Reads the archived conversations instead of the others. */
    archived?: boolean;
  } = {}): SearchResults["messages"] {
    if (!terms.length) return [];
    const { phrase, projectIds = [], excludeSession, archived = false } = options;
    const perSession = 3;
    const limit = 30;
    /*
     * SQLite's lower() folds ASCII only, which is all most messages and words
     * are. The slower fold runs for a word or a message with anything else in it.
     */
    const matching = terms.map((term) => /^[\x20-\x7e]+$/.test(term)
      ? "(instr(lower(m.content), ?) > 0 OR (length(CAST(m.content AS BLOB)) <> length(m.content) AND instr(capsule_fold(m.content), ?) > 0))"
      : "instr(capsule_fold(m.content), ?) > 0");
    const values = terms.flatMap((term) => /^[\x20-\x7e]+$/.test(term) ? [term, term] : [term]);
    const narrowed = this.db.searchBacklog.finished ? indexQuery(terms) : undefined;
    /*
     * Newest first from an index, so the walk stops at the last hit. Narrowed,
     * a message is read only when its conversation still has room for a hit.
     * The + keeps SQLite from starting at the narrowed rows, which would read
     * each one to sort them. A term too short for the index reads as it goes.
     */
    const holds = this.db.sqlite.prepare(`SELECT 1 FROM messages m WHERE m.rowid = ? AND ${matching.join(" AND ")}`).pluck();
    const newest = this.db.sqlite.prepare(
      `SELECT m.rowid AS number, m.id AS id, m.session_id AS sessionId
       FROM messages m INDEXED BY idx_messages_newest
       CROSS JOIN sessions s ON s.id = m.session_id
       WHERE s.state ${archived ? "=" : "<>"} 'archived'
         ${projectIds.length ? `AND s.project_id IN (${projectIds.map(() => "?").join(", ")})` : ""}
         AND ${narrowed ? "+m.rowid IN (SELECT rowid FROM message_search WHERE message_search MATCH ?)" : matching.join(" AND ")}
       ORDER BY m.created_at DESC, m.id DESC`,
    ).iterate(...projectIds, ...(narrowed ? [narrowed] : values)) as IterableIterator<{ number: number; id: string; sessionId: string }>;
    const room = new Map<string, number>();
    const ranked: string[] = [];
    for (const row of newest) {
      const left = room.get(row.sessionId) ?? (excludeSession?.(row.sessionId) ? 0 : perSession);
      room.set(row.sessionId, left);
      if (left <= 0 || (narrowed && !holds.get(row.number, ...values))) continue;
      room.set(row.sessionId, left - 1);
      if (ranked.push(row.id) >= limit) break;
    }
    const read = this.db.sqlite.prepare(
      `SELECT m.id AS id, m.session_id AS sessionId, m.role AS role, m.content AS content,
              s.project_id AS projectId, s.title AS sessionTitle
       FROM messages m JOIN sessions s ON s.id = m.session_id WHERE m.id = ?`,
    );
    const preferred = [...(phrase ? [phrase] : []), ...[...terms].sort((a, b) => b.length - a.length)];
    return ranked.map((id) => {
      const { content, ...hit } = read.get(id) as Omit<SearchResults["messages"][number], "excerpt"> & { content: string };
      let found: { start: number; end: number } | undefined;
      for (const term of preferred) if ((found = findTerm(content, term))) break;
      const near = Math.max(0, (found?.start ?? 0) - 24);
      // Begin at a word, where there is one before the match.
      const gap = near > 0 ? /\s\S/u.exec(content.slice(near - 1, found!.start + 1)) : undefined;
      const start = gap ? near + gap.index : near;
      return {
        ...hit,
        ...(archived ? { archived } : {}),
        excerpt: `${start > 0 ? "…" : ""}${content.slice(start, start + 80).replace(/\s+/g, " ")}`,
        ...(found ? { match: content.slice(found.start, found.end) } : {}),
      };
    });
  }

  upsertAgent(agent: Agent): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO agents (
          id, name, description, runtime, model, workspace, skills, tools, permissions,
          status, kind, updated_at
        ) VALUES (
          @id, @name, @description, @runtime, @model, @workspace, @skills, @tools, @permissions,
          @status, @kind, @updatedAt
        ) ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          runtime = excluded.runtime,
          model = excluded.model,
          workspace = excluded.workspace,
          skills = excluded.skills,
          tools = excluded.tools,
          permissions = excluded.permissions,
          status = excluded.status,
          kind = excluded.kind,
          updated_at = excluded.updated_at`,
      )
      .run({
        ...agent,
        model: agent.model ?? null,
        workspace: agent.workspace ?? null,
        skills: JSON.stringify(agent.skills),
        tools: JSON.stringify(agent.tools),
        permissions: JSON.stringify(agent.permissions),
        updatedAt: new Date().toISOString(),
      });
  }

  listAgents(): Agent[] {
    const rows = this.db.sqlite
      .prepare(
        `SELECT id, name, description, runtime, model, workspace, skills, tools, permissions,
                status, kind FROM agents ORDER BY name`,
      )
      .all() as Array<
      Omit<Agent, "skills" | "tools" | "permissions"> & {
        skills: string;
        tools: string;
        permissions: string;
      }
    >;
    return rows.map((row) => ({
      ...row,
      skills: parseJson<string[]>(row.skills, []),
      tools: parseJson<string[]>(row.tools, []),
      permissions: parseJson(row.permissions, {}),
    }));
  }

  upsertSkill(skill: Skill): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO skills (
          id, name, version, description, source, status, requirements, permissions,
          pack_name, content, installs, tags, author, url
        ) VALUES (
          @id, @name, @version, @description, @source, @status, @requirements, @permissions,
          @packName, @content, @installs, @tags, @author, @url
        ) ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          version = excluded.version,
          description = excluded.description,
          source = excluded.source,
          status = excluded.status,
          requirements = excluded.requirements,
          permissions = excluded.permissions,
          pack_name = excluded.pack_name,
          content = excluded.content,
          installs = excluded.installs,
          tags = excluded.tags,
          author = excluded.author,
          url = excluded.url`,
      )
      .run({
        ...skill,
        // The original schema requires TEXT; an empty value represents an
        // undeclared version without inventing a release number.
        version: skill.version ?? "",
        requirements: JSON.stringify(skill.requirements),
        permissions: JSON.stringify(skill.permissions),
        packName: skill.packName ?? null,
        content: skill.content ?? null,
        installs: skill.installs ?? null,
        tags: JSON.stringify(skill.tags ?? []),
        author: skill.author ?? null,
        url: skill.url ?? null,
      });
  }

  listSkills(): Skill[] {
    const rows = this.db.sqlite
      .prepare(
        `SELECT id, name, version, description, source, status, requirements, permissions,
                pack_name AS packName, content, installs, tags, author, url
         FROM skills ORDER BY name`,
      )
      .all() as Array<
      Omit<Skill, "requirements" | "permissions" | "tags"> & {
        requirements: string;
        permissions: string;
        tags: string;
      }
    >;
    return rows.map((row) => ({
      ...row,
      version: row.version || undefined,
      requirements: parseJson<string[]>(row.requirements, []),
      permissions: parseJson(row.permissions, {}),
      tags: parseJson<string[]>(row.tags, []),
    }));
  }

  getSkill(id: string): Skill | undefined {
    return this.listSkills().find((skill) => skill.id === id);
  }

  deleteSkill(id: string): void {
    this.db.sqlite.prepare(`DELETE FROM skills WHERE id = ?`).run(id);
  }

  insertRun(run: Run): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO runs (
          id, session_id, project_id, agent_id, skill_id, contract_id, status, prompt, result,
          error, openclaw_run_id, checkpoint_ref, working_directory, revision, verification, turn_mode, model, created_at, updated_at, completed_at
        ) VALUES (
          @id, @sessionId, @projectId, @agentId, @skillId, @contractId, @status, @prompt, @result,
          @error, @openclawRunId, @checkpointRef, @workingDirectory, @revision, @verification, @turnMode, @model, @createdAt, @updatedAt, @completedAt
        )`,
      )
      .run({
        ...run,
        skillId: run.skillId ?? null,
        contractId: run.contractId ?? null,
        result: run.result ?? null,
        error: run.error ?? null,
        openclawRunId: run.openclawRunId ?? null,
        checkpointRef: run.checkpointRef ?? null,
        workingDirectory: run.workingDirectory ?? null,
        revision: run.revision ? JSON.stringify(run.revision) : null,
        verification: run.verification ? JSON.stringify(run.verification) : null,
        turnMode: run.turnMode ?? null,
        model: run.model ?? null,
        completedAt: run.completedAt ?? null,
      });
  }

  updateRun(run: Run): void {
    this.db.sqlite
      .prepare(
        `UPDATE runs SET status = @status, result = @result, error = @error,
         openclaw_run_id = @openclawRunId, checkpoint_ref = @checkpointRef,
         working_directory = @workingDirectory, revision = @revision, verification = @verification,
         updated_at = @updatedAt, completed_at = @completedAt,
         contract_id = @contractId WHERE id = @id`,
      )
      .run({
        id: run.id,
        status: run.status,
        result: run.result ?? null,
        error: run.error ?? null,
        openclawRunId: run.openclawRunId ?? null,
        checkpointRef: run.checkpointRef ?? null,
        workingDirectory: run.workingDirectory ?? null,
        revision: run.revision ? JSON.stringify(run.revision) : null,
        verification: run.verification ? JSON.stringify(run.verification) : null,
        updatedAt: run.updatedAt,
        completedAt: run.completedAt ?? null,
        contractId: run.contractId ?? null,
      });
  }

  getRun(id: string): Run | undefined {
    return this.selectRuns("WHERE id = ?", id)[0];
  }

  getRunProgress(id: string): Partial<Run> | undefined {
    return this.db.sqlite.prepare(`SELECT id, status, completed_at AS completedAt
      FROM runs WHERE id = ?`).get(id) as Partial<Run> | undefined;
  }

  findReplyRun(sessionId: string, snapshotAt?: string): Run | undefined {
    const condition = snapshotAt ? "created_at <= ?" : "status IN ('queued', 'running', 'waiting', 'approval_required')";
    const row = this.db.sqlite.prepare(`SELECT id FROM runs WHERE session_id = ? AND ${condition}
      ORDER BY created_at DESC, rowid DESC LIMIT 1`).get(...(snapshotAt ? [sessionId, snapshotAt] : [sessionId])) as { id: string } | undefined;
    return row ? this.getRun(row.id) : undefined;
  }

  listRunPage(query: import("@capsule/shared").RunHistoryQuery = {}): import("@capsule/shared").RunHistoryPage {
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 200);
    const filters: string[] = [];
    const values: Array<string | number> = [];
    if (query.sessionId) { filters.push("session_id = ?"); values.push(query.sessionId); }
    if (query.projectId) { filters.push("project_id = ?"); values.push(query.projectId); }
    if (query.before) {
      filters.push("(created_at, id) < (?, ?)");
      values.push(query.before.createdAt, query.before.id);
    }
    const rows = this.db.sqlite.prepare(`
      SELECT id, session_id AS sessionId, project_id AS projectId, agent_id AS agentId,
             skill_id AS skillId, contract_id AS contractId, status,
             CASE WHEN prompt LIKE '>%' THEN prompt ELSE substr(prompt, 1, 512) END AS prompt, substr(error, 1, 2048) AS error,
             length(trim(result)) > 0 AS hasResult,
             openclaw_run_id AS openclawRunId, checkpoint_ref AS checkpointRef, turn_mode AS turnMode, model,
             working_directory AS workingDirectory, revision, verification, pictures, review,
             created_at AS createdAt, updated_at AS updatedAt, completed_at AS completedAt
      FROM runs ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""}
      ORDER BY created_at DESC, id DESC LIMIT ?
    `).all(...values, limit + 1) as Array<Omit<Run, "revision" | "verification" | "hasResult" | "pictures" | "review"> & {
      review: string | null; pictures: string | null; revision: string | null; verification: string | null; hasResult: number | null;
    }>;
    const runs = rows.slice(0, limit).map((row) => ({ ...row, prompt: promptStart(row.prompt), hasResult: Boolean(row.hasResult), turnMode: runTurnMode(row.turnMode), model: row.model ?? undefined, pictures: row.pictures ? parseJson<Run["pictures"]>(row.pictures, undefined) : undefined, review: parseJson<Run["review"]>(row.review, undefined),
      revision: parseJson<Run["revision"]>(row.revision, undefined),
      verification: parseJson<Run["verification"]>(row.verification, undefined),
    }));
    const last = runs.at(-1);
    return { runs, hasMore: rows.length > limit, ...(last ? { before: { createdAt: last.createdAt, id: last.id } } : {}) };
  }

  /** Ask SQL about a duplicate instead of loading a whole conversation to JS. */
  hasRecordedReply(sessionId: string, content: string, runId?: string): boolean {
    const scope = runId ? "run_id = ?" : `created_at >= coalesce((
      SELECT max(created_at) FROM messages WHERE session_id = ? AND role = 'user'
    ), '')`;
    return Boolean(this.db.sqlite.prepare(`SELECT 1 FROM messages
      WHERE session_id = ? AND role = 'assistant' AND content = ? AND ${scope} LIMIT 1`
    ).get(sessionId, content, runId ?? sessionId));
  }

  /** Read just this turn's prose; even oversized legacy rows have a byte cap. */
  readReplyText(sessionId: string, runId: string, since?: string): string {
    const scope = since ? "(run_id = ? OR created_at >= ?)" : "run_id = ?";
    const rows = this.db.sqlite.prepare(`SELECT substr(content, 1, ?) AS content FROM messages
      WHERE session_id = ? AND role = 'assistant' AND ${scope}
      ORDER BY created_at, rowid`).iterate(REPLY_BYTE_LIMIT + 1, sessionId, runId, ...(since ? [since] : []));
    const budget = new TextBudget();
    for (const row of rows) {
      const content = (row as { content: string }).content;
      budget.append("reply", `${budget.sizeOf("reply") ? "\n\n" : ""}${content}`);
    }
    return budget.take("reply");
  }

  /** Read one checkpoint identity, never the thread's accumulated prompt/results. */
  previousCheckpoint(runId: string): string | undefined {
    const row = this.db.sqlite.prepare(`SELECT older.checkpoint_ref AS ref
      FROM runs current JOIN runs older ON older.session_id = current.session_id
        AND older.working_directory IS current.working_directory
      WHERE current.id = ? AND older.checkpoint_ref IS NOT NULL
        AND (older.created_at < current.created_at
          OR (older.created_at = current.created_at AND older.rowid < current.rowid))
      ORDER BY older.created_at DESC, older.rowid DESC LIMIT 1`).get(runId) as { ref: string } | undefined;
    return row?.ref;
  }

  /**
   * What tells a conversation's turns apart, newest first, without the
   * prompts and results that grow with it. The prompt is only its start.
   */
  listRunOutlines(sessionId: string): RunOutline[] {
    return (this.db.sqlite.prepare(`SELECT id, status, agent_id AS agentId, contract_id AS contractId, CASE WHEN prompt LIKE '>%' THEN prompt ELSE substr(prompt, 1, 512) END AS prompt, created_at AS createdAt
      FROM runs WHERE session_id = ? ORDER BY created_at DESC`).all(sessionId) as RunOutline[]).map((run) => ({ ...run, prompt: promptStart(run.prompt) }));
  }

  listRuns(sessionId?: string): Run[] {
    return sessionId ? this.selectRuns("WHERE session_id = ?", sessionId) : this.selectRuns("");
  }

  /** Turns queued, working or waiting on a person. Cheap however long the history is. */
  listActiveRuns(): Run[] {
    return this.selectRuns("WHERE status IN ('queued', 'running', 'waiting', 'approval_required')");
  }

  /** Turns whose saved check or review was still going when it was last recorded. */
  listRunsBeingChecked(): Run[] {
    return this.selectRuns("WHERE verification LIKE '%\"inProgress\":true%' OR review LIKE '%\"state\":\"reading\"%'");
  }

  /** Turns whose saved check ran on exactly these files, by the Git tree that holds them. */
  listRunsCheckedOn(projectId: string, tree: string): Run[] {
    return this.selectRuns("WHERE project_id = ? AND verification LIKE ?", projectId, `%"tree":"${tree}"%`);
  }

  private selectRuns(where: string, ...values: string[]): Run[] {
    const rows = this.db.sqlite.prepare(`SELECT id, session_id AS sessionId, project_id AS projectId, agent_id AS agentId,
                skill_id AS skillId, contract_id AS contractId, status, prompt, result, error,
                openclaw_run_id AS openclawRunId, checkpoint_ref AS checkpointRef, turn_mode AS turnMode, model,
                working_directory AS workingDirectory, revision, verification, pictures, review,
                created_at AS createdAt, updated_at AS updatedAt,
                completed_at AS completedAt FROM runs ${where} ORDER BY created_at DESC`)
      .all(...values) as Array<Omit<Run, "revision" | "verification" | "pictures" | "review"> & { review: string | null; pictures: string | null; revision: string | null; verification: string | null; }>;
    return rows.map((row) => ({ ...row, turnMode: runTurnMode(row.turnMode), model: row.model ?? undefined, pictures: row.pictures ? parseJson<Run["pictures"]>(row.pictures, undefined) : undefined, review: parseJson<Run["review"]>(row.review, undefined), revision: parseJson<Run["revision"]>(row.revision, undefined), verification: parseJson<Run["verification"]>(row.verification, undefined) }));
  }

  /**
   * Where a file still appears: messages, saved settings such as queued
   * prompts, turns parked for Redo, answers to an agent, channels, and cards waiting to start. One entry per
   * place, so the lists of two stores can be joined.
   */
  attachmentReferences(token: string): string[] {
    const found = (table: string, column: string) => this.db.sqlite.prepare(`SELECT 1 FROM ${table} WHERE instr(${column}, ?) > 0 LIMIT 1`).get(token) ? [table] : [];
    return [...found("messages", "attachments"), ...found("messages", "content"), ...found("settings", "value"), ...found("restore_points", "parked_rows"), ...found("sessions", "pending_start"), ...found("team_messages", "files"),
      ...(this.db.sqlite.prepare("SELECT 1 FROM run_events WHERE type = 'question.answered' AND instr(data, ?) > 0 LIMIT 1").get(token) ? ["run_events"] : [])];
  }

  /** The context limit an agent last reported for a model, looked for in its latest turns. */
  lastContextSize(agentId: string, model: string): number | undefined {
    const row = this.db.sqlite.prepare(`SELECT json_extract(e.data, '$.context.size') AS size
      FROM (SELECT id FROM runs WHERE agent_id = ? ORDER BY created_at DESC LIMIT 500) r JOIN run_events e ON e.run_id = r.id
      WHERE e.type = 'usage.context' AND json_extract(e.data, '$.model') = ? ORDER BY e.timestamp DESC, e.rowid DESC LIMIT 1`).get(agentId, model) as { size: unknown } | undefined;
    return typeof row?.size === "number" && row.size > 0 ? row.size : undefined;
  }

  /** The data of one kind of event across a conversation's turns, oldest first. */
  listSessionEventData(sessionId: string, type: RunEvent["type"]): Array<Record<string, unknown>> {
    return (this.db.sqlite.prepare("SELECT e.data FROM runs r JOIN run_events e ON e.run_id = r.id WHERE r.session_id = ? AND e.type = ? ORDER BY e.timestamp, e.rowid")
      .all(sessionId, type) as Array<{ data: string | null }>).flatMap((row) => {
        const data = parseJson<Record<string, unknown> | undefined>(row.data, undefined);
        return data ? [data] : [];
      });
  }

  /** One indexed lookup per visible thread, without loading prompts or result JSON. */
  listLatestRuns(): Run[] {
    const rows = this.db.sqlite.prepare(`
      SELECT r.id, r.session_id AS sessionId, r.project_id AS projectId, r.agent_id AS agentId,
             r.status, '' AS prompt, substr(r.error, 1, 2048) AS error,
             length(trim(r.result)) > 0 AS hasResult,
             r.created_at AS createdAt, r.updated_at AS updatedAt, r.completed_at AS completedAt
      FROM sessions s JOIN runs r ON r.rowid = (
        SELECT rowid FROM runs WHERE session_id = s.id ORDER BY created_at DESC, rowid DESC LIMIT 1
      ) WHERE s.state != 'archived'
    `).all() as Array<Omit<Run, "hasResult"> & { hasResult: number | null }>;
    return rows.map((row) => ({ ...row, hasResult: Boolean(row.hasResult) }));
  }

  listLatestRunStates(): Array<Pick<Run, "id" | "sessionId" | "status" | "createdAt" | "updatedAt" | "completedAt">> {
    return this.db.sqlite.prepare(`
      SELECT r.id, r.session_id AS sessionId, r.status, r.created_at AS createdAt,
             r.updated_at AS updatedAt, r.completed_at AS completedAt
      FROM sessions s JOIN runs r ON r.rowid = (
        SELECT rowid FROM runs WHERE session_id = s.id
        ORDER BY created_at DESC, rowid DESC LIMIT 1
      ) WHERE s.state != 'archived'
    `).all() as Array<Pick<Run, "id" | "sessionId" | "status" | "createdAt" | "updatedAt" | "completedAt">>;
  }

  insertRunEvent(event: RunEvent): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO run_events (id, run_id, timestamp, type, message, data)
         VALUES (@id, @runId, @timestamp, @type, @message, @data)`,
      )
      .run({
        ...event,
        data: event.data ? JSON.stringify(event.data) : null,
      });
  }

  listRunEvents(runId: string): RunEvent[] {
    const rows = this.db.sqlite
      .prepare(
        `SELECT id, run_id AS runId, timestamp, type, message, data
         FROM run_events WHERE run_id = ? ORDER BY timestamp ASC, rowid ASC`,
      )
      .all(runId) as Array<Omit<RunEvent, "data"> & { data: string | null; }>;
    return rows.map((row) => ({
      ...row,
      data: parseJson(row.data, undefined),
    }));
  }

  /** Pictures a turn made. Kept apart from the rest of the turn, which is written over as it goes. */
  setRunPictures(runId: string, pictures: NonNullable<Run["pictures"]>): void {
    this.db.sqlite.prepare("UPDATE runs SET pictures = ? WHERE id = ?").run(JSON.stringify(pictures), runId);
  }

  setRunReview(runId: string, review: NonNullable<Run["review"]>): void {
    this.db.sqlite.prepare("UPDATE runs SET review = ? WHERE id = ?").run(JSON.stringify(review), runId);
  }

  /** Turns of the conversations nothing has happened in since a moment. */
  listIdleRuns(before: string): Array<{ id: string; sessionId: string }> {
    return (this.db.sqlite.prepare("SELECT r.id, r.session_id AS sessionId FROM runs r JOIN sessions s ON s.id = r.session_id WHERE s.updated_at < ? AND r.created_at < ?").all(before, before) as Array<{ id: string; sessionId: string }>);
  }

  /** Removes what a turn's tools printed, and keeps the steps. A failed step keeps all it said. Returns how many steps changed, and the pictures nothing in the turn shows any more. */
  clearToolOutput(runId: string): { steps: number; pictures: string[] } {
    const rows = (this.db.sqlite.prepare("SELECT rowid AS row, data FROM run_events WHERE run_id = ? AND (type = 'tool' OR type = 'command' OR type LIKE 'tool.%' OR type LIKE 'command.%')").all(runId) as Array<{ row: number; data: string | null }>)
      .map(({ row, data }) => ({ row, data: parseJson<Record<string, unknown>>(data, {}) }));
    const failed = new Set(rows.filter(({ data }) => data.status === "failed").map(({ row, data }) => data.toolCallId ?? row));
    const save = this.db.sqlite.prepare("UPDATE run_events SET data = ? WHERE rowid = ?");
    let steps = 0;
    const gone = new Set<string>();
    const shown = new Set<string>(this.getRun(runId)?.pictures?.map(({ id }) => id));
    const picturesOf = (data: Record<string, unknown>) => readToolPictures((data.details as { pictures?: unknown } | undefined)?.pictures).map(({ id }) => id);
    this.transaction(() => {
      for (const { row, data } of rows) {
        const next = failed.has(data.toolCallId ?? row) ? undefined : clearToolOutput(data);
        if (next) { save.run(JSON.stringify(next), row); steps += 1; }
        for (const id of picturesOf(data)) (next ? gone : shown).add(id);
      }
    });
    return { steps, pictures: [...gone].filter((id) => !shown.has(id)) };
  }

  listRunEventPage(runId: string, limit = 200, before?: RunEventCursor): RunEventPage {
    const size = Math.min(200, Math.max(1, Math.trunc(limit) || 200));
    const rows = this.db.sqlite.prepare(`
      SELECT id, run_id AS runId, timestamp, type,
        substr(message, 1, 8192) AS message,
        CASE WHEN length(data) > 32768 THEN '{"payloadTruncated":true}' ELSE data END AS data,
        length(message) > 8192 AS clipped
      FROM run_events WHERE run_id = ?
      ${before ? "AND (timestamp < ? OR (timestamp = ? AND rowid < (SELECT rowid FROM run_events WHERE id = ?)))" : ""}
      ORDER BY timestamp DESC, rowid DESC LIMIT ?
    `).all(runId, ...(before ? [before.timestamp, before.timestamp, before.id] : []), size + 1) as Array<Omit<RunEvent, "data"> & { data: string | null; clipped: number }>;
    const events = boundRunEvents(rows.slice(0, size).reverse().map(({ data, clipped, ...row }) => compactRunEvent({
      ...row, data: { ...parseJson(data, {}), ...(clipped ? { payloadTruncated: true } : {}) },
    })));
    const hasMore = rows.length > events.length;
    const first = events[0];
    return { events, hasMore, ...(hasMore && first ? { before: { timestamp: first.timestamp, id: first.id } } : {}) };
  }

  insertContract(contract: ExecutionContract): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO contracts (id, run_id, required, forbidden, human_summary, created_at)
         VALUES (@id, @runId, @required, @forbidden, @humanSummary, @createdAt)`,
      )
      .run({
        id: contract.id,
        runId: contract.runId ?? null,
        required: JSON.stringify(contract.required),
        forbidden: JSON.stringify(contract.forbidden),
        humanSummary: contract.humanSummary,
        createdAt: new Date().toISOString(),
      });
  }

  getContract(id: string): ExecutionContract | undefined {
    const row = this.db.sqlite
      .prepare(
        `SELECT id, run_id AS runId, required, forbidden, human_summary AS humanSummary
         FROM contracts WHERE id = ?`,
      )
      .get(id) as
      | (Omit<ExecutionContract, "required" | "forbidden"> & {
          required: string;
          forbidden: string;
        })
      | undefined;
    if (!row) return undefined;
    return {
      ...row,
      required: parseJson(row.required, []),
      forbidden: parseJson(row.forbidden, []),
    };
  }

  upsertPolicy(rule: PolicyRule): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO policies (id, scope, scope_id, resource, action, decision)
         VALUES (@id, @scope, @scopeId, @resource, @action, @decision)
         ON CONFLICT(id) DO UPDATE SET
           scope = excluded.scope,
           scope_id = excluded.scope_id,
           resource = excluded.resource,
           action = excluded.action,
           decision = excluded.decision`,
      )
      .run({ ...rule, scopeId: rule.scopeId ?? null });
  }

  listPolicies(): PolicyRule[] {
    return this.db.sqlite
      .prepare(
        `SELECT id, scope, scope_id AS scopeId, resource, action, decision FROM policies`,
      )
      .all() as PolicyRule[];
  }

  insertPolicyDecision(decision: PolicyDecision): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO policy_decisions (
          id, run_id, rule_id, resource, action, target, decision, reason, created_at
        ) VALUES (
          @id, @runId, @ruleId, @resource, @action, @target, @decision, @reason, @createdAt
        )`,
      )
      .run({ ...decision, ruleId: decision.ruleId ?? null });
  }

  insertApproval(approval: ApprovalRequest): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO approvals (
          id, run_id, agent_id, agent_name, action, target, reason, status, created_at, resolved_at, details
        ) VALUES (
          @id, @runId, @agentId, @agentName, @action, @target, @reason, @status, @createdAt, @resolvedAt, @details
        )`,
      )
      .run({ ...approval, resolvedAt: approval.resolvedAt ?? null, details: approval.details ? JSON.stringify(approval.details) : null });
  }

  updateApproval(approval: ApprovalRequest): void {
    this.db.sqlite
      .prepare(
        "UPDATE approvals SET status = @status, resolved_at = @resolvedAt WHERE id = @id",
      )
      .run({
        id: approval.id,
        status: approval.status,
        resolvedAt: approval.resolvedAt ?? null,
      });
  }

  listApprovals(status?: ApprovalRequest["status"]): ApprovalRequest[] {
    const rows = this.db.sqlite.prepare(`SELECT id, run_id AS runId, agent_id AS agentId, agent_name AS agentName, action, target,
                reason, status, created_at AS createdAt, resolved_at AS resolvedAt, details
         FROM approvals ${status ? "WHERE status = ?" : ""} ORDER BY created_at DESC`)
      .all(...(status ? [status] : [])) as Array<Omit<ApprovalRequest, "details"> & { details: string | null }>;
    return rows.map(({ details, ...row }) => ({ ...row, ...(details ? { details: approvalDetails(details) } : {}) }));
  }

  insertArtifact(artifact: Artifact): void {
    this.db.sqlite
      .prepare(
        `INSERT INTO artifacts (
          id, workspace_id, project_id, session_id, run_id, agent_id, kind, title, path,
          mime_type, content, created_at
        ) VALUES (
          @id, @workspaceId, @projectId, @sessionId, @runId, @agentId, @kind, @title, @path,
          @mimeType, @content, @createdAt
        )`,
      )
      .run({
        ...artifact,
        path: artifact.path ?? null,
        mimeType: artifact.mimeType ?? null,
        content: artifact.content ?? null,
      });
  }

  listArtifacts(runId?: string): Artifact[] {
    const sql = runId
      ? `SELECT id, workspace_id AS workspaceId, project_id AS projectId, session_id AS sessionId,
                run_id AS runId, agent_id AS agentId, kind, title, path, mime_type AS mimeType,
                content, created_at AS createdAt FROM artifacts WHERE run_id = ? ORDER BY created_at DESC`
      : `SELECT id, workspace_id AS workspaceId, project_id AS projectId, session_id AS sessionId,
                run_id AS runId, agent_id AS agentId, kind, title, path, mime_type AS mimeType,
                content, created_at AS createdAt FROM artifacts ORDER BY created_at DESC`;
    return (runId
      ? this.db.sqlite.prepare(sql).all(runId)
      : this.db.sqlite.prepare(sql).all()) as Artifact[];
  }
}
import { compactRunEvent, boundRunEvents, type RunEventCursor, type RunEventPage } from "@capsule/shared";
