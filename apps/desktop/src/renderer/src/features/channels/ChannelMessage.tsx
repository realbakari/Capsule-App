import { memo, useMemo, type ReactNode } from "react";
import { MESSAGE_NUMBER, messagePreview, sanitizeUntrusted, TEAM_MESSAGE_LIMIT, type Channel, type ChannelPost, type MessageRef, type TeamMember, type TeamMemberState, type TeamMessage } from "@capsule/shared";
import { copyText } from "../share/copy-text";
import { formatClock, formatFullStamp, formatStamp } from "../../lib/display-prefs";
import { useProfilePicture } from "../../lib/profile-picture";
import { useWorkspace } from "../../lib/workspace";
import { MarkdownBody } from "../conversation/MarkdownBody";
import { SentFiles } from "../conversation/MessageAttachments";
import { AgentGlyph } from "../shell/AgentGlyph";
import { CheckIcon, CopyIcon, ListTodoIcon, MessageSquareIcon, PinIcon, UserIcon } from "../shell/icons";
import { isBusyMember } from "../teams/TeamPane";
import { useChannels } from "./Channels";
import { WorkRow, type Work } from "./ChannelWork";
import { TaskResult } from "./TaskResult";
import { changesOf, TurnChanges } from "./TurnChanges";

/** Only what is known of the task itself. Its owner may be busy with something else, which the line above the message box shows. */
export const taskState = ({ task }: TeamMessage) => task?.state === "done" ? "Done" : "Open";

export function TaskCheck({ message, channelId }: { message: TeamMessage; channelId: string }) {
  const { apply, writable } = useChannels();
  const open = message.task?.state === "open";
  const label = open ? "Mark as done" : "Open again";
  return <button type="button" role="checkbox" aria-checked={message.task?.state === "done"} aria-label={label} title={writable ? label : undefined}
    className="channel-check" disabled={!writable} onClick={() => void apply(channelId, { type: "task", seq: message.seq, state: open ? "done" : "open" })}>
    <CheckIcon size={11} />
  </button>;
}

/** Who wrote something, or who is here: the agent's own mark on a tile, and the person's picture, or their mark reversed. */
export function Face({ name, members, size = 15 }: { name: string; members: readonly TeamMember[]; size?: number }) {
  const picture = useProfilePicture();
  return <span className="channel-face" data-you={name === "you" || undefined} aria-hidden>
    {name === "you" ? picture ? <img src={picture} alt="" draggable={false} /> : <UserIcon size={size} /> : <AgentGlyph id={members.find((member) => member.name === name)?.harnessId ?? name.replace(/-\d+$/, "")} name={name} size={size} />}
  </span>;
}

/** Sets the names of people here apart from the words around them, and makes a message's number lead to it. */
function useMentions(members: readonly TeamMember[], refs?: readonly MessageRef[], onRef?: (ref: MessageRef) => void): (text: string) => ReactNode {
  const names = members.map((member) => member.name).join("|");
  return useMemo(() => {
    const pattern = new RegExp(`(?<![\\w@/.])(@(?:${[...names.split("|").filter(Boolean), "all", "you"].join("|")}))(?![\\w/-])`, "giu");
    return (text) => text.split(pattern).map((part, index) => index % 2 ? <span key={index} className="channel-mention" data-you={part.toLowerCase() === "@you" || undefined}>{part}</span> : numbered(part, refs, onRef));
  }, [names, refs, onRef]);
}

function numbered(text: string, refs?: readonly MessageRef[], onRef?: (ref: MessageRef) => void): ReactNode {
  if (!refs || !onRef) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const match of text.matchAll(MESSAGE_NUMBER)) {
    const ref = refs.find((item) => item.seq === Number(match[1]));
    if (!ref) continue;
    const said = `${ref.from === "you" ? "You" : ref.from}: ${ref.text}`;
    parts.push(text.slice(from, match.index), <button key={match.index} type="button" className="channel-ref" title={said} aria-label={`Message ${ref.seq}. ${said}`} onClick={() => onRef(ref)}>{match[0]}</button>);
    from = match.index + match[0].length;
  }
  return parts.length ? [...parts, text.slice(from)] : text;
}

const GROUP_MS = 5 * 60_000;
/** One author's messages a few minutes apart read as one block. */
export function continues(before: TeamMessage | undefined, message: TeamMessage): boolean {
  return Boolean(before && before.from === message.from && message.from !== "capsule" && !before.task && !message.task
    && Date.parse(message.createdAt) - Date.parse(before.createdAt) < GROUP_MS && new Date(before.createdAt).getDate() === new Date(message.createdAt).getDate());
}

