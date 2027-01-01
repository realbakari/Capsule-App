import path from "node:path";
import {
  ellipsis,
  formatResetTime,
  channelBrief, channelNews, channelWakePrompt, createId, isChannel, memberName, readMentions, readWake, sender, teamBrief, wakeMessageSeqs, wakePinSeqs, wakePrompt,
  TEAM_BOARD_PAGE, TEAM_MAX, TEAM_MESSAGE_LIMIT, TEAM_WAKE_LIMIT,
  type ChannelNews, type FollowUpBehavior, type HarnessId, type MessageAttachment, type Project, type Run, type Session, type StartTeamInput, type Team, type TeamCandidate,
  type TeamMember, type TeamMemberState, type TeamMessage, type TeamOp, type TeamTask, type TeamView, type ThreadOrigin,
} from "@capsule/shared";
import { titleFromPrompt } from "@capsule/sessions";
import { give, giveUpTo, isGiven, takeBack } from "./given.js";
import type { ToolResult } from "./project-memory.js";

/**
 * Teams: conversations with different agents that work in one folder and talk
 * on a shared board. Each member is an ordinary conversation, so approvals,
 * stopping, checkpoints and review work as they do anywhere. This owns only
 * the board, who has read what, and when a mention starts a turn.
 */
export interface TeamHost {
  list(): Team[];
  save(team: Team): void;
  append(message: Omit<TeamMessage, "seq">): TeamMessage;
  messages(teamId: string, after?: number, limit?: number): TeamMessage[];
  message(teamId: string, seq: number): TeamMessage | undefined;
  tasks?(teamId: string): TeamMessage[];
  assertWorkAllowed(): void;
  requireProject(id: string): Project;
  projectName(id: string): string | undefined;
  /** Why this agent cannot join, or undefined. */
  refusal(harnessId: HarnessId): string | undefined;
  createConversation(input: { project: Project; candidate: TeamCandidate; title: string; worktree?: boolean; origin?: ThreadOrigin }): Promise<Session>;
  /** A conversation in the lead's folder, with the lead's permission or a stricter one. */
  createMember(lead: Session, candidate: TeamCandidate, title: string): Session;
  deleteSession(id: string): Promise<void>;
  session(id: string): Session | undefined;
  latestRun(sessionId: string): Run | undefined;
  replyOf(run: Run): string | undefined;
  send(sessionId: string, content: string): Promise<unknown>;
  /** Stop the turn running in this conversation, if there is one. When `channelOnly`, leave private turns running. */
  stopTurn(sessionId: string, channelOnly?: boolean): Promise<unknown>;
  /** Put a wake in the conversation's queue, in place of one already waiting. False when the queue is held, so it stays there. */
  queueWake(sessionId: string, content: string, /** The files of the messages in it. Those that are gone, or too much for one turn, stay out. */ files: MessageAttachment[], /** The person is behind it, so a queue held after a failure goes too. */ release: boolean): boolean;
  dropWake(sessionId: string): void;
  /** When the account this conversation's agent uses has allowance again, while it is known to have none. */
  limitedUntil?(sessionId: string): number | undefined;
  wakeWaiting(sessionId: string): boolean;
  /** Whether a message has left this conversation's queue and its turn is still starting. */
  turnStarting?(sessionId: string): boolean;
  /** Whether a queued wake in this conversation is held waiting for the person. */
  wakeHeld?(sessionId: string): boolean;
  /** Whether a person's channel message may join this conversation's running turn right now. */
  canSteer?(sessionId: string, followUps?: FollowUpBehavior): boolean;
  /** Send a channel wake into the running turn; undefined if the turn could not take it. */
  steerWake?(sessionId: string, content: string): Promise<{ runId: string; read: boolean } | undefined>;
  /** Channel wake prompts persisted on `kind: "steer"` messages for `runId`. */
  steeredWakes?(sessionId: string, runId: string): string[];
  /** Message numbers currently in flight or accepted as channel steers on the active turn. */
  activeSteerSeqs?(sessionId: string): number[];
  /** Channel steer message numbers already settled by an explicit or seen reply/task finish. */
  settledSteers?(sessionId: string): number[];
  saveSettledSteers?(sessionId: string, seqs: readonly number[]): void;
  /** Hold this conversation's follow-up queue after a stopped or interrupted turn. */
  holdWake?(sessionId: string, reason: string): void;
  run?(runId: string): Run | undefined;
  /** When the person last wrote in this conversation themselves. */
  personWroteAt(sessionId: string): string | undefined;
  /** Capsule is closing, and the database with it. */
  stopped(): boolean;
  /** The board changed, and what an agent wrote in a channel if that is why. */
  emit(said?: ChannelNews): void;
  log(message: string): void;
  now(): string;
}

/** A member whose wake did not go, and why. */
export type Stuck = { name: string; why: string };
/** Where a message goes in a channel: a thread it answers in, and the work it asks for. */
export interface MessagePlace { thread?: number; task?: TeamTask; files?: MessageAttachment[]; /** The turn it is written in. */ runId?: string }
/** Fields of a run needed to match its wake tags and answers. */
type WakeRun = Pick<Run, "id" | "sessionId" | "prompt" | "createdAt">;

const REPORT_EXCERPT = 800;
const CHANNEL_WAKE_MESSAGES = 40;
const EDITS_KEPT = 500;
const NO_TEAM: ToolResult = { ok: false, detail: "This conversation is not on a team." };

export class Teams {
  /** A finished turn is announced again when its snapshot lands; only the first counts. */
  private readonly ended = new Set<string>();
  /** In-flight mid-turn channel steers so `updateChannel` can settle before returning its view. */
  private readonly steers = new Set<Promise<void>>();

  /** The files each conversation changed, in which turn and when. At most `EDITS_KEPT`, the oldest forgotten first. */
  private readonly edits = new Map<string, Map<string, { runId: string; at: string }>>();
  /** The turn each conversation is changing files in now, and the turns it was already noted to clash with. */
  private readonly editing = new Map<string, { runId: string; told: Set<string> }>();

