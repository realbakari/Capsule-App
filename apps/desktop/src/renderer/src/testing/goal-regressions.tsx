import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type SessionGoal } from "@capsule/shared";
import { Composer } from "../features/conversation/Composer";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(`Goal: ${message}`); }
const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** The goal over the message field: what it says in each state, and what can be done from it. */
export async function runGoalRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const container = host.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const previous = window.testWorkspace;
  const cleared: string[] = [], commands: string[] = [], notices: string[] = [];
  const count: Record<"stops" | "sends", number> = { stops: 0, sends: 0 };
  const now = { draft: "" };
  let put: (text: string) => void = () => undefined;
  const api = { ...base.api as object, isDesktop: true, clearSessionGoal: async (id: string) => { cleared.push(id); } };
  const goal = (fields: Partial<SessionGoal>): SessionGoal => ({ objective: "Every date test passes in every time zone", status: "active", setAt: "a", updatedAt: "a", ...fields });
  let patch: Record<string, unknown> = {};
  function Fixture() {
    const [draft, setDraft] = useState("");
    now.draft = draft; put = setDraft;
    window.testWorkspace = {
      ...base, api, settings: DEFAULT_CAPSULE_SETTINGS, status: { kind: "mock" }, stoppingRunIds: [], draft, setDraft,
      send: async () => { count.sends += 1; }, stopRun: async () => { count.stops += 1; }, resumeGoal: async () => { commands.push("resume"); }, setNotice: (text: string) => { notices.push(text); }, ...patch,
    };
    return <Composer />;
  }
  const show = async (value: SessionGoal | undefined, working = false) => {
    patch = { session: { id: "context-thread", projectId: "context-project", harnessId: "claude", workingDirectory: "/tmp/Example Project", goal: value }, activeRun: working ? { id: "r", sessionId: "context-thread", status: "running" } : undefined };
    root.render(<Fixture />); await settle();
  };
  /** Read afresh, so a check cannot be settled by an earlier one. */
  const at = <K extends "stops" | "sends">(key: K) => count[key];
  const text = () => now.draft;
  const row = () => container.querySelector<HTMLElement>(".goal-row");
  const action = (name: string) => Array.from(container.querySelectorAll<HTMLButtonElement>(".goal-action, .goal-clear")).find((button) => (button.textContent || button.getAttribute("aria-label")) === name);
  const enter = async (text: string) => { put(text); await settle(); container.querySelector("textarea.composer-field")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle(); };
  try {
    await show(undefined);
    assert(!row(), "a conversation without one shows a row");
    await show(goal({ checks: 1, lastCheck: "2 tests still fail" }), true);
    assert(row()!.textContent!.startsWith("Working toward") && row()!.textContent!.includes("1 check"), `working reads ${row()!.textContent}`);
    assert(!action("Resume") && !action("Edit"), "a goal being worked on offers Resume or Edit");
    assert(!row()!.textContent!.includes("2 tests still fail"), "the last check shows before it is opened");
    container.querySelector<HTMLButtonElement>(".goal-toggle")!.click(); await settle();
    assert(row()!.textContent!.includes("2 tests still fail"), "opening it does not show the last check");
    container.querySelector<HTMLButtonElement>(".goal-toggle")!.click(); await settle();
    // Capsule quit during the turn: nothing works on it, so it must not say so.
    await show(goal({}));
    assert(row()!.textContent!.startsWith("Paused"), "a goal with no turn still says it is working");
    action("Resume")!.click(); await settle();
    assert(commands.join() === "resume", "Resume did not resume");
    action("Edit")!.click(); await settle();
    assert(text() === "/goal Every date test passes in every time zone", "Edit did not bring the goal back to the message field");
    action("Clear the goal")!.click(); await settle();
    assert(cleared.join() === "context-thread", "Clear did not clear");
    await show(goal({ status: "blocked", lastCheck: "The server is gone." }));
    assert(row()!.textContent!.includes("The server is gone."), "a blocked goal hides why");
    await show(goal({ status: "complete", lastCheck: "All 48 tests pass." }));
    assert(row()!.textContent!.startsWith("Goal met") && !action("Resume"), "a met goal is not shown as done");
    await show(goal({ forget: true }));
    assert(!row(), "a cleared goal is still shown");
    // Actions typed as commands act here and never reach the agent.
    await show(goal({}), true);
    await enter("/goal pause"); assert(at("stops") === 1 && text() === "", "/goal pause did not stop the turn");
    await enter("/goal clear"); assert(cleared.length === 2, "/goal clear did not clear");
    await enter("/goal "); assert(notices.at(-1)?.includes("Say what to reach") && text().trim() === "/goal", "/goal alone was not explained");
    assert(at("sends") === 0, "an action was sent as a message");
    await enter("/goal the tests pass"); assert(at("sends") === 1, "a goal was not sent");
    // Someone who can only read sees it, and can change nothing.
    patch = { ...patch, api: { ...api, isDesktop: false, remoteMode: "read" }, session: { ...(patch.session as object), goal: goal({ status: "paused" }) }, activeRun: undefined };
    root.render(<Fixture />); await settle();
    assert(row() && !action("Resume") && !action("Clear the goal"), "a read-only viewer can change the goal");
  } finally { root.unmount(); container.remove(); window.testWorkspace = previous; }
}
