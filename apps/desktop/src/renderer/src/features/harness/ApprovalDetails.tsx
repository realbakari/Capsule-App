import type { ApprovalRequest } from "@capsule/shared";
import { AlertTriangleIcon } from "../shell/icons";

export const APPROVE_ONCE_UNAVAILABLE = "This agent doesn’t offer one-time approval for this request.";

const prompts: Record<string, string> = {
  execute: "Run this command?",
  edit: "Allow file changes?",
  read: "Allow file access?",
  delete: "Allow deletion?",
  move: "Allow moving files?",
  search: "Allow this search?",
  fetch: "Allow network access?",
  mcp: "Allow this tool call?",
};

export function approvalPrompt(approval: ApprovalRequest) {
  const kind = approval.details?.subject?.kind ?? approval.details?.kind ?? "";
  return Object.hasOwn(prompts, kind) ? prompts[kind] : "Allow this action?";
}

// Render untrusted data in a separate well. A pasted bidi override or hidden
// separator must not reorder the operation, or look like part of our controls.
const invisible = /([\p{Cc}\p{Cf}\u2028\u2029])/gu;
export function ApprovalText({ text }: { text: string }) {
  return <>{text.split(invisible).map((part, i) => {
    if (i % 2 === 0) return part;
    const label = part === "\n" ? "↵" : part === "\t" ? "⇥" : "U+" + part.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
    return <mark key={i}>{label}{part === "\n" && <br />}</mark>;
  })}</>;
}

export function ApprovalDetails({ approval }: { approval: ApprovalRequest }) {
  const { details, action, target, reason } = approval;
  const subject = details?.subject;
  const preview = details?.preview;
  const missing = !target.trim() || target === "Target not reported by the agent";
  const locations = details?.locations ?? [];
  const operation = subject?.command || subject?.url || preview || (!missing && target) || locations.join("\n") || action;
  const paths = locations.join("\n");
  const context = new Set(operation === paths ? [] : locations);
  if (!missing && target !== paths) context.add(target);
  context.delete(operation);
  const showAction = action && ![operation, preview, ...context].includes(action) &&
    !(details?.kind === "execute" && ["Allow this command?", "Execute"].includes(action)) &&
    !(details?.kind === "edit" && ["Allow proposed file changes?", "Write"].includes(action));
  const showReason = reason.trim() && ![operation, action, "The agent is waiting for your approval.", "OpenClaw requested host execution approval."].includes(reason);
  return <>
    {showAction && <div className="approval-action"><ApprovalText text={action} /></div>}
    {showReason && <div className="approval-reason"><ApprovalText text={reason} /></div>}
    <div className="approval-operation">
      <code className="conversation-approval-target" dir="ltr"><ApprovalText text={operation} /></code>
      {[...context].map(path => <code dir="ltr" className="approval-location" key={path}><ApprovalText text={path} /></code>)}
    </div>
    {preview && preview !== operation && <details className="approval-preview">
      <summary>Proposed operation</summary>
      <pre dir="ltr"><ApprovalText text={preview} /></pre>
    </details>}
    {details?.truncated && <p className="approval-warning"><AlertTriangleIcon size={15} />Preview shortened. Check the full operation in the agent before approving.</p>}
    {missing && !locations.length && !subject?.command && !subject?.url && !preview && <p className="approval-warning">The agent didn’t report a target.</p>}
    {details?.canApproveOnce === false && <p className="approval-warning">{APPROVE_ONCE_UNAVAILABLE}</p>}
  </>;
}
