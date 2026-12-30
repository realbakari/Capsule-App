import { useMemo } from "react";
import type { ChannelView, TeamMember, TeamMemberState } from "@capsule/shared";
import { useLatestSteps } from "../../lib/latest-steps";
import { latestSidebarRuns } from "../../lib/sidebar";
import { useWorkspace } from "../../lib/workspace";
import { Face } from "./ChannelMessage";
import { useOpenMember } from "./Channels";

const NOW: Partial<Record<TeamMemberState, string>> = { working: "Working", queued: "Up next", "needs-you": "Needs you" };

/** An agent with something to do now. */
export interface Work { member: TeamMember; state: TeamMemberState; word: string; step?: string; /** The thread that asked, if one did. */ root?: number }

export function useChannelWork({ answering, channel, states }: ChannelView): Work[] {
  const { api, projectRuns } = useWorkspace();
  const latestRuns = useMemo(() => latestSidebarRuns(projectRuns), [projectRuns]);
  const ids = channel.members.filter((member) => states[member.sessionId] === "working").map((member) => member.sessionId).join();
  const { steps } = useLatestSteps(api, useMemo(() => ids ? ids.split(",") : [], [ids]), latestRuns);
  return channel.members.flatMap((member) => {
    const state = states[member.sessionId] ?? "gone", word = NOW[state];
    return word ? [{ member, state, word, root: answering[member.sessionId], ...(state === "working" && steps.get(member.sessionId) ? { step: steps.get(member.sessionId) } : {}) }] : [];
  });
}

/** One agent at work. It opens the agent's conversation. */
export function WorkRow({ work: { member, state, step, word }, brief }: { work: Work; /** Its step is shown where it was asked. */ brief?: boolean }) {
  const open = useOpenMember();
  const said = !brief && step || word;
  return <button type="button" className="channel-work" data-state={state} title={`Open ${member.name}’s conversation`} onClick={() => open(member)}>
    <Face name={member.name} members={[member]} size={11} /><b>{member.name}</b><span key={said}>{said}</span>
  </button>;
}
