import { isDirectSessionKey } from "@capsule/acp";
import type { CapsuleRepositories, RestorePointRecord, TranscriptSplit } from "@capsule/database";
import {
  captureCheckpoint,
  checkpointRef,
  copyCheckpointRef,
  deleteCheckpointRef,
  hasCheckpoint,
  readFileStart,
  restoreCheckpoint,
  sameCheckpointFiles,
  threadSnapshotRef,
} from "@capsule/filesystem";
import { createSessionRecord } from "@capsule/sessions";
import {
  ACTIVE_RUN_STATUSES,
  CONTEXT_EXCERPT_CHARS,
  createId,
  nowIso,
  type ChatMessage,
  type ForkBranch,
  type ForkBranchGroup,
  type ForkSessionInput,
  type MessageAttachment,
  type Project,
  type RedoPoint,
  type RestoreResult,
  type RestoreScope,
  type Run,
  type Session,
  type SessionCarryOver,
} from "@capsule/shared";

/** What the engine lends branching: its guards, its agent lifecycle and its folders. */
export interface BranchingHost {
  repos: CapsuleRepositories;
  assertWorkAllowed(): void;
  turnActive(sessionId: string): boolean;
  cwdForRun(run: Run): string | undefined;
  /** Resolves once the folder's snapshot in progress, if any, is on its turn. */
  snapshotsSettled(cwd: string): Promise<void>;
  /** Why the folder cannot be rewritten for this thread right now, or undefined. */
  folderRefusal(sessionId: string, cwd: string, since: string): string | undefined;
  /** Rewrite the folder from a ref while holding its lock, after an optional snapshot. */
  rewriteFolder(cwd: string, ref: string, snapshotTo?: string): Promise<{ ok: boolean; detail: string }>;
  /** Close the thread's live agent session, if any. Failure is not fatal: the identity is dropped anyway. */
  closeAgent(session: Session): Promise<void>;
  attachWorktree(session: Session, project: Project): Promise<void>;
  /** These turns left the conversation: nothing may send one again, and what was queued behind them waits. */
  turnsRemoved(sessionId: string, runIds: readonly string[]): void;
  requireProject(id: string): Project;
  emit(command: "harness-updated" | "files-updated" | "sessions-updated"): void;
  log(message: string): void;
}

const REPLAY_LIMIT = 48_000;
/** When the whole thread does not fit: the most of its newest message, of its first and last requests and of any other. */
const NEWEST_LIMIT = 24_000;
const OPENING_LIMIT = 4_000;
const MESSAGE_LIMIT = 8_000;

/** A plan for one restore, before anything changes. */
interface RestorePlan {
  session: Session;
  scope: RestoreScope;
  /** The kept turn; absent when Edit from here removes the first prompt. */
  target?: Run;
  /** The saved folder files come from, and when it was saved. */
  filesFrom?: { ref: string; cwd?: string; savedAt: string };
  /** First message to hide; absent when nothing follows the target. */
  cutMessageId?: string;
  edit?: { prompt: ChatMessage; skillId?: string };
}

/** Which route a fresh agent session for this thread takes, and what it keeps. */
export function carryOverFor(session: Session, replayTranscript: boolean): SessionCarryOver | undefined {
  const route = session.directSession || isDirectSessionKey(session.openclawSessionKey) ? "direct" : session.openclawSessionKey ? "gateway" : session.carryOver?.route;
  const configuration = session.directSession?.configuration ?? session.carryOver?.configuration;
  const carry: SessionCarryOver = {
    ...(route ? { route } : {}),
    ...(configuration ? { configuration } : {}),
    ...(replayTranscript ? { replayTranscript: true } : {}),
  };
  return Object.keys(carry).length ? carry : undefined;
}

export interface CarriedHistory {
  text: string;
  /** How many messages it holds, of how many there were, and how many of those only in part. */
  carried: number;
  total: number;
  shortened: number;
}

