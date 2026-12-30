import type { ChannelView } from "@capsule/shared";
import { requestsFor } from "../../lib/thread-waiting";
import { useWorkspace } from "../../lib/workspace";
import { ApprovalCards } from "../conversation/ApprovalCards";
import { StopIcon } from "../shell/icons";
import { useChannels, useOpenMember } from "./Channels";
import { WorkRow, type Work } from "./ChannelWork";

/** Who is at work, and what they wait for the person to decide, just above where the person writes. */
export function ChannelNow({ view: { channel }, work, shown }: { view: ChannelView; work: Work[]; /** The threads on the page, which say more. */ shown: ReadonlySet<number> }) {
  const { approvals, projectRuns, sessions } = useWorkspace();
  const { apply, writable } = useChannels();
  const open = useOpenMember();
  if (!work.length) return null;
  return <div className="channel-now">
    <div className="channel-asks">{channel.members.map((member) => <ApprovalCards key={member.sessionId} requests={requestsFor(approvals, projectRuns, member.sessionId)} asker={member.name} session={sessions.find((session) => session.id === member.sessionId)} readOnly={!writable} onReply={() => open(member)} />)}</div>
    <div className="channel-now-row">
      <ul aria-label="Working now">{work.map((item) => <li key={item.member.sessionId}><WorkRow work={item} brief={item.root !== undefined && shown.has(item.root)} /></li>)}</ul>
      {writable ? <button type="button" className="chip" onClick={() => void apply(channel.id, { type: "stop" })}><StopIcon size={11} />{work.length > 1 ? "Stop everyone" : "Stop"}</button> : null}
    </div>
  </div>;
}
