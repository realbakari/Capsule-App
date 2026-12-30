import { useId, useLayoutEffect, useRef, useState } from "react";
import { channelRecipients, TEAM_MESSAGE_LIMIT, type Channel, type TeamMember, type TeamMessage } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { ArrowUpIcon, ListTodoIcon, UsersIcon } from "../shell/icons";
import { Face } from "./ChannelMessage";
import { useChannels } from "./Channels";

/** What was written and not sent, so looking at another channel loses nothing. */
const drafts = new Map<string, string>();
const NAMING = /(^|\s)@([a-z0-9-]*)$/iu;
/** Whose work the words are about: the only agent here, or the one whose role or project they mention. */
export function likelyMember(text: string, members: readonly TeamMember[], projectOf: (member: TeamMember) => string | undefined): TeamMember | undefined {
  if (members.length < 2) return members[0];
  const words = new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu));
  const matches = members.map((member) => ({ member, count: (`${member.role ?? ""} ${projectOf(member) ?? ""} ${member.name}`.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => words.has(word)).length }))
    .filter(({ count }) => count).sort((a, b) => b.count - a.count);
  return matches[0] && matches[0].count > (matches[1]?.count ?? 0) ? matches[0].member : undefined;
}

const list = new Intl.ListFormat("en", { type: "conjunction" });

/** Write in a channel, or in one of its threads. It says which agents the message starts before it is sent. */
export function ChannelComposer({ channel, thread, onSent }: { channel: Channel; thread?: TeamMessage[]; onSent?: () => void }) {
  const { apply } = useChannels();
  const { projects } = useWorkspace();
  const projectOf = (member: TeamMember) => projects.find((item) => item.id === member.projectId)?.name;
  const root = thread?.[0]?.seq;
  const key = `${channel.id}:${root ?? ""}`;
  const [text, setText] = useState(() => drafts.get(key) ?? "");
  const [task, setTask] = useState(false);
  const [sending, setSending] = useState(false);
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const write = (value: string) => { setText(value); if (value) drafts.set(key, value); else drafts.delete(key); };
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 200)}px`;
  }, [text]);

  const naming = closed ? null : NAMING.exec(text.slice(0, caret));
  const typed = naming?.[2]?.toLowerCase() ?? "";
  const choices = naming ? [...channel.members.map((member) => ({ name: member.name, detail: [projectOf(member), member.role].filter(Boolean).join(" · ") })), ...(channel.members.length > 1 ? [{ name: "all", detail: "Everyone here" }] : [])]
    .filter((choice) => choice.name.startsWith(typed)) : [];
  const chosen = Math.min(pick, choices.length - 1);
  function name(choice: string) {
    const start = caret - typed.length;
    write(`${text.slice(0, start)}${choice} ${text.slice(caret).replace(/^ /, "")}`);
    const at = start + choice.length + 1;
    setCaret(at);
    requestAnimationFrame(() => { field.current?.focus(); field.current?.setSelectionRange(at, at); });
  }

  const to = channelRecipients(text, channel, thread);
  const starts = !channel.members.length ? "Add an agent to have work done here."
    : to.length ? `Starts ${list.format(to)}`
    : text.trim() ? "Starts no one" : root ? "" : "Name an agent with @ to start it";
  const ask = text.trim() && !to.length && !choices.length ? likelyMember(text, channel.members, projectOf) : undefined;
  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    const sent = await apply(channel.id, { type: "post", text, ...(root ? { replyTo: root } : {}), ...(task ? { task: true } : {}) });
    setSending(false);
    // Anything typed while it was sent is the next message.
    if (sent) { if (drafts.get(key) === text) write(""); setTask(false); onSent?.(); }
    field.current?.focus();
  }

  return (
    <form className="channel-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {choices.length ? <ul className="channel-names" role="listbox" id={listId} aria-label="Agents">
        {choices.map((choice, index) => <li key={choice.name} id={`${listId}-${index}`} role="option" aria-selected={index === chosen}
          onPointerDown={(event) => { event.preventDefault(); name(choice.name); }} onPointerMove={() => setPick(index)}>
          {choice.name === "all" ? <span className="channel-face" aria-hidden><UsersIcon size={12} /></span> : <Face name={choice.name} members={channel.members} size={12} />}<span>{choice.name}</span>{choice.detail ? <small>{choice.detail}</small> : null}
        </li>)}
      </ul> : null}
      <textarea ref={field} rows={1} value={text} maxLength={TEAM_MESSAGE_LIMIT} aria-label={root ? "Reply in this thread" : `Message #${channel.name}`} placeholder={root ? "Reply" : `Message #${channel.name}`}
        aria-autocomplete="list" aria-controls={choices.length ? listId : undefined} aria-activedescendant={choices.length ? `${listId}-${chosen}` : undefined}
        onChange={(event) => { write(event.target.value); setCaret(event.target.selectionStart); setPick(0); setClosed(false); }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (choices.length) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setPick((chosen + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length); return; }
            if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); name(choices[chosen]!.name); return; }
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setClosed(true); return; }
          }
          if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); }
        }} />
      <footer>
        <button type="button" className="channel-as-task" aria-pressed={task} title="Track this as a task for the first agent it names" onClick={() => setTask(!task)}><ListTodoIcon size={13} />Task</button>
        <span className="channel-starts" role="status">{starts}</span>
        {ask ? <button type="button" className="channel-ask" onClick={() => { write(`@${ask.name} ${text}`); field.current?.focus(); }}>Ask {ask.name}</button> : null}
        <button type="submit" className="send-btn" aria-label="Send" title="Send" disabled={!text.trim() || sending}><ArrowUpIcon size={14} /></button>
      </footer>
    </form>
  );
}
