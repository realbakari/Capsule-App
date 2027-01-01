import { ACTIVE_RUN_STATUSES, asDraft, boundRunEvents, joinDrafts, outgoing, type ChatMessage, type Run, type RunEvent, type Session } from "@capsule/shared";
import type { CapsuleApi } from "../../../preload/index";
import { formatUserError } from "./errors";
import { mergeRunEvents, mergeRuns } from "./run-updates";

/** What is known of the side chat beside one conversation. */
export interface SideChatState {
  side?: Session;
  messages: ChatMessage[];
  runs: Run[];
  /** Events of each turn read so far, by run. */
  events: Record<string, RunEvent[]>;
  /** Typed and not sent. Kept while the panel shows something else. */
  draft: string;
  /** A question on its way: shown at once, and put back in the field if it does not arrive. */
  asking?: string;
  error?: string;
}

const EMPTY: SideChatState = { messages: [], runs: [], events: {}, draft: "" };

export function workingRun(state: Pick<SideChatState, "runs">): Run | undefined {
  return state.runs.find((run) => ACTIVE_RUN_STATUSES.has(run.status));
}

/*
 * Side chats, by the conversation they sit beside. They outlive the panel, so
 * an answer that arrives while Review is open is there on return, and a
 * question asked from the message field needs no panel to send it.
 */
export class SideChats {
  private readonly states = new Map<string, SideChatState>();
  private readonly listeners = new Set<() => void>();
  private readonly reads = new Map<string, number>();
  /** Conversations whose shown error came from reading, which the next good read takes back. */
  private readonly unread = new Set<string>();

  constructor(private readonly api: CapsuleApi) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  get(parentId: string | undefined): SideChatState {
    return parentId ? this.states.get(parentId) ?? EMPTY : EMPTY;
  }

  private set(parentId: string, patch: Partial<SideChatState>): void {
    if ("error" in patch) this.unread.delete(parentId);
    this.states.set(parentId, { ...this.get(parentId), ...patch });
    for (const listener of this.listeners) listener();
  }

  write(parentId: string, draft: string): void { this.set(parentId, { draft }); }

  /** Read it again from the start: the panel opened, or the connection came back. */
  async load(parentId: string): Promise<void> {
    const read = (this.reads.get(parentId) ?? 0) + 1;
    this.reads.set(parentId, read);
    const current = () => this.reads.get(parentId) === read;
    try {
      const side = await this.api.getSideChat(parentId);
      const recovered = () => this.unread.has(parentId) ? { error: undefined } : {};
      if (!side) { if (current()) this.set(parentId, { side: undefined, messages: [], runs: [], events: {}, ...recovered() }); return; }
      const [messages, history] = await Promise.all([this.api.listMessages(side.id) as Promise<ChatMessage[]>, this.api.listRunPage({ sessionId: side.id })]);
      const pages = await Promise.all(history.runs.map((run) => this.api.listRunEventPage(run.id).catch(() => ({ events: [] as RunEvent[], hasMore: false }))));
      if (!current()) return;
      const known = this.get(parentId);
      const same = known.side?.id === side.id;
      this.set(parentId, {
        side,
        messages: [...messages, ...(same ? known.messages.filter((message) => !messages.some((item) => item.id === message.id)) : [])],
        runs: mergeRuns(history.runs, same ? known.runs : []),
        // A turn that started during the read is not in the page, but its steps are already here.
        events: { ...(same ? known.events : {}), ...Object.fromEntries(history.runs.map((run, index) => [run.id,
          mergeRunEvents(boundRunEvents(pages[index]!.events, pages[index]!.hasMore), same ? known.events[run.id] ?? [] : [], run.id)])) },
        ...recovered(),
      });
    } catch (error) {
      if (!current()) return;
      this.set(parentId, { error: formatUserError(error) });
      this.unread.add(parentId);
    }
  }

  /** Ask a question beside a conversation, starting its side chat when there is none. */
  async ask(parentId: string, question: string): Promise<boolean> {
    const text = question.trim();
    const before = this.get(parentId);
    if (!text || before.asking !== undefined || workingRun(before)) return false;
    this.set(parentId, { asking: text, draft: "", error: undefined });
    try {
      const side = await this.api.startSideChat(parentId);
      this.set(parentId, { side });
      const { run, userMessage } = await this.api.sendMessage({ sessionId: side.id, content: outgoing(question), agentId: side.agentId, mode: side.mode });
      const now = this.get(parentId);
      this.set(parentId, {
        asking: undefined,
        messages: now.messages.some((item) => item.id === userMessage.id) ? now.messages : [...now.messages, userMessage],
        runs: mergeRuns([run], now.runs),
      });
      return true;
    } catch (error) {
      // Written meanwhile wins; the question goes ahead of it rather than being lost.
      const { draft } = this.get(parentId);
      this.set(parentId, { asking: undefined, draft: joinDrafts(asDraft(text), draft), error: formatUserError(error) });
      return false;
    }
  }

  async stop(parentId: string): Promise<void> {
    const run = workingRun(this.get(parentId));
    if (!run) return;
    try { await this.api.stopRun(run.id); }
    catch (error) { this.set(parentId, { error: formatUserError(error) }); }
  }

  /** Close this side chat for good, for a fresh one. */
  async clear(parentId: string): Promise<void> {
    const { side } = this.get(parentId);
    try {
      if (side) await this.api.endSideChat(side.id);
      this.reads.set(parentId, (this.reads.get(parentId) ?? 0) + 1);
      this.set(parentId, { side: undefined, messages: [], runs: [], events: {}, error: undefined });
    } catch (error) { this.set(parentId, { error: formatUserError(error) }); }
  }

  /** It was kept, so it is a conversation of its own now. */
  release(parentId: string): void {
    this.set(parentId, { side: undefined, messages: [], runs: [], events: {}, error: undefined });
  }

  private parentOf(sessionId: string | undefined): string | undefined {
    if (!sessionId) return undefined;
    for (const [parentId, state] of this.states) if (state.side?.id === sessionId) return parentId;
    return undefined;
  }

  onMessage(message: ChatMessage): void {
    const parentId = this.parentOf(message?.sessionId);
    if (!parentId) return;
    const { messages } = this.get(parentId);
    if (!messages.some((item) => item.id === message.id)) this.set(parentId, { messages: [...messages, message] });
  }

  onRun(frame: Run | RunEvent): void {
    if (!frame?.id) return;
    if ("status" in frame) {
      const parentId = this.parentOf(frame.sessionId);
      if (parentId) this.set(parentId, { runs: mergeRuns(this.get(parentId).runs, [frame]) });
      return;
    }
    for (const [parentId, state] of this.states) {
      if (!state.runs.some((run) => run.id === frame.runId)) continue;
      this.set(parentId, { events: { ...state.events, [frame.runId]: mergeRunEvents(state.events[frame.runId] ?? [], [frame], frame.runId) } });
      return;
    }
  }
}

const stores = new WeakMap<CapsuleApi, SideChats>();

/** One set of side chats per connection, shared by everything that shows or asks one. */
export function sideChatsFor(api: CapsuleApi): SideChats {
  const known = stores.get(api);
  if (known) return known;
  const store = new SideChats(api);
  stores.set(api, store);
  return store;
}

/** Puts the cursor in the side chat's field once the panel has drawn it, and after a palette has put focus back. */
export function focusSideChat(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".side-chat-field")?.focus()));
}