  constructor(private readonly host: TeamHost) {}

  async flushSteers(): Promise<boolean> {
    if (!this.steers.size) return false;
    await Promise.allSettled([...this.steers]);
    return true;
  }

  list(): TeamView[] {
    return this.host.list().filter((team) => !isChannel(team)).map((team) => this.view(team));
  }

  of(sessionId: string): Team | undefined {
    return this.host.list().find((team) => !team.endedAt && team.members.some((member) => member.sessionId === sessionId));
  }

  brief(sessionId: string): string | undefined {
    const team = this.of(sessionId);
    return team && (isChannel(team) ? channelBrief(team, sessionId, this.host.projectName) : teamBrief(team, sessionId));
  }

  async start(input: StartTeamInput): Promise<TeamView> {
    this.host.assertWorkAllowed();
    const project = this.host.requireProject(input.projectId);
    const refusals = [...new Set(input.members.map((member) => member.harnessId))].map((id) => this.host.refusal(id)).filter((reason): reason is string => Boolean(reason));
    if (refusals.length) throw new Error(refusals.join(" "));
    const title = titleFromPrompt(input.goal);
    const created: Session[] = [];
    const members: TeamMember[] = [];
    try {
      for (const candidate of input.members) {
        const name = memberName(candidate.harnessId, members.map((member) => member.name));
        const lead = created[0];
        const session = lead ? this.host.createMember(lead, candidate, `${candidate.role ?? name} · ${title}`)
          : await this.host.createConversation({ project, candidate, title, worktree: input.worktree === true });
        created.push(session);
        members.push({ sessionId: session.id, name, harnessId: candidate.harnessId, ...(candidate.role ? { role: candidate.role } : {}), readTo: 0 });
      }
    } catch (error) {
      for (const session of created.reverse()) await this.host.deleteSession(session.id).catch(() => undefined);
      throw error;
    }
    const team: Team = { id: createId("team"), projectId: project.id, goal: input.goal, members, wakes: 0, createdAt: this.host.now() };
    this.host.save(team);
    this.host.emit();
    void this.host.send(members[0]!.sessionId, input.goal).catch((error: unknown) => {
      this.note(team.id, `The lead could not start: ${error instanceof Error ? error.message : String(error)}`);
    });
    return this.view(team);
  }

  apply(teamId: string, op: TeamOp): TeamView {
    const team = this.require(teamId);
    if (op.type === "end") {
      for (const member of team.members) this.host.dropWake(member.sessionId);
      this.save({ ...team, endedAt: this.host.now(), paused: undefined });
      return this.view(this.require(teamId));
    }
    this.host.assertWorkAllowed();
    if (team.endedAt) throw new Error("This team has ended. Start a new one.");
    if (op.type === "add") return this.add(team, op.member);
    if (op.type === "stop") this.stop(team);
    else if (op.type === "continue") this.resume(team);
    else {
      // Words to nobody in particular are for the one who answers for the work.
      const named = readMentions(op.text, team.members, "you");
      this.say(team, op.text, named.length ? named : [team.members[0]!.name]);
    }
    return this.view(this.require(teamId));
  }

  /** The person speaks. Writing to a board that stands still lets it go on, but does not start again what they stopped. */
  say(team: Team, text: string, to: string[], more?: MessagePlace): void {
    const missed = team.paused && !team.stopped ? this.missed(team) : [];
    this.save(this.cleared(team));
    const { message } = this.post(team.id, "you", text, to, more);
    this.tell(team.id, this.wake(team.id, missed.filter((name) => !to.includes(name)), true), message.thread);
  }

  resume(team: Team): void {
    const missed = this.missed(team);
    this.save({ ...team, wakes: 0, paused: undefined, stopped: undefined });
    this.tell(team.id, this.wake(team.id, missed, true));
  }

  /** Members with unanswered tags that nothing is running or scheduled to answer. */
  stalled(team: Team): TeamMember[] {
    if (team.endedAt || team.paused) return [];
    return team.members.filter((member) => {
      if (this.pendingTags(team, member).length === 0) return false;
      const state = this.state(member);
      return state === "stopped" || state === "idle" || state === "not-started"
        || (state === "queued" && Boolean(this.host.wakeHeld?.(member.sessionId)));
    });
  }

  retry(team: Team): void {
    this.tell(team.id, this.wake(team.id, this.stalled(team).map((member) => member.name), true));
  }

  /** Free to go on, without the work the person stopped. */
  cleared(team: Team): Team {
    const members = team.stopped
      ? team.members.map((member) => ({ ...member, waiting: undefined, turnTags: undefined, wakeFrom: undefined, turnFrom: undefined }))
      : team.members;
    return { ...team, members, wakes: 0, paused: undefined, stopped: undefined };
  }

  /** Everyone stops: turns under way, and those a mention had lined up. Continue starts both again. */
  stop(team: Team): void {
    this.save({ ...team, paused: `You stopped everyone. ${isChannel(team) ? "Choose Continue to start that work again, or write what to do instead." : "Nothing starts until you write or choose Continue."}`, stopped: true });
    for (const { name, sessionId } of team.members) {
      this.host.dropWake(sessionId);
      void this.host.stopTurn(sessionId, isChannel(team)).catch((error: unknown) => this.note(team.id, `@${name} could not be stopped: ${error instanceof Error ? error.message : String(error)}`));
    }
  }

