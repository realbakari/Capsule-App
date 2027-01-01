import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CHANNEL_MEMBER_MAX, messagePreview, messageWords, sanitizeUntrusted, type ChannelCandidate, type ChannelView, type TeamMessage } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { PlusIcon, XIcon } from "../shell/icons";
import { MemberState } from "../teams/TeamPane";
import { useBoardReads } from "../teams/use-board-reads";
import { ChannelComposer } from "./ChannelComposer";
import { MemberFields, readyCandidate, useNextMember } from "./ChannelDialog";
import { ChannelMessage, continues, Face, TaskCheck, taskState } from "./ChannelMessage";
import { useChannels, useOpenMember } from "./Channels";
import { WorkRow, type Work } from "./ChannelWork";
import { YourPicture } from "./YourPicture";

/** What is open beside the feed. */
export type Beside = { kind: "tasks" } | { kind: "pinned" } | { kind: "agents" } | { kind: "thread"; root: number; /** The message in it to show. */ at?: number; /** A message to begin with. */ begin?: string };

export function ChannelAside({ view, beside, tasks, pinned, work, show, close }: { view: ChannelView; beside: Beside; tasks: TeamMessage[]; pinned: TeamMessage[]; work: Work[]; show: (beside: Beside) => void; close: () => void }) {
  const title = beside.kind === "thread" ? "Thread" : beside.kind === "tasks" ? "Tasks" : beside.kind === "pinned" ? "Pinned" : "Agents";
  return (
    <aside className="channel-aside" aria-label={title} onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); close(); } }}>
      <header><h3>{title}</h3><button type="button" className="icon-btn" aria-label={`Close ${title.toLowerCase()}`} title="Close" onClick={close}><XIcon size={14} /></button></header>
      {beside.kind === "thread" ? <Thread key={beside.root} view={view} root={beside.root} at={beside} show={show} work={work.filter((item) => item.root === beside.root)} />
        : beside.kind === "tasks" ? <Tasks view={view} tasks={tasks} open={(root) => show({ kind: "thread", root })} />
        : beside.kind === "pinned" ? <Pinned view={view} messages={pinned} show={show} />
        : <Agents view={view} />}
    </aside>
  );
}

function Thread({ view, root, at, show, work }: { view: ChannelView; root: number; at: { at?: number; begin?: string }; show: (beside: Beside) => void; work: Work[] }) {
  const { api } = useWorkspace();
  const { writable } = useChannels();
  const [messages, setMessages] = useState<TeamMessage[]>();
  const [failed, setFailed] = useState(false);
  useBoardReads(() => api.readChannelThread(view.channel.id, root), (value) => { setMessages(value); setFailed(false); }, undefined, () => setFailed(true));
  const { feed } = useFollowedEnd(messages?.at(-1)?.seq);
  const field = useRef<HTMLDivElement>(null);
  const first = useRef<number>(undefined);
  useEffect(() => { first.current ??= messages?.at(-1)?.seq; }, [messages]);
  const loaded = Boolean(messages);
  useEffect(() => { if (loaded) field.current?.querySelector("textarea")?.focus(); }, [loaded]);
  useEffect(() => { if (loaded && at.at) feed.ref.current?.querySelector(`[data-seq="${at.at}"]`)?.scrollIntoView({ block: "center" }); }, [loaded, at]);
  if (!messages) return <Quiet>{failed ? "This thread could not be read. It is tried again when something changes." : null}</Quiet>;
  if (!messages.length) return <Quiet>This message no longer exists.</Quiet>;
  return <>
    <div className="channel-scroll" {...feed} role="log" aria-label="Replies" tabIndex={0}>
      <div className="channel-content">{messages.map((message, index) => <div key={message.seq} className={index ? undefined : "channel-thread-start"}><ChannelMessage message={message} channel={view.channel} states={view.states} joined={index > 1 && continues(messages[index - 1], message)} found={message.seq === at.at} onRef={(ref) => show({ kind: "thread", root: ref.root, at: ref.seq })} onSendBack={(_root, begin) => show({ kind: "thread", root, begin })}
        last={messages[index + 1]?.runId !== message.runId} arrived={first.current !== undefined && message.seq > first.current} /></div>)}
        {work.map((item) => <WorkRow key={item.member.sessionId} work={item} />)}</div>
    </div>
    {writable && !view.channel.endedAt ? <div ref={field}><ChannelComposer channel={view.channel} thread={messages} address={at} /></div> : null}
  </>;
}

function Tasks({ view, tasks, open }: { view: ChannelView; tasks: TeamMessage[]; open: (root: number) => void }) {
  if (!tasks.length) return <Quiet>No tasks yet. Choose Task under the message box to ask for one, or make any message a task.</Quiet>;
  return <ul className="channel-scroll channel-tasks">
    {tasks.map((message) => <li key={message.seq} data-state={message.task!.state}>
      <TaskCheck message={message} channelId={view.channel.id} />
      <button type="button" onClick={() => open(message.thread ?? message.seq)}>
        <span className="channel-task-text">{sanitizeUntrusted(messageWords(message), { singleLine: true, maxChars: 240 })}</span>
        <small>{[message.task!.owner, taskState(message)].filter(Boolean).join(" · ")}</small>
      </button>
    </li>)}
  </ul>;
}

