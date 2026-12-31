import { useEffect, useRef, useState } from "react";
import { mcpDelivery, mcpServerFromDraft, PRESET_HARNESSES, type McpCarry, type McpServerView, type McpTestResult } from "@capsule/shared";
import { settingsFileTarget, shortConfigPath, sourceChip } from "../../lib/config-view";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { TrashIcon } from "../shell/icons";
import { SettingRow, Switch } from "../settings/controls";
import { copyText } from "../share/copy-text";
import { mcpStatusText, testDuration } from "./profile-view";
import { useFailure } from "./use-failure";
import "../conversation/commands.css";
import "./profiles.css";

const DESKTOP_ONLY = "Change this on the desktop.";

const CARRY: Record<McpCarry, string> = { carried: "Yes", "if-reported": "If the agent reports it", "not-carried": "No" };

const EXAMPLE = `"mcpServers": {
  "docs": {
    "command": "npx",
    "args": ["-y", "docs-mcp-server"],
    "env": { "DOCS_TOKEN": "\${env:DOCS_TOKEN}" }
  },
  "tracker": {
    "url": "https://mcp.example.com/mcp",
    "headers": { "Authorization": "Bearer \${env:TRACKER_TOKEN}" }
  }
}`;

/** Settings → Tools (MCP): servers configured once and offered to every direct conversation. */
export function McpServersSettings() {
  const { api, project, projectId, config, configDiagnostics, harnesses, setConfirm } = useWorkspace();
  const [adding, setAdding] = useState(false);
  const [tests, setTests] = useState<Record<string, McpTestResult | "running">>({});
  const [failure, run] = useFailure();
  const [copied, setCopied] = useState(false);
  /* Servers whose sign-in page is open in the browser. */
  const [signingIn, setSigningIn] = useState<string[]>([]);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const desktop = api.isDesktop === true;
  const servers = config?.mcpServers ?? [];
  const here = project?.workingDirectory ? project : undefined;
  const pending = (configDiagnostics?.trust?.pending ?? []).filter((item) => item.kind === "mcp-server");
  const home = api.homeDir || undefined;
  const test = (name: string) => {
    setTests((current) => ({ ...current, [name]: "running" }));
    void api.mcpTest({ name, ...(projectId ? { projectId } : {}) })
      .then((result) => setTests((current) => ({ ...current, [name]: result })))
      .catch((caught: unknown) => setTests((current) => ({ ...current, [name]: { ok: false, error: formatUserError(caught), durationMs: 0 } })));
  };
  const target = (name: string) => ({ name, ...(projectId ? { projectId } : {}) });
  const signIn = (name: string) => run(async () => {
    setSigningIn((current) => [...current, name]);
    try {
      await api.mcpSignIn(target(name));
      test(name);
    } finally { setSigningIn((current) => current.filter((item) => item !== name)); }
  });
  const signOut = (name: string) => run(async () => {
    await api.mcpSignOut(target(name));
    setTests(({ [name]: _gone, ...rest }) => rest);
  });
  const toggle = (server: McpServerView, enabled: boolean, where: "everywhere" | "project") =>
    run(() => api.mcpSetEnabled({ name: server.name, enabled, where, ...(where === "project" && projectId ? { projectId } : {}) }));
  const reach = (harnesses.length ? harnesses : PRESET_HARNESSES).filter((harness) => PRESET_HARNESSES.some((preset) => preset.id === harness.id));

  return (
    <div className="card commands-card mcp-card">
      <p className="muted">Tools and data that every agent Capsule starts on this computer can use. A Gateway keeps its own.</p>
      <SettingRow label="Add a server" hint={servers.length ? "A command that runs on this computer, or an address." : "None yet. Add a command that runs on this computer, or an address."}>
        <button type="button" className="chip" disabled={!desktop || config?.safeMode || adding} title={desktop ? undefined : DESKTOP_ONLY} onClick={() => setAdding(true)}>Add server</button>
      </SettingRow>
      <SettingRow label="Settings file" hint="Servers are kept under mcpServers. Edit it for headers, or to keep one to some projects.">
        <button type="button" className="ghost" disabled={!desktop} onClick={() => run(() => api.configOpenFile(settingsFileTarget("user")))}>Open yours</button>
        {here && <button type="button" className="ghost" disabled={!desktop} onClick={() => run(() => api.configOpenFile(settingsFileTarget("project", projectId)))}>Open {here.name}’s</button>}
      </SettingRow>
      {adding && <AddServerForm taken={servers.filter((server) => server.source.scope === "user").map((server) => server.name)} onClose={() => setAdding(false)} onAdded={(name) => { setAdding(false); test(name); }} />}
      {failure && <p className="commands-card-error" role="alert">{failure}</p>}
      {servers.length > 0 && (
        <ul className="commands-card-list" aria-label="MCP servers">
          {servers.map((server) => {
            const chip = sourceChip(server.source);
            const result = tests[server.name];
            const userServer = server.source.scope === "user";
            return (
              <li key={server.name} data-mcp-server={server.name}>
                <div className="mcp-row-head">
                  <code>{server.name}</code>
                  <span className="suggest-badge">{server.transport === "stdio" ? "Local command" : "HTTP"}</span>
                  {chip && <span className="setting-source-chip" data-layer={chip.layer} title={chip.path}>{chip.label}</span>}
                  <span className="mcp-row-controls">
                    {here ? (
                      <label>In {here.name}<Switch label={`${server.name} in ${here.name}`} checked={server.enabled} disabled={!desktop} title={desktop ? undefined : DESKTOP_ONLY} onChange={(on) => toggle(server, on, "project")} /></label>
                    ) : (
                      <label>On<Switch label={`${server.name} on`} checked={server.enabled} disabled={!desktop || !userServer} title={!desktop ? DESKTOP_ONLY : userServer ? undefined : "Set in the project’s file. Open a project to switch it there."} onChange={(on) => toggle(server, on, "everywhere")} /></label>
                    )}
                    <button type="button" className="chip" disabled={!desktop || result === "running"} title={desktop ? "Start the server and list its tools" : "Available in the desktop app."}
                      onClick={() => test(server.name)}>{result === "running" ? "Testing…" : "Test"}</button>
                    {desktop && userServer && <button type="button" className="icon-btn" aria-label={`Remove ${server.name}`} title="Remove" onClick={() => setConfirm({
                      title: `Remove ${server.name}?`, detail: "It leaves your settings file. Conversations already open keep it until they start again.", confirmLabel: "Remove", danger: true,
                      onConfirm: () => { setConfirm(undefined); run(() => api.mcpRemove(server.name)); },
                    })}><TrashIcon size={14} /></button>}
                  </span>
                </div>
                <p className="mcp-detail" title={server.detail}>{server.detail}</p>
                <p className="mcp-status" data-state={server.status.state}>
                  {mcpStatusText(server.status)}
                  {signingIn.includes(server.name) ? <> · Finish signing in in your browser · <button type="button" className="mcp-link" onClick={() => signOut(server.name)}>Cancel</button></>
                    : server.signedIn ? <> · Signed in · <button type="button" className="mcp-link" disabled={!desktop} onClick={() => signOut(server.name)}>Sign out</button></> : null}
                  {server.override && <> · switched in <span title={server.override.path}>{shortConfigPath(server.override.path ?? "", home)}</span></>}
                  {here && userServer && !server.override && (
                    <> · <button type="button" className="mcp-link" disabled={!desktop} onClick={() => toggle(server, !server.enabled, "everywhere")}>{server.enabled ? "Turn off everywhere" : "Turn on everywhere"}</button></>
                  )}
                </p>
                {result && result !== "running" && (
                  <div className="mcp-test" data-ok={result.ok || (result.signIn ? undefined : false)} role="status">
                    {result.ok
                      ? `${result.tools.length} ${result.tools.length === 1 ? "tool" : "tools"} in ${testDuration(result.durationMs)}${result.tools.length ? `: ${result.tools.slice(0, 12).join(", ")}${result.tools.length > 12 ? "…" : ""}` : ""}`
                      : result.error}
                    {!result.ok && result.signIn && !signingIn.includes(server.name) && <> <button type="button" className="chip" disabled={!desktop} onClick={() => signIn(server.name)}>Sign in</button></>}
                    {!result.ok && result.stderr && <details><summary>What it printed</summary><pre>{result.stderr}</pre></details>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pending.length > 0 && (
        <details className="advanced commands-card-problems" open>
          <summary>{pending.length} {pending.length === 1 ? "server waits" : "servers wait"} until you trust {here?.name ?? "this project"}</summary>
          <ul>{pending.map((item, index) => <li key={`${item.path}-${index}`}><span>{item.detail}</span></li>)}</ul>
        </details>
      )}
      <details className="advanced">
        <summary>Write one by hand</summary>
        <p className="muted"><code>{"${env:NAME}"}</code> reads a token from Capsule’s environment, so it never sits in the file.</p>
        <pre>{EXAMPLE}</pre>
        <button type="button" className="ghost commands-card-copy" onClick={() => run(async () => { await copyText(EXAMPLE); setCopied(true); })}>{copied ? "Copied" : "Copy example"}</button>
      </details>
      <details className="advanced">
        <summary>Which agents can use them</summary>
        <table className="mcp-reach">
          <thead><tr><th>Agent</th><th>Local command</th><th>HTTP</th><th>On a Gateway</th></tr></thead>
          <tbody>
            {reach.map((harness) => {
              const direct = mcpDelivery(harness.id, "direct");
              return <tr key={harness.id} title={direct.note}><td>{harness.name}</td><td>{CARRY[direct.stdio]}</td><td>{CARRY[direct.http]}</td><td>No</td></tr>;
            })}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** A server from its command line or address. The token stays where it is: only the name of its variable is written. */
function AddServerForm({ taken, onClose, onAdded }: { taken: string[]; onClose: () => void; onAdded: (name: string) => void }) {
  const { api } = useWorkspace();
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [tokenVariable, setTokenVariable] = useState("");
  const [problem, setProblem] = useState<{ field?: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const submit = () => {
    const made = mcpServerFromDraft({ name, target, tokenVariable }, taken);
    if (!made.ok) return setProblem(made);
    setProblem(undefined);
    setBusy(true);
    void api.mcpAdd(made.input).then(() => onAdded(made.input.name), (caught: unknown) => { setBusy(false); setProblem({ message: formatUserError(caught) }); });
  };
  const invalid = (field: string) => problem?.field === field ? { "aria-invalid": true, "aria-describedby": "mcp-add-problem" } as const : {};
  return (
    <form className="setting-form" aria-label="Add a server" onSubmit={(event) => { event.preventDefault(); submit(); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <label><span>Name</span><input ref={first} type="text" value={name} placeholder="docs" spellCheck={false} onChange={(event) => setName(event.target.value)} {...invalid("name")} /></label>
      <label><span>Command or address</span><input type="text" className="mono" value={target} placeholder="npx -y docs-mcp-server" spellCheck={false} onChange={(event) => setTarget(event.target.value)} {...invalid("target")} /></label>
      <label><span>Token variable, if it needs one</span><input type="text" className="mono" value={tokenVariable} placeholder="DOCS_TOKEN" spellCheck={false} onChange={(event) => setTokenVariable(event.target.value)} {...invalid("tokenVariable")} /></label>
      <p className="muted">Agents run the command with your account, so add only servers you trust. The token is read from Capsule’s environment and never saved.</p>
      {problem && <p id="mcp-add-problem" className="commands-card-error" role="alert">{problem.message}</p>}
      <div className="setting-form-actions">
        <button type="button" className="ghost" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="send" disabled={busy}>{busy ? "Adding…" : "Add server"}</button>
      </div>
    </form>
  );
}
