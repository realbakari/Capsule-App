import {
  CHANNEL_DOORBELL, channelRecipients, createId, isChannel, isChannelTurn, memberName, messageNumbers, messagePreview, messageWords, readMentions, sender,
  CHANNEL_MEMBER_MAX, CHANNEL_PAGE, CHANNEL_PAGE_MAX, CHANNEL_PIN_MAX, TASK_NOT_CHECKED_LIMIT, TEAM_MESSAGE_LIMIT,
  type Channel, type ChannelCandidate, type ChannelOp, type ChannelPage, type ChannelPost, type ChannelView,
  type CreateChannelInput, type MessageAttachment, type TeamMember, type TeamMessage, type TeamTask,
} from "@capsule/shared";
import { givenTo } from "./given.js";
import type { ToolResult } from "./project-memory.js";
import type { TeamHost, Teams } from "./teams.js";

/**
 * Channels: boards that stay, with threads and tasks, whose members work in
 * any of the person's projects. Posting, waking, stopping and what each member
 * has read are the team board's; this adds only what a team does not have.
 */
export interface ChannelHost extends TeamHost {
  messageNames(id: string): string[];
  posts(id: string, limit: number): ChannelPost[];
  thread(id: string, root: number): TeamMessage[];
  /** The `limit` messages just before `seq`, oldest first, in the channel or in the thread that began with `root`. */
  before(id: string, seq: number, limit: number, root?: number): TeamMessage[];
  countBefore(id: string, seq: number, root?: number): number;
  /** The oldest `limit` messages by others outside the `given` ranges, and how many there are in all. */
  notGiven(id: string, reader: string, given: NonNullable<TeamMember["given"]>, limit: number): { messages: TeamMessage[]; total: number };
  tasks(id: string): TeamMessage[];
  saveTask(id: string, seq: number, task: TeamTask): void;
  countUnread(id: string, after: number): { unread: number; asked: number };
  remove(id: string): void;
  rename(sessionId: string, title: string): void;
  /** Each file as it is on disk now. Throws for one that is gone, or that an agent cannot be given. */
  checkFiles(files: readonly MessageAttachment[]): MessageAttachment[];
}

/** The most messages one read of the channel returns. */
const READ_PAGE = 30;
const TASK_EXCERPT = 200;
const titleIn = (channel: string) => `#${channel} · `;

export class Channels {
  constructor(private readonly host: ChannelHost, private readonly teams: Teams) {}

  list(): ChannelView[] {
    return this.host.list().filter(isChannel).map((channel) => this.view(channel));
  }

  async create(input: CreateChannelInput): Promise<ChannelView> {
    this.host.assertWorkAllowed();
    this.assertFree(input.name);
    const id = createId("chan");
    const members: TeamMember[] = [];
    try {
      for (const candidate of input.members) members.push(await this.join(id, input.name, members, candidate));
    } catch (error) {
      for (const member of members.reverse()) await this.host.deleteSession(member.sessionId).catch(() => undefined);
      throw error;
    }
    // Two made at once could both have found the name free.
    this.assertFree(input.name);
    this.teams.save({ id, projectId: "", name: input.name, goal: input.topic, members, wakes: 0, createdAt: this.host.now() });
    return this.view(this.require(id));
  }

