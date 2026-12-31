import { useState } from "react";
import { formatUserError } from "../../lib/errors";
import { harnessDisplayName } from "../../lib/harness";
import { latestPlanRun } from "../../lib/turn-mode";
import { useWorkspace } from "../../lib/workspace";

/** A finished review goes back to the agent that wrote the change, never on to being carried out here. */
export function FindingsHandoff({ sourceId }: { sourceId: string }) {
  const { api, runs, session, sessions, harnesses, activeRun, setProjectId, setView, setNotice } = useWorkspace();
  const [sending, setSending] = useState(false);
  const source = sessions.find((item) => item.id === sourceId);
  if (!session || activeRun || !latestPlanRun(runs, session.id) || api.isDesktop === false) return null;
  if (!source) return <div className="plan-handoff"><span className="plan-handoff-label">The conversation this reviewed no longer exists.</span></div>;
  /* Capsule already acted on what it asked for itself; the latest turn this conversation read says how. */
  const read = runs.filter((run) => run.sessionId === sourceId && run.review?.sessionId === session.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.review;
  if (read?.state === "returned" || read?.state === "clear") {
    return <div className="plan-handoff"><span className="plan-handoff-label">{read.state === "clear" ? "Nothing to fix" : `Sent to ${harnessDisplayName(harnesses, source.harnessId, "its agent")}`}</span></div>;
  }
  async function giveBack() {
    setSending(true);
    try {
      const { projectId, id } = await api.returnSecondOpinion(session!.id);
      setProjectId(projectId, id);
      setView("chat");
    } catch (error) {
      setNotice(`Could not send the findings: ${formatUserError(error)}`);
    } finally { setSending(false); }
  }
  return (
    <div className="plan-handoff" role="group" aria-label="Review finished">
      <span className="plan-handoff-label">Review finished</span>
      <button type="button" className="chip plan-handoff-act" disabled={sending} title={`Goes to “${source.title}” as a message`} onClick={() => void giveBack()}>
        {sending ? "Sending…" : `Send findings to ${harnessDisplayName(harnesses, source.harnessId, "its agent")}`}
      </button>
    </div>
  );
}
