import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { channelName, CHANNEL_MEMBER_MAX, CHANNEL_NAME_LIMIT, CHANNEL_TOPIC_LIMIT, TEAM_ROLE_LIMIT, type Channel, type ChannelCandidate, type HarnessId } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useModalFocus } from "../../lib/modal-focus";
import { useWorkspace } from "../../lib/workspace";
import { ableToJoin } from "../teams/TeamPane";
import { AgentGlyph } from "../shell/AgentGlyph";
import { MenuSelect } from "../shell/MenuSelect";
import { PlusIcon, XIcon } from "../shell/icons";
import { useChannels } from "./Channels";

/** The agent and project a new member starts from: the ones the person is working with, and an agent that is not here yet while there is one. */
export function useNextMember(here: readonly { harnessId: HarnessId }[]): ChannelCandidate | undefined {
  const { harnesses, status, projects, projectId, session } = useWorkspace();
  const able = ableToJoin(harnesses, status?.kind === "mock");
  const fresh = able.filter((agent) => !here.some((member) => member.harnessId === agent.id));
  const agent = fresh.find((item) => item.id === session?.harnessId) ?? fresh[0] ?? able[0];
  const folders = projects.filter((item) => item.name !== "Inbox");
  const project = folders.find((item) => item.id === projectId) ?? folders[0] ?? projects[0];
  return agent && project ? { harnessId: agent.id, projectId: project.id } : undefined;
}

/** Which agent, in which project, looking after what. */
export function MemberFields({ value, onChange }: { value: ChannelCandidate; onChange: (value: ChannelCandidate) => void }) {
  const { harnesses, status, projects } = useWorkspace();
  const icon = (id: string, name: string) => <AgentGlyph id={id} name={name} size={13} />;
  return <>
    <MenuSelect ariaLabel="Agent" value={value.harnessId} icon={icon(value.harnessId, "")} options={ableToJoin(harnesses, status?.kind === "mock").map((agent) => ({ id: agent.id, label: agent.name, icon: icon(agent.id, agent.name) }))}
      onChange={(id) => onChange({ ...value, harnessId: id as HarnessId })} />
    <MenuSelect ariaLabel="Project" value={value.projectId} options={projects.map((project) => ({ id: project.id, label: project.name }))} onChange={(projectId) => onChange({ ...value, projectId })} />
    <input type="text" aria-label="What it looks after" placeholder="Looks after…" value={value.role ?? ""} maxLength={TEAM_ROLE_LIMIT} onChange={(event) => onChange({ ...value, role: event.target.value })} />
  </>;
}

export const readyCandidate = ({ role, ...member }: ChannelCandidate): ChannelCandidate => ({ ...member, ...(role?.trim() ? { role: role.trim() } : {}) });

/** Make a channel, or change what one is called and is for. */
export function ChannelDialog({ channel, onClose }: { channel?: Channel; onClose: () => void }) {
  const { create, apply } = useChannels();
  const ref = useRef<HTMLFormElement>(null);
  useModalFocus(ref, true, onClose, "input");
  const [name, setName] = useState(channel?.name ?? "");
  const [topic, setTopic] = useState(channel?.goal ?? "");
  const [members, setMembers] = useState<ChannelCandidate[]>([]);
  const next = useNextMember(members);
  // The first one is chosen as the form opens, or once an agent is ready.
  if (!channel && !members.length && next) setMembers([next]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const written = channelName(name);
  const touched = Boolean(name.trim() || topic.trim()) && !channel;

  async function submit() {
    if (!written || busy || !channel && !members.length) return;
    setBusy(true);
    setError(undefined);
    try {
      if (!channel) await create({ name: written, topic: topic.trim(), members: members.map(readyCandidate) });
      else if (!await apply(channel.id, { type: "edit", name: written, topic: topic.trim() })) { setBusy(false); return; }
      onClose();
    } catch (reason) { setError(formatUserError(reason)); setBusy(false); }
  }

  return createPortal(
    <div className="palette-backdrop center" role="dialog" aria-modal="true" aria-labelledby="channel-dialog-title" onClick={() => { if (!touched) onClose(); }}>
      <form ref={ref} className="dialog channel-dialog" onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className="dialog-header">
          <div>
            <h3 id="channel-dialog-title">{channel ? "Edit channel" : "New channel"}</h3>
            {channel ? null : <p>A lasting place for you and your agents, from any project.</p>}
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close dialog"><XIcon size={14} /></button>
        </div>
        <label>
          <span>Name</span>
          <input type="text" value={name} maxLength={CHANNEL_NAME_LIMIT} placeholder="launch" autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} aria-describedby={written && written !== name ? "channel-name-note" : undefined} />
          {written && written !== name ? <small id="channel-name-note">Shown as #{written}</small> : null}
        </label>
        <label>
          <span>What it’s for <small>optional</small></span>
          <textarea className="field" rows={2} value={topic} maxLength={CHANNEL_TOPIC_LIMIT} placeholder="Every agent here is told this" onChange={(event) => setTopic(event.target.value)} />
        </label>
        {channel ? null : <fieldset className="channel-dialog-members">
          <legend>Agents</legend>
          {members.map((member, index) => <div className="channel-member-fields" key={index}>
            <MemberFields value={member} onChange={(value) => setMembers(members.map((item, at) => at === index ? value : item))} />
            <button type="button" className="icon-btn" aria-label={`Remove agent ${index + 1}`} title="Remove" disabled={members.length === 1} onClick={() => setMembers(members.filter((_, at) => at !== index))}><XIcon size={13} /></button>
          </div>)}
          {!next ? <p>No agent is ready to join. Sign in to one under Settings, Agents.</p>
            : members.length < CHANNEL_MEMBER_MAX ? <button type="button" className="chip" onClick={() => setMembers([...members, next])}><PlusIcon size={12} />Add agent</button> : null}
        </fieldset>}
        {error ? <p className="notice" role="alert">{error}</p> : null}
        <div className="actions">
          <button className="ghost" type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="send" type="submit" disabled={busy || !written || !channel && !members.length}>{channel ? "Save" : busy ? "Creating…" : "Create channel"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