function Pinned({ view: { channel }, messages, show }: { view: ChannelView; messages: TeamMessage[]; show: (beside: Beside) => void }) {
  const { apply, writable } = useChannels();
  if (!messages.length) return <Quiet>Nothing is pinned. Pin a message from its actions to keep it here.</Quiet>;
  return <ul className="channel-scroll channel-tasks">
    {messages.map((message) => <li key={message.seq}>
      <Face name={message.from} members={channel.members} />
      <button type="button" className="channel-pin-text" onClick={() => show({ kind: "thread", root: message.thread ?? message.seq, at: message.seq })}>
        <small>{message.from === "you" ? "You" : message.from}</small>
        <span className="channel-task-text">{messagePreview(messageWords(message), 400)}</span>
      </button>
      {writable ? <button type="button" className="icon-btn" aria-label="Unpin" title="Unpin" onClick={() => void apply(channel.id, { type: "pin", seq: message.seq, pinned: false })}><XIcon size={13} /></button> : null}
    </li>)}
  </ul>;
}

function Agents({ view }: { view: ChannelView }) {
  const { projects, setConfirm } = useWorkspace();
  const open = useOpenMember();
  const { apply, manages } = useChannels();
  const { channel, states } = view;
  const next = useNextMember(channel.members.flatMap(({ harnessId }) => harnessId ? [{ harnessId }] : []));
  const [adding, setAdding] = useState<ChannelCandidate>();
  const [busy, setBusy] = useState(false);
  const editable = manages && !channel.endedAt;
  return <div className="channel-scroll">
    {manages ? <YourPicture /> : null}
    {channel.members.length ? <ul className="channel-agents">
      {channel.members.map((member) => {
        const state = states[member.sessionId] ?? "gone";
        const project = projects.find((item) => item.id === member.projectId);
        return <li key={member.sessionId}>
          <button type="button" className="channel-agent" disabled={state === "gone" || !project} title="Open its conversation" onClick={() => open(member)}>
            <Face name={member.name} members={channel.members} />
            <span><b>{member.name}</b><small>{[project?.name, member.role].filter(Boolean).join(" · ")}</small></span>
            <MemberState state={state} />
          </button>
          {editable ? <button type="button" className="icon-btn" aria-label={`Remove ${member.name}`} title="Remove from the channel" onClick={() => setConfirm({
            title: `Remove ${member.name} from #${channel.name}?`, detail: "It stops getting turns from this channel. Its conversation and files stay.", confirmLabel: "Remove",
            onConfirm: () => { setConfirm(undefined); void apply(channel.id, { type: "remove", name: member.name }); },
          })}><XIcon size={13} /></button> : null}
        </li>;
      })}
    </ul> : <p className="channel-quiet">Nobody is here yet.</p>}
    {!editable ? null : adding ? <form className="channel-add" onSubmit={(event) => { event.preventDefault(); if (busy) return; setBusy(true); void apply(channel.id, { type: "add", member: readyCandidate(adding) }).then((added) => { setBusy(false); if (added) setAdding(undefined); }); }}>
      <MemberFields value={adding} onChange={setAdding} />
      <div className="channel-add-actions"><button type="button" className="chip" onClick={() => setAdding(undefined)}>Cancel</button><button type="submit" className="chip channel-add-go" disabled={busy}>{busy ? "Adding…" : "Add"}</button></div>
    </form> : channel.members.length >= CHANNEL_MEMBER_MAX ? <p className="channel-quiet">A channel has at most {CHANNEL_MEMBER_MAX} agents.</p>
      : <button type="button" className="chip" disabled={!next} title={next ? undefined : "No agent is ready to join"} onClick={() => setAdding(next)}><PlusIcon size={12} />Add agent</button>}
  </div>;
}

function Quiet({ children }: { children: ReactNode }) {
  return <div className="channel-scroll"><p className="channel-quiet">{children}</p></div>;
}

const placeOf = (node: HTMLElement) => ({ top: node.scrollTop, box: node.clientHeight });

/** Keeps the end in view as messages arrive, unless the person has scrolled up to read. `left` is the last message there was when they did. */
export function useFollowedEnd(last: number | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const from = useRef({ top: 0, box: 0 });
  const [left, setLeft] = useState<number>();
  const empty = last === undefined;
  useLayoutEffect(() => {
    const node = ref.current, content = node?.firstElementChild;
    if (!node || !content) return undefined;
    /* Also as what is there grows, such as when a turn's changes are read. */
    const follow = () => { if (following.current) node.scrollTop = node.scrollHeight; from.current = placeOf(node); };
    follow();
    const sizes = new ResizeObserver(follow);
    sizes.observe(content);
    sizes.observe(node);
    return () => sizes.disconnect();
  }, [empty]);
  const toEnd = () => { following.current = true; setLeft(undefined); if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; };
  const onScroll = () => {
    const node = ref.current;
    if (!node) return;
    const was = from.current, now = placeOf(node), below = node.scrollHeight - now.top;
    /* Only the person going up lets go of the end. What is there can grow before this is told of the last scroll.
       The page itself moves up a feed that got shorter, to the end of the box it had. */
    if (below - now.box < 48) following.current = true;
    else if (now.top < was.top && below - was.box > 1) following.current = false;
    from.current = now;
    setLeft((known) => following.current ? undefined : known ?? last);
  };
  return { feed: { ref, onScroll }, left, toEnd };
}