/** A message's start and end: a pasted log keeps what it is and how it ended. */
function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const half = Math.floor((limit - 60) / 2);
  return `${text.slice(0, half)}\n[… ${(text.length - half * 2).toLocaleString("en-US")} characters left out …]\n${text.slice(-half)}`;
}

/**
 * The thread so far, for an agent session that starts without it. When it is
 * long, the first request stays, because it says what the work is for, and so
 * does the last one a person wrote, because automatic turns may follow it.
 * Then come as many of the newest messages as fit. A very long message is
 * shortened, so that one pasted log does not cost everything before it.
 */
export function transcriptContext(messages: ChatMessage[]): CarriedHistory {
  const all = messages.flatMap((message) => {
    const files = message.attachments?.length ? `[Attached: ${message.attachments.map((file) => `${file.name} (${file.path})`).join(", ")}]` : "";
    const text = [message.content.trim(), files].filter(Boolean).join("\n");
    const who = message.role !== "user" ? "Assistant" : message.kind === "steer" ? "User (steering)" : message.kind === "automatic" ? "User (automatic)" : "User";
    return text ? [{ line: `${who}: ${text}`, asked: message.role === "user", typed: message.role === "user" && message.kind !== "automatic" }] : [];
  });
  let kept = all.map(({ line }) => line);
  let carried = all.length;
  let shortened = 0;
  if (kept.reduce((size, line) => size + line.length + 2, 0) > REPLAY_LIMIT) {
    const cut = (line: string, limit: number) => { const short = shorten(line, limit); return { short, less: short !== line ? 1 : 0 }; };
    const first = all.findIndex(({ asked }) => asked);
    // The 200 are for the lines that say how many are missing.
    let room = REPLAY_LIMIT - 200;
    const lines = new Map<number, string>();
    for (const index of new Set([first, all.map(({ typed }) => typed).lastIndexOf(true)])) {
      if (index < 0) continue;
      const { short, less } = cut(all[index]!.line, index === all.length - 1 ? NEWEST_LIMIT : OPENING_LIMIT);
      lines.set(index, short); room -= short.length + 2; shortened += less;
    }
    for (let index = all.length - 1; index >= 0; index -= 1) {
      if (lines.has(index)) continue;
      const { short, less } = cut(all[index]!.line, index === all.length - 1 ? NEWEST_LIMIT : MESSAGE_LIMIT);
      if (short.length + 2 > room) break;
      lines.set(index, short); room -= short.length + 2; shortened += less;
    }
    carried = lines.size;
    let next = 0;
    kept = [...lines].sort(([a], [b]) => a - b).flatMap(([index, line]) => {
      const missing = index - next;
      next = index + 1;
      return missing ? [`[… ${missing} message${missing === 1 ? "" : "s"} left out for length …]`, line] : [line];
    });
  }
  return {
    text: `<conversation-so-far>\nThis is a fresh agent session for a conversation that already has history. The messages below are that history, for context; the request follows after.\n\n${kept.join("\n\n")}\n</conversation-so-far>\n\n`,
    carried, total: all.length, shortened,
  };
}

/** For the activity: "3 messages", or "12 of 40 messages, 1 shortened". */
export function carriedCount({ carried, total, shortened }: CarriedHistory): string {
  return `${carried < total ? `${carried} of ${total}` : total} message${total === 1 ? "" : "s"}${shortened ? `, ${shortened} shortened` : ""}`;
}

/** A sent context file keeps only its label, so its chip's preview is read again from the file. */
async function withExcerpts(attachments: readonly MessageAttachment[]): Promise<MessageAttachment[]> {
  return Promise.all(attachments.map(async (file) => file.context
    ? { ...file, context: { ...file.context, excerpt: file.context.excerpt || await readFileStart(file.path, CONTEXT_EXCERPT_CHARS).catch(() => "") } }
    : file));
}

/** The folder as a restore left it, so Redo can tell the user's later edits from its own. */
function afterRef(sessionId: string, pointId: string): string {
  return threadSnapshotRef(sessionId, "redo", `${pointId}-after`);
}

export class Branching {
  constructor(private readonly host: BranchingHost) {}