  /** The board tools, called by an agent for the conversation it runs in. */
  call(sessionId: string, name: string, args: Record<string, unknown>): ToolResult {
    const team = this.of(sessionId);
    const me = team?.members.find((member) => member.sessionId === sessionId);
    if (!team || !me || isChannel(team)) return NO_TEAM;
    if (name === "list_team") {
      const states = this.states(team);
      return { ok: true, detail: `You are @${me.name}.`, data: team.members.map((member, index) => ({ name: member.name, lead: index === 0, ...(member.role ? { role: member.role } : {}), state: states[member.sessionId], ...this.limit(member) })) };
    }
    if (name === "read_messages") {
      const unread = this.unread(team, me);
      this.markRead(team, me);
      return unread.length
        ? { ok: true, detail: `${unread.length} new ${unread.length === 1 ? "message" : "messages"}.`, data: unread.map(({ from, text, createdAt }) => ({ from: sender(from), text, at: createdAt })) }
        : { ok: true, detail: "Nothing new on the board." };
    }
    if (name === "post_message") {
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (!text) return { ok: false, detail: "Write the message in text." };
      if (text.length > TEAM_MESSAGE_LIMIT) return { ok: false, detail: `This message has ${text.length} characters, and ${TEAM_MESSAGE_LIMIT} is the most. Put long results in a file and name it.` };
      const mentions = readMentions(text, team.members, me.name);
      const { stuck } = this.post(team.id, me.name, text, mentions);
      this.settle(team.id, sessionId);
      return { ok: true, detail: `Posted. ${this.outcome(team.id, mentions, stuck)}` };
    }
    return { ok: false, detail: `No such tool: ${name}.` };
  }

  /** What naming these people did, for the agent that named them. */
  outcome(teamId: string, mentions: readonly string[], stuck: readonly Stuck[]): string {
    const paused = this.require(teamId).paused;
    const named = mentions.filter((item) => item !== "you");
    if (!named.length) return mentions.includes("you") ? "The person sees it, and their answer starts a turn." : "Nobody was named, so nobody gets a turn for it.";
    if (paused) return paused;
    const woken = named.filter((item) => !stuck.some((other) => other.name === item));
    const limited = this.require(teamId).members.flatMap((member) => woken.includes(member.name) ? Object.values(this.limit(member)).map((limit) => `@${member.name}: ${limit}, so its turn may fail.`) : []);
    return [...(woken.length ? [`${woken.map((item) => `@${item}`).join(", ")} will get a turn.`] : []), ...limited, ...stuck.map(stuckLine)].join(" ");
  }

  /** Said to agents, so that one does not hand work to a colleague who cannot do it now. */
  limit(member: TeamMember): { limit?: string } {
    const until = this.host.limitedUntil?.(member.sessionId);
    return until ? { limit: `Usage limit reached until ${formatResetTime(new Date(until))}` } : {};
  }

  /** A member's turn changed these files. Two at work on one can undo each other, so the person is told. */
  edited(run: Pick<Run, "id" | "sessionId" | "createdAt" | "workingDirectory">, files: readonly string[]): void {
    const found = this.memberOf(run.sessionId);
    if (!found) return;
    const { team, member: me } = found, at = this.host.now();
    let turn = this.editing.get(run.sessionId);
    if (turn?.runId !== run.id) this.editing.set(run.sessionId, turn = { runId: run.id, told: new Set() });
    const mine = this.edits.get(run.sessionId) ?? new Map<string, { runId: string; at: string }>();
    this.edits.set(run.sessionId, mine);
    for (const file of files) {
      mine.delete(file);
      mine.set(file, { runId: run.id, at });
      if (mine.size > EDITS_KEPT) mine.delete(mine.keys().next().value!);
      for (const other of team.members) {
        const theirs = other.sessionId === run.sessionId ? undefined : this.edits.get(other.sessionId)?.get(file);
        if (!theirs || turn.told.has(theirs.runId)) continue;
        const theirTurn = this.editing.get(other.sessionId);
        // One that ended before this turn began left a file this turn has read as it is.
        if (theirTurn?.runId !== theirs.runId && theirs.at <= run.createdAt) continue;
        // Once for two turns: they may share many files, and a note for each would bury the channel.
        turn.told.add(theirs.runId);
        if (theirTurn?.runId === theirs.runId) theirTurn.told.add(run.id);
        this.note(team.id, `@${other.name} and @${me.name} changed ${path.relative(run.workingDirectory ?? "", file)} at the same time. Check that neither undid the other's work, there and in other files.`);
      }
    }
  }

  /** A member's turn is over. One that said nothing on the board is reported to the lead, so work is never lost in silence. */
  runEnded(run: Run): void {
    // Also in an archived channel, which may be restored.
    if (this.editing.get(run.sessionId)?.runId === run.id) this.editing.delete(run.sessionId);
    const found = this.memberOf(run.sessionId);
    if (!found || this.ended.has(run.id)) return;
    this.ended.add(run.id);
    if (this.ended.size > 1_000) this.ended.delete(this.ended.values().next().value!);
    let { team, member: me } = found;
    if ((run.status === "cancelled" && team.stopped) || run.status === "failed" || run.status === "blocked") {
      const restored = this.restoreUnanswered(team, me, run, run.status !== "cancelled");
      if (restored) ({ team, member: me } = restored);
    }
    const lead = team.members[0]!;
    if (isChannel(team)) this.answerInThread(team, me, run);
    else if (run.status === "cancelled") {
      if (!team.stopped) this.note(team.id, `@${me.name} was stopped before finishing.`);
    } else if (me !== lead) {
      // A post that names nobody starts no turn, so it has told no one.
      const spoke = this.host.messages(team.id).some((message) => message.from === me.name && message.mentions.length > 0 && message.createdAt >= run.createdAt);
      if (run.status === "completed" && !spoke) {
        const reply = (this.host.replyOf(run) ?? "").trim();
        this.post(team.id, me.name, `@${lead.name} ${reply ? excerpt(reply) : "I finished, with nothing to report."}`, [lead.name]);
      } else if (run.status === "failed" || run.status === "blocked") {
        this.post(team.id, "capsule", `@${lead.name} @${me.name} stopped before finishing${run.error ? `: ${excerpt(run.error)}` : "."}`, [lead.name]);
      }
    }
    const latest = this.memberOf(run.sessionId);
    if (latest?.member.turnTags?.length) this.saveMember(latest.team, latest.member, { turnTags: undefined });
    this.host.emit();
  }