  async apply(id: string, op: ChannelOp): Promise<ChannelView> {
    const channel = this.require(id);
    switch (op.type) {
      case "seen": this.teams.save({ ...channel, seenTo: this.last(id) }); break;
      case "edit":
        if (op.name !== channel.name) this.assertFree(op.name);
        this.teams.save({ ...channel, name: op.name, goal: op.topic, notify: op.notify, wakeLimit: op.wakeLimit, followUps: op.followUps });
        // Their conversations are called after the channel, unless the person renamed them.
        for (const { sessionId } of channel.members) {
          const title = this.host.session(sessionId)?.title, was = titleIn(channel.name);
          if (title?.startsWith(was)) this.host.rename(sessionId, titleIn(op.name) + title.slice(was.length));
        }
        break;
      case "stop": this.teams.stop(channel); break;
      case "archive":
        this.teams.stop(channel);
        this.teams.save({ ...this.require(id), endedAt: this.host.now() });
        break;
      case "restore": this.teams.save({ ...this.teams.cleared(channel), endedAt: undefined }); break;
      case "remove": {
        const member = channel.members.find((item) => item.name === op.name);
        if (!member) break;
        this.host.dropWake(member.sessionId);
        this.teams.leave(channel, member.sessionId);
        // Last, because a turn that ends at once must not be told of a second time.
        void this.host.stopTurn(member.sessionId, true).catch((error: unknown) => this.teams.note(id, `@${member.name} could not be stopped: ${error instanceof Error ? error.message : String(error)}`));
        break;
      }
      case "task": this.setTask(channel, op.seq, op.state); break;
      case "pin": {
        if (!this.host.message(id, op.seq)) throw new Error("That message no longer exists.");
        const others = (channel.pins ?? []).filter((seq) => seq !== op.seq);
        if (op.pinned && others.length >= CHANNEL_PIN_MAX) throw new Error(`A channel has at most ${CHANNEL_PIN_MAX} pinned messages. Unpin one first.`);
        this.teams.save({ ...channel, pins: op.pinned ? [...others, op.seq] : others });
        // A turn that already waits is told of it too.
        for (const { name } of channel.members) this.teams.refresh(id, name);
        break;
      }
      case "add": case "continue": case "retry": case "post":
        this.host.assertWorkAllowed();
        if (channel.endedAt) throw new Error("This channel is archived. Restore it to write in it.");
        if (op.type === "add") await this.add(channel, op.member);
        else if (op.type === "post") this.say(channel, op);
        else if (op.type === "retry") this.teams.retry(channel);
        else this.teams.resume(channel);
    }
    return this.view(this.require(id));
  }

  /** The newest posts that begin a thread, and the channel's tasks. */
  read(id: string, limit = CHANNEL_PAGE): ChannelPage {
    const { pins = [] } = this.require(id);
    const wanted = Math.min(Math.max(1, limit), CHANNEL_PAGE_MAX);
    const posts = this.host.posts(id, wanted + 1);
    const pinned = pins.map((seq) => this.host.message(id, seq)).filter((message) => message !== undefined).reverse();
    return { posts: this.pointed(id, posts.slice(-wanted)), more: posts.length > wanted, tasks: this.host.tasks(id), pinned };
  }

  readThread(id: string, root: number): TeamMessage[] {
    this.require(id);
    return this.pointed(id, this.host.thread(id, root));
  }

  /** Each message with those its text points to by number. A number that is not in this channel stays plain words. */
  private pointed<T extends TeamMessage>(id: string, messages: T[]): T[] {
    return messages.map((message) => {
      const refs = messageNumbers(message.text).map((seq) => this.host.message(id, seq)).filter((other) => other !== undefined)
        .map((other) => ({ seq: other.seq, root: other.thread ?? other.seq, from: other.from, text: messagePreview(messageWords(other), 160) }));
      return refs.length ? { ...message, refs } : message;
    });
  }

  /** The channel and its messages go. The conversations its agents worked in stay. */
  delete(id: string): void {
    const channel = this.require(id);
    this.teams.stop(channel);
    this.host.remove(id);
    this.host.emit();
  }

