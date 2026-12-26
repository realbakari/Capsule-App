import { useState } from "react";
import { harnessCanStart, type HarnessId, type Run } from "@capsule/shared";
import { copyAnchor, type MenuAnchor } from "../../lib/action-menu";
import { formatUserError } from "../../lib/errors";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";
import { ActionMenu } from "../shell/ActionMenu";
import { latestFinished } from "../shell/ReviewCheck";

/** Only a review that finished says the changes were reviewed: this sits above the commit. */
function reviewState(reviewer: string, working: boolean, turns: readonly Run[]): string {
  if (working) return `${reviewer} is reviewing…`;
  if (turns.some((run) => run.status === "completed")) return `Reviewed by ${reviewer}`;
  return turns.length ? `The review by ${reviewer} did not finish` : `Review by ${reviewer}`;
}

/** Another maker's agent reads the changes before they are committed. Its own conversation, so its answer can be questioned. */
export function SecondOpinionRow() {
  const { api, session, sessions, runs, harnesses, status, refresh, setProjectId, setView, setNotice } = useWorkspace();
  const [anchor, setAnchor] = useState<MenuAnchor>();
  const [starting, setStarting] = useState(false);
  if (!session || api.isDesktop === false || session.origin?.kind === "review" || !latestFinished(runs ?? [], session.id)) return null;
  const review = sessions.filter((item) => item.origin?.kind === "review" && item.origin.sessionId === session.id && item.state !== "archived")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const reviewer = harnessDisplayName(harnesses, review?.harnessId, "another agent");
  const mock = status?.kind === "mock";
  const able = (harnesses ?? []).filter((agent) => harnessCanStart(agent) || (mock && agent.readiness === "gateway_offline"));
  /* The agent that wrote the change is the weakest judge of it, so it is offered last. */
  const choices = [...able.filter((agent) => agent.id !== session.harnessId), ...able.filter((agent) => agent.id === session.harnessId)];
  if (!choices.length) return null;
  const working = (id: string) => runs.some((run) => run.sessionId === id && ["running", "queued", "waiting", "approval_required"].includes(run.status));
  const busy = working(session.id);
  const open = (id: string) => { setProjectId(session.projectId, id); setView("chat"); };
  async function ask(harnessId: HarnessId) {
    setStarting(true);
    try {
      const started = await api.startSecondOpinion({ sessionId: session!.id, harnessId });
      await refresh();
      open(started.id);
    } catch (error) {
      setNotice(`Could not start the review: ${formatUserError(error)}`);
    } finally { setStarting(false); }
  }
  return (
    <div className="review-check second-opinion">
      {review ? <button type="button" className="second-opinion-open" onClick={() => open(review.id)}>{reviewState(reviewer, working(review.id), runs.filter((run) => run.sessionId === review.id))}</button>
        : <span>Another agent can read these changes first</span>}
      <button type="button" className="chip" aria-haspopup="menu" aria-expanded={Boolean(anchor)} disabled={busy || starting} title={busy ? "Wait for this turn to finish." : undefined}
        onClick={(event) => setAnchor(anchor ? undefined : copyAnchor(event.currentTarget.getBoundingClientRect()))}>{starting ? "Starting…" : review ? "Ask again" : "Second opinion"}</button>
      {anchor ? <ActionMenu items={choices.map((agent) => ({ id: agent.id, label: agent.name, ...(agent.id === session.harnessId ? { detail: "Wrote these changes" } : {}) }))}
        point={{ x: anchor.left, y: anchor.bottom }} anchor={anchor} onClose={() => setAnchor(undefined)}
        onSelect={(id) => { setAnchor(undefined); void ask(id as HarnessId); }} /> : null}
    </div>
  );
}