  /** A channel's turn answers each unanswered thread it was asked in, and reaches the agent that asked. */
  private answerInThread(team: Team, me: TeamMember, run: Run): void {
    const unanswered = [...groupByThread(this.unansweredTags(team, me, run)).entries()];
    if (!unanswered.length) return;
    const reply = run.status === "completed" ? (this.host.replyOf(run) ?? "").trim() : "";
    for (const [root, group] of unanswered) {
      const place = { thread: root };
      const waiting = askers(team, me, group);
      if (run.status === "completed") {
        // Never copy a private non-channel turn's final reply into the channel.
        if (unanswered.length > 1 || !readWake(run.prompt)) this.post(team.id, "capsule", `@${me.name} finished without answering this thread.`, waiting, place);
        else this.post(team.id, me.name, reply ? excerpt(reply, TEAM_MESSAGE_LIMIT - 1) : "I finished, with nothing to report.", waiting, { ...place, runId: run.id });
      } else if (run.status !== "cancelled") {
        // Keep private non-channel failure/blocked details in the conversation.
        const detail = readWake(run.prompt) && run.error ? `: ${excerpt(run.error)}` : ".";
        this.post(team.id, "capsule", `@${me.name} stopped before finishing${detail}`, waiting, place);
      } else this.note(team.id, `@${me.name} was stopped before finishing.`, place.thread);
    }
  }

  /** Wake and joined tags from `run`, and those in `joining`, that were not already answered during `run`. */
  private unansweredTags(team: Team, me: TeamMember, run: WakeRun, joining: readonly number[] = []): TeamMessage[] {
    const isWake = Boolean(readWake(run.prompt));
    const steeredSeqs = [...joining, ...isChannel(team) && this.host.steeredWakes ? this.host.steeredWakes(me.sessionId, run.id).flatMap(wakeMessageSeqs) : []];
    if (!isWake && !steeredSeqs.length) return [];
    const promptSeqs = isWake && isChannel(team) ? wakeMessageSeqs(run.prompt) : [];
    // In a channel only the wake prompt's numbers and tags joined to this run count; keep fallbacks for team boards.
    const seqs = isChannel(team) ? uniqueSorted([...promptSeqs, ...steeredSeqs]) : (me.turnTags ?? []);
    if (isChannel(team) && !seqs.length) return [];
    const tags = seqs.length ? this.messagesAt(team.id, seqs).filter((m) => m.from !== me.name && m.mentions.includes(me.name))
      : me.turnFrom !== undefined ? this.host.messages(team.id, me.turnFrom).filter((m) => m.from !== me.name && m.mentions.includes(me.name))
      : this.host.messages(team.id).filter((m) => m.seq <= (me.wakeFrom ?? me.readTo) && m.mentions.includes(me.name)).slice(-1);
    if (!tags.length) return [];
    if (!isChannel(team)) {
      const spoke = this.host.messages(team.id, tags[0]!.seq).some((m) => m.from === me.name && m.mentions.length > 0 && m.createdAt >= run.createdAt);
      return spoke ? [] : tags;
    }
    const answered = new Set<number>();
    for (const [root, group] of groupByThread(tags)) {
      if (this.threadAnsweredInRun(team.id, me.name, run.id, run.createdAt, root, group.at(-1)!.seq)) answered.add(root);
    }
    return tags.filter((tag) => !answered.has(tag.thread ?? tag.seq));
  }

  private threadAnsweredInRun(teamId: string, name: string, runId: string, createdAt: string | undefined, root: number, afterSeq: number): boolean {
    return this.host.messages(teamId, afterSeq).some((m) => m.from === name && (m.thread ?? m.seq) === root && (m.runId ? m.runId === runId : Boolean(createdAt && m.createdAt >= createdAt)));
  }

  /** Rebuilt wake prompt for unanswered tags of an interrupted wake turn, or undefined if settled, paused, or ended. */
  restartWake(run: WakeRun): string | undefined {
    const found = this.memberOf(run.sessionId);
    if (!found || found.team.endedAt || found.team.paused) return undefined;
    const tags = this.unansweredTags(found.team, found.member, run);
    if (!tags.length) return undefined;
    const turnTags = tags.map((tag) => tag.seq);
    const { team, member } = this.saveMember(found.team, found.member, { turnTags, ...this.recoverDelivery(found.team, found.member, run, turnTags) });
    return this.wakeText(team, member, tags);
  }

  /** Capsule quit during this member's turn. Unanswered wake and joined tags stay in `waiting` for Continue. */
  interrupted(run: WakeRun, joinedOnly = false): void {
    const found = this.memberOf(run.sessionId);
    if (!found) return;
    let { team, member: me } = found;
    const hasWake = Boolean(readWake(run.prompt));
    const restored = this.restoreUnanswered(team, me, run, true, joinedOnly);
    if (restored) {
      ({ team, member: me } = restored);
      if (me.turnTags?.length) ({ team, member: me } = this.saveMember(team, me, { turnTags: undefined }));
      if (isChannel(team)) {
        for (const root of groupByThread(restored.tags).keys()) this.note(team.id, `@${me.name} was interrupted when Capsule quit, before finishing.`, root);
        return;
      }
    } else {
      if (me.turnTags?.length) ({ team, member: me } = this.saveMember(team, me, { turnTags: undefined }));
      if (joinedOnly || hasWake) return;
      if (isChannel(team)) return this.note(team.id, `@${me.name} was interrupted when Capsule quit, before finishing.`);
    }
    const lead = team.members[0];
    if (!lead) return;
    this.save({ ...team, paused: team.paused ?? "Capsule quit during a turn, so the team waits for the person." });
    this.post(team.id, "capsule", `${me.sessionId === lead.sessionId ? "" : `@${lead.name} `}@${me.name} was interrupted when Capsule quit, before finishing.`, [lead.name]);
  }

  /** A deleted conversation leaves its team. A team without a lead, or alone, is over. */
  forget(sessionId: string): void {
    const team = this.of(sessionId);
    if (team) this.leave(team, sessionId);
    else this.forgetEdits(sessionId);
  }

