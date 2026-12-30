import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type ApprovalRequest, type Run, type Session } from "@capsule/shared";
import { ChannelsProvider } from "../features/channels/Channels";
import { BackgroundActivity } from "../features/triage/BackgroundActivity";
import { Toasts } from "../features/toasts/Toasts";
import { ToastProvider } from "../lib/toasts";
import { assert, until } from "./control-harness";

/** A run first seen already settled is news only if it settled after the window opened. */
const later = () => new Date(Date.now() + 1000).toISOString();
const toastTexts = (container: HTMLElement) => Array.from(container.querySelectorAll(".toast:not(.is-leaving)")).map((toast) => toast.textContent ?? "");

/** Another thread's news reaches the window as a toast, and only when the policy says so. */
export async function runNoticeRegressions(host: HTMLElement) {
  const container = host.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const previous = window.testWorkspace;
  const openChannel = localStorage.getItem("capsule.channel");
  localStorage.setItem("capsule.channel", "c");
  const sessions = [
    { id: "open", title: "Open thread", projectId: "p", state: "active" },
    { id: "other", title: "Login fix", projectId: "p", state: "active" },
  ] as Session[];
  let opened: string | undefined, view: string | undefined;
  let queued = false;
  const stateListeners = new Set<(payload: unknown) => void>();
  const base = {
    api: { getFollowUps: async () => ({ queue: queued ? [{}] : [] }), on: (channel: string, listener: (payload: unknown) => void) => { if (channel === "state") stateListeners.add(listener); return () => { stateListeners.delete(listener); }; }, listChannels: async () => [{ channel: { id: "c", name: "launch", members: [{ sessionId: "other", name: "codex", projectId: "p", harnessId: "codex", readTo: 0 }] } }] },
    approvals: [] as ApprovalRequest[],
    projectRuns: [{ id: "r1", sessionId: "other", status: "running" }, { id: "r2", sessionId: "open", status: "running" }] as Run[],
    sessions,
    sessionId: "open",
    view: "chat",
    settings: DEFAULT_CAPSULE_SETTINGS,
    setProjectId: (_project: string, session?: string) => { opened = session; },
    setView: (next: string) => { view = next; },
  };
  let state = base;
  // Each render commits before the next, as separate workspace updates do.
  const render = async (patch: Partial<typeof base>) => {
    state = { ...state, ...patch };
    window.testWorkspace = state;
    root.render(<ToastProvider><ChannelsProvider><Toasts /><BackgroundActivity /></ChannelsProvider></ToastProvider>);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  };
  try {
    assert(document.hasFocus(), "Notice regressions need a focused document");
    await render({});
    await render({ projectRuns: [{ id: "r1", sessionId: "other", status: "completed" }, { id: "r2", sessionId: "open", status: "running" }] as Run[] });
    await until(() => toastTexts(container).some((text) => text.includes("“Login fix” finished")), "finished toast");
    await until(() => toastTexts(container).length === 1, "one toast");
    const first = container.querySelector(".toast");
    queued = true;
    await render({ projectRuns: [{ id: "r0", sessionId: "other", status: "completed", completedAt: later() }, { id: "r1", sessionId: "other", status: "completed" }, { id: "r2", sessionId: "open", status: "running" }] as Run[] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert(toastTexts(container).length === 1 && container.querySelector(".toast") === first, "A turn with another message queued behind it said it finished");
    queued = false;
    container.querySelector<HTMLButtonElement>(".toast-action")!.click();
    assert(opened === "other", "Open on a toast did not open its thread");

    await render({ projectRuns: [{ id: "r1", sessionId: "other", status: "completed" }, { id: "r2", sessionId: "open", status: "failed", error: "Tests failed" }] as Run[] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Counting toasts on their way out too: one shown and swept away is still a flash about the thread you are reading.
    assert(!Array.from(container.querySelectorAll(".toast")).some((toast) => toast.textContent?.includes("Open thread")), "The thread on screen got a toast about itself");

    await render({ projectRuns: [{ id: "r3", sessionId: "other", status: "failed", completedAt: later(), error: "npm test exited with code 1\nat …" }, { id: "r2", sessionId: "open", status: "failed" }] as Run[] });
    await until(() => toastTexts(container).some((text) => text.includes("“Login fix” failed") && text.includes("npm test exited with code 1")), "failure toast with its reason");

    await render({ approvals: [{ id: "a1", runId: "r4", sessionId: "other", agentId: "x", agentName: "Agent", action: "run", target: "make", reason: "", status: "pending", createdAt: later(), details: { questions: [{ question: "Which branch?" }] } } as unknown as ApprovalRequest] });
    await until(() => toastTexts(container).some((text) => text.includes("“Login fix” has a question") && text.includes("Which branch?")), "question toast");

    for (const listener of stateListeners) listener({ command: "long-command", sessionId: "other", detail: "make build has run for 30 seconds without approval" });
    await until(() => toastTexts(container).some((text) => text.includes("is running a long command")), "long-command toast");

    // Opening the thread reads its news.
    await render({ sessionId: "other" });
    await until(() => !toastTexts(container).some((text) => text.includes("Login fix")), "toast dismissed on open");

    await render({ sessionId: "open", settings: { ...DEFAULT_CAPSULE_SETTINGS, inAppNotifications: false }, projectRuns: [{ id: "r5", sessionId: "other", status: "completed", completedAt: later() }] as Run[] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert(toastTexts(container).length === 0, "A toast showed with in-app notifications off");
    const announced = () => container.querySelector("[data-background-announcer]")?.textContent ?? "";
    assert(announced().includes("“Login fix” finished"), "With in-app notifications off, a screen reader heard nothing about another thread");
    const snoozed = sessions.map((entry) => entry.id === "other" ? { ...entry, title: "Snoozed fix", snoozedUntil: new Date(Date.now() + 3_600_000).toISOString() } : entry);
    await render({ sessions: snoozed, projectRuns: [{ id: "r7", sessionId: "other", status: "completed", completedAt: later() }] as Run[] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert(!announced().includes("Snoozed fix"), "A snoozed thread was announced");
    await render({ sessions, projectRuns: [{ id: "r8", sessionId: "open", status: "completed", completedAt: later() }] as Run[] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert(!announced().includes("Open thread"), "The background announcer spoke for the thread on screen");

    // What an agent writes in a channel arrives as a bubble, whichever project it works in, and opens its thread.
    const said = { channelId: "c", channel: "launch", thread: 4, from: "codex", sessionId: "elsewhere", harnessId: "codex", text: "Both tests pass.", asks: false };
    const hear = (more = {}) => { for (const listener of stateListeners) listener({ command: "teams-updated", said: { ...said, ...more } }); };
    await render({ settings: DEFAULT_CAPSULE_SETTINGS });
    hear();
    const bubble = await until(() => container.querySelector<HTMLButtonElement>(".toast-said:not(.is-leaving) .toast-bubble"), "The message has no bubble");
    assert(bubble.textContent === "codex in #launchBoth tests pass.", `The bubble says ${bubble.textContent}`);
    hear({ asks: true, text: "Which store?" });
    await until(() => container.querySelectorAll(".toast-said:not(.is-leaving)").length === 1 && container.querySelector(".toast-who [data-asks]")?.textContent === "asks you in #launch", "An agent's next message did not take the place of its last");
    container.querySelector<HTMLButtonElement>(".toast-said:not(.is-leaving) .toast-bubble")!.click();
    await until(() => !container.querySelector(".toast-said:not(.is-leaving)") && view === "channels", "The bubble did not open its channel");
    await render({ view: "channels" });
    hear({ sessionId: "other" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert(!container.querySelector(".toast-said:not(.is-leaving)"), "A message in the channel on screen got a bubble");
    await render({ view: "chat", settings: { ...DEFAULT_CAPSULE_SETTINGS, inAppNotifications: false } });

    // Two threads can settle in one update, as after a reconnect; both are read.
    const pair = [...sessions, { ...sessions[1]!, id: "third", title: "Signup fix" }];
    await render({ sessions: pair, projectRuns: [{ id: "r9", sessionId: "other", status: "completed", completedAt: later() }, { id: "r10", sessionId: "third", status: "completed", completedAt: later() }] as Run[] });
    await until(() => announced().includes("“Login fix” finished") && announced().includes("“Signup fix” finished"), "both threads announced");
    await render({ projectRuns: [{ id: "r11", sessionId: "third", status: "failed", completedAt: later() }] as Run[] });
    await until(() => announced().includes("“Signup fix” failed"), "the next announcement");
    assert(!announced().includes("finished"), `Old news was read again: ${announced()}`);

    // "Only in the app" turns every desktop notification off; toasts stay.
    await render({ settings: { ...DEFAULT_CAPSULE_SETTINGS, notifyRunComplete: false, notifyApprovals: false, notifyLongCommands: false }, projectRuns: [{ id: "r6", sessionId: "other", status: "completed", completedAt: later() }] as Run[] });
    await until(() => toastTexts(container).some((text) => text.includes("“Login fix” finished")), "toast with desktop notifications off");

    // The channel on screen shows its agents' work, so a pop-up would say it twice. Another page does not show it.
    const failed = (id: string) => [{ id, sessionId: "other", status: "failed", completedAt: later(), error: "Channel turn failed" }] as Run[];
    const told = () => Array.from(container.querySelectorAll(".toast")).some((toast) => toast.textContent?.includes("Channel turn failed"));
    await render({ view: "channels" });
    await render({ projectRuns: failed("r12") });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert(!told(), "A pop-up repeated what the channel on screen shows");
    await render({ view: "board" });
    await render({ projectRuns: failed("r13") });
    await until(told, "a pop-up for an agent whose channel is not on screen");
  } finally {
    root.unmount();
    container.remove();
    window.testWorkspace = previous;
    if (openChannel === null) localStorage.removeItem("capsule.channel"); else localStorage.setItem("capsule.channel", openChannel);
  }
}