  private get repos(): CapsuleRepositories {
    return this.host.repos;
  }

  /** The turn as it is once its folder's snapshot has landed: that is saved just after the turn ends. */
  private async withSnapshot(runId: string | undefined): Promise<Run | undefined> {
    const run = runId ? this.repos.getRun(runId) : undefined;
    if (!run || run.checkpointRef) return run;
    const cwd = run.workingDirectory ?? this.host.cwdForRun(run);
    if (cwd) await this.host.snapshotsSettled(cwd);
    return this.repos.getRun(run.id);
  }

  /** Restore a thread to one of its turns: its files, its conversation, or both. */
  async restore(runId: string, scope: RestoreScope): Promise<RestoreResult> {
    this.host.assertWorkAllowed();
    const target = scope === "conversation" ? this.repos.getRun(runId) : await this.withSnapshot(runId);
    const session = target ? this.repos.getSession(target.sessionId) : undefined;
    if (!target || !session) return { ok: false, detail: "That turn is no longer in this conversation." };
    const files = scope !== "conversation";
    if (files && !target.checkpointRef) return { ok: false, detail: "That turn has no saved snapshot, so its files cannot be restored. Restore the conversation only." };
    return this.apply({ session, scope, target, filesFrom: files ? this.endOf(target) : undefined, cutMessageId: scope === "files" ? undefined : this.cutAfter(session.id, target.id) });
  }

  /**
   * Edit from here: a conversation restore to the turn before a prompt, which
   * also hands the prompt back. With files, the folder goes back to how that
   * prompt's turn found it, so edits made by hand before it are kept.
   */
  async editFrom(sessionId: string, messageId: string, restoreFiles: boolean): Promise<RestoreResult> {
    this.host.assertWorkAllowed();
    const session = this.repos.getSession(sessionId);
    if (!session) return { ok: false, detail: "That conversation no longer exists." };
    const transcript = this.repos.listMessages(sessionId);
    const anchor = transcript.findIndex((item) => item.id === messageId);
    const prompt = transcript[anchor];
    if (!prompt || prompt.role !== "user" || prompt.kind === "steer") return { ok: false, detail: "Choose one of your own prompts to edit from." };
    const split = this.repos.splitTranscript(sessionId, messageId);
    const removed = new Set(split.after.runIds);
    /*
     * The turn before is the newest kept run. Timestamps alone are not
     * enough: a run is stamped a moment before its own prompt, so the edited
     * turn could look "earlier" than itself.
     */
    const kept = this.repos.listRuns(sessionId).filter((run) => !removed.has(run.id) && run.createdAt <= prompt.createdAt);
    const target = kept[0];
    const own = prompt.runId ? this.repos.getRun(prompt.runId) : undefined;
    const start = restoreFiles && own ? await this.startOf(own) : undefined;
    // Without it, files come back as the turn just before left them; an older snapshot would also undo that turn.
    const before = restoreFiles && !start ? await this.withSnapshot(target?.id) : undefined;
    if (restoreFiles && !start && !before) return { ok: false, detail: "No earlier turn has a saved snapshot to restore files from. Edit from here without restoring files, or restore the files of a turn instead." };
    if (before && !before.checkpointRef) return { ok: false, detail: "The turn before this one has no saved snapshot, so restoring files would also undo that turn. Edit from here without restoring files, or restore the files of an earlier turn instead." };
    return this.apply({ session, scope: restoreFiles ? "both" : "conversation", target, filesFrom: start ?? (before && this.endOf(before)), cutMessageId: messageId, edit: { prompt, skillId: prompt.runId ? this.repos.getRun(prompt.runId)?.skillId : undefined } });
  }

  /** The folder as a turn left it. */
  private endOf(run: Run): RestorePlan["filesFrom"] {
    return run.checkpointRef ? { ref: run.checkpointRef, cwd: this.host.cwdForRun(run), savedAt: run.completedAt ?? run.updatedAt } : undefined;
  }