  /** Take a member off its board. Its channel work ends, and each thread still waiting for it is told. */
  leave(team: Team, sessionId: string): void {
    this.forgetEdits(sessionId);
    const me = team.members.find((member) => member.sessionId === sessionId);
    if (!me) return;
    const run = this.host.latestRun(sessionId);
    const unanswered = isChannel(team) ? this.messagesAt(team.id, uniqueSorted([
      ...this.pendingTags(team, me),
      ...(run && !run.completedAt ? this.unansweredTags(team, me, run, this.host.activeSteerSeqs?.(sessionId)).map((tag) => tag.seq) : []),
    ])) : [];
    const members = team.members.filter((member) => member !== me);
    const over = !isChannel(team) && (team.members[0] === me || members.length < 2);
    if (over) for (const member of members) this.host.dropWake(member.sessionId);
    this.save({ ...team, members, ...(over ? { endedAt: this.host.now(), paused: undefined } : {}) });
    for (const [root, group] of groupByThread(unanswered)) {
      this.post(team.id, "capsule", `@${me.name} was removed before answering.`, askers(team, me, group), { thread: root });
    }
  }

  private forgetEdits(sessionId: string): void {
    this.edits.delete(sessionId);
    this.editing.delete(sessionId);
  }

  private add(team: Team, candidate: TeamCandidate): TeamView {
    if (team.members.length >= TEAM_MAX) throw new Error(`A team has at most ${TEAM_MAX} agents.`);
    const refusal = this.host.refusal(candidate.harnessId);
    if (refusal) throw new Error(refusal);
    const lead = this.host.session(team.members[0]!.sessionId);
    if (!lead) throw new Error("The lead's conversation no longer exists.");
    const name = memberName(candidate.harnessId, team.members.map((member) => member.name));
    const session = this.host.createMember(lead, candidate, `${candidate.role ?? name} · ${lead.title}`);
    this.save({ ...team, members: [...team.members, { sessionId: session.id, name, harnessId: candidate.harnessId, ...(candidate.role ? { role: candidate.role } : {}), readTo: this.host.messages(team.id).at(-1)?.seq ?? 0 }] });
    this.note(team.id, `@${name} joined${candidate.role ? `: ${candidate.role}` : ""}.`);
    return this.view(this.require(team.id));
  }

  note(teamId: string, text: string, thread?: number): void {
    // A deleted channel's turns still end.
    if (this.host.stopped() || !this.host.list().some((team) => team.id === teamId)) return;
    this.host.append({ teamId, from: "capsule", text, mentions: [], createdAt: this.host.now(), ...(thread ? { thread } : {}) });
    this.host.emit();
  }

  post(teamId: string, from: string, text: string, mentions: string[], place: MessagePlace = {}): { message: TeamMessage; stuck: Stuck[] } {
    const message = this.host.append({ teamId, from, text, mentions, createdAt: this.host.now(), ...place });
    const stuck = this.wake(teamId, mentions.filter((name) => name !== "you"), from === "you", message.seq, place.thread);
    this.tell(teamId, stuck, place.thread);
    this.host.emit(channelNews(this.host.list().find((team) => team.id === teamId), message));
    return { message, stuck };
  }

  private tell(teamId: string, stuck: readonly Stuck[], thread?: number): void {
    if (stuck.length) this.note(teamId, stuck.map(stuckLine).join(" "), thread);
  }

  /** Whoever was named while the team stood still, and has not had a turn or answer for it. */
  private missed(team: Team): string[] {
    return team.members
      .filter((member) => this.pendingTags(team, member).length > 0 || this.unread(team, member).some((message) => message.mentions.includes(member.name)))
      .map((member) => member.name);
  }

  /** Start a turn for each, and return those whose turn cannot start. */
  private wake(teamId: string, names: readonly string[], byPerson = false, tagSeq?: number, thread?: number): Stuck[] {
    const stuck: Stuck[] = [];
    for (const name of names) {
      const team = this.require(teamId);
      const member = team.members.find((item) => item.name === name);
      if (!member || team.endedAt) continue;
      // Only a person's channel tag may join an active turn; another agent's tag always waits.
      if (isChannel(team) && byPerson && tagSeq !== undefined && this.host.canSteer?.(member.sessionId, team.followUps) && this.host.steerWake) {
        const target = this.messageAt(team.id, tagSeq);
        // A running turn takes only words, so a message with files waits for the next one.
        if (target && !target.files) {
          const prompt = this.wakeText(team, member, [target]);
          const attempt = this.host.steerWake(member.sessionId, prompt).then((result) => {
            if (result) this.joined(member.sessionId, result.runId, prompt, result.read, thread);
            else this.queueTags(teamId, member.name, [tagSeq], thread, true);
          }).finally(() => { this.steers.delete(attempt); });
          this.steers.add(attempt);
          continue;
        }
      }
      const problem = this.enqueueMember(team, member, tagSeq !== undefined ? [tagSeq] : [], byPerson, byPerson);
      if (problem) stuck.push(problem);
    }
    return stuck;
  }

  /** A person's channel message was accepted into a running turn. Leaves `waiting` and queued agent tags untouched. */
  joined(sessionId: string, runId: string, content: string, read: boolean, thread?: number): void {
    const found = this.memberOf(sessionId);
    const seqs = wakeMessageSeqs(content);
    if (!found || !seqs.length) return;
    const { team, member: me } = found;
    const run = this.host.run?.(runId);
    if (this.ended.has(runId) || run?.completedAt) {
      const unanswered = this.unsettled(team, me, seqs);
      const answered = seqs.filter((seq) => !unanswered.includes(seq));
      if (read) this.markDelivered(sessionId, [content], answered);
      if (unanswered.length) this.queueTags(team.id, me.name, unanswered, thread, run?.status === "completed");
      return;
    }
    this.saveMember(team, me, { turnTags: uniqueSorted([...(me.turnTags ?? []), ...seqs]), ...(read ? { given: give(me, seqs), pinsTold: pinsTold(team, me, [content]) } : {}) });
  }

