import { useState } from "react";
import type { PendingTrustItem } from "@capsule/shared";
import { PENDING_KIND_LABELS, pendingTrust, shortConfigPath, shownPrograms } from "../../lib/config-view";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";

/* "Not now" holds for this run of Capsule, per project and agent. */
const notNow = new Set<string>();

/** What an untrusted project's settings files would run or loosen: the thing itself, then what kind it is and the file in the project that asks. */
export function TrustItems({ items, root }: { items: readonly PendingTrustItem[]; root: string }) {
  return (
    <ul className="trust-items">
      {items.map((item, index) => (
        <li key={`${item.kind}:${item.detail}:${index}`}>
          <code className="trust-detail">{item.detail}</code>
          <span className="trust-from" title={item.path}>
            {PENDING_KIND_LABELS[item.kind]} · {item.path.startsWith(`${root}/`) ? item.path.slice(root.length + 1) : shortConfigPath(item.path, window.capsule?.homeDir)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What a project may ask for before the list is folded. */
const SHOWN = 4;

/**
 * The question above an open thread when the project's settings files hold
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
  const waits = agentId === "antigravity" && pending.some((item) => item.agent === "antigravity");
  const asked = `${project?.projectId}:${agentId}`;
  if (!sessionId || !project || !concerns || notNow.has(asked)) return null;
  const desktop = api.isDesktop === true;
  // A yes to a Git program is for the ones named here, so their names cannot be folded away.
  const folded = !expanded && pending.length > SHOWN && !shownPrograms(pending).length;

  return (
    <section className="trust-notice" aria-label="Project trust">
      <div className="trust-notice-copy" role="status">
        <strong>{desktop ? "Trust this project?" : "This project is not trusted yet"}</strong>
        <p>
          {waits ? "Antigravity would run these without asking, so it waits for your answer." : "Its files ask for this. Nothing here applies until you say yes."}
          {desktop ? "" : " Answer on the host computer."}
        </p>
      </div>
      <TrustItems items={folded ? pending.slice(0, SHOWN - 1) : pending} root={project.root} />
      <div className="trust-notice-foot">
        {folded && <button type="button" className="ghost" onClick={() => setExpanded(true)}>Show all {pending.length}</button>}
        {error && <p className="trust-notice-error" role="alert">{error}</p>}
        <span className="trust-notice-actions">
          <button type="button" className="ghost" onClick={() => { notNow.add(asked); dismissed((value) => value + 1); }}>Not now</button>
          {desktop && (
            <button
              type="button"
              className="send"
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
        </span>
      </div>
    </section>
  );
}