  /** The folder as a turn found it, when that was saved. */
  private async startOf(run: Run): Promise<RestorePlan["filesFrom"]> {
    const cwd = this.host.cwdForRun(run);
    const ref = threadSnapshotRef(run.sessionId, "base", run.id);
    return cwd && await hasCheckpoint(cwd, ref) ? { ref, cwd, savedAt: run.createdAt } : undefined;
  }

  /** The first message after a turn's last one, where a conversation restore cuts. */
  private cutAfter(sessionId: string, runId: string): string | undefined {
    const transcript = this.repos.listMessages(sessionId);
    let last = -1;
    transcript.forEach((message, index) => { if (message.runId === runId) last = index; });
    return last < 0 ? undefined : transcript[last + 1]?.id;
  }

  private async apply(plan: RestorePlan): Promise<RestoreResult> {
    const { session } = plan;
    if (this.host.turnActive(session.id)) return { ok: false, detail: "A turn is running in this conversation. Stop it or wait before restoring." };
    const pointId = createId("restore");
    let filesRef: string | undefined;
    let filesCwd: string | undefined;
    let filesDetail = "";
    if (plan.filesFrom) {
      const { cwd } = plan.filesFrom;
      if (!cwd) return { ok: false, detail: "That turn has no working directory." };
      const refusal = this.host.folderRefusal(session.id, cwd, plan.filesFrom.savedAt);
      if (refusal) return { ok: false, detail: refusal };
      const snapshot = threadSnapshotRef(session.id, "redo", pointId);
      const result = await this.host.rewriteFolder(cwd, plan.filesFrom.ref, snapshot);
      if (!result.ok) return { ok: false, detail: await this.recoverFolder(result.detail, { id: pointId, sessionId: session.id, targetRunId: plan.target?.id, cwd, snapshot }) };
      await captureCheckpoint(cwd, afterRef(session.id, pointId), { skipLarge: true });
      filesRef = snapshot;
      filesCwd = cwd;
      filesDetail = result.detail;
    }
    const conversation = plan.scope !== "files";
    const split = conversation && plan.cutMessageId ? this.repos.splitTranscript(session.id, plan.cutMessageId) : undefined;
    const hiding = Boolean(split && (split.after.messageIds.length || split.after.runIds.length));
    if (hiding) await this.host.closeAgent(session);
    let point: RestorePointRecord | undefined;
    try {
      point = this.record(plan, { id: pointId, filesRef, filesCwd }, hiding ? split : undefined);
    } catch (error) {
      this.host.log(`A restore could not be saved: ${error instanceof Error ? error.message : String(error)}`);
      const back = !filesRef || !filesCwd || await this.putBack(filesCwd, filesRef);
      return { ok: false, detail: `Capsule could not save the copy that Redo needs, so nothing was removed from the conversation. Check the free disk space and try again.${back ? "" : ` The files were already restored; the ones from just before are kept at ${filesRef}.`}` };
    }
    if (!point) {
      return { ok: true, detail: plan.scope === "conversation" ? "This is the latest turn, so there was nothing to hide." : "Nothing changed." };
    }
    this.host.emit("harness-updated");
    this.host.emit("files-updated");
    const hidden = point.hiddenMessages;
    const parts = [
      ...(hiding ? [`Removed ${hidden} message${hidden === 1 ? "" : "s"} from the conversation`] : []),
      ...(filesRef ? [plan.edit ? "restored the files from before that message" : "restored the files"] : []),
    ];
    const sentence = parts.join(" and ");
    return {
      ok: true,
      detail: `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.${hiding ? " The next turn starts a fresh agent session." : ""}${filesDetail.replace(/^Restored the folder\./, "")}`,
      ...(plan.edit ? { prompt: plan.edit.prompt.content, attachments: await withExcerpts(plan.edit.prompt.attachments ?? []), ...(plan.edit.skillId ? { skillId: plan.edit.skillId } : {}) } : {}),
      redo: publicPoint(point),
    };
  }