  /** Record confirmed read of channel messages delivered mid-turn without advancing `readTo` over other threads. */
  markDelivered(sessionId: string, wakes: readonly string[], seqs = wakes.flatMap(wakeMessageSeqs)): void {
    const found = this.memberOf(sessionId);
    if (!found || !wakes.length) return;
    this.saveMember(found.team, found.member, { given: give(found.member, seqs), pinsTold: pinsTold(found.team, found.member, wakes) });
  }

  /** Steered channel wakes that were never read before Stop or Quit go back to `waiting` unless already settled or done. */
  returned(sessionId: string, wakes: readonly string[], held: string): void {
    const found = this.memberOf(sessionId);
    const seqs = uniqueSorted(wakes.flatMap(wakeMessageSeqs));
    if (!found || !seqs.length) return;
    const { team, member: me } = found;
    const returnedSet = new Set(seqs);
    const turnTags = me.turnTags?.filter((seq) => !returnedSet.has(seq));
    const pending = this.unsettled(team, me, seqs);
    const waiting = uniqueSorted([...this.pendingTags(team, me), ...pending]);
    const saved = this.saveMember(team, me, { waiting: waiting.length ? waiting : undefined, turnTags: turnTags?.length ? turnTags : undefined, wakeFrom: undefined });
    if (pending.length && !saved.team.endedAt && !saved.team.stopped && !saved.team.paused) {
      this.refreshWake(saved.team, saved.member, true);
      this.host.holdWake?.(sessionId, held);
    }
  }

  private queueTags(teamId: string, name: string, seqs: readonly number[], thread: number | undefined, release: boolean): void {
    const team = this.host.list().find((item) => item.id === teamId);
    const member = team?.members.find((item) => item.name === name);
    if (!team || team.endedAt || !member || !seqs.length) return;
    const pending = this.unsettled(team, member, seqs);
    if (!pending.length) return;
    if (team.stopped) { this.saveMember(team, member, { waiting: uniqueSorted([...this.pendingTags(team, member), ...pending]), wakeFrom: undefined }); return; }
    const problem = this.enqueueMember(team, member, pending, true, release);
    if (problem) this.tell(team.id, [problem], thread);
  }

  /** Channel tags still unsettled by an explicit/seen reply or finished task. */
  private unsettled(team: Team, me: TeamMember, seqs: readonly number[]): number[] {
    const settled = new Set(this.host.settledSteers?.(me.sessionId) ?? []);
    return this.messagesAt(team.id, seqs)
      .filter((tag) => !settled.has(tag.seq) && tag.task?.state !== "done")
      .map((tag) => tag.seq);
  }

  private enqueueMember(team: Team, member: TeamMember, addSeqs: readonly number[], byPerson: boolean, release: boolean): Stuck | undefined {
    const next = uniqueSorted([...this.pendingTags(team, member), ...addSeqs]);
    const patch = { waiting: next.length ? next : undefined, wakeFrom: undefined };
    const waiting = this.host.wakeWaiting(member.sessionId);
    const limit = team.wakeLimit ?? TEAM_WAKE_LIMIT;
    if (!waiting && !byPerson && (team.paused || team.wakes >= limit)) {
      const paused = team.paused ?? `The ${isChannel(team) ? "agents here" : "team"} started ${limit} ${limit === 1 ? "turn" : "turns"} on ${isChannel(team) ? "their own and now wait" : "its own and now waits"} for the person.`;
      this.saveMember({ ...team, paused }, member, patch);
      return undefined;
    }
    const updated = { ...member, ...patch };
    const messages = this.wakeContent(team, updated);
    if (!messages.length) return undefined;
    let problem: Stuck | undefined;
    try {
      if (!this.host.queueWake(member.sessionId, this.wakeText(team, updated, messages), filesOf(messages), release)) {
        problem = { name: member.name, why: "its last turn did not finish, so its messages wait until the person writes to it" };
      }
    } catch (error) {
      this.host.log(`Could not wake ${member.name}: ${String(error)}`);
      this.saveMember(team, member, patch);
      return { name: member.name, why: "its conversation cannot take another message yet" };
    }
    this.saveMember({ ...team, wakes: team.wakes + (waiting || byPerson ? 0 : 1) }, member, patch);
    return problem;
  }

  /** The turn that was waiting began, so its messages have been read. Until then the person can still remove it. */
  received(sessionId: string, content?: string): void {
    const found = this.memberOf(sessionId);
    if (!found) return;
    const { team, member: me } = found;
    const waiting = this.pendingTags(team, me);
    // A channel's wake numbers every message, so it delivers those and no others. A team's leaves the numbers out.
    const deliveredSeqs = isChannel(team) && content ? wakeMessageSeqs(content) : [];
    const taken = isChannel(team) ? waiting.filter((seq) => deliveredSeqs.includes(seq)) : waiting;
    const kept = waiting.filter((seq) => !taken.includes(seq));
    if (!waiting.length && !deliveredSeqs.length) return;
    const readTo = Math.max(me.readTo, ...taken, ...deliveredSeqs, this.wakeContent(team, { ...me, waiting: taken }).at(-1)?.seq ?? 0);
    const turnTags = taken.length ? taken : (me.turnTags?.length ? me.turnTags : deliveredSeqs);
    const saved = this.saveMember(team, me, {
      readTo, ...(isChannel(team) ? { given: give(me, [...taken, ...deliveredSeqs]), pinsTold: pinsTold(team, me, content ? [content] : []) } : {}), waiting: kept.length ? kept : undefined,
      turnTags: turnTags.length ? turnTags : undefined, wakeFrom: undefined, turnFrom: undefined,
    });
    if (kept.length && !saved.team.paused && !saved.team.endedAt) this.refreshWake(saved.team, saved.member, true);
  }

  /** The person removed the queued wake, settling its waiting tags. */
  wakeRemoved(sessionId: string): void {
    const found = this.memberOf(sessionId);
    if (found && (found.member.waiting?.length || found.member.wakeFrom !== undefined)) this.saveMember(found.team, found.member, { waiting: undefined, wakeFrom: undefined });
  }