  /** The channel tools, called by an agent for the conversation it runs in. */
  call(sessionId: string, name: string, args: Record<string, unknown>): ToolResult {
    const channel = this.teams.of(sessionId);
    const me = channel?.members.find((member) => member.sessionId === sessionId);
    if (!channel || !isChannel(channel) || !me) return { ok: false, detail: "This conversation is not in a channel." };
    switch (name) {
      case "channel_members": {
        const states = this.teams.states(channel);
        return { ok: true, detail: `You are @${me.name} in #${channel.name}.`, data: channel.members.map((member) => ({ name: member.name, ...(member.harnessId ? { agent: member.harnessId } : {}), ...(member.projectId ? { project: this.host.projectName(member.projectId) } : {}), ...(member.role ? { role: member.role } : {}), state: states[member.sessionId], ...this.teams.limit(member) })) };
      }
      case "channel_read": return this.readAs(channel, me, args);
      case "channel_post": {
        const text = typeof args.text === "string" ? args.text.trim() : "";
        if (!text) return { ok: false, detail: "Write the message in text." };
        if (text.length > TEAM_MESSAGE_LIMIT) return { ok: false, detail: `This message has ${text.length} characters, and ${TEAM_MESSAGE_LIMIT} is the most. Put long results in a file and name it.` };
        if (args.task === true && args.finish_task !== undefined) return { ok: false, detail: "Post a new task or finish one, not both." };
        const finishing = typeof args.finish_task === "number" ? this.host.message(channel.id, args.finish_task) : undefined;
        if (args.finish_task !== undefined) {
          if (!finishing?.task) return { ok: false, detail: `There is no task ${String(args.finish_task)} in this channel. channel_tasks lists them.` };
          if (finishing.task.state !== "open") return { ok: false, detail: `Task ${finishing.seq} is already ${finishing.task.state}.` };
          if (finishing.task.owner !== me.name && finishing.from !== me.name) {
            return { ok: false, detail: finishing.task.owner ? `Task ${finishing.seq} is @${finishing.task.owner}'s to finish.` : `Task ${finishing.seq} has no owner; only the person or the agent that asked can finish it.` };
          }
        }
        const notChecked = typeof args.not_checked === "string" ? args.not_checked.trim() : "";
        if (notChecked && !finishing) return { ok: false, detail: "not_checked goes with finish_task." };
        if (notChecked.length > TASK_NOT_CHECKED_LIMIT) return { ok: false, detail: `Keep not_checked under ${TASK_NOT_CHECKED_LIMIT} characters.` };
        const replyTo = typeof args.reply_to === "number" ? args.reply_to : undefined;
        const replyThread = replyTo !== undefined ? this.root(channel, replyTo) : undefined;
        if (args.reply_to !== undefined && !replyThread) return { ok: false, detail: `There is no message ${String(args.reply_to)} in this channel.` };
        const taskThread = finishing ? (finishing.thread ?? finishing.seq) : undefined;
        if (taskThread !== undefined && replyThread !== undefined && replyThread !== taskThread) return { ok: false, detail: `Task ${finishing!.seq} is in thread ${taskThread}.` };
        const thread = replyThread ?? taskThread;
        const asker = finishing ? channel.members.filter((member) => member.name === finishing.from && member !== me).map((member) => member.name) : [];
        const mentions = [...new Set([...readMentions(text, channel.members, me.name), ...asker])];
        if (finishing) this.host.saveTask(channel.id, finishing.seq, { state: "done", owner: finishing.task!.owner ?? me.name, result: text, ...(notChecked ? { notChecked } : {}) });
        const { message, stuck } = this.teams.post(channel.id, me.name, text, mentions, { thread, runId: this.host.latestRun(sessionId)?.id, ...(args.task === true ? { task: newTask(mentions) } : {}) });
        if (thread !== undefined) this.teams.settle(channel.id, sessionId, thread, finishing ? Math.max(replyTo ?? 0, finishing.seq) : replyTo);
        if (finishing) this.teams.refresh(channel.id, finishing.task!.owner ?? me.name);
        const lead = finishing ? `Task ${finishing.seq} is done.` : `Posted as ${message.task ? "task" : "message"} ${message.seq}.`;
        return { ok: true, detail: `${lead}${mentions.length || !finishing ? ` ${this.teams.outcome(channel.id, mentions, stuck)}` : ""}${mentions.some((item) => item !== "you") ? ` ${CHANNEL_DOORBELL}` : ""}` };
      }
      case "channel_tasks":
        return { ok: true, detail: "Open tasks first, then the latest finished, each in short. Read a task's number as `thread` for all of it.", data: this.host.tasks(channel.id).map(taskLine) };
      default: return { ok: false, detail: `No such tool: ${name}.` };
    }
  }

