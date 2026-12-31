import { useMemo, useState } from "react";
import { findSecrets, hideSecrets } from "@capsule/shared";
import { secretWarning } from "../../lib/composer-secrets";
import { XIcon } from "../shell/icons";

/** Says a draft carries a key before it is sent. The text is never blocked: the person may mean it. */
export function SecretNotice({ draft, onReplace, place }: { draft: string; onReplace: (text: string) => void; place?: string }) {
  const found = useMemo(() => findSecrets(draft), [draft]);
  const key = found.map((item) => draft.slice(item.start, item.end)).join("\n");
  const [kept, setKept] = useState("");
  const warning = secretWarning(found, place);
  if (!warning || kept === key) return null;
  return <div className="composer-note composer-preflight" data-tone="warn" role="status">
    <span title={warning}>{warning}</span>
    <div className="composer-note-actions">
    <button type="button" className="ghost" onClick={() => onReplace(hideSecrets(draft))}>Hide {found.length === 1 ? "it" : "them"}</button>
    <button type="button" className="ghost" onClick={() => setKept(key)}>Keep</button>
    </div>
  </div>;
}

/** The meter's ring says how full the context is; this adds what to do once it is nearly gone, or once the agent refused a message for it. */
export function ContextFullNotice({ fraction, refused, scope, onCompact, onHandoff, onFresh }: { fraction?: number; refused?: boolean; scope: string; onCompact?: () => void; onHandoff?: () => void; onFresh: () => void }) {
  const [dismissed, setDismissed] = useState<string>();
  if (dismissed === scope) return null;
  return <div className="composer-note composer-preflight" data-tone="warn" role="status">
    <span>{refused || fraction === undefined ? `This conversation is too long for the agent. ${onCompact ? "Compact it, then send your message again." : "Continue in a new one."}`
      : `This conversation is ${Math.round(fraction * 100)}% full. The agent may start to lose earlier details.`}</span>
    <div className="composer-note-actions">
    {onCompact && <button type="button" className="ghost" title="Ask the agent to summarize its context into less" onClick={onCompact}>Compact</button>}
    {refused && onHandoff ? <button type="button" className="ghost" title="Start a new conversation with a summary of this one" onClick={onHandoff}>Hand off</button>
      : <button type="button" className="ghost" onClick={onFresh}>New conversation</button>}
    <button type="button" className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={() => setDismissed(scope)}><XIcon size={12} /></button>
    </div>
  </div>;
}
