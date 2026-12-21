import { suggestAllowRule, type ApprovalRequest } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { ApprovalText } from "../harness/ApprovalDetails";

/** Desktop-only choices. Saving a rule still requires a separate one-time answer. */
export function AlwaysAllow({ approval, projectId, direct, decide }: {
  approval: ApprovalRequest;
  projectId?: string;
  direct: boolean;
  decide: (label: string, send: () => Promise<void>) => void;
}) {
  const { api, config } = useWorkspace();
  if (api.isDesktop !== true) return null;
  const subject = approval.details?.subject;
  const rule = subject && suggestAllowRule(subject);
  const project = config?.project?.projectId === projectId ? config?.project : undefined;
  const projectReason = !projectId || !project ? "Open this project to save a rule for it."
    : !project.trusted ? "Trust this project before saving a project rule." : undefined;
  const canSave = rule && !config?.safeMode && approval.details?.canApproveOnce !== false;

  function save(scope: "local" | "user") {
    if (!rule || !canSave || (scope === "local" && projectReason)) return;
    decide("Saving rule…", async () => {
      await api.configEditPermissionRule({ op: "add", list: "allow", rule, scope, ...(scope === "local" ? { projectId } : {}) });
      try {
        await api.resolveApproval(approval.id, "approved_once");
      } catch {
        throw new Error("Rule saved, but the request wasn’t approved. Check Permission rules in Settings before trying again.");
      }
    });
  }

  return <>
    {direct
      ? <p>This agent can’t grant permission for a whole conversation.</p>
      : <button type="button" onClick={() => decide("Approving…", () => api.resolveApproval(approval.id, "approved_session"))}>Allow for this conversation</button>}
    {canSave && <div className="approval-rules">
      <p>Always allow matching requests by saving this rule</p>
      <code dir="ltr"><ApprovalText text={rule} /></code>
      <div>
        <button type="button" disabled={!!projectReason} title={projectReason} onClick={() => save("local")}>In this project, only me</button>
        <button type="button" onClick={() => save("user")}>Everywhere</button>
      </div>
      {projectReason && <p>{projectReason}</p>}
    </div>}
    {rule && config?.safeMode && <p>Saving rules is off in safe mode.</p>}
  </>;
}
