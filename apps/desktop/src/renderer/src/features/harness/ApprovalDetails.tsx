import type { RequestRow, RequestSummary } from "../../lib/request-summary";
import { useEffect, useRef, useState } from "react";
import { reportsTarget, type ApprovalRequest } from "@capsule/shared";
import { AlertTriangleIcon } from "../shell/icons";

export const APPROVE_ONCE_UNAVAILABLE = "This agent doesn’t offer one-time approval for this request.";

// Render untrusted data in a separate well. A pasted bidi override or hidden
// separator must not reorder the operation, or look like part of our controls.
const invisible = /([\p{Cc}\p{Cf}\u2028\u2029])/gu;
export function VisibleText({ text }: { text: string }) {
  return <>{text.split(invisible).map((part, i) => {
    if (i % 2 === 0) return part;
    const label = part === "\n" ? "↵" : part === "\t" ? "⇥" : "U+" + part.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
    return <mark key={i}>{label}{part === "\n" && <br />}</mark>;
  })}</>;
}

/** A path's folders step back, so that the file's own name is what is read. A web address keeps its site in full view. */
const FOLDERS = /(?<![^\s=(])((?:[^\s'"/:=(]*\/)+)(?=[^\s'"/])/u;
export function RowText({ text }: { text: string }) {
  return <>{text.split(FOLDERS).map((part, at) => at % 2 ? <span className="request-folders" key={at}><VisibleText text={part} /></span> : <VisibleText text={part} key={at} />)}</>;
}

/** A changed line as it stands in the file. Its indentation is plain space, where a tab hides nothing. */
function ChangedText({ text }: { text: string }) {
  const indent = /^.([\t ]*)/u.exec(text)?.[1] ?? "";
  return <><span className="request-then">{text[0]}</span>{indent}<VisibleText text={text.slice(1 + indent.length)} /></>;
}

/** What will happen, as a sentence: Run `pnpm test` in weather-app. */
export function RequestSentence({ summary: { verb, code, noun, where } }: { summary: RequestSummary }) {
  return <>{verb} {code ? <code dir="ltr"><VisibleText text={code} /></code> : noun}{where && <> in <bdi>{where}</bdi></>}</>;
}

/** The agent's own words, when they add to the sentence above them. */
export function requestReason({ details, action, target, reason }: ApprovalRequest, summary: RequestSummary): string[] {
  const said = [summary.code, summary.body, target, ...summary.places, ...details?.locations ?? []];
  // "Allow Bash?" names the tool, and the sentence already says what it would do.
  const stock = ["The agent is waiting for your approval.", "OpenClaw requested host execution approval.", "Allow this command?", "Execute", "Allow proposed file changes?", "Write"];
  return [...new Set([action, reason].map((text) => text.trim()))].filter((text) => text && !said.includes(text) && !stock.includes(text) && !/^Allow \w+\?$/u.test(text));
}

export function ApprovalDetails({ approval, summary }: { approval: ApprovalRequest; summary: RequestSummary }) {
  const { details } = approval;
  const unknown = !reportsTarget(approval) && !details?.locations?.length && !details?.subject?.command && !details?.subject?.url && !details?.subject?.paths?.length && !details?.preview;
  return <>
    {(summary.body || summary.places.length > 0) && <div className="approval-operation">
      {summary.rows && <Operation rows={summary.rows} />}
      {summary.places.map(path => <code dir="ltr" className="approval-location" key={path}><RowText text={path} /></code>)}
    </div>}
    {details?.truncated && <p className="approval-warning"><AlertTriangleIcon size={14} />Preview shortened. Check the full operation in the agent before approving.</p>}
    {unknown && <p className="approval-warning">The agent didn’t report a target.</p>}
    {details?.canApproveOnce === false && <p className="approval-warning">{APPROVE_ONCE_UNAVAILABLE}</p>}
  </>;
}

/** The request as it will run. A long one scrolls in its own box, and says so. */
function Operation({ rows }: { rows: RequestRow[] }) {
  const box = useRef<HTMLElement>(null);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [rows.length]);
  return <>
    <code ref={box} className="conversation-approval-target" dir="ltr" tabIndex={clipped ? 0 : undefined}>
      {rows.map(({ text, then, risky, change }, at) => <span className="request-row" key={at} data-risky={risky} data-change={change}>
        {change ? <ChangedText text={text} /> : <RowText text={text} />}{then && <span className="request-then">{then === ";" ? then : ` ${then}`}</span>}</span>)}
    </code>
    {clipped && <small className="approval-clipped">Scroll to read all of it.</small>}
  </>;
}
