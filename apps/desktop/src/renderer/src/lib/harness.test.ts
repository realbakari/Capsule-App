import { describe, expect, it } from "vitest";
import type { HarnessStatus, SessionRef } from "@capsule/shared";

import { agentCommandRefusal, agentSwitchNotice, canSteerTurn, compactCommandFor, gatewayConnectionLabel, harnessReadinessLabel } from "./harness";

it("names the Gateway connection's state", () => {
  expect(gatewayConnectionLabel(false, "disconnected")).toBe("Not connected to the Gateway");
  expect(gatewayConnectionLabel(false, "connecting")).toBe("Connecting to the Gateway…");
  expect(gatewayConnectionLabel(true, "connected")).toBe("Connected to the Gateway");
});

describe("harnessReadinessLabel", () => {
  it("says the situation rather than the name of the check", () => {
    expect(harnessReadinessLabel("missing_cli")).toBe("Not installed on this computer");
    expect(harnessReadinessLabel("needs_login")).toBe("Signed out");
    expect(harnessReadinessLabel("dedicated")).toBe("Ready");
  });
});

describe("agentSwitchNotice", () => {
  it("says who gets the next message, and that the conversation goes with it", () => {
    expect(agentSwitchNotice({ from: "claude", to: "codex", toName: "Codex" })).toBe(
      "Your next message goes to Codex, along with this conversation so far.",
    );
  });

  it("stays quiet when nothing has been said or nothing changes", () => {
    expect(agentSwitchNotice({ from: "codex", to: "codex", toName: "Codex" })).toBeUndefined();
    expect(agentSwitchNotice({ from: undefined, to: "codex", toName: "Codex" })).toBeUndefined();
  });
});

describe("canSteerTurn", () => {
  const agent = { id: "codex", name: "Codex", runtimeRoute: "openclaw" } as HarnessStatus;
  const live = (key: string) => ({ id: "thread", harnessId: "codex", harnessState: "running", openclawSessionKey: key }) as SessionRef;
  it("steers a Gateway turn from the desktop, or a paired device with control", () => {
    expect(canSteerTurn({ harness: agent, session: live("agent:codex:acp:1"), mayControl: true })).toBe(true);
  });
  it("queues instead where the agent takes nothing mid-turn, on a read-only device, and before the agent is live", () => {
    expect(canSteerTurn({ harness: agent, session: live("direct:acp:codex:1"), mayControl: true })).toBe(false);
    expect(canSteerTurn({ harness: agent, session: live("agent:codex:acp:1"), mayControl: false })).toBe(false);
    expect(canSteerTurn({ harness: agent, session: { id: "thread" } as SessionRef, mayControl: true })).toBe(false);
  });
});

describe("an agent's own commands", () => {
  const commands = [{ name: "compact", description: "Summarize" }, { name: "review", description: "Review" }];
  const live = (key: string, harnessId = "claude") => ({ id: "thread", harnessId, harnessState: "waiting", openclawSessionKey: key }) as SessionRef;

  it("reach every agent Capsule runs on this computer, and none on a Gateway", () => {
    for (const key of ["direct:claude:claude:1", "direct:codex:codex:1", "direct:acp:grok:1"]) {
      expect(agentCommandRefusal({ name: "compact", session: live(key), commands, agentName: "Claude Code" })).toBeUndefined();
    }
    expect(agentCommandRefusal({ name: "compact", session: live("agent:claude:acp:1"), commands, agentName: "Claude Code" })).toContain("runs through the Gateway");
    expect(agentCommandRefusal({ name: "missing", session: live("direct:claude:claude:1"), commands, agentName: "Claude Code" })).toContain("doesn’t offer /missing");
  });

  const saved = (harnessId: string, over: Partial<SessionRef> = {}) => ({ id: "thread", harnessId, harnessState: "closed", directSession: { sessionId: "native", harnessId }, ...over }) as SessionRef;

  it("offer to compact a saved session before its agent runs, for the agents known to take that", () => {
    for (const id of ["claude", "codex"]) {
      expect(compactCommandFor({ session: saved(id), agentId: id, live: false })).toBe("compact");
      expect(agentCommandRefusal({ name: "compact", session: saved(id), agentName: id })).toBeUndefined();
      // Only that one: the others are not known until the agent reports them.
      expect(agentCommandRefusal({ name: "review", session: saved(id), agentName: id })).toContain("doesn’t offer /review until it is running");
    }
    expect(compactCommandFor({ session: saved("grok"), agentId: "grok", live: false })).toBeUndefined();
    // Another agent picked for the next message has none of that session.
    expect(compactCommandFor({ session: saved("claude"), agentId: "codex", live: false })).toBeUndefined();
    expect(compactCommandFor({ session: saved("claude", { directSession: undefined }), agentId: "claude", live: false })).toBeUndefined();
  });

  it("use the name a running agent gives its command, and nothing it does not list", () => {
    expect(compactCommandFor({ session: live("direct:acp:grok:1", "grok"), agentId: "grok", live: true, commands: [{ name: "context-compact" }] })).toBe("context-compact");
    expect(compactCommandFor({ session: saved("claude", { harnessState: "waiting" }), agentId: "claude", live: true, commands: [] })).toBeUndefined();
  });
});
