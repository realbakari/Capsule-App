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
  return <div className="composer-preflight" role="status">
    <span title={warning}>{warning}</span>
    <button type="button" className="ghost" onClick={() => onReplace(hideSecrets(draft))}>Hide {found.length === 1 ? "it" : "them"}</button>
    <button type="button" className="ghost" onClick={() => setKept(key)}>Keep</button>
  </div>;
}

/** The meter's ring says how full the context is; this adds what to do once it is nearly gone. */
export function ContextFullNotice({ fraction, scope, onCompact, onFresh }: { fraction: number; scope: string; onCompact?: () => void; onFresh: () => void }) {
  const [dismissed, setDismissed] = useState<string>();
  if (dismissed === scope) return null;
  return <div className="composer-preflight" role="status">
    <span>This conversation is {Math.round(fraction * 100)}% full. The agent may start to lose earlier details.</span>
    {onCompact && <button type="button" className="ghost" title="Ask the agent to summarize its context into less" onClick={onCompact}>Compact</button>}
    <button type="button" className="ghost" onClick={onFresh}>New conversation</button>
    <button type="button" className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={() => setDismissed(scope)}><XIcon size={12} /></button>
  </div>;
}
