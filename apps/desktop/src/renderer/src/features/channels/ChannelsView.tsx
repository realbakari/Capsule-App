import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CHANNEL_PAGE, CHANNEL_PAGE_MAX, sanitizeUntrusted, type ChannelPage, type ChannelView, type TeamMemberState } from "@capsule/shared";
import { copyAnchor, type MenuAnchor } from "../../lib/action-menu";
import { dayLabel } from "../../lib/day-dividers";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { ActionMenu } from "../shell/ActionMenu";
import { ArrowDownIcon, ArrowLeftIcon, HashIcon, ListTodoIcon, MoreHorizontalIcon, PinIcon, PlusIcon } from "../shell/icons";
import { RelativeTime } from "../shell/RelativeTime";
import { ableToJoin, isBusyMember } from "../teams/TeamPane";
import { useBoardReads } from "../teams/use-board-reads";
import { ChannelAside, useFollowedEnd, type Beside } from "./ChannelAside";
import { ChannelComposer, draftIn } from "./ChannelComposer";
import { ChannelDialog } from "./ChannelDialog";
import { ChannelMessage, continues, Face } from "./ChannelMessage";
import { ChannelNow } from "./ChannelNow";
import { useChannels } from "./Channels";
import { useChannelWork } from "./ChannelWork";
import "./channels.css";

const list = new Intl.ListFormat("en", { type: "conjunction" });

/** What a channel in the list is up to: who is working there, or what was said last. */
function Latest({ view: { channel, last, stalled, states }, open }: { view: ChannelView; open: boolean }) {
  const named = (wanted: (state: TeamMemberState | undefined) => boolean) => channel.members.filter((member) => wanted(states[member.sessionId])).map((member) => member.name);
  const waiting = named((state) => state === "needs-you"), working = named(isBusyMember);
  if (waiting.length) return <small data-waiting>{list.format(waiting)} {waiting.length > 1 ? "need" : "needs"} you</small>;
  if (working.length) return <small><i className="channel-live" aria-hidden />{list.format(working)} working</small>;
  if (stalled.length && !channel.paused && !channel.endedAt) return <small data-waiting>{list.format(stalled)} stopped</small>;
  const draft = open ? undefined : draftIn(channel.id);
  if (draft) return <small>Draft: {draft}</small>;
  if (!last) return <small>No messages yet</small>;
  return <small>{last.from === "capsule" ? last.text : `${last.from === "you" ? "You" : last.from}: ${last.text}`}</small>;
}

/** Lasting channels where the person and agents from any project work together. */
export function ChannelsView() {
  const { harnesses, status } = useWorkspace();
  const { channels, openId, open, manages } = useChannels();
  const [creating, setCreating] = useState(false);
  const current = channels?.find((view) => view.channel.id === openId);
  const live = (channels ?? []).filter((view) => !view.channel.endedAt);
  const step = useRef<(by: number) => void>(() => undefined);
  step.current = (by) => { const at = live.indexOf(current!); const next = live[at < 0 ? 0 : (at + by + live.length) % live.length]; if (next) open(next.channel.id); };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.key !== "ArrowDown" && event.key !== "ArrowUp" || event.defaultPrevented) return;
      if (event.target instanceof HTMLTextAreaElement && event.target.value) return;
      event.preventDefault();
      step.current(event.key === "ArrowDown" ? 1 : -1);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, []);
  if (!channels) return <section className="channels" aria-busy="true" aria-label="Channels" />;
  const archived = channels.filter((view) => view.channel.endedAt);
  const able = ableToJoin(harnesses, status?.kind === "mock").slice(0, 3);
  const row = (view: ChannelView) => <li key={view.channel.id}>
    <button type="button" className="channel-link" title={`#${view.channel.name}`} aria-current={view === current ? "page" : undefined} data-unread={view.unread > 0 || undefined} onClick={() => open(view.channel.id)}>
      <HashIcon size={14} /><span>{view.channel.name}</span>{view.last ? <time><RelativeTime at={view.last.at} /></time> : null}
      <Latest view={view} open={view === current} />
      {view.unread ? <em data-asked={view.asked > 0 || undefined} aria-label={view.asked ? `${view.unread} new, and an agent asks you something` : `${view.unread} new`}>{view.unread > 99 ? "99+" : view.unread}</em> : null}
    </button>
  </li>;
  return (
    <section className="channels" aria-label="Channels" data-open={Boolean(current) || undefined}>
      {channels.length ? <nav className="channel-list" aria-label="Channels">
        {manages ? <button type="button" className="channel-link channel-create" onClick={() => setCreating(true)}><PlusIcon size={14} /><span>New channel</span></button> : null}
        <ul>{live.map(row)}</ul>
        {archived.length ? <details open={archived.includes(current!)}><summary>Archived</summary><ul>{archived.map(row)}</ul></details> : null}
      </nav> : null}
      {current ? <OpenChannel key={current.channel.id} view={current} /> : <div className="channels-empty">
        <span className="channel-faces" data-large aria-hidden><Face name="you" members={[]} size={20} />{able.map((agent) => <Face key={agent.id} name={agent.id} members={[]} size={20} />)}</span>
        <h2>{channels.length ? "Choose a channel" : "Work together in a channel"}</h2>
        <p>{channels.length ? "Its messages, threads and tasks open here." : "Bring different agents into one place, each in its own project. They hand each other work, show you what they changed, and ask you when it is your call."}</p>
        {manages && !channels.length ? <button type="button" className="send channels-start" onClick={() => setCreating(true)}>New channel</button> : null}
      </div>}
      {creating ? <ChannelDialog onClose={() => setCreating(false)} /> : null}
    </section>
  );
}

