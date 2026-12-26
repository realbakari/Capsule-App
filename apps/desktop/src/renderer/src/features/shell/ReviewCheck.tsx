import { useState } from "react";
import type { Run, VerificationResult } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";

/**
 * How the work about to be committed was checked, beside the button that
 * commits it. Only for a project with a check: without one there is nothing
 * to run and no result to miss.
 */
export function ReviewCheck() {
  const { api, project, session, runs, settings, runProjectAction } = useWorkspace();
  const [answer, setAnswer] = useState<{ runId: string; result: VerificationResult }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const action = project?.actions?.find((item) => item.check);
  const run = latestFinished(runs ?? [], session?.id);
  if (!action || !run) return null;
  const heard = answer?.runId === run.id ? answer.result : undefined;
  const latest = heard && (!run.verification || heard.createdAt >= run.verification.createdAt) ? heard : run.verification;
  const running = busy || latest?.inProgress === true;
  const strict = settings?.sandbox === "strict";
  const stale = latest?.status === "stale";
  const state = running ? "Checking"
    : latest?.status === "passed" ? `${action.name} passed after the last turn`
      : latest?.status === "failed" ? `${action.name} failed after the last turn`
        : stale ? "Files changed since the last turn" : `${action.name} has not run since the last turn`;

  async function check(target: Run, id: string) {
    setBusy(true); setError(undefined);
    try { setAnswer({ runId: target.id, result: await api.verifyRun(target.id, id) }); }
    catch (cause) { setError(formatUserError(cause)); }
    finally { setBusy(false); }
  }

  return <div className="review-check" data-state={running ? "running" : latest?.status ?? "unverified"}>
    <span role="status">{state}{running ? "…" : ""}</span>
    {api.isDesktop === false || strict ? null : running
      ? <button type="button" className="chip" onClick={() => void api.cancelVerification(run.id).catch((cause: unknown) => setError(formatUserError(cause)))}>Cancel</button>
      // A turn's result cannot cover files changed after it, so those are checked in the terminal.
      : <button type="button" className="chip" title={action.command} onClick={() => stale || !run.revision ? runProjectAction(action) : void check(run, action.id)}>
        {latest?.status === "passed" || latest?.status === "failed" ? "Run again" : `Run ${action.name}`}
      </button>}
    {error ? <p className="review-commit-note" role="alert">{error}</p> : null}
  </div>;
}

/** The last turn that finished here. One still running has its own say in the conversation. */
export function latestFinished(runs: readonly Run[], sessionId: string | undefined): Run | undefined {
  let latest: Run | undefined;
  for (const run of runs) {
    if (run.sessionId === sessionId && run.status === "completed" && (!latest || run.createdAt > latest.createdAt)) latest = run;
  }
  return latest;
}