export const ChannelMessage = memo(function ChannelMessage({ message, channel, states, joined, found, onThread, onSendBack, onRef, onYou, news, arrived, last = true, work = [] }: {
  message: TeamMessage & Partial<Pick<ChannelPost, "replies" | "lastReply">>;
  channel: Channel;
  states: Record<string, TeamMemberState>;
  /** Follows its author's last message, so it needs no name again. */
  joined?: boolean;
  /** The message a number led to. */
  found?: boolean;
  onRef?: (ref: MessageRef) => void;
  /** In the feed, where a message opens its thread. */
  onThread?: (seq: number) => void;
  /** A task was opened again: show its thread, with a message begun. */
  onSendBack: (root: number, begin: string) => void;
  /** Where the person sets their picture. */
  onYou?: () => void;
  /** Its thread has replies the person has not seen. */
  news?: boolean;
  /** Came while the channel was open. */
  arrived?: boolean;
  /** The last message of its turn, which carries what the turn changed. */
  last?: boolean;
  /** Who is at work on its thread now. */
  work?: Work[];
}) {
  const { api, openFile, openPath, projects, setNotice } = useWorkspace();
  const { apply, writable } = useChannels();
  const mentions = useMentions(channel.members, message.refs, onRef);
  if (message.from === "capsule") return <p className="channel-event" data-arrived={arrived || undefined}>{mentions(sanitizeUntrusted(message.text, { maxChars: 1_000 }))}</p>;
  const author = channel.members.find((member) => member.name === message.from);
  const project = author?.projectId && projects.find((item) => item.id === author.projectId)?.name;
  const { task, replies = 0, lastReply } = message;
  const pinned = channel.pins?.includes(message.seq);
  const own = last ? changesOf(message, channel) : undefined;
  // What a finished task changed is told with the task.
  const below = task?.state !== "done" && lastReply && lastReply.runId !== message.runId ? changesOf(lastReply, channel) : undefined;
  const busy = (member: TeamMember) => isBusyMember(states[member.sessionId]);
  const face = <Face name={message.from} members={channel.members} size={16} />;
  return (
    <article className="channel-message" data-joined={joined || undefined} data-arrived={arrived || undefined} data-found={found || undefined} data-seq={message.seq}>
      {joined ? <time className="channel-aside-time" aria-hidden>{formatClock(message.createdAt)}</time>
        : message.from === "you" && onYou ? <button type="button" className="channel-own" tabIndex={-1} aria-label="Your picture" title="Your picture" onClick={onYou}>{face}</button> : face}
      <div className="channel-message-main">
        <header className={joined ? "sr-only" : undefined}>
          <strong title={author?.name}>{message.from === "you" ? "You" : message.from}</strong>
          {project ? <span title={project}>{project}</span> : null}
          <time dateTime={message.createdAt} title={formatFullStamp(message.createdAt)}>{onThread ? formatClock(message.createdAt) : formatStamp(message.createdAt)}</time>
          {pinned ? <span className="channel-pinned"><PinIcon size={11} />Pinned</span> : null}
        </header>
        {message.text ? <MarkdownBody content={sanitizeUntrusted(message.text, { maxChars: TEAM_MESSAGE_LIMIT })} onOpenFile={openFile} renderText={mentions} /> : null}
        {message.files ? <SentFiles id={`${channel.id}:${message.seq}`} files={message.files} read={(index, full) => api.channelPicture(channel.id, message.seq, index, full)} onOpen={(path) => void openPath(path)} /> : null}
        {task || own ? <div className="channel-foot">
          {task ? <TaskResult message={message} channel={channel} states={states} onSendBack={(begin) => onSendBack(message.thread ?? message.seq, begin)} /> : null}
          {own ? <TurnChanges {...own} busy={busy(own.member)} /> : null}
        </div> : null}
        {onThread && (replies || work.length) ? <div className="channel-below">
          {replies && lastReply ? <button type="button" className="channel-replies" data-new={news || undefined} onClick={() => onThread(message.seq)}>
            {lastReply.from === "capsule" ? null : <span className="channel-reply-from">
              <Face name={lastReply.from} members={channel.members} size={11} /><b>{lastReply.from === "you" ? "You" : lastReply.from}</b><time dateTime={lastReply.at} title={formatFullStamp(lastReply.at)}>{formatStamp(lastReply.at)}</time>
            </span>}
            <span className="channel-reply-text">{messagePreview(lastReply.text, 400)}</span>
            {replies > 1 || news ? <span className="channel-reply-count">{replies > 1 ? `${replies} replies` : "New"}{news ? <i><span className="sr-only">, new</span></i> : null}</span> : null}
          </button> : null}
          {below ? <TurnChanges {...below} busy={busy(below.member)} /> : null}
          {work.map((item) => <WorkRow key={item.member.sessionId} work={item} />)}
        </div> : null}
      </div>
      <div className="channel-message-actions">
        {onThread ? <button type="button" className="icon-btn" aria-label="Reply in a thread" title="Reply in a thread" onClick={() => onThread(message.seq)}><MessageSquareIcon size={14} /></button> : null}
        {writable && !task ? <button type="button" className="icon-btn" aria-label="Make this a task" title="Make this a task" onClick={() => void apply(channel.id, { type: "task", seq: message.seq, state: "open" })}><ListTodoIcon size={14} /></button> : null}
        {writable ? <button type="button" className="icon-btn" aria-label={pinned ? "Unpin" : "Pin"} aria-pressed={pinned} title={pinned ? "Unpin" : "Pin"} onClick={() => void apply(channel.id, { type: "pin", seq: message.seq, pinned: !pinned })}><PinIcon size={14} /></button> : null}
        {message.text ? <button type="button" className="icon-btn" aria-label="Copy message" title="Copy message" onClick={() => void Promise.resolve(copyText(message.text)).catch(() => setNotice("Couldn’t copy the message."))}><CopyIcon size={14} /></button> : null}
      </div>
    </article>
  );
});