  /**
   * The turns leave the conversation only together with the record that can
   * bring them back. One step for the store, so nothing in here may wait.
   */
  private record(plan: RestorePlan, files: { id: string; filesRef?: string; filesCwd?: string }, split: TranscriptSplit | undefined): RestorePointRecord | undefined {
    if (!files.filesRef && !split) return undefined;
    const { session } = plan;
    let point: RestorePointRecord | undefined;
    this.repos.transaction(() => {
      let agentBefore: RestorePointRecord["agentBefore"];
      let parkedRows: RestorePointRecord["parkedRows"] = {};
      if (split) {
        const current = this.repos.getSession(session.id)!;
        agentBefore = { openclawSessionKey: current.openclawSessionKey, directSession: current.directSession, harnessState: current.harnessState, carryOver: current.carryOver };
        parkedRows = this.repos.parkTranscript(split.after.messageIds, split.after.runIds);
        /*
         * The agent's session goes, so the next turn starts without the hidden
         * turns. Its route and saved controls stay, and the kept turns travel
         * with the next prompt so the fresh session is not starting blind.
         */
        current.carryOver = carryOverFor(current, split.before.messageIds.length > 0);
        current.openclawSessionKey = undefined;
        current.directSession = undefined;
        current.harnessState = "closed";
        current.updatedAt = nowIso();
        this.repos.updateSession(current);
        this.host.turnsRemoved(session.id, split.after.runIds);
      }
      point = {
        id: files.id,
        sessionId: session.id,
        targetRunId: plan.target?.id,
        scope: plan.scope,
        edit: Boolean(plan.edit),
        createdAt: nowIso(),
        filesSaved: Boolean(files.filesRef),
        filesRef: files.filesRef,
        filesCwd: files.filesCwd,
        parkedRows,
        hiddenMessages: split?.after.messageIds.length ?? 0,
        agentBefore,
      };
      this.repos.insertRestorePoint(point);
    });
    return point;
  }

  /** The restore Redo would reverse, or undefined once a new turn has made it moot. */
  redoPoint(sessionId: string): RedoPoint | undefined {
    const latest = this.repos.latestRestorePoint(sessionId);
    if (!latest || this.repos.hasMessagesSince(sessionId, latest.createdAt)) return undefined;
    return publicPoint(latest);
  }

  /** Reverse the latest restore: its files, its hidden turns and the agent session it dropped. */
  async redo(sessionId: string): Promise<RestoreResult> {
    this.host.assertWorkAllowed();
    const point = this.repos.listRestorePoints(sessionId)[0];
    if (!point) return { ok: false, detail: "There is no restore to redo in this conversation." };
    if (this.repos.hasMessagesSince(sessionId, point.createdAt)) {
      await this.discard(sessionId);
      return { ok: false, detail: "This conversation has a new turn since the restore, so it can no longer be redone." };
    }
    if (this.host.turnActive(sessionId)) return { ok: false, detail: "A turn is running in this conversation. Stop it or wait before redoing." };
    let edited: RestorePointRecord | undefined;
    if (point.filesRef && point.filesCwd) {
      const refusal = this.host.folderRefusal(sessionId, point.filesCwd, point.createdAt);
      if (refusal) return { ok: false, detail: refusal };
      const id = createId("restore");
      const cwd = point.filesCwd;
      const snapshot = threadSnapshotRef(sessionId, "redo", id);
      const result = await this.host.rewriteFolder(cwd, point.filesRef, snapshot);
      if (!result.ok) {
        const back = await this.putBack(cwd, snapshot);
        return { ok: false, detail: back ? result.detail : `${result.detail} The folder may be partly restored; its files from just before are kept at ${snapshot}.` };
      }
      // Only the restore's own result may be replaced without a copy.
      if (await sameCheckpointFiles(cwd, snapshot, afterRef(sessionId, point.id))) await deleteCheckpointRef(cwd, snapshot).catch(() => undefined);
      else {
        // This point has no after-snapshot, so another Redo saves what it replaces too and nothing drops out.
        edited = { id, sessionId, targetRunId: point.targetRunId, scope: "files", edit: false, createdAt: nowIso(), filesSaved: true, filesRef: snapshot, filesCwd: cwd, parkedRows: {}, hiddenMessages: 0 };
      }
    }
    // The turns come back and their record goes in one step, so an interrupted Redo can be tried again.
    this.repos.transaction(() => {
      if (point.hiddenMessages || Object.values(point.parkedRows).some((rows) => rows?.length)) {
        this.repos.unparkTranscript(point.parkedRows);
        const current = this.repos.getSession(sessionId)!;
        const before = point.agentBefore;
        /*
         * A direct session's native identity outlives its process, so the next
         * turn resumes the very session that remembers the turns just brought
         * back. A Gateway session was closed for good; a fresh one gets the
         * whole transcript instead.
         */
        if (before?.directSession) {
          current.openclawSessionKey = before.openclawSessionKey;
          current.directSession = before.directSession;
          current.harnessState = "closed";
          current.carryOver = before.carryOver;
        } else if (before?.openclawSessionKey) {
          current.carryOver = { ...carryOverFor(current, true), route: isDirectSessionKey(before.openclawSessionKey) ? "direct" : "gateway", replayTranscript: true };
        } else {
          current.carryOver = before?.carryOver;
        }
        current.updatedAt = nowIso();
        this.repos.updateSession(current);
      }
      this.repos.deleteRestorePoint(point.id);
      if (edited) this.repos.insertRestorePoint(edited);
    });
    await this.dropSnapshots(point);
    this.host.emit("harness-updated");
    this.host.emit("files-updated");
    const what = point.scope === "files" ? "the files" : point.scope === "conversation" ? "the conversation" : "the files and the conversation";
    return { ok: true, detail: `Put back ${what} as they were before the restore.${edited ? " The files it replaced, with the edits you made since, are saved: Redo again to return to them." : ""}` };
  }

