import { harnessCapabilities, type HarnessLiveStatus, type HarnessStatus, type SessionRef } from "@capsule/shared";

/**
 * Whether a message can go into the running turn now: the agent has to take
 * one mid-turn, and a paired device needs conversation control.
 */
export function canSteerTurn(input: { harness?: HarnessStatus; session?: SessionRef; status?: HarnessLiveStatus; mayControl: boolean }): boolean {
  return input.mayControl && harnessCapabilities(input).steer.state !== "unavailable";
}

export function gatewayConnectionLabel(connected: boolean, state?: string): string {
  if (connected) return "Connected to the Gateway";
  if (state === "connecting") return "Connecting to the Gateway…";
  return "Not connected to the Gateway";
}

/**
 * The display name for a harness id. Components must not branch on the id —
 * `harnessId === "codex" ? "Codex" : "Claude Code"` silently mislabels every
 * other ACP target as Claude Code.
 */
export function harnessDisplayName(
  harnesses: readonly HarnessStatus[],
  id: string | undefined,
  fallback = "Agent",
): string {
  if (!id) return fallback;
  return harnesses.find((harness) => harness.id === id)?.name ?? fallback;
}

/**
 * The readiness enum in words. Printed raw it reads as "missing cli" and
 * "gateway offline", which name the check rather than the situation.
 */
export function harnessReadinessLabel(readiness: HarnessStatus["readiness"]): string {
  switch (readiness) {
    case "ready":
      return "Ready";
    case "dedicated":
      // Default for some project, which may not be the one on screen; the caller adds that when it is.
      return "Ready";
    case "running":
      return "Running";
    case "missing_cli":
      return "Not installed on this computer";
    case "needs_login":
      return "Signed out";
    case "missing_acpx":
      return "The Gateway has no acpx plugin";
    case "gateway_offline":
      return "Gateway not connected";
  }
}

/** What sending will do once another agent is picked for a conversation that has begun. Worth saying before it happens rather than after. */
export function agentSwitchNotice({ from, to, toName }: { from?: string; to: string; toName?: string }): string | undefined {
  return from && toName && from !== to ? `Your next message goes to ${toName}, along with this conversation so far.` : undefined;
}

/** These keep `/compact` in every session, so it can be sent before the agent runs and has listed its commands. */
const COMPACTS_SAVED_SESSION = new Set(["claude", "codex"]);

/** The agent's own command that compacts its context, when it can be asked now. A saved session is opened again to do it. */
export function compactCommandFor({ session, agentId, live, commands }: { session?: SessionRef; agentId?: string; live: boolean; commands?: readonly { name: string }[] }): string | undefined {
  if (live) return commands?.find((command) => /^(compact|context-compact)$/i.test(command.name))?.name;
  const saved = session?.directSession?.harnessId;
  return saved && saved === agentId && COMPACTS_SAVED_SESSION.has(saved) ? "compact" : undefined;
}

/** Why one of the agent's own commands cannot be sent to this conversation, or nothing when it can. */
export function agentCommandRefusal({ name, session, commands, agentName }: { name: string; session?: SessionRef; commands?: readonly { name: string }[]; agentName: string }): string | undefined {
  const live = Boolean(session?.harnessState && session.harnessState !== "closed");
  if (!live && session?.directSession) {
    return name === compactCommandFor({ session, agentId: session.directSession.harnessId, live }) ? undefined
      : `${agentName} doesn't offer /${name} until it is running. Send a message first.`;
  }
  if (!session?.openclawSessionKey?.startsWith("direct:")) return `${agentName} runs through the Gateway here, which doesn't share the agent's commands with Capsule, so /${name} can't run from this menu.`;
  if (!commands?.some((command) => command.name === name)) return `${agentName} doesn't offer /${name}. Type / to see the commands it does.`;
  return undefined;
}
