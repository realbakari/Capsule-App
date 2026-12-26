import {
  createId,
  nowIso,
  type PolicyDecision,
  type PolicyDecisionKind,
  type PolicyRule,
} from "@capsule/shared";

export const DEFAULT_POLICIES: PolicyRule[] = [
  {
    id: "fs-read",
    scope: "workspace",
    resource: "filesystem",
    action: "read",
    decision: "allow",
  },
  {
    id: "fs-write",
    scope: "workspace",
    resource: "filesystem",
    action: "write",
    decision: "approval",
  },
];

export function decidePolicy(
  rules: PolicyRule[],
  resource: PolicyRule["resource"],
  action: string,
): PolicyRule {
  const match = rules.find((rule) => rule.resource === resource && rule.action === action);
  return (
    match ?? {
      id: "implicit-allow",
      scope: "workspace",
      resource,
      action,
      decision: "allow",
    }
  );
}

export function recordDecision(
  runId: string,
  rule: PolicyRule,
  target: string,
  reason: string,
  override?: PolicyDecisionKind,
): PolicyDecision {
  return {
    id: createId("pdec"),
    runId,
    ruleId: rule.id,
    resource: rule.resource,
    action: rule.action,
    target,
    decision: override ?? rule.decision,
    reason,
    createdAt: nowIso(),
  };
}