  /** A new turn ends Redo: the hidden turns and the saved folder snapshot go. */
  async discard(sessionId: string): Promise<void> {
    for (const point of this.repos.listRestorePoints(sessionId)) {
      await this.dropPoint(point);
    }
  }

  private async dropPoint(point: RestorePointRecord): Promise<void> {
    await this.dropSnapshots(point);
    this.repos.deleteRestorePoint(point.id);
  }

  private async dropSnapshots(point: RestorePointRecord): Promise<void> {
    if (point.filesRef && point.filesCwd) {
      await deleteCheckpointRef(point.filesCwd, point.filesRef).catch(() => undefined);
      await deleteCheckpointRef(point.filesCwd, afterRef(point.sessionId, point.id)).catch(() => undefined);
    }
  }

  /** Return a folder to the snapshot taken just before a rewrite that failed. False when it could not be. */
  private async putBack(cwd: string, snapshot: string): Promise<boolean> {
    // No snapshot means the rewrite never started.
    if (!(await hasCheckpoint(cwd, snapshot))) return true;
    if (!(await this.host.rewriteFolder(cwd, snapshot)).ok) return false;
    await deleteCheckpointRef(cwd, snapshot).catch(() => undefined);
    return true;
  }

  /** After a failed restore: put the folder back, or leave a Redo point that can. */
  private async recoverFolder(detail: string, saved: { id: string; sessionId: string; targetRunId?: string; cwd: string; snapshot: string }): Promise<string> {
    if (await this.putBack(saved.cwd, saved.snapshot)) return detail;
    this.repos.insertRestorePoint({
      id: saved.id, sessionId: saved.sessionId, targetRunId: saved.targetRunId, scope: "files", edit: false, createdAt: nowIso(),
      filesSaved: true, filesRef: saved.snapshot, filesCwd: saved.cwd, parkedRows: {}, hiddenMessages: 0,
    });
    this.host.emit("files-updated");
    return `${detail} The folder may be partly restored. Redo puts back the copy saved just before.`;
  }

