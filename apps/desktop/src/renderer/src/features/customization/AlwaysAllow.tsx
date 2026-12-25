import { suggestAllowRule, type ApprovalRequest } from "@capsule/shared";
import type { ActionMenuItem } from "../../lib/action-menu";
import { useWorkspace } from "../../lib/workspace";

/** The answers beyond this once, for the card's menu. Saving a rule still sends a separate one-time answer. */
export function useWiderAnswers({ approval, projectId, direct }: {
  approval: ApprovalRequest;
  projectId?: string;
  direct: boolean;
}): { items: ActionMenuItem[]; choose: (id: string) => [label: string, send: () => Promise<void>] | undefined } {
  const { api, config } = useWorkspace();
  if (api.isDesktop !== true) return { items: [], choose: () => undefined };
  const subject = approval.details?.subject;
  const rule = subject && suggestAllowRule(subject);
  const project = config?.project?.projectId === projectId ? config?.project : undefined;
  const projectReason = !projectId || !project ? "Open this project to save a rule for it."
    : !project.trusted ? "Trust this project first." : undefined;
  // A rule cannot answer a request that only a person may, so saving one would change nothing.
  const offerRules = Boolean(rule) && !approval.details?.insists && approval.details?.canApproveOnce !== false;
  const canSave = offerRules && !config?.safeMode;

  const items: ActionMenuItem[] = [
    ...(direct ? [] : [{ id: "session", label: "Allow for this conversation" }]),
    ...(canSave ? [
      { id: "local", label: "Always allow in this project", code: rule, enabled: !projectReason, detail: projectReason, separatorBefore: !direct },
      { id: "user", label: "Always allow in every project", code: rule },
    ] : offerRules ? [{ id: "safe-mode", label: "Always allow", detail: "Saving rules is off in safe mode.", enabled: false }] : []),
  ];

  const save = (scope: "local" | "user") => async () => {
    await api.configEditPermissionRule({ op: "add", list: "allow", rule: rule!, scope, ...(scope === "local" ? { projectId } : {}) });
    try {
      await api.resolveApproval(approval.id, "approved_once");
    } catch {
      throw new Error("Rule saved, but the request wasn’t approved. Check Permission rules in Settings before trying again.");
    }
  };
  return {
    items,
    choose: (id) => {
      if (id === "session" && !direct) return ["Approving…", () => api.resolveApproval(approval.id, "approved_session")];
      if (canSave && (id === "user" || (id === "local" && !projectReason))) return ["Saving rule…", save(id)];
      return undefined;
    },
  };
}
