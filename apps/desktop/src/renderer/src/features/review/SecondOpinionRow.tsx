import { useState } from "react";
import { ACTIVE_RUN_STATUSES, harnessCanStart, type HarnessId, type Run } from "@capsule/shared";
import { copyAnchor, type MenuAnchor } from "../../lib/action-menu";
import { formatUserError } from "../../lib/errors";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";
import { UNTITLED } from "../../lib/workspace-selection";
import { ActionMenu } from "../shell/ActionMenu";
import { latestFinished } from "../shell/ReviewCheck";

/** Only a review that finished says the changes were reviewed: this sits above the commit. */
function reviewState(reviewer: string, working: boolean, turns: readonly Run[]): string {
  if (working) return `${reviewer} is reviewing…`;
  if (turns.some((run) => run.status === "completed")) return `Reviewed by ${reviewer}`;
  return turns.length ? `The review by ${reviewer} did not finish` : `Review by ${reviewer}`;
}

/** The menu's rows about every turn, beside the agents that can be asked once. */
const EVERY = "every-turn";
const NEVER = "never";

/** Another maker's agent reads the changes before they are committed. Its own conversation, so its answer can be questioned. */
export function SecondOpinionRow() {
  const { api, session, sessions, runs, harnesses, status, project, git, refresh, setProjectId, setView, setNotice } = useWorkspace();
  const [anchor, setAnchor] = useState<MenuAnchor>();
  const [starting, setStarting] = useState(false);
  const [every, setEvery] = useState(false);
  const wrote = latestFinished(runs ?? [], session?.id) ? session?.harnessId : undefined;
  // Work that was here before the first message can be read too.
  if (!project || api.isDesktop === false || session?.origin?.kind === "review" || (!wrote && !git?.files?.length)) return null;
  const review = session && sessions.filter((item) => item.origin?.kind === "review" && item.origin.sessionId === session.id && item.state !== "archived")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const reviewer = harnessDisplayName(harnesses, review?.harnessId, "another agent");
  const mock = status?.kind === "mock";
  const able = harnesses.filter((agent) => harnessCanStart(agent) || (mock && agent.readiness === "gateway_offline"));
  /* The agent that wrote the change is the weakest judge of it, so it is offered last. */
  const choices = [...able.filter((agent) => agent.id !== wrote), ...able.filter((agent) => agent.id === wrote)];
  if (!choices.length) return null;
  const working = (id: string) => runs.some((run) => run.sessionId === id && ACTIVE_RUN_STATUSES.has(run.status));
  const busy = Boolean(session && working(session.id));
  const open = (id: string) => { setProjectId(project.id, id); setView("chat"); };
  async function ask(harnessId: HarnessId) {
    setStarting(true);
    try {
      // Its findings need a conversation to go back to.
      const source = session ?? await api.createSession({ projectId: project!.id, workspaceMode: "local", title: UNTITLED });
      const started = await api.startSecondOpinion({ sessionId: source.id, harnessId });
      await refresh();
      open(started.id);
    } catch (error) {
      setNotice(`Could not start the review: ${formatUserError(error)}`);
    } finally { setStarting(false); }
  }
  async function checkEvery(checkedBy: HarnessId | null) {
    try {
      await api.updateProject(project!.id, { checkedBy });
      await refresh();
    } catch (error) {
      setNotice(`Could not save who checks each turn: ${formatUserError(error)}`);
    }
  }
  const checker = project.checkedBy;
  const agents = choices.map((agent) => ({ id: agent.id as string, label: agent.name, ...(agent.id === wrote ? { detail: "Wrote these changes" } : {}) }));
  const items = every
    ? [...agents.map((agent) => ({ ...agent, checked: agent.id === checker })), { id: NEVER, label: "No one", checked: !checker, separatorBefore: true }]
    : [...agents, { id: EVERY, label: "Check every turn…", detail: checker ? `${harnessDisplayName(harnesses, checker, "An agent")} does now` : "Findings go back up to three times", separatorBefore: true }];
  return (
    <div className="second-opinion">
      {review ? <button type="button" className="second-opinion-open" onClick={() => open(review.id)}>{reviewState(reviewer, working(review.id), runs.filter((run) => run.sessionId === review.id))}</button> : null}
      <button type="button" className="chip" aria-haspopup="menu" aria-expanded={Boolean(anchor)} disabled={busy || starting} title={busy ? "Wait for this turn to finish." : "Another agent reads these changes before you commit them."}
        onClick={(event) => setAnchor(anchor ? undefined : copyAnchor(event.currentTarget.getBoundingClientRect()))}>{starting ? "Starting…" : review ? "Ask again" : "Second opinion"}</button>
      {anchor ? <ActionMenu key={String(every)} items={items}
        point={{ x: anchor.left, y: anchor.bottom }} anchor={anchor} onClose={() => { setAnchor(undefined); setEvery(false); }}
        onSelect={(id) => {
          if (id === EVERY) { setEvery(true); return; }
          setAnchor(undefined); setEvery(false);
          void (every ? checkEvery(id === NEVER ? null : id as HarnessId) : ask(id as HarnessId));
        }} /> : null}
    </div>
  );
}
