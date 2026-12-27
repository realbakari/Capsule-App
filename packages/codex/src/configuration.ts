import type { AcpConfigOption } from "@capsule/shared";
import { object } from "./transport.js";

export interface ModelSettings {
  efforts: AcpConfigOption["choices"];
  defaultEffort?: string;
  /** The faster speeds the model has. One can use more of the plan, so it is only ever chosen by the person. */
  speeds: AcpConfigOption["choices"];
}

/** What Codex calls the speed every model has. */
export const STANDARD_SPEED = "default";

/** Values come from model/list, never from a product-wide model/effort table. */
export function readModelSettings(value: unknown): ModelSettings {
  const row = object(value);
  const efforts: ModelSettings["efforts"] = [];
  for (const candidate of Array.isArray(row.supportedReasoningEfforts) ? row.supportedReasoningEfforts.slice(0, 32) : []) {
    const choice = object(candidate);
    if (typeof choice.reasoningEffort !== "string" || !/^[a-z-]{1,32}$/.test(choice.reasoningEffort)) continue;
    efforts.push({ value: choice.reasoningEffort, name: choice.reasoningEffort === "xhigh" ? "Extra high" : choice.reasoningEffort.charAt(0).toUpperCase() + choice.reasoningEffort.slice(1),
      description: typeof choice.description === "string" ? choice.description.slice(0, 256) : undefined });
  }
  const speeds: ModelSettings["speeds"] = [];
  for (const candidate of Array.isArray(row.serviceTiers) ? row.serviceTiers.slice(0, 8) : []) {
    const tier = object(candidate);
    if (typeof tier.id !== "string" || !/^[a-z0-9_-]{1,32}$/.test(tier.id) || tier.id === STANDARD_SPEED) continue;
    speeds.push({ value: tier.id, name: typeof tier.name === "string" && tier.name.trim() ? tier.name.slice(0, 64) : tier.id,
      description: typeof tier.description === "string" ? tier.description.slice(0, 256) : undefined });
  }
  return { efforts, speeds, defaultEffort: typeof row.defaultReasoningEffort === "string" && efforts.some((choice) => choice.value === row.defaultReasoningEffort) ? row.defaultReasoningEffort : undefined };
}

export function speedOption(speeds: ModelSettings["speeds"], value: string | undefined): AcpConfigOption {
  const costs = speeds.map((speed) => speed.description ? `${speed.name}: ${speed.description}.` : "").filter(Boolean).join(" ");
  return { id: "speed", category: "speed", name: "Speed", currentValue: value, description: `Applies to the next turn.${costs ? ` ${costs}` : ""}`,
    choices: [{ value: STANDARD_SPEED, name: "Standard" }, ...speeds] };
}

export type NativePermissions = "supervised" | "auto" | "full-access";
export function permissionOption(value: NativePermissions): AcpConfigOption {
  return { id: "permissions", category: "permissions", name: "Permissions", currentValue: value,
    description: "Applies to the next turn in this conversation.", choices: [
      { value: "supervised", name: "Supervised", description: "Read-only sandbox. Ask before actions that need approval." },
      { value: "auto", name: "Auto", description: "Work freely in a sandbox around the folder. Ask to go beyond it." },
      { value: "full-access", name: "Full access", description: "Allow commands, network access and file changes without approval prompts." },
    ] };
}

export function turnPermissions(value: NativePermissions) {
  // The person answers a request to leave the sandbox, not Codex's own reviewer, which refuses without asking them.
  if (value === "auto") return { approvalPolicy: "on-request", approvalsReviewer: "user", sandboxPolicy: { type: "workspaceWrite", networkAccess: false } };
  return value === "full-access"
    ? { approvalPolicy: "never", approvalsReviewer: "user", sandboxPolicy: { type: "dangerFullAccess" } }
    : { approvalPolicy: "untrusted", approvalsReviewer: "user", sandboxPolicy: { type: "readOnly", networkAccess: false } };
}

/** Capsule's Plan/Act switch. Codex's own collaboration mode is experimental, so a plan turn runs read-only. */
export type CodexTurnMode = "default" | "plan";
export function modeOption(value: CodexTurnMode): AcpConfigOption {
  return { id: "mode", category: "mode", name: "Mode", currentValue: value, choices: [
    { value: "default", name: "Act", description: "Work with this conversation's permissions." },
    { value: "plan", name: "Plan", description: "Read-only sandbox without approval prompts; reply with a plan." },
  ] };
}

/** A plan turn cannot change files and never stops to ask: what it cannot do, it reports in the plan. */
export const PLAN_TURN_PERMISSIONS = { approvalPolicy: "never", approvalsReviewer: "user", sandboxPolicy: { type: "readOnly", networkAccess: false } } as const;
