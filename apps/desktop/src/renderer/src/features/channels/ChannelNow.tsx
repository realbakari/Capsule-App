import { useMemo } from "react";
import type { ChannelView, TeamMemberState } from "@capsule/shared";
import { useLatestSteps } from "../../lib/latest-steps";
import { latestSidebarRuns } from "../../lib/sidebar";
import { requestsFor } from "../../lib/thread-waiting";
import { useWorkspace } from "../../lib/workspace";
import { ApprovalCards } from "../conversation/ApprovalCards";
import { StopIcon } from "../shell/icons";
import { Face } from "./ChannelMessage";
import { useChannels, useOpenMember } from "./Channels";

const NOW: Partial<Record<TeamMemberState, string>> = { working: "Working", queued: "Up next", "needs-you": "Needs you" };

/** What the agents are doing now, and what they wait for the person to decide, just above where the person writes. */
export function ChannelNow({ view }: { view: ChannelView }) {
  const { api, approvals, projectRuns, sessions } = useWorkspace();
  const { apply, writable } = useChannels();
  const open = useOpenMember();
  const { channel, states } = view;
  const latestRuns = useMemo(() => latestSidebarRuns(projectRuns), [projectRuns]);
  const ids = channel.members.filter((member) => states[member.sessionId] === "working").map((member) => member.sessionId).join();
  const { steps } = useLatestSteps(api, useMemo(() => ids ? ids.split(",") : [], [ids]), latestRuns);
  const busy = channel.members.flatMap((member) => { const word = NOW[states[member.sessionId] ?? "gone"]; return word ? [{ member, word, state: states[member.sessionId] }] : []; });
  if (!busy.length) return null;
  return <div className="channel-now">
    <div className="channel-asks">{channel.members.map((member) => <ApprovalCards key={member.sessionId} requests={requestsFor(approvals, projectRuns, member.sessionId)} asker={member.name} session={sessions.find((session) => session.id === member.sessionId)} readOnly={!writable} onReply={() => open(member)} />)}</div>
    <div className="channel-now-row">
      <ul aria-label="Working now">{busy.map(({ member, word, state }) => <li key={member.sessionId}>
        <button type="button" data-state={state} title={`Open ${member.name}’s conversation`} onClick={() => open(member)}>
          <Face name={member.name} members={channel.members} size={11} /><b>{member.name}</b><span key={steps.get(member.sessionId)}>{state === "working" && steps.get(member.sessionId) || word}</span>
        </button>
      </li>)}</ul>
      {writable ? <button type="button" className="chip" onClick={() => void apply(channel.id, { type: "stop" })}><StopIcon size={11} />{busy.length > 1 ? "Stop everyone" : "Stop"}</button> : null}
    </div>
  </div>;
}
