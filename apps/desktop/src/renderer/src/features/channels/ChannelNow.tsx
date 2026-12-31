import { messagePreview, type ApprovalRequest, type ChannelPost, type ChannelView, type TeamMember } from "@capsule/shared";
import { requestsFor } from "../../lib/thread-waiting";
import { useWorkspace } from "../../lib/workspace";
import { ApprovalCards } from "../conversation/ApprovalCards";
import { StopIcon } from "../shell/icons";
import { useChannels, useOpenMember } from "./Channels";
import { WorkRow, type Work } from "./ChannelWork";

/** Who is at work, and what they wait for the person to decide, just above where the person writes. */
export function ChannelNow({ view: { answering, channel }, work, posts, onThread }: { view: ChannelView; work: Work[]; /** The threads on the page, which say more. */ posts: readonly ChannelPost[]; onThread: (root: number) => void }) {
  const { approvals, projectRuns, sessions } = useWorkspace();
  const { apply, writable } = useChannels();
  const open = useOpenMember();
  if (!work.length) return null;
  const asking = new Map<ApprovalRequest, TeamMember>(channel.members.flatMap((member) => requestsFor(approvals, projectRuns, member.sessionId).map((request) => [request, member] as const)));
  const source = (request: ApprovalRequest) => {
    const member = asking.get(request)!, root = answering[member.sessionId], post = posts.find((item) => item.seq === root);
    return { asker: member.name, session: sessions.find((session) => session.id === member.sessionId), onReply: () => open(member), about: post && <button type="button" className="channel-ask-for" title="Open the thread" onClick={() => onThread(post.seq)}>{messagePreview(post.text, 120)}</button> };
  };
  return <div className="channel-now">
    <div className="channel-asks"><ApprovalCards requests={[...asking.keys()]} of={source} readOnly={!writable} /></div>
    <div className="channel-now-row">
      <ul aria-label="Working now">{work.map((item) => <li key={item.member.sessionId}><WorkRow work={item} brief={posts.some((post) => post.seq === item.root)} /></li>)}</ul>
      {writable ? <button type="button" className="chip" onClick={() => void apply(channel.id, { type: "stop" })}><StopIcon size={11} />{work.length > 1 ? "Stop everyone" : "Stop"}</button> : null}
    </div>
  </div>;
}