  /** What is new to this agent, or the older messages or the thread it asked for. All it returns counts as given to it. */
  private readAs(channel: Channel, me: TeamMember, args: Record<string, unknown>): ToolResult {
    const { thread, before } = args;
    for (const [name, value] of Object.entries({ thread, before })) {
      if (value !== undefined && !(Number.isSafeInteger(value) && (value as number) > 0)) return { ok: false, detail: `Pass the number of a message as ${name}.` };
    }
    const asked = thread === undefined ? undefined : this.host.message(channel.id, thread as number);
    if (thread !== undefined && !asked) return { ok: false, detail: `There is no message ${String(thread)} in this channel.` };
    const root = asked && (asked.thread ?? asked.seq);

    if (before !== undefined) {
      const page = this.host.before(channel.id, before as number, READ_PAGE, root);
      this.teams.markRead(channel, me, page.map((message) => message.seq));
      return { ok: true, detail: `${page.length} before ${String(before)}.${this.older(channel, page[0]?.seq ?? 0, root)}`, data: page.map(toolMessage) };
    }
    if (asked && root !== undefined) {
      const [first, ...replies] = this.host.thread(channel.id, root);
      const from = replies[0]?.seq ?? 0;
      // A long thread comes without its earlier replies, but never without the message asked for.
      const messages = [...(first ? [first] : []), ...(asked.seq > root && asked.seq < from ? [asked] : []), ...replies];
      this.teams.markRead(channel, me, messages.map((message) => message.seq));
      const earlier = this.host.countBefore(channel.id, from, root) > 1 ? ` It has earlier replies; pass thread and before: ${from}.` : "";
      return { ok: true, detail: `${messages.length} in this thread.${earlier}`, data: messages.map(toolMessage) };
    }
    const { messages, total } = this.host.notGiven(channel.id, me.name, givenTo(me), READ_PAGE);
    const left = total - messages.length;
    this.teams.markRead(channel, me, undefined, left ? messages.at(-1)!.seq : undefined);
    const news = messages.length ? `${messages.length} new.${left ? ` ${left} more to read: call again.` : ""}` : "Nothing new.";
    return { ok: true, detail: news + this.older(channel, messages[0]?.seq ?? this.last(channel.id) + 1), data: messages.map(toolMessage) };
  }

  /** How many messages come before one, and how to get them. */
  private older(channel: Channel, seq: number, root?: number): string {
    const count = this.host.countBefore(channel.id, seq, root);
    return count ? ` ${count} older ${count === 1 ? "message" : "messages"}; pass before: ${seq}${root === undefined ? "" : " with thread"}.` : "";
  }

  private say(channel: Channel, op: Extract<ChannelOp, { type: "post" }>): void {
    const thread = op.replyTo === undefined ? undefined : this.root(channel, op.replyTo);
    if (op.replyTo !== undefined && !thread) throw new Error("The message you are answering no longer exists.");
    const to = channelRecipients(op.text, channel, thread ? this.host.thread(channel.id, thread) : []);
    this.teams.say(channel, op.text, to, { thread, ...(op.files?.length ? { files: this.host.checkFiles(op.files) } : {}), ...(op.task ? { task: newTask(to) } : {}) });
  }

  private setTask(channel: Channel, seq: number, state: TeamTask["state"]): void {
    const message = this.host.message(channel.id, seq);
    if (!message) throw new Error("That message no longer exists.");
    const task = { ...(message.task ?? newTask(message.mentions)), state };
    this.host.saveTask(channel.id, seq, task);
    this.teams.refresh(channel.id, task.owner);
    this.host.emit();
  }

  private async add(channel: Channel, candidate: ChannelCandidate): Promise<void> {
    if (channel.members.length >= CHANNEL_MEMBER_MAX) throw new Error(`A channel has at most ${CHANNEL_MEMBER_MAX} agents.`);
    const member = await this.join(channel.id, channel.name, channel.members, candidate);
    const now = this.require(channel.id);
    // Membership and messages can both change while the conversation opens.
    const name = this.availableName(now.id, now.members, candidate);
    if (name !== member.name && !member.role) this.host.rename(member.sessionId, titleIn(now.name) + name);
    // It is not sent what was said before it came. It can read that.
    this.teams.save({ ...now, members: [...now.members, { ...member, name, readTo: this.last(now.id) }] });
  }