function OpenChannel({ view }: { view: ChannelView }) {
  const { api, setConfirm } = useWorkspace();
  const { apply, landed, manages, open, remove, target, writable } = useChannels();
  const { channel, stalled, states, unread } = view;
  const { id } = channel;
  const [page, setPage] = useState<ChannelPage>();
  const [error, setError] = useState<string>();
  const [limit, setLimit] = useState(CHANNEL_PAGE);
  const [beside, setBeside] = useState<Beside>();
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<MenuAnchor>();
  /* Where the person had read to when they opened it. What came after is new until they write. */
  const [readTo, setReadTo] = useState(channel.seenTo ?? 0);
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  useBoardReads(() => api.readChannel(id, limit), (value) => { setPage(value); setError(undefined); }, limit, (reason) => setError(formatUserError(reason)));

  const posts = page?.posts ?? [];
  const { feed, left, toEnd } = useFollowedEnd(posts.at(-1)?.seq);
  useEffect(() => {
    if (!writable || !unread || !page || left !== undefined) return undefined;
    const seen = () => { if (!document.hidden) void apply(id, { type: "seen" }); };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [writable, unread, Boolean(page), left, id, apply]);

  const work = useChannelWork(view);
  /* Older messages are put above; what was being read stays where it is. */
  const height = useRef<number>(undefined);
  useLayoutEffect(() => {
    const node = feed.ref.current;
    if (node && height.current !== undefined) node.scrollTop += node.scrollHeight - height.current;
    height.current = undefined;
  }, [posts[0]?.seq]);

  /* What came since it was opened moves in; what was there does not. */
  const [first, setFirst] = useState<number>();
  useEffect(() => { if (page) setFirst((known) => known ?? page.posts.at(-1)?.seq ?? 0); }, [page]);
  const tasks = page?.tasks ?? [];
  const openTasks = tasks.filter((message) => message.task?.state === "open").length;
  const firstNew = posts.find((post) => post.seq > readTo && post.from !== "you")?.seq;
  const missed = left === undefined ? 0 : posts.filter((post) => post.seq > left).length;
  const toggle = (kind: "tasks" | "pinned" | "agents") => setBeside(beside?.kind === kind ? undefined : { kind });
  const showThread = (root: number, at?: number, begin?: string) => { setBeside({ kind: "thread", root, at, begin }); setOpened(new Set([...opened, root])); };
  useEffect(() => { if (target) { showThread(target); landed(); } }, [target]);
  const closeBeside = () => {
    const root = beside?.kind === "thread" ? beside.root : undefined;
    setBeside(undefined);
    requestAnimationFrame(() => {
      const message = root && feed.ref.current?.querySelector(`[data-seq="${root}"]`);
      (message && (message.querySelector<HTMLElement>(".channel-replies") ?? message.querySelector<HTMLElement>(".icon-btn")) || feed.ref.current)?.focus();
    });
  };

  return <>
    <div className="channel-main">
      <header className="channel-head">
        <button type="button" className="icon-btn channel-back" aria-label="All channels" title="All channels" onClick={() => open(undefined)}><ArrowLeftIcon size={15} /></button>
        <div className="channel-title"><h2 title={`#${channel.name}`}><HashIcon size={15} /><span>{channel.name}</span></h2>{channel.goal ? <p title={channel.goal}>{channel.goal}</p> : null}</div>
        <button type="button" className="channel-tab" aria-pressed={beside?.kind === "tasks"} onClick={() => toggle("tasks")}><ListTodoIcon size={14} /><span>Tasks</span>{openTasks ? <em aria-label={`${openTasks} open`}>{openTasks}</em> : null}</button>
        {page?.pinned.length || beside?.kind === "pinned" ? <button type="button" className="channel-tab" aria-pressed={beside?.kind === "pinned"} onClick={() => toggle("pinned")}><PinIcon size={14} /><span>Pinned</span>{page?.pinned.length ? <em>{page.pinned.length}</em> : null}</button> : null}
        <button type="button" className="channel-tab" aria-pressed={beside?.kind === "agents"} onClick={() => toggle("agents")}>{channel.members.length ? <span className="channel-faces" aria-hidden>{channel.members.slice(0, 4).map((member) => <Face key={member.name} name={member.name} members={channel.members} size={11} />)}</span> : null}<span>{channel.members.length === 1 ? "1 agent" : `${channel.members.length} agents`}</span></button>
        {manages ? <button type="button" className="icon-btn" aria-label="Channel options" title="Channel options" aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={(event) => setMenu(menu ? undefined : copyAnchor(event.currentTarget.getBoundingClientRect()))}><MoreHorizontalIcon size={15} /></button> : null}
        {menu ? <ActionMenu point={{ x: menu.left, y: menu.bottom }} anchor={menu} onClose={() => setMenu(undefined)}
          items={[{ id: "edit", label: "Settings…", icon: "settings" }, channel.endedAt ? { id: "restore", label: "Restore", icon: "refresh" } : { id: "archive", label: "Archive", icon: "archive" }, { id: "delete", label: "Delete…", icon: "trash", destructive: true }]}
          onSelect={(choice) => {
            setMenu(undefined);
            if (choice === "edit") setEditing(true);
            else if (choice === "archive" || choice === "restore") void apply(id, { type: choice });
            else setConfirm({
              title: `Delete #${channel.name}?`, detail: "Its messages and tasks are deleted and cannot be brought back. The agents’ own conversations and files stay.", confirmLabel: "Delete channel", danger: true,
              onConfirm: () => { setConfirm(undefined); void remove(id); },
            });
          }} /> : null}
      </header>

      <div className="channel-scroll channel-feed" {...feed} role="log" aria-label={`Messages in #${channel.name}`} tabIndex={0}><div className="channel-content">
        {error ? <p className="notice" role="alert">{error}</p> : null}
        {page?.more && limit < CHANNEL_PAGE_MAX ? <button type="button" className="chip channel-older" onClick={() => { height.current = feed.ref.current?.scrollHeight; setLimit(limit + CHANNEL_PAGE); }}>Show earlier messages</button> : null}
        {page && !posts.length ? <div className="channel-first"><span className="channel-faces" data-large aria-hidden>{channel.members.slice(0, 5).map((member) => <Face key={member.name} name={member.name} members={channel.members} size={20} />)}</span><h3>This is the start of #{channel.name}</h3>
          <p>{channel.members[0] ? `Name an agent to give it something to do, such as @${channel.members[0].name}. They can name each other, and @you when they need you.` : "Add an agent to have work done here."}</p></div> : null}
        {posts.map((post, index) => {
          const before = posts[index - 1];
          const day = dayLabel(post.createdAt);
          const newDay = !before || dayLabel(before.createdAt) !== day;
          return <Fragment key={post.seq}>
            {newDay ? <p className="channel-day"><span>{day}</span></p> : null}
            {post.seq === firstNew ? <p className="channel-day channel-new"><span>New</span></p> : null}
            <ChannelMessage message={post} channel={channel} states={states} joined={!newDay && post.seq !== firstNew && !before?.replies && continues(before, post)}
              arrived={first !== undefined && post.seq > first} last={posts[index + 1]?.runId !== post.runId} news={(post.lastReply?.seq ?? 0) > readTo && post.lastReply?.from !== "you" && !opened.has(post.seq)} onThread={showThread} onRef={(ref) => showThread(ref.root, ref.seq)} onSendBack={(root, begin) => showThread(root, undefined, begin)} onYou={manages ? () => setBeside({ kind: "agents" }) : undefined} work={work.filter((item) => item.root === post.seq)} />
          </Fragment>;
        })}
      </div></div>
      {left === undefined ? null : <div className="channel-latest"><button type="button" className="chip" onClick={() => { toEnd(); feed.ref.current?.focus(); }}><ArrowDownIcon size={12} />{missed ? `${missed} new` : "Latest"}</button></div>}

      {channel.endedAt ? <p className="channel-note"><span>This channel is archived. Its agents get no turns from it.</span>{manages ? <button type="button" className="chip" onClick={() => void apply(id, { type: "restore" })}>Restore</button> : null}</p>
        : channel.paused ? <div className="channel-note" role="status"><span>{sanitizeUntrusted(channel.paused, { singleLine: true, maxChars: 200 })}</span>{writable ? <button type="button" className="chip" onClick={() => void apply(id, { type: "continue" })}>Continue</button> : null}</div>
        : stalled.length ? <div className="channel-note" role="status"><span>{list.format(stalled)} stopped before finishing.</span>{writable ? <button type="button" className="chip" onClick={() => void apply(id, { type: "retry" })}>Try again</button> : null}</div> : null}
      {channel.endedAt ? null : <ChannelNow view={view} work={work} posts={posts} onThread={showThread} />}
      {writable && !channel.endedAt ? <ChannelComposer channel={channel} onSent={() => { setReadTo(Number.MAX_SAFE_INTEGER); toEnd(); }} /> : null}
    </div>
    {beside ? <ChannelAside view={view} beside={beside} tasks={tasks} pinned={page?.pinned ?? []} work={work} show={(next) => next.kind === "thread" ? showThread(next.root, next.at, next.begin) : setBeside(next)} close={closeBeside} /> : null}
    {editing ? <ChannelDialog channel={channel} onClose={() => setEditing(false)} /> : null}
  </>;
}
