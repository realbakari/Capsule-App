import {
  channelBrief, channelNews, channelWakePrompt, createId, isChannel, memberName, readMentions, readWake, sender, teamBrief, wakePrompt,
  TEAM_BOARD_PAGE, TEAM_MAX, TEAM_MESSAGE_LIMIT, TEAM_WAKE_LIMIT,
  type ChannelNews, type HarnessId, type Project, type Run, type Session, type StartTeamInput, type Team, type TeamCandidate,
  type TeamMember, type TeamMemberState, type TeamMessage, type TeamOp, type TeamTask, type TeamView, type ThreadOrigin,
} from "@capsule/shared";
import { titleFromPrompt } from "@capsule/sessions";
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
  /** Stop the turn running in this conversation, if there is one. */
  stopTurn(sessionId: string): Promise<unknown>;
  /** Put a wake in the conversation's queue, in place of one already waiting. False when the queue is held, so it stays there. */
  queueWake(sessionId: string, content: string, /** The person is behind it, so a queue held after a failure goes too. */ release: boolean): boolean;
  dropWake(sessionId: string): void;
  wakeWaiting(sessionId: string): boolean;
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
export interface MessagePlace { thread?: number; task?: TeamTask; /** The turn it is written in. */ runId?: string }
const REPORT_EXCERPT = 800;
const CHANNEL_WAKE_MESSAGES = 40;
const NO_TEAM: ToolResult = { ok: false, detail: "This conversation is not on a team." };

export class Teams {
  /** A finished turn is announced again when its snapshot lands; only the first counts. */
  private readonly ended = new Set<string>();

  constructor(private readonly host: TeamHost) {}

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
  say(team: Team, text: string, to: string[], more?: MessagePlace): TeamMessage {
    const missed = team.paused && !team.stopped ? this.missed(team) : [];
    this.save(this.cleared(team));
    const { message } = this.post(team.id, "you", text, to, more);
    this.tell(team.id, this.wake(team.id, missed.filter((name) => !to.includes(name)), true), message.thread);
    return message;
  }

  resume(team: Team): void {
    const missed = this.missed(team);
    this.save({ ...team, wakes: 0, paused: undefined, stopped: undefined });
    this.tell(team.id, this.wake(team.id, missed, true));
  }

  /** Free to go on, without the work the person stopped. */
  cleared(team: Team): Team {
    const members = team.stopped ? team.members.map((member) => ({ ...member, wakeFrom: undefined })) : team.members;
    return { ...team, members, wakes: 0, paused: undefined, stopped: undefined };
  }

  /** Everyone stops: turns under way, and those a mention had lined up. Continue starts both again. */
  stop(team: Team): void {
    this.save({ ...team, paused: `You stopped everyone. ${isChannel(team) ? "Choose Continue to start that work again, or write what to do instead." : "Nothing starts until you write or choose Continue."}`, stopped: true });
    for (const { name, sessionId } of team.members) {
      this.host.dropWake(sessionId);
      void this.host.stopTurn(sessionId).catch((error: unknown) => this.note(team.id, `@${name} could not be stopped: ${error instanceof Error ? error.message : String(error)}`));
    }
  }

