import { harnessCapabilities, type HarnessLiveStatus, type HarnessStatus, type SessionRef } from "@capsule/shared";
import { useEffect, useRef } from "react";
import { AgentConfiguration } from "./AgentConfiguration";

export function CapabilityDetails(props: { harness?: HarnessStatus; session?: SessionRef; status?: HarnessLiveStatus; compact?: boolean; initiallyOpen?: boolean }) {
  const capabilities = harnessCapabilities(props);
  const report = props.status?.session.id === props.session?.id
    && props.status?.session.openclawSessionKey === props.session?.openclawSessionKey ? props.status?.parsed?.reported : undefined;
  const root = useRef<HTMLDetailsElement>(null);
  const label = `${props.harness?.name ?? "Agent"} · ${capabilities.route === "direct" ? "Direct" : capabilities.route ? "Gateway" : "No route"} · Capabilities`;
  useEffect(() => {
    if (!props.compact) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) root.current?.removeAttribute("open"); };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [props.compact]);
  // Features with the same answer share one row, so one reason is not read three times.
  const rows: Array<{ label: string; state: string; detail: string }> = [];
  for (const [name, feature] of [
    ["Model selection", capabilities.model], ["Live options", capabilities.tuning],
    ["Steer turn", capabilities.steer], ["Agent browser tools", capabilities.browser], ["Permissions", capabilities.permissions],
  ] as const) {
    const last = rows.at(-1);
    if (last?.detail === feature.detail && last.state === feature.state) last.label += `, ${name.toLowerCase()}`;
    else rows.push({ label: name, ...feature });
  }
  return <details ref={root} open={props.initiallyOpen} className={`capability-details${props.compact ? " capability-details--compact" : ""}`} onKeyDown={(event) => { if (event.key === "Escape") { root.current?.removeAttribute("open"); root.current?.querySelector("summary")?.focus(); } }}>
    <summary aria-label={props.compact ? label : undefined} title={label}>{props.compact ? <span aria-hidden>ⓘ</span> : "What Capsule can change on this session"}</summary>
    <div className="capability-details-body">
    <p className="muted">Your agent manages its tools and connected tool servers. These controls show what Capsule can configure on this session; they do not enable or disable individual tools.</p>
    <dl>{rows.map((row) => <div key={row.label}>
      <dt>{row.label}<span data-availability={row.state}>{row.state === "available" ? "Available" : row.state === "limited" ? "Limited" : "Unavailable"}</span></dt>
      <dd>{row.detail}</dd>
    </div>)}</dl>
    {capabilities.route === "direct" && props.session?.id && Boolean(report?.configOptions.length) &&
      <AgentConfiguration key={`${props.session.id}:${props.session.openclawSessionKey}`} sessionId={props.session.id} options={report!.configOptions} />}
    <details className="advanced">
      <summary>Reported by agent</summary>
      {!report ? <p className="faint">Nothing reported yet. An agent reports its details once a conversation with it runs on this computer.</p> : <>
        <p>{report.name ?? "Agent"}{report.version ? ` · ${report.version}` : ""}</p>
        <p className="faint">Reported support does not enable a control unless Capsule can carry that operation on this route. This bounded summary may omit additional settings or choices.</p>
        <dl>{([ ["Image prompts", report.images], ["Embedded context", report.embeddedContext],
          ["HTTP MCP", report.httpMcp], ["Session loading", report.loadSession], ["Session resume", report.resumeSession] ] as const).map(([label, available]) =>
          <div key={label}><dt>{label}</dt><dd>{available === undefined ? "Not reported" : available ? "Reported supported" : "Reported unsupported"}</dd></div>)}</dl>
        {report.configOptions.length > 0 && <details className="advanced"><summary>Reported settings · {report.configOptions.length}</summary>
          <dl>{report.configOptions.map((option) => <div key={option.id}><dt>{option.name}</dt>
            <dd>{option.type === "boolean" ? option.booleanValue === undefined ? "Not reported" : option.booleanValue ? "On" : "Off" : option.choices.find((choice) => choice.value === option.currentValue)?.name ?? option.currentValue ?? "Not reported"} · {option.type === "boolean" ? "Boolean" : `${option.choices.length} choices`}</dd></div>)}</dl>
        </details>}
      </>}
    </details>
    </div>
  </details>;
}
