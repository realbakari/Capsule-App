import { useState } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type ApprovalRequest, type ChatMessage, type Run, type Session } from "@capsule/shared";
import { Composer } from "../features/conversation/Composer";
import { SideChatPane } from "../features/side-chat/SideChatPane";
import { SideChatWatch } from "../features/side-chat/use-side-chat";
import { Toasts } from "../features/toasts/Toasts";
import { sideChatsFor } from "../lib/side-chats";
import { ToastProvider } from "../lib/toasts";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(`Side chat: ${message}`); }
async function until(check: () => unknown, detail: string) {
  const deadline = performance.now() + 4000;
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Side chat timed out: ${detail}\n${document.body.textContent?.slice(0, 600)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
function fill(element: HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}
const press = (target: EventTarget, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

/** A question asked beside a conversation: it never reaches the main one, and is never lost. */
export async function runSideChatRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const container = host.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const previous = window.testWorkspace;
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const emit = (channel: string, payload: unknown) => listeners.get(channel)?.forEach((listener) => listener(payload));
  const side = { id: "side-1", projectId: "context-project", title: "Side chat", agentId: "claude", mode: "chat", temporary: true, origin: { kind: "side", sessionId: "context-thread" } } as unknown as Session;
  const sent: Array<{ sessionId: string; content: string }> = [];
  const mainSends: string[] = [];
  const ended: string[] = [];
  let refuse = false;
  let started: Session | undefined;
  const run = (id: string, status: Run["status"]) => ({ id, sessionId: side.id, status, prompt: "", createdAt: "2026-12-24T10:00:00Z", updatedAt: new Date().toISOString() }) as unknown as Run;
  const api = {
    ...base.api as object, isDesktop: true,
    on: (channel: string, listener: (payload: unknown) => void) => {
      const set = listeners.get(channel) ?? new Set(); set.add(listener); listeners.set(channel, set);
      return () => { set.delete(listener); };
    },
    getSideChat: async () => started,
    startSideChat: async () => { started = side; return side; },
    endSideChat: async (id: string) => { ended.push(id); started = undefined; },
    listMessages: async () => [], listRunPage: async () => ({ runs: [], hasMore: false }), listRunEventPage: async () => ({ events: [], hasMore: false }),
    sendMessage: async (input: { sessionId: string; content: string }) => {
      if (refuse) throw new Error("The agent is signed out.");
      sent.push(input);
      const id = `side-run-${sent.length}`;
      return { run: run(id, "running"), userMessage: { id: `side-user-${sent.length}`, sessionId: side.id, runId: id, role: "user", content: input.content, createdAt: "2026-12-24T10:00:00Z" } as ChatMessage };
    },
  };
  const store = sideChatsFor(api as never);
  const session = { id: "context-thread", projectId: "context-project", harnessId: "claude", workingDirectory: "/tmp/Example Project" };
  let patch: Record<string, unknown> = {};
  let draftOf = "";
  function Fixture() {
    const [draft, setDraft] = useState("");
    draftOf = draft;
    window.testWorkspace = {
      ...base, api, session, sessions: [session], approvals: [] as ApprovalRequest[], settings: DEFAULT_CAPSULE_SETTINGS, stoppingRunIds: [],
      messages: [{ id: "m", sessionId: "context-thread", role: "user", content: "Fix it", createdAt: "2026-12-24T09:00:00Z" }],
      activeRun: { id: "main-run", sessionId: "context-thread", status: "running" }, draft, setDraft,
      send: async () => { mainSends.push(draft); }, openInspector: () => undefined, setNotice: () => undefined,
      inspectorOpen: true, inspectorTab: "side", ...patch,
    };
    return <ToastProvider><Toasts /><SideChatWatch /><Composer /><SideChatPane /></ToastProvider>;
  }
  const render = async (next: Record<string, unknown> = {}) => { patch = { ...patch, ...next }; root.render(<Fixture key={undefined} />); await settle(); };
  const field = () => container.querySelector<HTMLTextAreaElement>(".side-chat-field")!;
  const composer = () => container.querySelector<HTMLTextAreaElement>("textarea.composer-field")!;
  const pane = () => container.querySelector<HTMLElement>(".side-chat")!.textContent ?? "";
  const toasts = () => Array.from(container.querySelectorAll(".toast:not(.is-leaving)")).map((toast) => toast.textContent ?? "");
  const control = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>(".side-chat button")).find((item) => item.textContent === label || item.getAttribute("aria-label") === label);
  try {
    await render();
    await until(() => pane().includes("Ask without interrupting"), "the empty side chat");

    // From the main field, while its agent works.
    fill(composer(), "/btw why twice?"); await settle();
    press(composer(), "Enter");
    await until(() => sent.length === 1, "/btw sent to the side chat");
    assert(sent[0]!.sessionId === "side-1" && sent[0]!.content === "why twice?", "/btw reached the wrong conversation or kept its command");
    assert(mainSends.length === 0 && draftOf === "", "/btw was also sent to the main conversation, or stayed in its field");
    await until(() => control("Stop answering"), "a working side chat can be stopped");
    assert(!control("Keep") || control("Keep")!.disabled, "Keep was offered while the answer was still arriving");

    // A second question waits its turn rather than being sent into the first.
    fill(field(), "and then?"); await settle(); press(field(), "Enter"); await settle();
    assert(sent.length === 1 && field().value === "and then?", "a follow-up was sent, or lost, while the first was being answered");

    // The panel shows something else: the answer is announced, and opening it clears the note.
    await render({ inspectorTab: "changes" });
    emit("message", { id: "side-answer", sessionId: "side-1", runId: "side-run-1", role: "assistant", content: "Once per file.", createdAt: "2026-12-24T10:00:05Z" });
    emit("run", { ...run("side-run-1", "completed"), completedAt: "2026-12-24T10:00:05Z" });
    await until(() => toasts().some((text) => text.includes("Answered in the side chat")), "the answer announced");
    await render({ inspectorTab: "side" });
    await until(() => toasts().length === 0, "the note cleared by opening the side chat");
    assert(pane().includes("Once per file."), "the answer is missing");
    control("Quote in the main conversation")!.click(); await settle();
    assert(draftOf.includes("> Once per file."), "quoting an answer did not reach the main field");

    // Nothing typed is lost when it cannot be sent.
    refuse = true;
    press(field(), "Enter");
    await until(() => pane().includes("The agent is signed out."), "why it was not sent");
    assert(field().value === "and then?", "a question that failed to send was lost");
    refuse = false;

    control("Start over")!.click();
    await until(() => ended[0] === "side-1" && pane().includes("Ask without interrupting"), "a fresh side chat");
    assert(store.get("context-thread").side === undefined, "the closed side chat is still held");

    // A device that may only read is not offered a field.
    await render({ api: { ...api, isDesktop: false, remoteMode: "viewer" } });
    assert(!field(), "a read-only device was offered the side chat field");
  } finally {
    root.unmount(); container.remove(); window.testWorkspace = previous;
  }
}
