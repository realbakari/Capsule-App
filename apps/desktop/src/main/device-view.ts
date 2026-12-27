import type { CapsuleSettings, ConfigDiagnostics, ConfigSnapshot, HookHandler } from "@capsule/shared";

/*
 * Settings as a paired device may see them. The files hold values someone
 * typed for one computer, such as an account key in an agent's environment or
 * a token in a server's address. A device learns that a value is there, never
 * what it is. No device can write settings, so nothing hidden here is saved back.
 */

const HIDDEN = "(hidden on this device)";

/** Only the host: a path can be the secret, as in a webhook's address. */
function hostOnly(text: string): string {
  if (text.includes("${")) return "Address hidden on this device";
  try {
    return new URL(text).origin;
  } catch {
    return "Address hidden on this device";
  }
}

const hideAddresses = (text: string) => text.replace(/https?:\/\/[^\s"'<>]+/gi, hostOnly);

function settingsView(settings: CapsuleSettings): CapsuleSettings {
  if (!settings.agentOverrides) return settings;
  const agentOverrides = Object.fromEntries(Object.entries(settings.agentOverrides).map(([id, override]) => [id, {
    ...override,
    ...(override.args?.length ? { args: [HIDDEN] } : {}),
    ...(override.env ? { env: Object.fromEntries(Object.keys(override.env).map((name) => [name, HIDDEN])) } : {}),
  }]));
  return { ...settings, agentOverrides };
}

function snapshotView(snapshot: ConfigSnapshot): ConfigSnapshot {
  return {
    ...snapshot,
    settings: settingsView(snapshot.settings),
    ...(snapshot.project ? { project: { ...snapshot.project, settings: settingsView(snapshot.project.settings) } } : {}),
    mcpServers: snapshot.mcpServers.map((server) => {
      const command = server.detail.trim().split(/\s+/)[0] ?? "";
      return { ...server, detail: server.transport === "http" ? hostOnly(server.detail) : command.includes("=") ? HIDDEN : command };
    }),
  };
}

function hookView(hook: HookHandler): HookHandler {
  if (hook.type === "command") return { ...hook, command: hideAddresses(hook.command) };
  return { ...hook, url: hostOnly(hook.url), ...(hook.headers ? { headers: Object.fromEntries(Object.keys(hook.headers).map((name) => [name, HIDDEN])) } : {}) };
}

function diagnosticsView(diagnostics: ConfigDiagnostics): ConfigDiagnostics {
  return {
    ...diagnostics,
    hooks: Object.fromEntries(Object.entries(diagnostics.hooks).map(([event, groups]) =>
      [event, groups?.map((group) => ({ ...group, value: { ...group.value, hooks: group.value.hooks.map(hookView) } }))])),
    // What a command printed may hold anything.
    runs: diagnostics.runs.map(({ stderr: _stderr, ...run }) => ({ ...run, command: hideAddresses(run.command) })),
    ...(diagnostics.trust ? { trust: { ...diagnostics.trust, pending: diagnostics.trust.pending.map((item) => ({ ...item, detail: hideAddresses(item.detail) })) } } : {}),
  };
}

/** A channel's answer as a paired device may see it. Everything that holds no settings passes through. */
export function deviceView(channel: string, result: unknown): unknown {
  if (!result) return result;
  if (channel === "getSettings") return settingsView(result as CapsuleSettings);
  if (channel === "configGetEffective") return snapshotView(result as ConfigSnapshot);
  if (channel === "configGetDiagnostics") return diagnosticsView(result as ConfigDiagnostics);
  return result;
}