  /** Diff a turn's checkpoint against the folder as it is now: what restoring its files would change. */
  async compareRefs(runId: string): Promise<{ cwd: string; from: string; to: string }> {
    const run = await this.withSnapshot(runId);
    if (!run?.checkpointRef) throw new Error("That turn has no saved snapshot to compare.");
    const cwd = this.host.cwdForRun(run);
    if (!cwd) throw new Error("That turn has no working directory.");
    const current = threadSnapshotRef(run.sessionId, "compare");
    const captured = await captureCheckpoint(cwd, current, { skipLarge: true });
    if (!captured.ok) throw new Error(`Could not read the folder as it is now: ${captured.detail}`);
    return { cwd, from: current, to: run.checkpointRef };
  }

  /**
   * A new thread with this one's history up to and including a turn. The
   * original is only read. Agents cannot clone a live session at an older
   * turn, so the fork starts a fresh agent session that is handed the copied
   * transcript on its first prompt, on the same route the original used.
   */
  async fork(input: ForkSessionInput): Promise<Session> {
    this.host.assertWorkAllowed();
    const run = await this.withSnapshot(input.runId);
    const source = this.repos.getSession(input.sessionId);
    if (!source || !run || run.sessionId !== source.id) throw new Error("That turn is no longer in this conversation.");
    if (ACTIVE_RUN_STATUSES.has(run.status)) throw new Error("This turn is still running. Wait for it to finish before forking from it.");
    if (input.workspace === "worktree" && !run.checkpointRef) throw new Error("That turn has no saved snapshot, so a worktree cannot start from its files. Fork into the same folder instead.");
    const project = this.host.requireProject(source.projectId);
    const split = this.repos.splitTranscript(source.id, this.cutAfter(source.id, run.id));
    const fork = createSessionRecord(project, {
      projectId: project.id,
      title: `${source.title} (fork)`,
      mode: source.mode,
      workingDirectory: input.workspace === "same" ? source.workingDirectory : undefined,
      workspaceMode: input.workspace === "same" ? source.workspaceMode : "worktree",
    }, source.agentId);
    fork.permissionProfile = source.permissionProfile;
    fork.harnessId = source.harnessId;
    fork.acpMode = source.acpMode;
    fork.modelOverride = source.modelOverride;
    fork.turnMode = source.turnMode;
    fork.profileId = source.profileId;
    if (input.workspace === "same") fork.worktreeBranch = source.worktreeBranch;
    fork.carryOver = carryOverFor(source, split.before.messageIds.length > 0);
    fork.forkedFrom = this.forkRoot(source, run);
    if (input.workspace === "worktree") {
      await this.host.attachWorktree(fork, project);
      const restored = await restoreCheckpoint(fork.workingDirectory!, run.checkpointRef!);
      if (!restored.ok) throw new Error(`The worktree was created at ${fork.workingDirectory}, but its files could not be set to this turn: ${restored.detail}`);
    }
    this.repos.insertSession(fork);
    const copies: Array<{ cwd: string; from: string; to: string; optional?: boolean }> = [];
    const originals = new Map(split.before.runIds.map((id) => [id, this.repos.getRun(id)]));
    const byRef = new Map([...originals.values()].flatMap((item) => (item?.checkpointRef ? [[item.checkpointRef, item] as const] : [])));
    this.repos.copyTranscript({
      toSessionId: fork.id,
      messageIds: split.before.messageIds,
      runIds: split.before.runIds,
      workingDirectory: input.workspace === "worktree" ? fork.workingDirectory : undefined,
      checkpointRef: (ref, copyRunId) => {
        const to = `${checkpointRef(fork.id, 0)}/${copyRunId}`;
        const original = byRef.get(ref);
        const cwd = original ? this.host.cwdForRun(original) : undefined;
        if (original && cwd) copies.push({ cwd, from: ref, to }, { cwd, from: threadSnapshotRef(source.id, "base", original.id), to: threadSnapshotRef(fork.id, "base", copyRunId), optional: true });
        return to;
      },
    });
    // The copy owns its refs, so deleting either thread leaves the other's diffs readable.
    for (const copy of copies) {
      if (!(await copyCheckpointRef(copy.cwd, copy.from, copy.to).catch(() => false)) && !copy.optional) this.host.log(`Could not copy checkpoint ${copy.from} into a fork.`);
    }
    this.host.log(`Forked ${source.id} at a turn into ${fork.id}${input.workspace === "worktree" ? " in its own worktree" : ""}.`);
    this.host.emit("sessions-updated");
    return this.repos.getSession(fork.id) ?? fork;
  }

