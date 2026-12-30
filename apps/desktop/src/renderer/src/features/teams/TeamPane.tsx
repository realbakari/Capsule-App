import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { harnessCanStart, mcpDelivery, ownWords, readMentions, sanitizeUntrusted, TEAM_MAX, TEAM_MESSAGE_LIMIT, type HarnessId, type HarnessStatus, type TeamMember, type TeamMemberState, type TeamMessage, type TeamView } from "@capsule/shared";
import { copyAnchor, type MenuAnchor } from "../../lib/action-menu";
import { useWorkspace } from "../../lib/workspace";
import { MarkdownBody } from "../conversation/MarkdownBody";
import { ActionMenu } from "../shell/ActionMenu";
import { AgentGlyph } from "../shell/AgentGlyph";
import { ArrowUpIcon, PlusIcon, StopIcon, UsersIcon } from "../shell/icons";
import { RelativeTime } from "../shell/RelativeTime";
import { useTeams } from "./Teams";
import "./teams.css";

const STATE: Record<TeamMemberState, string> = {
  "not-started": "Not started", working: "Working", "needs-you": "Needs you", queued: "Up next", idle: "Idle", stopped: "Stopped", gone: "Deleted",
};

export function MemberState({ state }: { state: TeamMemberState }) {
  return <span className="team-member-state" data-state={state}><i aria-hidden />{STATE[state]}</span>;
}

/** Whether Stop has anything to stop. */
export const isBusyMember = (state: TeamMemberState | undefined) => state === "working" || state === "needs-you" || state === "queued";

/** The team a conversation is on: who does what, and what they have told each other. */
export function TeamPane() {
  const { session } = useWorkspace();
  const teams = useTeams();
  const view = teams.of(session?.id);
  if (!view) return <div className="team-empty"><UsersIcon size={18} /><p>This conversation is not on a team. Start one from a new conversation, under Run on….</p></div>;
  return <Board key={view.team.id} view={view} />;
}

