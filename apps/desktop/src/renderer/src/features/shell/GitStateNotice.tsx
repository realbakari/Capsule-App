import { useState } from "react";
import type { GitOperation } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { commitPlan, operationName, plural, suggestBranch } from "../../lib/git-plan";

const title = ({ kind, branch, step, total }: GitOperation) =>
  `A ${operationName({ kind })}${branch ? ` of ${branch}` : ""} is in progress${step && total ? ` (${step} of ${total})` : ""}.`;

/** What takes the commit form's place while Git is part-way through something, and what a commit on no branch needs first. */
export function GitStateNotice({ message }: { message?: string }) {
  const { api, git, session, settings, setConfirm, gitOperation, gitCreateBranch } = useWorkspace();
  const [busy, setBusy] = useState<string>();
  if (!git?.isRepo || api.isDesktop === false) return null;
  const run = (label: string, work: () => Promise<boolean>) => { setBusy(label); void work().finally(() => setBusy(undefined)); };
  const { operation } = git;
  if (!operation) {
    if (git.branch && git.branch !== "HEAD") return null;
    const name = suggestBranch(settings?.branchPrefix, message || session?.title, [...git.branches, ...(git.remoteBranches ?? []).map((ref) => ref.slice(ref.indexOf("/") + 1))]);
    return (
      <div className="git-state" role="note">
        <p>No branch is checked out, so a commit made here is easily lost. Start a branch to keep it.</p>
        <button type="button" className="chip" disabled={Boolean(busy)} title={`Creates ${name} from here. Your changes come with it.`} onClick={() => run("branch", () => gitCreateBranch(name))}>
          {busy ? "Creating…" : "New branch"}
        </button>
      </div>
    );
  }
  const name = operationName(operation);
  const plan = commitPlan(git.files);
  const conflicts = plan.kind === "conflicts" ? plan.count : 0;
  const abort = () => setConfirm({
    title: `Abort the ${name}?`,
    detail: `${operation.branch ?? "The branch"} goes back to how it was before the ${name} started. Conflicts resolved since then are lost.`,
    confirmLabel: `Abort ${name}`,
    danger: true,
    onConfirm: () => { setConfirm(undefined); run("abort", () => gitOperation("abort")); },
  });
  return (
    <div className="git-state" role="status">
      <p>{title(operation)} {conflicts ? `Resolve the conflicts in ${plural(conflicts, "file")}, then stage ${conflicts === 1 ? "it" : "them"}.` : operation.kind === "merge" ? "Continue commits it." : "Continue carries on from here."}</p>
      <button type="button" className="chip" disabled={Boolean(conflicts || busy)} title={conflicts ? "Some files still have conflicts." : undefined} onClick={() => run("continue", () => gitOperation("continue"))}>
        {busy === "continue" ? "Continuing…" : "Continue"}
      </button>
      <button type="button" className="chip" disabled={Boolean(busy)} onClick={abort}>{busy === "abort" ? "Aborting…" : "Abort…"}</button>
    </div>
  );
}
