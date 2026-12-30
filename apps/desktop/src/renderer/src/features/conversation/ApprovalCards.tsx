import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ApprovalRequest, Session } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";
import { copyAnchor, type ActionMenuItem, type MenuAnchor } from "../../lib/action-menu";
import { useWiderAnswers } from "../customization/AlwaysAllow";
import { requestPlace, requestRisks, summarizeRequest } from "../../lib/request-summary";
import { ApprovalDetails, APPROVE_ONCE_UNAVAILABLE, RequestSentence, requestReason, VisibleText } from "../harness/ApprovalDetails";
import { QuestionCard } from "../questions/QuestionCard";
import { useArrivalGuard } from "../harness/use-arrival-guard";
import { ActionMenu } from "../shell/ActionMenu";
import { AlertTriangleIcon, MoreHorizontalIcon } from "../shell/icons";
import "./approval-cards.css";

const focusComposer = () => document.querySelector<HTMLTextAreaElement>(".composer-dock textarea.composer-field")?.focus();

interface CardProps {
  session?: Session;
  readOnly: boolean;
  /** What the agent is called here, where several may ask. */
  asker?: string;
  onReply?: () => void;
}

/** Every request that waits, at the end of the conversation, in the order they arrived here. */
export function ApprovalCards({ requests, ...props }: CardProps & { requests: readonly ApprovalRequest[] }) {
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef<string[]>([]);
  const answering = useRef(false);
  /* A late one goes last, so the cards already here never move under the pointer. */
  const known = seen.current.flatMap((id) => requests.find((item) => item.id === id) ?? []);
  const shown = [...known, ...requests.filter((item) => !known.includes(item)).sort((left, right) => left.createdAt < right.createdAt ? -1 : 1)];
  const ids = shown.map((item) => item.id).join("\n");
  const guard = useArrivalGuard(ids);
  useLayoutEffect(() => {
    seen.current = ids.split("\n");
    /* The answered card took the keyboard's place with it. The next card holds
       it, not one of its buttons, so a repeated key answers nothing. */
    if (answering.current && (!document.activeElement || document.activeElement === document.body)) {
      list.current?.querySelector<HTMLElement>("[data-request]")?.focus({ preventScroll: true });
    }
    answering.current = false;
  }, [ids]);
  if (!shown.length) return null;
  return <div ref={list} className="conversation-requests" {...guard}
    onClick={() => { answering.current = true; }} onSubmit={() => { answering.current = true; }}>
    {shown.map((request) => request.details?.questions?.length
      ? <QuestionCard key={request.id} approval={request} sessionId={props.session?.id} asker={props.asker} />
      : <ApprovalCard {...props} key={request.id} approval={request} />)}
  </div>;
}

function ApprovalCard({ approval, session, readOnly, asker, onReply = focusComposer }: CardProps & { approval: ApprovalRequest }) {
  const { api, harnesses, projects } = useWorkspace();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; keyboard: boolean }>();
  const failureNote = useRef<HTMLParagraphElement>(null);
  const title = useId();
  const wider = useWiderAnswers({ approval, projectId: session?.projectId, direct: !!session?.openclawSessionKey?.startsWith("direct:") });
  useEffect(() => {
    if (error) failureNote.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const locked = useRef(false);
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
  const place = requestPlace(session, projects.find((project) => project.id === session?.projectId), api.homeDir);
  const summary = summarizeRequest(approval, place);
  const risks = requestRisks(approval, place);
  const reasons = requestReason(approval, summary);
  const unavailable = approval.details?.canApproveOnce === false;
  const items: ActionMenuItem[] = [...wider.items, { id: "reply", label: "Deny and reply", separatorBefore: wider.items.length > 0 }];
  return <div className={`conversation-approval${risks.length ? " risky" : ""}`} role="group" aria-label="Approval required" aria-describedby={title} data-request tabIndex={-1}>
    <div id={title} className="approval-heading">
      {risks.length > 0 && <p className="approval-risk"><AlertTriangleIcon size={14} aria-hidden />{risks.join(" · ")}</p>}
      <strong><RequestSentence summary={summary} /></strong>
    </div>
    <ApprovalDetails approval={approval} summary={summary} />
    {error && <p ref={failureNote} role="alert" className="approval-error">{error}</p>}
    <div className="approval-foot">
    <p className="approval-asker"><bdi>{asker ?? harnessDisplayName(harnesses, approval.agentName, approval.agentName)}</bdi>{reasons.map((text) => <span key={text}><VisibleText text={text} /></span>)}</p>
    {readOnly
      ? <p className="approval-readonly">This device can only read. Answer on the computer running Capsule.</p>
      : <fieldset className="approval-buttons" disabled={!!busy}>
        <span role="status">{busy}</span>
        <button type="button" onClick={() => deny(false)}>Deny</button>
        <button type="button" className="approval-once" disabled={unavailable} title={unavailable ? APPROVE_ONCE_UNAVAILABLE : undefined}
          onClick={() => decide("Approving…", () => api.resolveApproval(approval.id, "approved_once"))}>Approve once</button>
        <button type="button" className="approval-options" aria-label="More options" title="More options" aria-haspopup="menu" aria-expanded={!!menu}
          onClick={(event) => setMenu({ anchor: copyAnchor(event.currentTarget.getBoundingClientRect()), keyboard: event.detail === 0 })}><MoreHorizontalIcon size={15} /></button>
      </fieldset>}
    </div>
    {menu && <ActionMenu items={items} point={{ x: menu.anchor.right, y: menu.anchor.top }} anchor={menu.anchor} keyboard={menu.keyboard}
      onClose={() => setMenu(undefined)}
      onSelect={(id) => {
        setMenu(undefined);
        const answer = wider.choose(id);
        if (answer) void decide(...answer);
        else if (id === "reply") void deny(true);
      }} />}
  </div>;
}