function Board({ view }: { view: TeamView }) {
  const { session, setProjectId, setConfirm, api } = useWorkspace();
  const { apply, writable } = useTeams();
  const { team, messages, states, asked } = view;
  const open = !team.endedAt;
  const list = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const last = messages.at(-1)?.seq;
  /* New messages keep the end in view unless the person has scrolled up to read. */
  useLayoutEffect(() => { if (following.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [last]);
  const working = team.members.filter((member) => states[member.sessionId] === "working").length;

  return (
    <div className="team">
      <section className="team-head" aria-label="Team">
        <p className="team-goal" title={ownWords(team.goal)}>{ownWords(team.goal)}</p>
        <ul className="team-roster">
          {team.members.map((member, index) => {
            const state = states[member.sessionId] ?? "gone";
            return <li key={member.sessionId}>
              <button type="button" className="team-member" aria-current={member.sessionId === session?.id || undefined} disabled={state === "gone"}
                onClick={() => setProjectId(team.projectId, member.sessionId)}>
                <AgentGlyph id={member.harnessId} name={member.name} size={14} />
                <span className="team-member-name">{member.name}</span>
                <span className="team-member-role">{member.role ?? (index === 0 ? "Leads" : "")}</span>
                <MemberState state={state} />
              </button>
            </li>;
          })}
        </ul>
        {writable && open ? <div className="team-actions">
          <AddMember view={view} />
          {team.members.some((member) => isBusyMember(states[member.sessionId])) ? <button type="button" className="chip" onClick={() => void apply(team.id, { type: "stop" })}><StopIcon size={12} />Stop everyone</button> : null}
          <button type="button" className="link-btn" onClick={() => setConfirm({
            title: "End this team?",
            detail: `Its agents stop starting turns for each other. Their conversations and files stay as they are.${working ? " Turns already running finish." : ""}`,
            confirmLabel: "End team",
            onConfirm: () => { setConfirm(undefined); void apply(team.id, { type: "end" }); },
          })}>End team</button>
        </div> : null}
      </section>

      <div className="team-board" ref={list} role="log" aria-label="Team board" tabIndex={0}
        onScroll={(event) => { const node = event.currentTarget; following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 40; }}>
        {messages.length ? messages.map((message) => <Message key={message.seq} message={message} members={team.members} />)
          : <p className="team-quiet">{open ? "Nothing on the board yet. The lead posts here when it hands out work." : "This team ended without a message."}</p>}
      </div>

      {!open ? <p className="team-note">This team has ended. Its conversations go on by themselves.</p> : null}
      {team.paused ? <div className="team-note" role="status">
        <span>{sanitizeUntrusted(team.paused, { singleLine: true, maxChars: 200 })}</span>
        {writable ? <button type="button" className="chip" onClick={() => void apply(team.id, { type: "continue" })}>Continue</button> : null}
      </div> : null}
      {asked && !team.paused ? <p className="team-note" role="status">{asked.from} is waiting for your answer.</p> : null}
      {writable && open && api.isDesktop !== false ? <Say view={view} /> : null}
    </div>
  );
}

function Message({ message, members }: { message: TeamMessage; members: TeamMember[] }) {
  const { openFile } = useWorkspace();
  const author = members.find((member) => member.name === message.from);
  if (message.from === "capsule") return <p className="team-event">{sanitizeUntrusted(message.text, { maxChars: 1_000 })}</p>;
  return (
    <article className="team-message" data-you={message.from === "you" || undefined}>
      <header>
        {author ? <AgentGlyph id={author.harnessId} name={author.name} size={13} /> : null}
        <strong>{message.from === "you" ? "You" : message.from}</strong>
        <time dateTime={message.createdAt}><RelativeTime at={message.createdAt} /></time>
      </header>
      <MarkdownBody content={sanitizeUntrusted(message.text, { maxChars: TEAM_MESSAGE_LIMIT })} onOpenFile={openFile} />
    </article>
  );
}

function Say({ view }: { view: TeamView }) {
  const { apply } = useTeams();
  const { team } = view;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 160)}px`;
  }, [text]);
  const named = readMentions(text, team.members, "you");
  const to = named.length ? named : [team.members[0]!.name];
  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    if (await apply(team.id, { type: "post", text })) setText("");
    setSending(false);
    field.current?.focus();
  }
  return (
    <form className="team-say" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <textarea ref={field} rows={1} value={text} maxLength={TEAM_MESSAGE_LIMIT} aria-label="Message the team" placeholder={`Message the team, or @${team.members[1]?.name ?? "name"}`}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
      <button type="submit" className="team-send" aria-label={`Send to ${to.join(" and ")}`} title={`Starts a turn for ${to.join(" and ")}`} disabled={!text.trim() || sending}><ArrowUpIcon size={14} /></button>
    </form>
  );
}

function AddMember({ view }: { view: TeamView }) {
  const { harnesses, status } = useWorkspace();
  const { apply } = useTeams();
  const [anchor, setAnchor] = useState<MenuAnchor>();
  const able = ableToJoin(harnesses, status?.kind === "mock");
  if (view.team.members.length >= TEAM_MAX || !able.length) return null;
  return <>
    <button type="button" className="chip" aria-haspopup="menu" aria-expanded={Boolean(anchor)}
      onClick={(event) => setAnchor(anchor ? undefined : copyAnchor(event.currentTarget.getBoundingClientRect()))}><PlusIcon size={12} />Add agent</button>
    {anchor ? <ActionMenu items={able.map((agent) => ({ id: agent.id, label: agent.name }))} point={{ x: anchor.left, y: anchor.bottom }} anchor={anchor}
      onClose={() => setAnchor(undefined)}
      onSelect={(id) => { setAnchor(undefined); void apply(view.team.id, { type: "add", member: { harnessId: id as HarnessId } }); }} /> : null}
  </>;
}

/** The agents that can be on a board now. The test runtime answers for every one. */
export function ableToJoin(harnesses: readonly HarnessStatus[] | undefined, mock: boolean): HarnessStatus[] {
  return (harnesses ?? []).filter((agent) => mock || canJoin(agent.id) && harnessCanStart(agent) && agent.runtimeRoute === "direct");
}

/** The board is reached with Capsule's own tools, so an agent that cannot be given them cannot join. */
export function canJoin(harnessId: string): boolean {
  return mcpDelivery(harnessId, "direct").http !== "not-carried";
}
