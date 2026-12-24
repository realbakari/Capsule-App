import { useLayoutEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type FollowUps, type Run, type Session } from "@capsule/shared";
import { Composer } from "../features/conversation/Composer";
import { QuoteSelection } from "../features/conversation/QuoteSelection";
import { INSERT_COMMAND_EVENT } from "../lib/keybindings";
import { MAX_PROMPT_STASH_ENTRIES } from "../lib/prompt-stash";
import { ToastProvider } from "../lib/toasts";
import { WorkspaceProvider, useWorkspace } from "../lib/workspace.js";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
async function until(check: () => unknown, detail: string) {
  const deadline = performance.now() + 4000;
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Chat recovery timed out: ${detail}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
async function each(checks: Array<[string, () => Promise<void>]>, failures: string[]) {
  for (const [name, check] of checks) {
    try { await check(); }
    catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
  }
}

/** Queue, retry, steer, first send and stash, through the real provider. */
async function provider(host: HTMLElement, failures: string[]) {
  const original = window.capsule;
  let state!: ReturnType<typeof useWorkspace>;
  function Capture() {
    const workspace = useWorkspace();
    useLayoutEffect(() => { state = workspace; });
    return null;
  }
  const sessions = ["a", "b"].map((id) => ({ id, projectId: "p", title: id, state: "active" })) as Session[];
  const queues = new Map<string, FollowUps>();
  const calls: string[] = [];
  let hold: Promise<void> | undefined, release = () => {};
  const block = () => { hold = new Promise((resolve) => { release = () => { hold = undefined; resolve(); }; }); };
  let refuse = false;
  let deliver: (() => void) | undefined;
  localStorage.clear();
  window.capsule = {
    ...original, isDesktop: true,
    listProjects: async () => [{ id: "p", name: "Fixture", workingDirectory: "/tmp/p" }], listAgents: async () => [{ id: "general", name: "Fixture" }], listSkills: async () => [],
    getStatus: async () => ({ kind: "openclaw", state: "connected" }), getSubsystemStatus: async () => ({}),
    listApprovals: async () => [], listHarnesses: async () => [], listHarnessSessions: async () => [],
    getSettings: async () => ({ ...DEFAULT_CAPSULE_SETTINGS, defaultMode: "chat", defaultAgentId: "general" }),
    listSessions: async () => [...sessions], listLatestRuns: async () => [], listMessagePage: async () => ({ messages: [], hasMore: false }),
    listRunPage: async ({ sessionId }: { sessionId?: string } = {}) => ({ hasMore: false, runs: sessionId === "a"
      ? [{ id: "failed", sessionId: "a", projectId: "p", agentId: "general", status: "failed", prompt: "again", skillId: "review", createdAt: "2026-01-01T00:00:00Z" }] as Run[] : [] }),
    listRunEventPage: async () => ({ events: [], hasMore: false }), listArtifacts: async () => [], listFiles: async () => [], gitStatus: async () => ({ isRepo: false }),
    on: () => () => {},
    getFollowUps: async (id: string) => queues.get(id) ?? { queue: [] },
    updateFollowUps: async (id: string, op: { type: string; id?: string; prompt?: { content: string; skillId?: string } }) => {
      calls.push(`${op.type}:${id}:${op.prompt?.content ?? op.id}${op.prompt?.skillId ? `:${op.prompt.skillId}` : ""}`);
      await hold;
      if (refuse) throw new Error("The queue is full.");
      const queue = queues.get(id)?.queue ?? [];
      const next = op.type === "add" ? [...queue, { ...op.prompt, id: `q${calls.length}`, attachments: [] }]
        : op.type === "replace" ? queue.map((item) => item.id === op.id ? { ...item, ...op.prompt } : item)
        : op.type === "remove" ? queue.filter((item) => item.id !== op.id) : queue;
      queues.set(id, { queue: next } as FollowUps);
      return queues.get(id);
    },
    saveClipboardImage: async () => { await hold; return undefined; },
    steerHarness: async (id: string, text: string) => { calls.push(`steer:${id}:${text}`); await hold; },
    sendMessage: async (input: { content: string }) => { calls.push(`send:${input.content}`); await new Promise<void>((resolve) => { deliver = resolve; }); },
  } as unknown as typeof original;
  const queued = (id: string, content: string) => queues.set(id, { queue: [{ id: `queued-${id}`, content, attachments: [], createdAt: "2026-01-01T00:00:00Z" }] } as unknown as FollowUps);
  const open = async (id: string) => {
    const other = id === "a" ? "b" : "a";
    state.setProjectId("p", other); await until(() => state.sessionId === other, `thread ${other}`);
    state.setProjectId("p", id); await until(() => state.sessionId === id && state.historyLoad.state === "loaded", `thread ${id}`);
    await settle(); calls.length = 0;
  };
  const root = createRoot(host);
  try {
    root.render(<ToastProvider><WorkspaceProvider><Capture /></WorkspaceProvider></ToastProvider>);
    await until(() => state?.ready && state.sessionId, "provider ready");
    await each([
      ["Terminal", async () => {
        const before = state.terminalOpen;
        state.setTerminalOpen(!before);
        await until(() => state.terminalOpen === !before, "the terminal's state did not reach the screen");
        state.setTerminalOpen(before);
      }],
      ["Steering a queued message twice", async () => {
        queued("a", "steer me"); await open("a"); await until(() => state.queue.length === 1, "queue");
        block(); const both = [state.steerQueued("queued-a"), state.steerQueued("queued-a")];
        await settle(); release(); await Promise.all(both);
        assert(calls.filter((call) => call.startsWith("steer:")).length === 1, `the agent was sent ${calls.join()}`);
      }],
      ["Retrying twice", async () => {
        queues.clear(); await open("a"); await until(() => state.runs.length === 1, "failed run");
        state.retryPrompt("again", "failed"); state.retryPrompt("again", "failed");
        await until(() => calls.some((call) => call.startsWith("release:")), "retry");
        state.retryPrompt("again", "failed"); await settle();
        const added = calls.filter((call) => call.startsWith("add:"));
        assert(added.length === 1, `${added.length} copies were queued`);
        assert(added[0] === "add:a:again:review", "the retry lost its skill");
      }],
      ["A reply for another conversation", async () => {
        queues.clear(); queued("a", "one"); queues.set("b", { queue: [] } as unknown as FollowUps);
        await open("a"); await until(() => state.queue.length === 1, "queue");
        block(); state.moveQueued("queued-a", "down");
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        release(); await settle(); await settle();
        assert(state.queue.length === 0, "one conversation's queue shows in another");
      }],
      ["Typing while a queued edit saves", async () => {
        queues.clear(); queued("a", "old"); await open("a"); await until(() => state.queue.length === 1, "queue");
        state.setDraft("mine"); await settle();
        state.editQueued("queued-a"); await until(() => state.queuedEdit, "editing");
        state.setDraft("new"); await settle();
        block(); const saving = state.saveQueuedEdit(); await settle();
        state.setDraft("new and more"); await settle();
        release(); await saving; await settle();
        assert(state.draft === "new and more" && state.queuedEdit, `the composer now holds “${state.draft}”`);
        state.cancelQueuedEdit(); await settle();
        assert((state.draft as string) === "mine", "cancelling did not bring back the draft set aside");
      }],
      ["Leaving a queued edit", async () => {
        queues.clear(); queued("a", "old"); await open("a"); await until(() => state.queue.length === 1, "queue");
        state.editQueued("queued-a"); await until(() => state.queuedEdit, "editing");
        state.setDraft("a careful rewrite"); await settle();
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        assert(state.promptStashes.some((entry) => entry.prompt === "a careful rewrite"), "the edit was lost");
      }],
      ["Editing a second queued message", async () => {
        queues.set("a", { queue: ["one", "two"].map((content) => ({ id: content, content, attachments: [], createdAt: "2026-01-01T00:00:00Z" })) } as unknown as FollowUps);
        await open("a"); await until(() => state.queue.length === 2, "queue");
        state.setDraft("before"); await settle();
        state.editQueued("one"); await until(() => state.queuedEdit?.id === "one", "editing one");
        state.setDraft("one, rewritten"); await settle();
        state.editQueued("one"); await settle();
        assert(state.draft === "one, rewritten", "pressing Edit again threw the edit away");
        state.editQueued("two"); await until(() => state.queuedEdit?.id === "two", "editing two");
        assert(state.promptStashes.some((entry) => entry.prompt === "one, rewritten"), "the first edit was lost");
        state.setDraft("two, rewritten"); await settle();
        state.removeQueued("two"); await until(() => !state.queuedEdit, "edit ended"); await settle();
        assert(!/was sent/.test(state.notice ?? ""), "a removed message was called sent");
        assert(state.promptStashes.some((entry) => entry.prompt === "two, rewritten") && (state.draft as string) === "before", `the composer holds “${state.draft}”`);
        state.setDraft(""); await settle();
      }],
      ["A refused follow-up", async () => {
        queues.clear(); await open("b");
        state.setDraft("first"); await until(() => state.draft === "first", "draft");
        const sending = state.send(); await until(() => deliver, "first message sent"); await settle();
        state.setDraft("refused words"); await until(() => state.draft === "refused words", "second draft");
        refuse = true; block(); const queueing = state.send(); await settle();
        state.setDraft("typed since"); await settle(); release(); await queueing; await settle();
        refuse = false; deliver!(); await sending; await settle(); deliver = undefined;
        assert(state.promptStashes.some((entry) => entry.prompt === "refused words") && (state.draft as string) === "typed since", "the refused message was lost");
        state.setDraft(""); await settle();
      }],
      ["A follow-up while the agent starts", async () => {
        queues.clear(); await open("b");
        state.setDraft("first"); await until(() => state.draft === "first", "draft");
        const sending = state.send(); await until(() => deliver, "first message sent"); await settle();
        state.setDraft("second"); await until(() => state.draft === "second", "second draft");
        await state.send(); await settle();
        const got = calls.filter((call) => /^(add|send):/.test(call)).join();
        deliver!(); await sending; await settle();
        assert(got === "send:first,add:b:second", `got ${got}`);
      }],
      ["Stashing while a screenshot attaches", async () => {
        queues.clear(); await open("a");
        state.setDraft("look at this"); await until(() => state.draft === "look at this", "draft");
        block(); const attaching = state.attachClipboardImage(); await until(() => state.preparingAttachments === 1, "attaching");
        state.stashCurrentPrompt(); await settle();
        const kept = state.draft === "look at this";
        release(); await attaching; await settle();
        assert(kept, "the text went to Stash without its picture");
        state.setDraft(""); await settle();
      }],
      ["A full stash", async () => {
        for (let index = state.promptStashes.length; index < MAX_PROMPT_STASH_ENTRIES; index++) {
          state.setDraft(`prompt ${index}`); await until(() => state.draft === `prompt ${index}`, "draft");
          state.stashCurrentPrompt(); await until(() => state.promptStashes.length === index + 1, "stashed");
        }
        const oldest = state.promptStashes.at(-1)!.id;
        state.setDraft("one more"); await until(() => state.draft === "one more", "draft");
        state.stashCurrentPrompt(); await settle();
        assert(state.promptStashes.some((entry) => entry.id === oldest), "stashing dropped the oldest prompt");
        assert(state.draft === "one more" && /full/.test(state.notice ?? ""), "a full stash was not explained");
      }],
    ], failures);
  } finally { root.unmount(); window.capsule = original; localStorage.clear(); }
}

/** Enter in the composer: an edit that starts with `!`, and an @ search still looking. */
async function composer(host: HTMLElement, base: Record<string, unknown>, failures: string[]) {
  const previous = window.testWorkspace;
  const native = window.capsule;
  window.capsule = { homeDir: "/Users/test", isDesktop: true, getPathForFile: () => "" } as unknown as typeof window.capsule;
  const calls: string[] = [];
  const noop = () => {};
  const mount = async (extra: Record<string, unknown>, initial: string, above?: ReactNode) => {
    function Fixture() {
      const [draft, setDraft] = useState(initial);
      window.testWorkspace = {
        projects: [], sessions: [], events: [], projectRuns: [], messages: [], runs: [], attachments: [], skills: [], harnesses: [], agents: [], approvals: [], pendingApprovals: [], promptStashes: [], queue: [], keyBindings: [],
        settings: { ...DEFAULT_CAPSULE_SETTINGS, sendOnEnter: true }, draftHarnessConfig: { options: {} }, setNotice: noop, setSkillId: noop, setView: noop,
        ...base, busy: false, activeRun: undefined, draft, setDraft, projectId: "context-project", project: { id: "context-project", workingDirectory: "/tmp/Example Project" },
        session: { id: "context-thread", projectId: "context-project", workingDirectory: "/tmp/Example Project" }, sendBlockReason: undefined, skillId: undefined,
        send: async () => { calls.push("send"); return true; }, saveQueuedEdit: async () => { calls.push("save"); return true; },
        cancelQueuedEdit: noop, attachFiles: async () => true,
        ...extra,
        api: { on: () => noop, getPathForFile: () => "", isDesktop: true, platform: "darwin", contextCommand: async () => { calls.push("shell"); return {}; }, runComposerCommand: async () => { calls.push("shell"); return {}; },
          ...(extra.api as object ?? {}) },
      };
      return <>{above}<Composer /></>;
    }
    const root = createRoot(host);
    root.render(<Fixture />); await settle();
    calls.length = 0;
    const field = host.querySelector<HTMLTextAreaElement>("textarea")!;
    field.focus(); field.setSelectionRange(field.value.length, field.value.length);
    field.dispatchEvent(new Event("select", { bubbles: true })); await settle();
    return { root, field, enter: async () => { field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle(); } };
  };
  await each([
    ["Commenting on part of a reply", async () => {
      const thread = document.createElement("div");
      host.before(thread);
      thread.innerHTML = '<div class="msg assistant"><p>Use the weekly average here.</p></div>';
      const { root, field } = await mount({}, "Before", <QuoteSelection scroller={{ current: thread as HTMLDivElement }} />);
      try {
        const text = thread.querySelector("p")!.firstChild!;
        const pick = async () => { document.getSelection()!.setBaseAndExtent(text, 10, text, 20); document.dispatchEvent(new Event("selectionchange")); await settle(); await settle(); };
        const press = async (label: string) => { Array.from(document.querySelectorAll<HTMLButtonElement>(".quote-selection button")).find((button) => button.textContent === label)!.click(); await settle(); };
        await pick();
        await press("Comment");
        const note = document.querySelector<HTMLInputElement>(".quote-selection-note input")!;
        assert(document.activeElement === note, "the comment field did not take the cursor");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(note, "Use the median"); note.dispatchEvent(new Event("input", { bubbles: true })); await settle();
        await press("Add"); await settle();
        assert(field.value === "Before\n\n> weekly average\n\nUse the median\n\n", `the comment became ${JSON.stringify(field.value)}`);
        assert(document.activeElement === field && field.selectionStart === field.value.length, "the cursor did not return to the message after the comment");
        assert(!document.querySelector(".quote-selection"), "the toolbar stayed open");
      } finally { root.unmount(); thread.remove(); }
    }],
    ["Saving a queued edit that starts with !", async () => {
      const { root, enter } = await mount({ queuedEdit: { id: "q" } }, "!important: keep the tests");
      try { await enter(); assert(calls.join() === "save", `Enter did ${calls.join() || "nothing"}`); }
      finally { root.unmount(); }
    }],
    ["Double-clicking Send", async () => {
      let start!: () => void;
      function Starter() {
        const [running, setRunning] = useState(false);
        start = () => setRunning(true);
        window.testWorkspace = { ...window.testWorkspace, activeRun: running ? { id: "run", status: "running", sessionId: "context-thread" } : undefined, stopRun: async () => { calls.push("stop"); }, draft: running ? "" : "hello" };
        return <Composer />;
      }
      const { root } = await mount({}, "hello");
      try {
        root.render(<Starter />); await settle();
        const click = (detail: number) => host.querySelector(".send-btn")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
        start(); await settle();
        assert(host.querySelector(".send-btn.stop"), "Stop did not take Send's place");
        click(2); await settle();
        assert(!calls.includes("stop"), "the second click of a double click on Send stopped the turn");
        await new Promise((resolve) => setTimeout(resolve, 550));
        click(1); await settle();
        assert(calls.includes("stop"), "Stop does not work after the swap");
      } finally { root.unmount(); }
    }],
    ["A command key over a draft", async () => {
      const { root, field } = await mount({ setAsideDraft: () => { calls.push("stash"); return true; } }, "half a thought");
      try {
        window.dispatchEvent(new CustomEvent(INSERT_COMMAND_EVENT, { detail: { text: "/review " } })); await settle();
        assert(calls.join() === "stash" && field.value === "/review ", `the draft was replaced (${calls.join()}, “${field.value}”)`);
      } finally { root.unmount(); }
    }],
    ["Pasting text that brings a picture", async () => {
      const { root, field } = await mount({ attachClipboardImage: async () => { calls.push("image"); return true; } }, "");
      try {
        const paste = async (text: string) => {
          const data = new DataTransfer(); data.setData("text/plain", text); data.items.add(new File(["x"], "image.png", { type: "image/png" }));
          const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
          field.dispatchEvent(event); await settle();
          return event.defaultPrevented;
        };
        assert(!(await paste("Tea\t4\nMilk\t2")) && calls.length === 0, "only the picture was attached");
        assert(await paste("https://example.test/a.png") && calls.join() === "image", "a copied image was not attached");
      } finally { root.unmount(); }
    }],
    ["Shift+Tab with suggestions open", async () => {
      const { root, field } = await mount({ skills: [{ id: "review", name: "Review", status: "installed" }], setTurnMode: () => calls.push("mode") }, "");
      try {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "/");
        field.setSelectionRange(1, 1); field.dispatchEvent(new Event("input", { bubbles: true })); await settle();
        assert(host.querySelector('[role="listbox"]'), "no suggestions opened");
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })); await settle();
        assert(field.value === "/", "Shift+Tab picked a suggestion");
        assert(calls.includes("mode"), "Shift+Tab did not switch Plan");
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "/r");
        field.setSelectionRange(2, 2); field.dispatchEvent(new Event("input", { bubbles: true })); await settle();
        assert(!host.querySelector('[role="listbox"]'), "a menu closed with Escape came back at the next letter");
      } finally { root.unmount(); }
    }],
    ["Enter during an @ search", async () => {
      let find!: (files: unknown[]) => void;
      const { root, field, enter } = await mount({ api: { searchFiles: () => new Promise((resolve) => { find = resolve; }), listFiles: () => new Promise(() => {}) } }, "look at ");
      try {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "look at @read");
        field.setSelectionRange(13, 13);
        field.dispatchEvent(new Event("input", { bubbles: true })); await settle();
        await enter();
        assert(!calls.includes("send"), "Enter sent the half-typed name");
        void find;
      } finally { root.unmount(); }
    }],
  ], failures);
  window.testWorkspace = previous;
  window.capsule = native;
}

export async function runChatRecoveryRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const failures: string[] = [];
  await provider(host, failures);
  await composer(host, base, failures);
  if (failures.length) throw new Error(`Chat recovery: ${failures.join(" | ")}`);
}
