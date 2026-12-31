import { rulesForRequest, type ApprovalRequest } from "@capsule/shared";
import type { ActionMenuItem } from "../../lib/action-menu";
import { useWorkspace } from "../../lib/workspace";

/** The answers beyond this once: one for the conversation on the card, and the lasting ones in its menu. Saving a rule still sends a separate one-time answer. */
export function useWiderAnswers({ approval, projectId }: {
  approval: ApprovalRequest;
  projectId?: string;
}): { items: ActionMenuItem[]; choose: (id: string) => [label: string, send: () => Promise<void>] | undefined; /** What a yes for the conversation answers from now on. Undefined when there is no such yes. */ here?: string } {
  const { api, config, projects } = useWorkspace();
  if (api.isDesktop !== true) return { items: [], choose: () => undefined };
  const rules = rulesForRequest(approval.details, projects.find((item) => item.id === projectId)?.workingDirectory);
  const code = rules.join("\n");
  const project = config?.project?.projectId === projectId ? config?.project : undefined;
  const projectReason = !projectId || !project ? "Open this project to save a rule for it."
    : !project.trusted ? "Trust this project first." : undefined;
  const offerRules = rules.length > 0;
  const canSave = offerRules && !config?.safeMode;

  const forSession = approval.details?.canApproveSession !== false && !approval.details?.runsHeldGit;

  const items: ActionMenuItem[] = [
    ...(canSave ? [
      { id: "local", label: "Always allow in this project", code, enabled: !projectReason, detail: projectReason },
      { id: "user", label: "Always allow in every project", code },
    ] : offerRules ? [{ id: "safe-mode", label: "Always allow", detail: "Saving rules is off in safe mode.", enabled: false }] : []),
  ];

  const save = (scope: "local" | "user") => async () => {
    for (const rule of rules) await api.configEditPermissionRule({ op: "add", list: "allow", rule, scope, ...(scope === "local" ? { projectId } : {}) });
    try {
      // The rules may have answered it already, along with any other request they cover.
      if ((await api.listApprovals("pending")).some((item: ApprovalRequest) => item.id === approval.id)) await api.resolveApproval(approval.id, "approved_once");
    } catch {
      throw new Error("Rule saved, but the request wasn’t approved. Check Permission rules in Settings before trying again.");
    }
  };
  return {
    items,
    ...(forSession ? { here: code } : {}),
    choose: (id) => {
      if (id === "session" && forSession) return ["Approving…", () => api.resolveApproval(approval.id, "approved_session")];
      if (canSave && (id === "user" || (id === "local" && !projectReason))) return ["Saving rule…", save(id)];
      return undefined;
    },
  };
}
