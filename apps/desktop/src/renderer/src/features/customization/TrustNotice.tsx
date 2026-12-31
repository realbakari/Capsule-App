import { useState } from "react";
import type { PendingTrustItem } from "@capsule/shared";
import { PENDING_KIND_LABELS, pendingTrust, shortConfigPath, shownPrograms } from "../../lib/config-view";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { ShieldIcon } from "../shell/icons";

/* "Not now" holds for this run of Capsule, per project and agent. */
const notNow = new Set<string>();

/** What an untrusted project's settings files would run or loosen. */
export function TrustItems({ items }: { items: readonly PendingTrustItem[] }) {
  return (
    <ul className="trust-items">
      {items.map((item, index) => (
        <li key={`${item.kind}:${item.detail}:${index}`}>
          <span className="trust-kind">{PENDING_KIND_LABELS[item.kind]}</span>
          <code className="trust-detail">{item.detail}</code>
          <span className="trust-file" title={item.path}>{shortConfigPath(item.path, window.capsule?.homeDir)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * A quiet note above an open thread when the project's settings files hold
 * things that run code or loosen permissions and the folder is not trusted yet.
 * It lists exactly what waits; nothing on it applies until someone says yes.
 */
export function TrustNotice() {
  const { api, config, configDiagnostics, sessions, sessionId, agentId } = useWorkspace();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [, dismissed] = useState(0);
  const project = config?.project;
  const pending = pendingTrust(config, configDiagnostics);
  // Only an agent Capsule itself starts is held back from its own files. Trust covers the whole list either way.
  const key = sessions.find((session) => session.id === sessionId)?.openclawSessionKey;
  const concerns = pending.some((item) => !item.agent || (item.agent === agentId && (!key || key.startsWith("direct:"))));
  const asked = `${project?.projectId}:${agentId}`;
  if (!sessionId || !project || !concerns || notNow.has(asked)) return null;
  const desktop = api.isDesktop === true;
  // A yes to a Git program is for the ones named here, so their names cannot be folded away.
  const named = shownPrograms(pending).length > 0;

  return (
    <div className="trust-notice" role="status">
      <div className="trust-notice-row">
        <ShieldIcon size={14} />
        <span className="trust-notice-copy">
          This project’s settings ask for {pending.length === 1 ? "one thing" : `${pending.length} things`} you have not allowed. Nothing on the list applies until you trust the folder
          {desktop ? "." : " on the host computer."}
        </span>
        <span className="trust-notice-actions">
        {!named && (
          <button type="button" className="ghost" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
            {expanded ? "Hide list" : "Show list"}
          </button>
        )}
        {desktop && (
          <button
            type="button"
            className="chip"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(undefined);
              void api.configTrust(project.projectId, true, shownPrograms(pending))
                .catch((caught: unknown) => setError(formatUserError(caught)))
                .finally(() => setBusy(false));
            }}
          >
            Trust this project
          </button>
        )}
        <button type="button" className="ghost" onClick={() => { notNow.add(asked); dismissed((value) => value + 1); }}>
          Not now
        </button>
        </span>
      </div>
      {(named || expanded) && <TrustItems items={pending} />}
      {error && <p className="trust-notice-error">{error}</p>}
    </div>
  );
}
