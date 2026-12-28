import { describe, expect, it } from "vitest";
import type { HarnessStatus, SessionRef } from "@capsule/shared";

import { agentSwitchNotice, canSteerTurn, gatewayConnectionLabel, harnessReadinessLabel } from "./harness";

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