  /** The board tools, called by an agent for the conversation it runs in. */
  call(sessionId: string, name: string, args: Record<string, unknown>): ToolResult {
    const team = this.of(sessionId);
    const me = team?.members.find((member) => member.sessionId === sessionId);
    if (!team || !me || isChannel(team)) return NO_TEAM;
    if (name === "list_team") {
      const states = this.states(team);
      return { ok: true, detail: `You are @${me.name}.`, data: team.members.map((member, index) => ({ name: member.name, lead: index === 0, ...(member.role ? { role: member.role } : {}), state: states[member.sessionId] })) };
    }
    if (name === "read_messages") {
      const unread = this.unread(team, me);
      this.markRead(team, me);
      // What it just read would only be sent to it again.
      this.host.dropWake(sessionId);
      return unread.length
        ? { ok: true, detail: `${unread.length} new ${unread.length === 1 ? "message" : "messages"}.`, data: unread.map(({ from, text, createdAt }) => ({ from: sender(from), text, at: createdAt })) }
        : { ok: true, detail: "Nothing new on the board." };
    }
    if (name === "post_message") {
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (!text) return { ok: false, detail: "Write the message in text." };
      if (text.length > TEAM_MESSAGE_LIMIT) return { ok: false, detail: `Keep a message under ${TEAM_MESSAGE_LIMIT} characters. Put long results in a file and name it.` };
      const mentions = readMentions(text, team.members, me.name);
      const { stuck } = this.post(team.id, me.name, text, mentions);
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
    return [...(woken.length ? [`${woken.map((item) => `@${item}`).join(", ")} will get a turn.`] : []), ...stuck.map(stuckLine)].join(" ");
  }

  /** A member's turn is over. One that said nothing on the board is reported to the lead, so work is never lost in silence. */
  runEnded(run: Run): void {
    const team = this.of(run.sessionId);
    const me = team?.members.find((member) => member.sessionId === run.sessionId);
    if (!team || !me || this.ended.has(run.id)) return;
    this.ended.add(run.id);
    if (this.ended.size > 1_000) this.ended.delete(this.ended.values().next().value!);
    if (run.status === "cancelled" && team.stopped && readWake(run.prompt)) {
      this.save({ ...team, members: team.members.map((member) => member === me ? { ...member, wakeFrom: me.turnFrom } : member) });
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
    this.host.emit();
  }

  /** A channel's turn answers where it was asked, and reaches the agent that asked. A turn the person started in the conversation itself stays there. */
  private answerInThread(team: Team, me: TeamMember, run: Run): void {
    const asked = readWake(run.prompt) && this.host.messages(team.id).filter((message) => message.seq <= (me.wakeFrom ?? me.readTo) && message.mentions.includes(me.name)).at(-1);
    if (!asked) return;
    const place = { thread: asked.thread ?? asked.seq };
    // An answer Capsule posted names whom it is for without saying so in its text. Answering that one too would never end.
    const waiting = asked.from !== "capsule" && readMentions(asked.text, team.members, asked.from).includes(me.name) ? team.members.filter((member) => member.name === asked.from).map((member) => member.name) : [];
    if (run.status === "completed") {
      if (this.host.messages(team.id, asked.seq).some((message) => message.from === me.name && message.createdAt >= run.createdAt)) return;
      const reply = (this.host.replyOf(run) ?? "").trim();
      this.post(team.id, me.name, reply ? excerpt(reply, TEAM_MESSAGE_LIMIT - 1) : "I finished, with nothing to report.", waiting, { ...place, runId: run.id });
    } else if (run.status !== "cancelled") {
      this.post(team.id, "capsule", `@${me.name} stopped before finishing${run.error ? `: ${excerpt(run.error)}` : "."}`, waiting, place);
    } else this.note(team.id, `@${me.name} was stopped before finishing.`, place.thread);
  }

  /**
   * Capsule quit during this member's turn and it is not being sent again. The
   * lead is told, but nothing starts by itself on opening: the team waits.
   */
  interrupted(run: Pick<Run, "sessionId">): void {
    const team = this.of(run.sessionId);
    const me = team?.members.find((member) => member.sessionId === run.sessionId);
    const lead = team?.members[0];
    if (team && me && isChannel(team)) return this.note(team.id, `@${me.name} was interrupted when Capsule quit, before finishing.`);
    if (!team || !me || !lead || me === lead) return;
    this.save({ ...team, paused: team.paused ?? "Capsule quit during a turn, so the team waits for the person." });
    this.post(team.id, "capsule", `@${lead.name} @${me.name} was interrupted when Capsule quit, before finishing.`, [lead.name]);
  }

  /** A deleted conversation leaves its team. A team without a lead, or alone, is over. */
  forget(sessionId: string): void {
    const team = this.of(sessionId);
    if (!team) return;
    const members = team.members.filter((member) => member.sessionId !== sessionId);
    const over = !isChannel(team) && (team.members[0]!.sessionId === sessionId || members.length < 2);
    if (over) for (const member of members) this.host.dropWake(member.sessionId);
    this.save({ ...team, members, ...(over ? { endedAt: this.host.now(), paused: undefined } : {}) });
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
    const stuck = this.wake(teamId, mentions.filter((name) => name !== "you"), from === "you");
    this.tell(teamId, stuck, place.thread);
    this.host.emit(channelNews(this.host.list().find((team) => team.id === teamId), message));
    return { message, stuck };
  }

  private tell(teamId: string, stuck: readonly Stuck[], thread?: number): void {
    if (stuck.length) this.note(teamId, stuck.map(stuckLine).join(" "), thread);
  }

  /** Whoever was named while the team stood still, and has not had a turn for it. */
  private missed(team: Team): string[] {
    return team.members.filter((member) => this.unread(team, member).some((message) => message.mentions.includes(member.name))).map((member) => member.name);
  }

  /** Start a turn for each, and return those whose turn cannot start. */
  private wake(teamId: string, names: readonly string[], byPerson = false): Stuck[] {
    const stuck: Stuck[] = [];
    for (const name of names) {
      const team = this.require(teamId);
      const member = team.members.find((item) => item.name === name);
      if (!member || team.endedAt) continue;
      const waiting = this.host.wakeWaiting(member.sessionId);
      if (!waiting && !byPerson && (team.paused || team.wakes >= TEAM_WAKE_LIMIT)) {
        if (!team.paused) this.save({ ...team, paused: `The ${isChannel(team) ? "agents here" : "team"} started ${TEAM_WAKE_LIMIT} turns on ${isChannel(team) ? "their own and now wait" : "its own and now waits"} for the person.` });
        continue;
      }
      const messages = this.unread(team, member);
      if (!messages.length) continue;
      try {
        if (!this.host.queueWake(member.sessionId, isChannel(team) ? channelWakePrompt(team, messages) : wakePrompt(messages), byPerson)) stuck.push({ name, why: "its last turn did not finish, so its messages wait until the person writes to it" });
      } catch (error) {
        this.host.log(`Could not wake ${member.name}: ${String(error)}`);
        stuck.push({ name, why: "its conversation cannot take another message yet" });
        continue;
      }
      this.save({
        ...team, wakes: team.wakes + (waiting || byPerson ? 0 : 1),
        members: team.members.map((item) => item === member ? { ...item, readTo: messages.at(-1)!.seq, wakeFrom: member.wakeFrom ?? member.readTo } : item),
      });
    }
    return stuck;
  }

  /** The turn that was waiting began, so its messages have been read. Until then the person can still remove it. */
  received(sessionId: string): void {
    const team = this.of(sessionId);
    if (team) this.save({ ...team, members: team.members.map((item) => item.sessionId === sessionId ? { ...item, wakeFrom: undefined, turnFrom: item.wakeFrom } : item) });
  }

  /** What this member has not been given. A channel goes on for months, so there it is only the threads that name the member. */
  unread(team: Team, member: TeamMember): TeamMessage[] {
    const messages = this.host.messages(team.id, member.wakeFrom ?? member.readTo).filter((message) => message.from !== member.name);
    if (!isChannel(team)) return messages;
    const threads = new Set(messages.filter((message) => message.mentions.includes(member.name)).map((message) => message.thread ?? message.seq));
    return messages.filter((message) => threads.has(message.thread ?? message.seq)).slice(-CHANNEL_WAKE_MESSAGES);
  }

  markRead(team: Team, member: TeamMember): void {
    const last = this.host.messages(team.id).at(-1)?.seq ?? 0;
    this.save({ ...team, members: team.members.map((item) => item === member ? { ...item, readTo: last, wakeFrom: undefined } : item) });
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
    if (this.host.wakeWaiting(member.sessionId)) return "queued";
    if (!run) return "not-started";
    return run.status === "failed" || run.status === "blocked" || run.status === "cancelled" ? "stopped" : "idle";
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

function stuckLine({ name, why }: Stuck): string {
  return `@${name} gets no turn: ${why}.`;
}

function excerpt(text: string, limit = REPORT_EXCERPT): string {
  return text.length > limit ? `${text.slice(0, limit).trimEnd()}…` : text;
}