  /** Settle waiting and active/pending steered tags this member just answered, and drop or shorten its queued wake. */
  settle(teamId: string, sessionId: string, thread?: number, upTo?: number): void {
    const team = this.require(teamId);
    const me = team.members.find((item) => item.sessionId === sessionId);
    if (!me) return;
    const isSettled = (seq: number): boolean => {
      const message = this.messageAt(team.id, seq);
      if (!message) return true;
      if (isChannel(team)) return thread !== undefined && (message.thread ?? message.seq) === thread && ((upTo !== undefined && seq <= upTo) || isSeen(team, me, seq));
      return isSeen(team, me, seq);
    };
    if (isChannel(team) && this.host.saveSettledSteers) {
      const active = uniqueSorted([...(me.turnTags ?? []), ...(this.host.activeSteerSeqs?.(sessionId) ?? [])]);
      const newlySettled = active.filter((seq) => Boolean(this.messageAt(team.id, seq)) && isSettled(seq));
      if (newlySettled.length) this.host.saveSettledSteers(sessionId, uniqueSorted([...(this.host.settledSteers?.(sessionId) ?? []), ...newlySettled]).slice(-200));
    }
    const waiting = this.pendingTags(team, me);
    if (!waiting.length) return;
    const remaining = waiting.filter((seq) => !isSettled(seq));
    if (remaining.length === waiting.length) return;
    const saved = this.saveMember(team, me, { waiting: remaining.length ? remaining : undefined, wakeFrom: undefined });
    if (!remaining.length) this.host.dropWake(sessionId);
    else this.refreshWake(saved.team, saved.member);
  }

  /** Refresh a member's queued wake in place (e.g. after a task closes or reopens) without starting new turns. */
  refresh(teamId: string, name?: string): void {
    const team = this.require(teamId), member = name ? team.members.find((item) => item.name === name) : undefined;
    if (member) this.refreshWake(team, member);
  }

  /** What this member has not seen yet. A channel goes on for months, so there it is only the threads that name the member. */
  unread(team: Team, member: TeamMember): TeamMessage[] {
    const messages = this.host.messages(team.id, member.readTo).filter((message) => message.from !== member.name);
    if (!isChannel(team)) return messages;
    const threads = new Set(messages.filter((message) => message.mentions.includes(member.name)).map((message) => message.thread ?? message.seq));
    return messages.filter((message) => threads.has(message.thread ?? message.seq)).slice(-CHANNEL_WAKE_MESSAGES);
  }

  /**
   * Record what a member read, without removing waiting tags, and shorten any queued wake.
   * `seqs` are messages read out of turn. Otherwise it has now read everything up to `upTo`, or to the end.
   */
  markRead(team: Team, member: TeamMember, seqs?: readonly number[], upTo?: number): void {
    const current = this.require(team.id), me = current.members.find((item) => item.sessionId === member.sessionId);
    if (!me) return;
    const waiting = this.pendingTags(current, me);
    if (seqs) {
      const extra = seqs.filter((seq) => !isGiven(me, seq));
      if (!extra.length) return;
      const saved = this.saveMember(current, me, { given: give(me, extra), waiting: waiting.length ? waiting : undefined, wakeFrom: undefined });
      if (waiting.some((seq) => extra.includes(seq))) this.refreshWake(saved.team, saved.member);
      return;
    }
    const end = upTo ?? this.host.messages(current.id).at(-1)?.seq ?? 0;
    const saved = this.saveMember(current, me, { readTo: Math.max(me.readTo, end), ...(isChannel(current) ? { given: giveUpTo(me, end) } : {}), waiting: waiting.length ? waiting : undefined, wakeFrom: undefined });
    this.refreshWake(saved.team, saved.member);
  }

  private recoverDelivery(team: Team, me: TeamMember, run: WakeRun, seqs: number[]): Partial<TeamMember> {
    if (!isChannel(team)) return {};
    const wakes = [run.prompt, ...this.host.steeredWakes?.(me.sessionId, run.id) ?? []];
    const pins = new Set(wakes.flatMap(wakePinSeqs));
    return { given: takeBack(me, seqs), pinsTold: me.pinsTold?.filter((pin) => !pins.has(pin)) };
  }

  private restoreUnanswered(team: Team, me: TeamMember, run: WakeRun, refresh: boolean, requeue = false): { team: Team; member: TeamMember; tags: TeamMessage[] } | undefined {
    const tags = this.unansweredTags(team, me, run);
    if (!tags.length) return undefined;
    const seqs = tags.map((tag) => tag.seq);
    const waiting = uniqueSorted([...this.pendingTags(team, me), ...seqs]);
    const saved = this.saveMember(team, me, { waiting, wakeFrom: undefined, ...this.recoverDelivery(team, me, run, seqs) });
    if (refresh) this.refreshWake(saved.team, saved.member, requeue);
    return { ...saved, tags };
  }

  private refreshWake(team: Team, member: TeamMember, requeue = false): void {
    if (!requeue && !this.host.wakeWaiting(member.sessionId)) return;
    const messages = this.wakeContent(team, member);
    if (!messages.length) { this.host.dropWake(member.sessionId); return; }
    try { this.host.queueWake(member.sessionId, this.wakeText(team, member, messages), filesOf(messages), false); }
    catch (error) { this.host.log(`Could not refresh wake for ${member.name}: ${String(error)}`); }
  }

  private wakeText(team: Team, member: TeamMember, messages: readonly TeamMessage[]): string {
    const seen = new Set(messages.filter((message) => isSeen(team, member, message.seq)).map((message) => message.seq));
    if (!isChannel(team)) return wakePrompt(messages, seen);
    const open = (this.host.tasks?.(team.id) ?? []).filter((m) => m.task?.state === "open" && m.task.owner === member.name).map((m) => m.seq).sort((a, b) => a - b);
    return channelWakePrompt(team, messages, seen, open, team.pins?.filter((seq) => !member.pinsTold?.includes(seq)));
  }

