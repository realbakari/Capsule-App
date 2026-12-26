import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { EXPECTED_SCHEMA_FINGERPRINT } from "@muse-code/sdk";
import { AgentAuthRequiredError, AgentBusyError, DirectAcpHost, type DirectAcpEvents } from "@capsule/acp";
import { PRESET_HARNESSES } from "@capsule/shared";
import { DirectMuseSession } from "./session.js";
import { approvalChoices, museInput } from "./protocol.js";

const fixture = fileURLToPath(new URL("./fixtures/agent.mjs", import.meta.url));
const sessions: DirectMuseSession[] = [];
function create(scenario = "normal", timeoutMs = 3000, env: Record<string, string> = {}) {
  const session = new DirectMuseSession({
    command: process.execPath, args: [fixture, scenario], cwd: process.cwd(), timeoutMs,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", MUSE_TEST_SCHEMA: EXPECTED_SCHEMA_FINGERPRINT, ...env },
  });
  sessions.push(session);
  return session;
}
afterEach(async () => { await Promise.all(sessions.splice(0).map((session) => session.close())); });

describe("native Muse sessions", () => {
  const effort = (session: DirectMuseSession) => session.reportedCapabilities.configOptions.find((option) => option.id === "reasoning_effort")?.currentValue;

  it("reads one cached quota observation before a turn and clears it on close", async () => {
    const session = create("usage-initial");
    let reports = 0;
    session.on("subscription-usage", () => { reports++; });
    await session.start();
    await expect.poll(() => session.reportedSubscriptionUsage?.window?.usedPercent).toBe(0);
    expect(session.reportedSubscriptionUsage?.weekly?.usedPercent).toBe(125);
    await session.prompt("First");
    await session.prompt("Second"); // The fixture rejects repeated usage/read calls.
    expect(reports).toBe(1);
    await session.close();
    expect(session.reportedSubscriptionUsage).toBeUndefined();
  });

  it("accepts global notifications and ignores duplicate, invalid and older quota observations", async () => {
    const session = create("usage-race");
    let reports = 0;
    session.on("subscription-usage", () => { reports++; });
    await session.start();
    await expect.poll(() => session.reportedSubscriptionUsage?.window?.usedPercent).toBe(80);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(session.reportedSubscriptionUsage?.window?.usedPercent).toBe(80);
    expect(reports).toBe(1);
    expect(session.running).toBe(true);
  });

  it.each(["normal", "usage-unsupported", "usage-timeout"])("keeps missing optional quota unknown without blocking work (%s)", async (scenario) => {
    const session = create(scenario);
    await session.start();
    await session.prompt("Continue without quotas");
    if (scenario === "usage-timeout") await new Promise((resolve) => setTimeout(resolve, 3_350));
    expect(session.reportedSubscriptionUsage).toBeUndefined();
    expect(session.running).toBe(true);
  });

  it("reports an unknown reasoning default independently of model choices and accepts exact tiers", async () => {
    const session = create("no-models");
    await session.start();
    expect(session.reportedCapabilities.configOptions).toHaveLength(1);
    expect(effort(session)).toBeUndefined();
    for (const tier of ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]) {
      await session.setConfig("reasoning_effort", tier);
      expect(effort(session)).toBe(tier);
    }
    await expect(session.setConfig("reasoning_effort", "auto")).rejects.toThrow("Choose a reasoning effort");
  });

  it("preserves native notifications before identity and acknowledgement, ignoring foreign or invalid reports", async () => {
    const early = create("reasoning-early");
    await early.start();
    expect(effort(early)).toBe("low");
    const session = create("reasoning-notification");
    await session.start();
    await session.setConfig("reasoning_effort", "high");
    expect(effort(session)).toBe("ultra");
    expect(session.busy).toBe(false);
  });

  it.each(["reasoning-reject", "reasoning-mismatch"])("requires an exact accepted acknowledgement (%s)", async (scenario) => {
    const session = create(scenario);
    await session.start();
    await expect(session.setConfig("reasoning_effort", "high")).rejects.toThrow();
    expect(effort(session)).toBeUndefined();
    await expect(session.prompt("Next")).resolves.toEqual({ stopReason: "end_turn" });
  });

  it.each(["reasoning-delayed", "reasoning-history-first"])("does not let recovery replace an accepted write without a notification (%s)", async (scenario) => {
    const session = create(scenario);
    await session.start("fixture-session");
    await session.setConfig("reasoning_effort", "max");
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(effort(session)).toBe("max");
    expect(session.running).toBe(true);
  });

  it("discards a timed-out recovery even without a newer write", async () => {
    const session = create("reasoning-delayed-timeout");
    await session.start("fixture-session");
    await new Promise((resolve) => setTimeout(resolve, 3_350));
    expect(effort(session)).toBeUndefined();
    await expect(session.prompt("Still usable")).resolves.toEqual({ stopReason: "end_turn" });
  });

  it("recovers a durable setting from one bounded page after process restart", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "capsule-muse-setting-"));
    const env = { MUSE_TEST_STATE: path.join(directory, "state.json") };
    try {
      const first = create("normal", 3000, env);
      await first.start();
      await first.setConfig("reasoning_effort", "max");
      await first.close();
      const restored = create("normal", 3000, env);
      await restored.start("fixture-session");
      await expect.poll(() => effort(restored)).toBe("max");
      await restored.close();
      const unsupported = create("reasoning-unsupported", 3000, env);
      await unsupported.start("fixture-session");
      await unsupported.prompt("No history support");
      expect(effort(unsupported)).toBeUndefined();
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it.each(["normal", "early"])("streams each message once and settles consecutive %s turns", async (scenario) => {
    const session = create(scenario);
    const text: string[] = [];
    const usage: unknown[] = [];
    let boundaries = 0;
    let tools = 0;
    session.on("text", (value) => text.push(value.text));
    session.on("message-end", () => boundaries++);
    session.on("usage", (value) => usage.push(value));
    session.on("tool", () => tools++);
    expect(await session.start()).toBe("fixture-session");
    expect(session.reportedCapabilities.httpMcp).toBe(false);
    expect(session.models?.availableModels).toHaveLength(2);
    expect(await session.prompt("First")).toEqual({ stopReason: "end_turn" });
    expect(await session.prompt("Second")).toEqual({ stopReason: "end_turn" });
    expect(text.join("")).toBe("Hello worldHello world");
    expect(boundaries).toBe(2);
    expect(tools).toBe(2);
    expect(usage[0]).toMatchObject({ turn: { inputTokens: 7, cachedReadTokens: 2 } });
    expect(session.busy).toBe(false);
  });

  it("carries native images and changes only a model reported by the session", async () => {
    const session = create("image");
    await session.start();
    await expect(session.setConfig("model", "invented")).rejects.toThrow("reported");
    await session.setConfig("model", "model-two");
    expect(session.models?.currentModelId).toBe("model-two");
    await expect(session.prompt([{ type: "text", text: "Describe" }, { type: "image", mimeType: "image/png", data: "aW1hZ2U=" }])).resolves.toEqual({ stopReason: "end_turn" });
  });

  it("resumes only the exact saved session and working folder", async () => {
    expect(await create().start("fixture-session")).toBe("fixture-session");
    expect(await create("default-durable").start("fixture-session")).toBe("fixture-session");
    await expect(create("wrong-id").start("fixture-session")).rejects.toThrow("identity");
    await expect(create("wrong-folder").start("fixture-session")).rejects.toThrow("workspace");
    await expect(create("unfinished").start("fixture-session")).rejects.toThrow("unfinished");
    await expect(create("ephemeral").start("fixture-session")).rejects.toThrow("durable");
    await expect(create("unavailable").start("fixture-session")).rejects.toThrow("activity");
  });

  it("waits for cancellation and admits the next turn", async () => {
    const session = create("wait");
    await session.start();
    const turn = session.prompt("Work");
    await expect.poll(() => (session as unknown as { turn?: { id?: string } }).turn?.id).toBeTruthy();
    await expect(session.prompt("Too soon")).rejects.toThrow("active");
    await session.cancel();
    expect(await turn).toEqual({ stopReason: "cancelled" });
    expect(session.busy).toBe(false);
    const next = session.prompt("Next");
    await expect.poll(() => (session as unknown as { turn?: { id?: string } }).turn?.id).toBeTruthy();
    await session.cancel();
    expect(await next).toEqual({ stopReason: "cancelled" });
  });

  it.each(["approval", "no-once"])("deduplicates approval hints and never upgrades a one-time grant (%s)", async (scenario) => {
    const session = create(scenario);
    const approvals: Parameters<DirectAcpEvents["permission"]>[0][] = [];
    session.on("permission", (value) => { approvals.push(value); });
    await session.start();
    const turn = session.prompt("Edit");
    await expect.poll(() => approvals.length).toBe(1);
    expect(approvals[0]?.canApproveOnce).toBe(scenario === "approval");
    // It did not say what it wants, so no rule may allow it.
    expect(approvals[0]?.details).toMatchObject({ insists: true, subject: { kind: "other" } });
    if (scenario === "approval") approvals[0]!.allow();
    else approvals[0]!.deny();
    await expect(turn).resolves.toEqual({ stopReason: "end_turn" });
    approvals[0]!.allow(); // stale button cannot send a second or broader decision
    expect(approvals).toHaveLength(1);
  });

  it.each(["failed", "early-failure", "die", "gap", "unhealthy", "oversized"])("fails explicitly instead of claiming a complete %s turn", async (scenario) => {
    const session = create(scenario);
    await session.start();
    await expect(session.prompt("Work")).rejects.toThrow();
    expect(session.busy).toBe(false);
    expect(session.running).toBe(false);
  });

  type Asked = Parameters<DirectAcpEvents["permission"]>[0];
  const questioned = async (scenario: string, act: (request: Asked) => void) => {
    const session = create(scenario);
    const asked: Asked[] = []; const said: string[] = []; const notices: string[] = [];
    session.on("permission", (request) => { asked.push(request); act(request); });
    session.on("text", ({ text }) => said.push(text)); session.on("notice", ({ text }) => notices.push(text));
    await session.start();
    const result = await session.prompt("Work");
    expect(session.running).toBe(true);
    return { asked, said: said.length ? JSON.parse(said.join("")) as unknown : undefined, notices, result };
  };

  it("puts Muse's question to the person and answers in its own terms, once", async () => {
    const { asked, said, result } = await questioned("question", (request) => {
      request.answer!({ approach: ["Small", "Keep the API"], checks: ["Tests", "Lint"] }); request.answer!({ approach: ["Large"], checks: ["Tests"] });
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.details!.questions).toEqual([
      { id: "approach", header: "Approach", question: "How big a change?", options: [{ label: "Small", description: "Only the fix" }, { label: "Large" }], multiSelect: false, allowOther: true, secret: false },
      { id: "checks", header: "Checks", question: "What to run?", options: [{ label: "Tests" }, { label: "Lint" }], multiSelect: true, allowOther: true, secret: false },
    ]);
    expect(said).toEqual([{ questionId: "approach", selectedLabel: "Small", note: "Keep the API" }, { questionId: "checks", selectedLabels: ["Tests", "Lint"] }]);
    expect(result).toEqual({ stopReason: "end_turn" });
    const typed = await questioned("question", (request) => request.answer!({ approach: ["x".repeat(600)], checks: ["Tests"] }));
    expect(typed.said).toMatchObject([{ questionId: "approach", freeText: "x".repeat(500) }, {}]);
    expect(typed.notices).toEqual(["Muse takes at most 500 typed characters for an answer, so yours was shortened."]);
  });

  it("goes on when a question is skipped, expires, is refused or cannot be read", async () => {
    expect((await questioned("question", (request) => request.deny())).said).toEqual({ declined: "The user chose not to answer. Continue with your best judgement." });
    const unreadable = await questioned("question-unreadable", () => undefined);
    expect([unreadable.asked.length, unreadable.notices, unreadable.result]).toEqual([0, ["Muse asked a question Capsule couldn't read, so it was declined."], { stopReason: "end_turn" }]);
    const refused = await questioned("question-refused", (request) => request.answer!({ approach: ["Small"], checks: ["Tests"] }));
    expect(refused.notices).toEqual(["Muse didn't take that answer, so its question was dismissed. Send it as a message instead."]);
    const expired = await questioned("question-expired", () => undefined);
    await expired.asked[0]!.settled;
  });

  it("carries a long turn to its end, and says when a reply is too long to show whole", async () => {
    const run = async (scenario: string) => {
      const session = create(scenario, 20_000);
      let length = 0; const notices: string[] = [];
      session.on("text", ({ text }) => { length += text.length; }); session.on("notice", ({ text }) => notices.push(text));
      await session.start();
      expect(await session.prompt("Work")).toEqual({ stopReason: "end_turn" });
      expect(session.running).toBe(true);
      return { length, notices };
    };
    expect(await run("long")).toEqual({ length: 33_000, notices: [] });
    expect(await run("long-text")).toEqual({ length: 4 * 1024 * 1024, notices: ["This reply is longer than Capsule can show, so the rest was left out. Muse went on working."] });
  }, 30_000);

  it("says why a turn failed, in Muse's words", async () => {
    const session = create("failed-why");
    await session.start();
    await expect(session.prompt("Work")).rejects.toThrow("The model is overloaded. Try later.");
    const signedOut = create("failed-auth");
    await signedOut.start();
    await expect(signedOut.prompt("Work")).rejects.toBeInstanceOf(AgentAuthRequiredError);
  });

  it("names a missing project folder, and a session that is busy", async () => {
    const missing = new DirectMuseSession({ command: process.execPath, args: [fixture], cwd: path.join(tmpdir(), "capsule-no-such-folder"), timeoutMs: 3000 });
    sessions.push(missing);
    await expect(missing.start()).rejects.toThrow("The working folder is missing: ");
    await expect(create("unfinished").start("fixture-session")).rejects.toBeInstanceOf(AgentBusyError);
  });

  it("closes a question when the turn is stopped", async () => {
    const session = create("question-stop");
    const asked: Asked[] = []; session.on("permission", (request) => asked.push(request));
    await session.start();
    const turn = session.prompt("Work");
    await expect.poll(() => asked.length).toBe(1);
    await session.cancel();
    expect(await turn).toEqual({ stopReason: "cancelled" });
    await asked[0]!.settled;
    asked[0]!.allow(); asked[0]!.answer!({ approach: ["Small"], checks: ["Tests"] });
    expect(session.running).toBe(true);
  });

  it("coalesces simultaneous cancellation requests", async () => {
    const session = create("concurrent-stop");
    await session.start();
    const turn = session.prompt("Work");
    await expect.poll(() => (session as unknown as { turn?: { id?: string } }).turn?.id).toBeTruthy();
    await Promise.all([session.cancel(), session.cancel()]);
    expect(await turn).toEqual({ stopReason: "cancelled" });
    expect(session.running).toBe(true);
  });

  it("refreshes a pending approval but never reopens a decided requirement", async () => {
    const session = create("approval-refresh");
    const approvals: Parameters<DirectAcpEvents["permission"]>[0][] = [];
    session.on("permission", (request) => { approvals.push(request); });
    await session.start();
    const turn = session.prompt("Edit");
    await expect.poll(() => approvals.length).toBe(2);
    await expect(approvals[0]!.settled).resolves.toBeUndefined();
    expect(approvals[1]!.details?.preview).toBe("git status --short");
    expect(approvals[1]!.details?.subject).toMatchObject({ kind: "execute", command: "git status --short" });
    expect(approvals[1]!.details?.insists).toBeUndefined();
    approvals[0]!.allow();
    approvals[1]!.allow();
    await expect(turn).resolves.toEqual({ stopReason: "end_turn" });
    expect(approvals).toHaveLength(2);
    expect(session.running).toBe(true);
  });

  it.skipIf(process.platform === "win32")("fails when the leader exits and cleans up its owned tool process", async () => {
    const session = create("orphan");
    let ownedChild = 0;
    session.on("text", ({ text }) => { ownedChild = Number(text); });
    try {
      await session.start();
      await expect(session.prompt("Work")).rejects.toThrow();
      expect(ownedChild).toBeGreaterThan(0);
      await session.close();
      await expect.poll(() => {
        try { process.kill(ownedChild, 0); return true; } catch { return false; }
      }).toBe(false);
    } finally {
      await session.close();
      // Only a PID captured by our owned fixture, never a discovered process.
      if (ownedChild > 0) { try { process.kill(ownedChild, "SIGKILL"); } catch { /* already gone */ } }
    }
  });

  it("bounds a stalled handshake and closes a process during startup", async () => {
    const session = create("timeout", 150);
    await expect(session.start()).rejects.toThrow(/time|connection|closed/);
    expect(session.running).toBe(false);
    const closing = create("timeout");
    const started = closing.start();
    await closing.close();
    await expect(started).rejects.toThrow();
  });

  it("keeps the native session behind the existing host lifecycle and distinct key", async () => {
    const host = new DirectAcpHost(() => create());
    const result = await host.spawnAcpSession({ harnessId: "muse", cwd: process.cwd() });
    expect(result.sessionKey).toMatch(/^direct:msp:muse:/);
    expect(result.directSession?.launchSignature).toBe(JSON.stringify(PRESET_HARNESSES.find((preset) => preset.id === "muse")!.nativeCommand));
    expect((await host.statusAcp(result.sessionKey)).parsed.models?.availableModels).toHaveLength(2);
    await expect(host.send(result.sessionKey, "Hello")).resolves.toEqual({ stopReason: "end_turn" });
    await host.closeAll();
    expect(host.isRunning(result.sessionKey)).toBe(false);
  });

  it("invalidates host quota snapshots when an idle source exits unexpectedly", async () => {
    const host = new DirectAcpHost(() => create("usage-idle-exit"));
    let invalidations = 0;
    host.onActivity((event) => { if (event.type === "subscription-usage") invalidations++; });
    try {
      const result = await host.spawnAcpSession({ harnessId: "muse", cwd: process.cwd() });
      await expect.poll(() => host.subscriptionUsage().length).toBe(1);
      const beforeExit = invalidations;
      await expect.poll(() => host.isRunning(result.sessionKey)).toBe(false);
      expect(host.subscriptionUsage()).toEqual([]);
      await expect.poll(() => invalidations).toBeGreaterThan(beforeExit);
    } finally { await host.closeAll(); }
  });
});

it("does not map persistent approvals or resources to unsupported native actions", () => {
  expect(approvalChoices([{ choiceId: "forever", scope: "session", decision: "approvedForSession" }]).allow).toBeUndefined();
  expect(() => museInput([{ type: "resource", resource: { uri: "file:///notes", mimeType: "text/plain", text: "Notes" } }])).toThrow("workspace");
});
