import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ApprovalRequest, Session } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";
import { AlwaysAllow } from "../customization/AlwaysAllow";
import { ApprovalDetails, approvalPrompt, APPROVE_ONCE_UNAVAILABLE } from "../harness/ApprovalDetails";
import { QuestionCard } from "../questions/QuestionCard";
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, MoreHorizontalIcon, ShieldIcon } from "../shell/icons";
import "./approval-cards.css";

const focusComposer = () => document.querySelector<HTMLTextAreaElement>(".composer-dock textarea.composer-field")?.focus();

interface CardProps {
  session?: Session;
  readOnly: boolean;
  onReply?: () => void;
}

/** The inbox lists every request. Chat reserves one place above the draft,
 * retaining question drafts and in-flight decisions when paging. */
export function ApprovalCards({ requests, docked = false, ...props }: CardProps & {
  requests: readonly ApprovalRequest[];
  docked?: boolean;
}) {
  const [selected, select] = useState<string>();
  const [collapsed, setCollapsed] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  const paging = useRef<"previous" | "next" | null>(null);
  useLayoutEffect(() => {
    if (!paging.current) return;
    dock.current?.querySelector<HTMLButtonElement>(`.approval-slot:not([hidden]) [data-page="${paging.current}"]`)?.focus({ preventScroll: true });
    paging.current = null;
  }, [selected]);
  if (!requests.length) return null;
  const index = Math.max(0, requests.findIndex(item => item.id === selected));
  const advance = (by: number) => {
    paging.current = by < 0 ? "previous" : "next";
    select(requests[(index + by + requests.length) % requests.length]!.id);
  };
  const controls = docked && <div className="approval-pager">
    {requests.length > 1 && <>
      <button type="button" data-page="previous" aria-label="Previous request" onClick={() => advance(-1)}><ChevronRightIcon size={15} /></button>
      <span aria-live="polite">{index + 1} of {requests.length}</span>
      <button type="button" data-page="next" aria-label="Next request" onClick={() => advance(1)}><ChevronRightIcon size={15} /></button>
    </>}
    <button type="button" aria-label={collapsed ? "Expand request" : "Collapse request"} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
      {collapsed ? <ChevronUpIcon size={16} /> : <ChevronDownIcon size={16} />}
    </button>
  </div>;
  return <div ref={dock} className={docked ? "conversation-requests approval-dock" : "conversation-requests"}>
    {requests.map((request, i) => <div className="approval-slot" key={request.id} hidden={docked && index !== i}>
      {request.details?.questions?.length ? <>
        {docked && <div className="approval-heading"><strong>Question waiting</strong>{controls}</div>}
        <div hidden={collapsed}><QuestionCard approval={request} compact={docked} /></div>
      </> : <ApprovalCard {...props} approval={request} collapsed={collapsed}>{controls}</ApprovalCard>}
    </div>)}
  </div>;
}

function ApprovalCard({ approval, session, readOnly, onReply = focusComposer, children, collapsed }: CardProps & {
  approval: ApprovalRequest;
  children: ReactNode;
  collapsed: boolean;
}) {
  const { api, harnesses } = useWorkspace();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const moreId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const failureNote = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) failureNote.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const locked = useRef(false);
  const options = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (more && !collapsed) options.current?.scrollIntoView({ block: "nearest" });
  }, [more, collapsed]);
  const decide = async (label: string, send: () => Promise<unknown>) => {
    if (locked.current || readOnly) return;
    locked.current = true;
    setBusy(label);
    setError("");
    try {
      await send();
      // The workspace removes this card when it receives the decision event.
      setBusy("Sent");
    } catch (failure) {
      locked.current = false;
      setBusy("");
      setError(formatUserError(failure));
    }
  };
  const deny = (reply: boolean) => decide("Denying…", async () => {
    await api.resolveApproval(approval.id, "denied");
    if (reply) onReply();
  });
  const unavailable = approval.details?.canApproveOnce === false;
  return <div className="conversation-approval" role="group" aria-label="Approval required"
    onKeyDown={event => {
      if (event.key === "Escape" && more) {
        event.stopPropagation();
        setMore(false);
        trigger.current?.focus();
      }
    }}>
    <div className="approval-heading">
      <ShieldIcon size={17} aria-hidden />
      <strong>{approvalPrompt(approval)}</strong>
      <bdi>{harnessDisplayName(harnesses, approval.agentName, approval.agentName)}</bdi>
      {children}
    </div>
    {!collapsed && <>
      <div className="approval-body"><ApprovalDetails approval={approval} /></div>
      {readOnly ? <p className="approval-readonly">This device can only read. Answer on the computer running Capsule.</p> :
        <fieldset className="approval-decisions" disabled={!!busy}>
          <div className="approval-buttons">
            <span role="status">{busy}</span>
            <button type="button" onClick={() => deny(false)}>Deny</button>
            <button type="button" className="approval-once" disabled={unavailable} title={unavailable ? APPROVE_ONCE_UNAVAILABLE : undefined}
              onClick={() => decide("Approving…", () => api.resolveApproval(approval.id, "approved_once"))}>Approve once</button>
            <button type="button" ref={trigger} aria-controls={more ? moreId : undefined} aria-expanded={more} aria-label="More approval options" title="More approval options"
              onClick={() => setMore(!more)}><MoreHorizontalIcon size={17} aria-hidden /></button>
          </div>
          {more && <div className="approval-more" id={moreId} ref={options}>
            <button type="button" onClick={() => deny(true)}>Deny and reply</button>
            <AlwaysAllow approval={approval} projectId={session?.projectId} direct={!!session?.openclawSessionKey?.startsWith("direct:")} decide={decide} />
          </div>}
          {error && <p ref={failureNote} role="alert" className="approval-error">{error}</p>}
        </fieldset>}
    </>}
  </div>;
}