  private availableName(id: string, members: readonly TeamMember[], candidate: ChannelCandidate): string {
    return memberName(candidate.harnessId, [...members.map((member) => member.name), ...this.host.messageNames(id)]);
  }

  private async join(channelId: string, channel: string, members: readonly TeamMember[], candidate: ChannelCandidate): Promise<TeamMember> {
    const project = this.host.requireProject(candidate.projectId);
    const refusal = this.host.refusal(candidate.harnessId);
    if (refusal) throw new Error(refusal);
    const name = this.availableName(channelId, members, candidate);
    const session = await this.host.createConversation({ project, candidate, title: titleIn(channel) + (candidate.role ?? name), origin: { kind: "channel", channelId } });
    return { sessionId: session.id, name, harnessId: candidate.harnessId, projectId: project.id, ...(candidate.role ? { role: candidate.role } : {}), readTo: 0 };
  }

  private last(id: string): number {
    return this.host.messages(id, 0, 1).at(-1)?.seq ?? 0;
  }

  /** The message a thread began with, for any message in it. */
  private root(channel: Channel, seq: number): number | undefined {
    const message = this.host.message(channel.id, seq);
    return message && (message.thread ?? message.seq);
  }

  private view(channel: Channel): ChannelView {
    const states = this.teams.states(channel), last = this.host.messages(channel.id, 0, 1).at(-1);
    return {
      channel, states, stalled: this.teams.stalled(channel).map((member) => member.name), answering: this.answering(channel, states), ...this.host.countUnread(channel.id, channel.seenTo ?? 0),
      ...(last ? { last: { from: last.from, text: messagePreview(messageWords(last), 120), at: last.createdAt } } : {}),
    };
  }

  /** A turn the person started in the agent's own conversation is not work for the channel. */
  private answering(channel: Channel, states: ChannelView["states"]): ChannelView["answering"] {
    return Object.fromEntries(channel.members.flatMap((member) => {
      const state = states[member.sessionId];
      const working = (state === "working" || state === "needs-you") && isChannelTurn(this.host.latestRun(member.sessionId)?.prompt);
      const [seq, from] = state === "queued" ? [member.waiting?.[0], member.wakeFrom] : working ? [member.turnTags?.[0], member.turnFrom] : [];
      const asked = (seq !== undefined ? this.host.message(channel.id, seq) : undefined)
        ?? (from !== undefined ? this.host.messages(channel.id, from).find((message) => message.mentions.includes(member.name)) : undefined);
      return asked ? [[member.sessionId, asked.thread ?? asked.seq]] : [];
    }));
  }

  private assertFree(name: string): void {
    if (this.host.list().some((team) => isChannel(team) && team.name === name)) throw new Error(`There is already a channel named #${name}.`);
  }

  private require(id: string): Channel {
    const team = this.teams.require(id);
    if (!isChannel(team)) throw new Error("That channel no longer exists.");
    return team;
  }
}

const newTask = (mentions: readonly string[]): TeamTask => {
  const owner = mentions.find((name) => name !== "you");
  return { state: "open", ...(owner ? { owner } : {}) };
};

const toolMessage = ({ seq, thread, from, text, files, createdAt, task }: TeamMessage) => ({ number: seq, ...(thread ? { thread } : {}), from: sender(from), text, ...(files ? { files: files.map(({ name, path }) => ({ name, path })) } : {}), at: createdAt, ...(task ? { task } : {}) });

/** A task in one short row. The whole of it is in its thread. */
const taskLine = ({ seq, thread, from, text, files, task }: TeamMessage) => ({
  number: seq, ...(thread ? { thread } : {}), from: sender(from), state: task?.state, ...(task?.owner ? { owner: task.owner } : {}),
  text: messagePreview(messageWords({ text, files }), TASK_EXCERPT), ...(task?.result ? { result: messagePreview(task.result, TASK_EXCERPT) } : {}),
});