  /**
   * Forking a fork at a turn it copied is forking the original there: all
   * threads that share history up to that turn are one group of branches.
   */
  private forkRoot(session: Session, run: Run): { sessionId: string; runId: string } {
    let current = { session, run };
    for (let depth = 0; depth < 16; depth += 1) {
      const origin = current.session.forkedFrom;
      if (!origin || current.run.createdAt >= current.session.createdAt) break;
      const parent = this.repos.getSession(origin.sessionId);
      const match = parent && this.repos.listRuns(parent.id).find((item) => item.createdAt === current.run.createdAt && item.prompt === current.run.prompt);
      if (!parent || !match) break;
      current = { session: parent, run: match };
    }
    return { sessionId: current.session.id, runId: current.run.id };
  }

  /** Every group of branches this thread belongs to, anchored on its own turns. */
  branches(sessionId: string): ForkBranchGroup[] {
    const session = this.repos.getSession(sessionId);
    if (!session) return [];
    const sessions = this.repos.listSessions();
    const keys = new Map<string, { sessionId: string; runId: string }>();
    for (const other of sessions) {
      if (other.forkedFrom?.sessionId === session.id) keys.set(`${other.forkedFrom.sessionId}:${other.forkedFrom.runId}`, other.forkedFrom);
    }
    if (session.forkedFrom) keys.set(`${session.forkedFrom.sessionId}:${session.forkedFrom.runId}`, session.forkedFrom);
    if (!keys.size) return [];
    const runs = this.repos.listRunOutlines(session.id);
    const groups: ForkBranchGroup[] = [];
    for (const key of keys.values()) {
      const root = sessions.find((item) => item.id === key.sessionId);
      const rootRun = this.repos.getRun(key.runId);
      const forks = sessions
        .filter((item) => item.forkedFrom?.sessionId === key.sessionId && item.forkedFrom.runId === key.runId)
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
      const members = [...(root ? [root] : []), ...forks];
      if (members.length < 2) continue;
      const anchor = session.id === key.sessionId
        ? rootRun
        : runs.find((item) => rootRun && item.createdAt === rootRun.createdAt && this.repos.getRun(item.id)?.prompt === rootRun.prompt)
          ?? runs.find((item) => item.createdAt < session.createdAt);
      if (!anchor) continue;
      const branches = members.map((member): ForkBranch => {
        const original = member.id === key.sessionId;
        const since = original ? rootRun?.createdAt ?? member.createdAt : member.createdAt;
        const later = this.repos.listRunOutlines(member.id).filter((item) => (original ? item.createdAt > since : item.createdAt >= since));
        return {
          sessionId: member.id,
          title: member.title,
          original,
          ...(original ? {} : { forkedAt: member.createdAt }),
          worktree: member.workspaceMode === "worktree" && (!root || member.workingDirectory !== root.workingDirectory || original),
          turnsSince: later.length,
          ...(later[0] ? { latestStatus: later[0].status } : {}),
          archived: member.state === "archived",
        };
      });
      groups.push({ anchorRunId: anchor.id, branches, currentIndex: members.findIndex((member) => member.id === session.id) });
    }
    return groups;
  }
}

function publicPoint(point: Omit<RestorePointRecord, "parkedRows">): RedoPoint {
  return {
    id: point.id,
    sessionId: point.sessionId,
    ...(point.targetRunId ? { targetRunId: point.targetRunId } : {}),
    scope: point.scope,
    ...(point.edit ? { edit: true } : {}),
    createdAt: point.createdAt,
    filesSaved: point.filesSaved,
    hiddenMessages: point.hiddenMessages,
  };
}
