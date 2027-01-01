import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CHANNEL_MEMBER_MAX, channelRecipients, directAttachmentProblem, messagePreview, messageWords, spokenText, TEAM_MESSAGE_LIMIT, type Channel, type MessageAttachment, type TeamMember, type TeamMessage } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { KeptMap } from "../../lib/kept-map";
import { MAX_ATTACHMENTS } from "../../lib/prompt-stash";
import { useWorkspace } from "../../lib/workspace";
import { AttachedFiles, useAttaching } from "../conversation/AttachedFiles";
import { ArrowUpIcon, ListTodoIcon, PaperclipIcon, UsersIcon } from "../shell/icons";
import { ableToJoin } from "../teams/TeamPane";
import { useNextMember } from "./ChannelDialog";
import { Face } from "./ChannelMessage";
import { useChannels } from "./Channels";

/** What was written and not sent, so another channel or a restart loses nothing. */
const drafts = new KeptMap<string>("capsule.channelDrafts", 40, (value): value is string => typeof value === "string");
/* Apart from the words, which were kept as plain text before a message could hold files. */
const draftFiles = new KeptMap<MessageAttachment[]>("capsule.channelDraftFiles", 20, (value): value is MessageAttachment[] => Array.isArray(value) && value.every((file) => typeof file?.name === "string" && typeof file.path === "string"));
const draftKey = (channelId: string, root?: number) => `${channelId}:${root ?? ""}`;
/** What waits in a channel's own message box, on one line. */
export const draftIn = (channelId: string) => messagePreview(messageWords({ text: drafts.get(draftKey(channelId)) ?? "", files: draftFiles.get(draftKey(channelId)) }), 80);
const NAMED = /(?<![\w@/.])@([a-z0-9-]+)/giu;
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
export function ChannelComposer({ channel, thread, address, onSent }: { channel: Channel; thread?: TeamMessage[]; /** Begin a message with this, once for each object given. What was being written stays. */ address?: { begin?: string }; onSent?: () => void }) {
  const { apply, manages } = useChannels();
  const { harnesses, projects, setNotice, status } = useWorkspace();
  const projectOf = (member: TeamMember) => projects.find((item) => item.id === member.projectId)?.name;
  const root = thread?.[0]?.seq;
  const key = draftKey(channel.id, root);
  const [text, setText] = useState(() => drafts.get(key) ?? "");
  const [files, setFiles] = useState(() => draftFiles.get(key) ?? []);
  const [dropping, setDropping] = useState(false);
  const [task, setTask] = useState(false);
  const [sending, setSending] = useState(false);
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const write = (value: string) => { setText(value); drafts.set(key, value || undefined); };
  useEffect(() => {
    const begin = address?.begin;
    if (begin === undefined) return;
    const [name] = begin.split(" ", 1);
    if (!text.trim()) write(begin);
    else if (name?.startsWith("@") && !text.includes(name)) write(`${name} ${text}`);
    field.current?.focus();
  }, [address]);
  /* Read from the draft and not from what is on screen: a picture can still be on its way when another is added. */
  const keep = (change: (files: MessageAttachment[]) => MessageAttachment[]) => {
    const next = change(draftFiles.get(key) ?? []);
    draftFiles.set(key, next.length ? next : undefined);
    setFiles(next);
  };
  const { preparing, pick: pickFiles, take } = useAttaching((error) => setNotice(formatUserError(error)));
  const add = (added: MessageAttachment[]) => keep((current) => {
    const next = [...current, ...added.filter((file) => !current.some((item) => item.path === file.path))];
    const problem = next.length > MAX_ATTACHMENTS ? `A message can carry up to ${MAX_ATTACHMENTS} files.` : directAttachmentProblem(next);
    if (problem) throw new Error(problem);
    return next;
  });
  /* The whole feed or thread takes a drop, since that is where a dragged file is aimed. */
  const form = useRef<HTMLFormElement>(null);
  const drop = useRef((_data: DataTransfer) => {});
  drop.current = (data) => { if (!take(data, false, add)) setNotice("That isn’t a file on this Mac yet. Copy the picture and paste it here, or save it first."); field.current?.focus(); };
  useEffect(() => {
    const area = form.current?.closest<HTMLElement>(".channel-main, .channel-aside");
    if (!area || !manages) return undefined;
    const files = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const over = (event: DragEvent) => { if (files(event)) { event.preventDefault(); setDropping(true); } };
    const leave = (event: DragEvent) => { if (!area.contains(event.relatedTarget as Node | null)) setDropping(false); };
    const dropped = (event: DragEvent) => { setDropping(false); if (files(event)) { event.preventDefault(); drop.current(event.dataTransfer!); } };
    area.addEventListener("dragover", over);
    area.addEventListener("dragleave", leave);
    area.addEventListener("drop", dropped);
    return () => { area.removeEventListener("dragover", over); area.removeEventListener("dragleave", leave); area.removeEventListener("drop", dropped); };
  }, [manages]);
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
    : text.trim() || files.length ? "Starts no one" : root ? "" : "Type @ to start an agent";
  /* Someone named who could join: naming them does nothing until they have. */
  const named = new Set(Array.from(spokenText(text).matchAll(NAMED), (match) => match[1]!.toLowerCase()));
  const absent = choices.length || channel.members.length >= CHANNEL_MEMBER_MAX ? undefined : ableToJoin(harnesses, status?.kind === "mock").find((agent) => named.has(agent.id) && !channel.members.some((member) => member.name === agent.id));
  const next = useNextMember(channel.members), projectId = channel.members[0]?.projectId ?? next?.projectId;
  const ask = !absent && text.trim() && !to.length && !choices.length ? likelyMember(text, channel.members, projectOf) : undefined;
  const empty = !text.trim() && !files.length;
  async function send() {
    if (empty || sending || preparing) return;
    setSending(true);
    const sent = await apply(channel.id, { type: "post", text, ...(files.length ? { files: files.map(({ thumbnail: _thumbnail, ...file }) => file) } : {}), ...(root ? { replyTo: root } : {}), ...(task ? { task: true } : {}) });
    setSending(false);
    // Anything typed while it was sent is the next message.
    if (sent) { if (drafts.get(key) === text) write(""); keep((now) => now.filter((file) => !files.includes(file))); setTask(false); onSent?.(); }
    field.current?.focus();
  }

  return (
    <form ref={form} className="channel-composer" data-dropping={dropping || undefined} onSubmit={(event) => { event.preventDefault(); void send(); }}>
      {choices.length ? <ul className="channel-names" role="listbox" id={listId} aria-label="Agents">
        {choices.map((choice, index) => <li key={choice.name} id={`${listId}-${index}`} role="option" aria-selected={index === chosen}
          onPointerDown={(event) => { event.preventDefault(); name(choice.name); }} onPointerMove={() => setPick(index)}>
          {choice.name === "all" ? <span className="channel-face" aria-hidden><UsersIcon size={12} /></span> : <Face name={choice.name} members={channel.members} size={12} />}<span>{choice.name}</span>{choice.detail ? <small>{choice.detail}</small> : null}
        </li>)}
      </ul> : null}
      <AttachedFiles files={files} label="Files with this message" disabled={sending} onRemove={(path) => { keep((current) => current.filter((file) => file.path !== path)); field.current?.focus(); }} />
      <textarea ref={field} rows={1} value={text} maxLength={TEAM_MESSAGE_LIMIT} aria-label={root ? "Reply in this thread" : `Message #${channel.name}`} placeholder={root ? "Reply" : `Message #${channel.name}`}
        aria-autocomplete="list" aria-controls={choices.length ? listId : undefined} aria-activedescendant={choices.length ? `${listId}-${chosen}` : undefined}
        onChange={(event) => { write(event.target.value); setCaret(event.target.selectionStart); setPick(0); setClosed(false); }}
        onPaste={(event) => { if (manages && take(event.clipboardData, true, add)) event.preventDefault(); }}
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
        {manages ? <button type="button" className="icon-btn channel-attach" aria-label="Attach files" title="Attach files, or paste a screenshot" onClick={() => pickFiles(add)}><PaperclipIcon size={14} /></button> : null}
        <button type="button" className="channel-as-task" aria-pressed={task} title="Track this as a task for the first agent it names" onClick={() => setTask(!task)}><ListTodoIcon size={13} />Task</button>
        <span className="channel-starts" role="status" title={starts}>{preparing ? "Attaching…" : absent ? `${absent.id} isn’t here yet` : starts}</span>
        {absent && projectId && manages ? <button type="button" className="channel-ask" title={`Add ${absent.name} to this channel`} onClick={() => { void apply(channel.id, { type: "add", member: { harnessId: absent.id, projectId } }); field.current?.focus(); }}>Add {absent.id}</button> : null}
        {ask ? <button type="button" className="channel-ask" onClick={() => { write(`@${ask.name} ${text}`); field.current?.focus(); }}>Ask {ask.name}</button> : null}
        <button type="submit" className="send-btn" aria-label="Send" title="Send" disabled={empty || sending || preparing}><ArrowUpIcon size={14} /></button>
      </footer>
    </form>
  );
}