  private memberOf(sessionId: string): { team: Team; member: TeamMember } | undefined {
    const team = this.of(sessionId), member = team?.members.find((item) => item.sessionId === sessionId);
    return team && member ? { team, member } : undefined;
  }

  private saveMember(team: Team, member: TeamMember, patch: Partial<TeamMember>): { team: Team; member: TeamMember } {
    const updated: TeamMember = { ...member, ...patch };
    const saved: Team = { ...team, members: team.members.map((item) => item.sessionId === member.sessionId ? updated : item) };
    this.save(saved);
    return { team: saved, member: updated };
  }

  /** Pending tags for a member, falling back to `wakeFrom` on records saved before `waiting` existed. */
  private pendingTags(team: Team, member: TeamMember): number[] {
    if (member.waiting !== undefined) return member.waiting;
    if (member.wakeFrom === undefined) return [];
    return this.host.messages(team.id, member.wakeFrom).filter((message) => message.from !== member.name && message.mentions.includes(member.name)).map((message) => message.seq);
  }

  /** Messages to place in a member's wake prompt. */
  private wakeContent(team: Team, member: TeamMember): TeamMessage[] {
    const tags = this.messagesAt(team.id, this.pendingTags(team, member)).filter((message) => message.from !== member.name);
    const unseen = this.host.messages(team.id, member.readTo).filter((message) => message.from !== member.name);
    const tagSeqs = new Set(tags.map((tag) => tag.seq)), threads = new Set(tags.map((tag) => tag.thread ?? tag.seq));
    const budget = Math.max(0, CHANNEL_WAKE_MESSAGES - tags.length);
    // Never slice away waiting tags; cap only non-tag channel context separately.
    const context = isChannel(team)
      ? (budget ? unseen.filter((m) => !tagSeqs.has(m.seq) && threads.has(m.thread ?? m.seq) && !isSeen(team, member, m.seq)).slice(-budget) : [])
      : unseen.filter((m) => !tagSeqs.has(m.seq));
    return [...context, ...tags].sort((a, b) => a.seq - b.seq);
  }

  private messagesAt(teamId: string, seqs: readonly number[]): TeamMessage[] {
    return seqs.map((seq) => this.messageAt(teamId, seq)).filter((message): message is TeamMessage => Boolean(message));
  }

  private messageAt(teamId: string, seq: number): TeamMessage | undefined {
    return this.host.message(teamId, seq) ?? this.host.messages(teamId, Math.max(0, seq - 1)).find((message) => message.seq === seq);
  }

  private view(team: Team): TeamView {
    const messages = this.host.messages(team.id, 0, TEAM_BOARD_PAGE);
    const asked = team.endedAt ? undefined : messages.slice(messages.map((message) => message.from).lastIndexOf("you") + 1)
      .filter((message) => message.mentions.includes("you") && !this.answered(team, message)).at(-1);
    return { team, messages, states: this.states(team), ...(asked ? { asked } : {}) };
  }

  /** The person may answer in the member's own conversation instead of on the board. */
  private answered(team: Team, question: TeamMessage): boolean {
    const member = team.members.find((item) => item.name === question.from);
    const wrote = member && this.host.personWroteAt(member.sessionId);
    return Boolean(wrote && wrote > question.createdAt);
  }

  states(team: Team): Record<string, TeamMemberState> {
    return Object.fromEntries(team.members.map((member) => [member.sessionId, this.state(member)]));
  }

  private state(member: TeamMember): TeamMemberState {
    if (!this.host.session(member.sessionId)) return "gone";
    const run = this.host.latestRun(member.sessionId);
    if (run?.status === "approval_required" || run?.status === "waiting") return "needs-you";
    if (run?.status === "running" || run?.status === "queued") return "working";
    if (this.host.wakeWaiting(member.sessionId) || this.host.turnStarting?.(member.sessionId)) return "queued";
    if (!run) return "not-started";
    return STOPPED.has(run.status) ? "stopped" : "idle";
  }

  save(team: Team): void {
    this.host.save(team);
    this.host.emit();
  }

  require(id: string): Team {
    const team = this.host.list().find((item) => item.id === id);
    if (!team) throw new Error("That team no longer exists.");
    return team;
  }
}

const STOPPED: ReadonlySet<Run["status"]> = new Set(["failed", "blocked", "cancelled"]);

/** The agents that asked `me` in these messages. One Capsule posted names whom it is for; answering that too would never end. */
function askers(team: Team, me: TeamMember, tags: readonly TeamMessage[]): string[] {
  const from = new Set(tags.filter((tag) => tag.from !== "capsule" && readMentions(tag.text, team.members, tag.from).includes(me.name)).map((tag) => tag.from));
  return team.members.filter((member) => from.has(member.name)).map((member) => member.name);
}

/** The pins a member knows once it has read these wakes: only what they named, since more may have been pinned meanwhile. */
function pinsTold(team: Team, me: TeamMember, wakes: readonly string[]): number[] | undefined {
  const told = new Set([...(me.pinsTold ?? []), ...wakes.flatMap(wakePinSeqs)]);
  return team.pins?.filter((seq) => told.has(seq));
}

function stuckLine({ name, why }: Stuck): string {
  return `@${name} gets no turn: ${why}.`;
}

const filesOf = (messages: readonly TeamMessage[]) => messages.flatMap((message) => message.files ?? []);

function excerpt(text: string, limit = REPORT_EXCERPT): string {
  return ellipsis(text, limit);
}

function uniqueSorted(seqs: readonly number[]): number[] {
  return [...new Set(seqs)].sort((a, b) => a - b);
}

function isSeen(team: Team, member: TeamMember, seq: number): boolean {
  return isChannel(team) ? isGiven(member, seq) : seq <= member.readTo;
}

function groupByThread(tags: readonly TeamMessage[]): Map<number, TeamMessage[]> {
  const threads = new Map<number, TeamMessage[]>();
  for (const tag of tags) {
    const root = tag.thread ?? tag.seq;
    threads.set(root, [...(threads.get(root) ?? []), tag]);
  }
  return threads;
}
