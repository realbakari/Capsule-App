import type { ReactNode } from "react";
import type { Session } from "@capsule/shared";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";
import { useChannels } from "../channels/Channels";
import { agentName } from "./ImportSessions";

function Note({ lead, children }: { lead: ReactNode; children?: ReactNode }) {
  return (
    <div className="thread-origin" role="note">
      <div className="thread-origin-text"><strong>{lead}</strong>{children}</div>
    </div>
  );
}

/** Where this thread came from, and what that means for its next message. Nothing for a thread started here. */
export function ThreadOrigin({ session }: { session: Session }) {
  const { sessions, harnesses, setProjectId, setView } = useWorkspace();
  const { channels, open } = useChannels();
  const origin = session.origin;
  if (!origin) return null;
  if (origin.kind === "import") {
    const name = agentName(origin.agent);
    return (
      <Note lead={<>Imported from {name}</>}>
        <span>
          {origin.continuation === "resume"
            ? `Your next message resumes the ${name} session this came from, with everything it remembers.`
            : `Read-only history. Your next message starts a fresh agent session that is given this transcript as context. ${origin.reason ?? ""}`}
        </span>
      </Note>
    );
  }
  if (origin.kind === "channel") {
    const channel = channels?.find((view) => view.channel.id === origin.channelId)?.channel;
    return <Note lead={<>Works in {channel ? <button type="button" className="link-button" onClick={() => open(channel.id)}>#{channel.name}</button> : "a channel that no longer exists"}</>}>{channel ? <span>It starts a turn when you or another agent names it there.</span> : null}</Note>;
  }
  if (origin.kind === "computer") {
    return <Note lead="From another computer"><span>{session.worktreeBranch ? "It works in its own worktree. " : ""}Your next message starts a fresh agent session that is given this transcript as context. What the agent did in earlier turns stays with the original.</span></Note>;
  }
  const source = sessions.find((item) => item.id === origin.sessionId);
  const from = source ? <button type="button" className="link-button" onClick={() => { setProjectId(source.projectId, source.id); setView("chat"); }}>{source.title}</button> : "a conversation that no longer exists";
  if (origin.kind === "task") return <Note lead={<>Created by {from}</>}><span>An agent in that conversation put this task on the board with its task tools.</span></Note>;
  if (origin.kind === "side") return <Note lead={<>Asked beside {from}</>} />;
  if (origin.kind === "team") return <Note lead={<>On a team led by {from}</>}><span>It works in the same folder and starts a turn when a teammate or you name it on the team board.</span></Note>;
  if (origin.kind === "review") return <Note lead={<>Second opinion on {from}</>}><span>It works in Plan and asks before it changes anything.</span></Note>;
  const brief = session.carryOver?.brief;
  return (
    <Note lead={<>
      Continued from {from}
      {origin.fromHarnessId && origin.fromHarnessId !== session.harnessId ? ` on ${harnessDisplayName(harnesses, origin.fromHarnessId, origin.fromHarnessId)}` : ""}
    </>}>
      {brief ? (
        <details>
          <summary>The handoff summary goes with your first message.</summary>
          <pre>{brief}</pre>
        </details>
      ) : <span>The handoff summary went with the first message.</span>}
    </Note>
  );
}
