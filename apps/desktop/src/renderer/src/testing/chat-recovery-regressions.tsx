import { useLayoutEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type FollowUps, type Run, type Session } from "@capsule/shared";
import { Composer } from "../features/conversation/Composer";
import { QuoteSelection } from "../features/conversation/QuoteSelection";
import { INSERT_COMMAND_EVENT } from "../lib/keybindings";
import { MAX_PROMPT_STASH_ENTRIES } from "../lib/prompt-stash";
import { ToastProvider } from "../lib/toasts";
import { WorkspaceProvider } from "../lib/workspace.js";
import { useRealWorkspace as useWorkspace } from "./real-workspace";
import { assert, each, fill, settle, until } from "./control-harness";

/** Queue, retry, steer, first send and stash, through the real provider. */
async function provider(host: HTMLElement, failures: string[]) {
  const original = window.capsule;
  let state!: ReturnType<typeof useWorkspace>;
  function Capture() {
    const workspace = useWorkspace();
    useLayoutEffect(() => { state = workspace; });
    return null;
  }
  const sessions = [...["a", "b"].map((id) => ({ id, projectId: "p", title: id, state: "active" })),
    { id: "direct", projectId: "p", title: "direct", state: "active", mode: "code", openclawSessionKey: "direct:fixture" }] as Session[];
  const queues = new Map<string, FollowUps>();
  const calls: string[] = [];
  let hold: Promise<void> | undefined, release = () => {};
  const block = () => { hold = new Promise((resolve) => { release = () => { hold = undefined; resolve(); }; }); };
  let refuse = false, refuseSend = false;
  let flushes = 0;
  let deliver: (() => void) | undefined;
  localStorage.clear();
  window.capsule = {
    ...original, isDesktop: true,
    listProjects: async () => [{ id: "p", name: "Fixture", workingDirectory: "/tmp/p" }], listAgents: async () => [{ id: "general", name: "Fixture" }], listSkills: async () => [],
    getStatus: async () => ({ kind: "openclaw", state: "connected" }),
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
    validateAttachments: async (files: Array<{ name: string; path: string }>) => { await hold; return files.map((file) => ({ ...file, size: 1, ...(file.path.endsWith(".png") ? { mimeType: "image/png", thumbnail: "data:image/png;base64,AAAA" } : {}) })); },
    flushStorage: async () => { flushes += 1; },
    steerHarness: async (id: string, text: string) => { calls.push(`steer:${id}:${text}`); await hold; },
    sendMessage: async (input: { content: string }) => { calls.push(`send:${input.content}`); if (refuseSend) throw new Error("The agent did not start."); await new Promise<void>((resolve) => { deliver = resolve; }); },
  } as unknown as typeof original;
  const queued = (id: string, content: string, files: string[] = []) => queues.set(id, { queue: [{ id: `queued-${id}`, content, attachments: files.map((name) => ({ name, path: `/tmp/${name}`, size: 1 })), createdAt: "2026-01-01T00:00:00Z" }] } as unknown as FollowUps);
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
      ["Sending only a skill, and failing", async () => {
        queues.clear(); await open("a"); refuseSend = true;
        try {
          state.setDraft(""); state.setSkillId("review"); await settle();
          await state.send(); await settle();
          assert(calls.some((call) => call.startsWith("send:Use the ")), `nothing was sent: ${calls.join()}`);
          assert(state.draft === "" && state.skillId === "review", `the message box now holds “${state.draft}”`);
        } finally { refuseSend = false; state.setSkillId(undefined); await settle(); }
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
      ["Leaving while a file attaches", async () => {
        queues.clear(); await open("a"); state.setDraft("look at this"); await settle();
        block(); const attaching = state.attachFiles(["/tmp/notes.txt"]); await until(() => state.preparingAttachments === 1, "attaching");
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        state.setDraft("something else"); await settle();
        assert(state.preparingAttachments === 0, "another conversation waits for the file");
        release(); assert(await attaching, "the file was dropped"); await settle();
        assert(state.attachments.length === 0 && (state.draft as string) === "something else", "the file landed in the open conversation");
        state.setDraft(""); await settle();
        state.setProjectId("p", "a"); await until(() => state.sessionId === "a", "thread a"); await settle();
        assert(state.attachments[0]?.path === "/tmp/notes.txt" && state.draft === "look at this", `the draft holds “${state.draft}” and ${state.attachments.length} files`);
        state.removeAttachment("/tmp/notes.txt"); state.setDraft(""); await settle();
      }],
      ["Coming back while a file attaches", async () => {
        await open("a");
        block(); const attaching = state.attachFiles(["/tmp/notes.txt"]); await until(() => state.preparingAttachments === 1, "attaching");
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        state.setProjectId("p", "a"); await until(() => state.sessionId === "a", "thread a"); await settle();
        assert(state.preparingAttachments === 1, "the conversation forgot the file it is waiting for");
        release(); await attaching; await settle();
        assert(state.attachments.length === 1, "the file did not reach the composer");
        state.removeAttachment("/tmp/notes.txt"); await settle();
      }],
      ["Text a failed action gives back", async () => {
        await open("a"); const { giveBackText } = state;
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        giveBackText({ prompt: "!make", attachments: [] }); await settle();
        assert(state.draft === "", "it landed in the open conversation");
        state.setProjectId("p", "a"); await until(() => state.sessionId === "a", "thread a"); await settle();
        assert((state.draft as string) === "!make", `the draft holds “${state.draft}”`);
        giveBackText({ prompt: "!test", attachments: [] }); await settle();
        assert((state.draft as string) === "!make" && state.promptStashes.some((entry) => entry.prompt === "!test"), "it replaced what was typed since");
        state.setDraft(""); await settle();
      }],
      ["A picture in a draft", async () => {
        await open("a"); state.setDraft("look"); assert(await state.attachFiles(["/tmp/shot.png"]), "the picture did not attach"); await settle();
        assert(state.attachments[0]?.thumbnail, "it has no preview");
        const saved = Object.values({ ...localStorage }).join();
        assert(saved.includes("/tmp/shot.png") && !saved.includes("base64"), "the draft was saved without its picture, or with the preview in it");
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        state.setProjectId("p", "a"); await until(() => state.sessionId === "a", "thread a");
        await until(() => state.attachments[0]?.thumbnail, "the preview came back");
        state.removeAttachment("/tmp/shot.png"); state.setDraft(""); await settle();
      }],
      ["Quitting with a queued edit open", async () => {
        queues.clear(); queued("a", "old"); await open("a"); await until(() => state.queue.length === 1, "queue");
        const saved = () => Object.entries({ ...localStorage }).filter(([key]) => key.startsWith("capsule.queuedEdit.v1:"));
        state.editQueued("queued-a"); await until(() => state.queuedEdit, "editing");
        assert(saved().length === 0, "an unchanged message was kept as an edit");
        state.setDraft("half a rewrite"); await settle(); window.dispatchEvent(new Event("pagehide"));
        const [entry] = saved();
        assert(entry?.[1].includes("half a rewrite"), "the edit was not saved");
        state.cancelQueuedEdit(); await settle();
        assert(saved().length === 0, "a cancelled edit would come back");
        await until(() => flushes > 0, "saved drafts were put on disk");
        root.render(null); await settle();
        localStorage.setItem(entry![0], entry![1]);
        root.render(<ToastProvider><WorkspaceProvider key="again"><Capture /></WorkspaceProvider></ToastProvider>);
        await until(() => state.promptStashes.some((item) => item.prompt === "half a rewrite"), "the edit came back in Stash");
        assert(saved().length === 0, "the edit would come back twice");
        await until(() => state.ready && state.sessionId, "provider ready again"); queues.clear();
      }],
      ["Updating a queued message while a file attaches", async () => {
        queues.clear(); queued("a", "old"); await open("a"); await until(() => state.queue.length === 1, "queue");
        state.editQueued("queued-a"); await until(() => state.queuedEdit, "editing");
        state.setDraft("see the file"); await settle();
        block(); const attaching = state.attachFiles(["/tmp/notes.txt"]); await until(() => state.preparingAttachments === 1, "attaching");
        const saved = await state.saveQueuedEdit(); await settle();
        assert(!saved && state.queuedEdit && !calls.some((call) => call.startsWith("replace:")), "the message was updated without its file");
        release(); await attaching; await settle();
        assert(await state.saveQueuedEdit(), "the message could not be updated once the file was ready"); await settle();
        block(); const next = state.attachFiles(["/tmp/other.txt"]); await until(() => state.preparingAttachments === 1, "attaching to the draft");
        state.editQueued("queued-a"); await settle();
        assert(!state.queuedEdit, "a file meant for the draft would land in the queued message");
        release(); await next; await settle();
        state.removeAttachment("/tmp/other.txt"); state.setNotice(undefined); await settle();
      }],
      ["Files that take different times to attach", async () => {
        queues.clear(); await open("a");
        block(); const slow = state.attachFiles(["/tmp/first.txt"]); await settle();
        const finish = release; hold = undefined;
        await state.attachFiles(["/tmp/second.txt"]); finish(); await slow; await settle();
        const order = state.attachments.map((file) => file.name).join();
        for (const file of state.attachments) state.removeAttachment(file.path); await settle();
        assert(order === "first.txt,second.txt", `they are in the order ${order}`);
      }],
      ["Files that take different times to attach for an agent with size limits", async () => {
        queues.clear(); await open("direct");
        block(); const slow = state.attachFiles(["/tmp/first.txt"]); await settle();
        const finish = release; hold = undefined;
        await state.attachFiles(["/tmp/second.txt"]); finish(); await slow; await settle();
        const order = state.attachments.map((file) => file.name).join();
        for (const file of state.attachments) state.removeAttachment(file.path); await settle();
        assert(order === "first.txt,second.txt", `they are in the order ${order}`);
      }],
      ["Leaving a queued edit that added a file", async () => {
        queues.clear(); queued("direct", "see the file"); await open("direct"); await until(() => state.queue.length === 1, "queue");
        state.editQueued("queued-direct"); await until(() => state.queuedEdit, "editing");
        await state.attachFiles(["/tmp/added.txt"]); await settle();
        const untouched = state.queue[0]!.attachments.length === 0;
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        const kept = state.promptStashes.some((entry) => entry.attachments.some((file) => file.name === "added.txt"));
        assert(untouched && kept, untouched ? "the added file was lost" : "the queued message changed before it was saved");
      }],
      ["Leaving a queued edit that swapped a file", async () => {
        queues.clear(); queued("a", "see the file", ["old.txt"]); await open("a"); await until(() => state.queue.length === 1, "queue");
        state.editQueued("queued-a"); await until(() => state.queuedEdit, "editing"); await settle();
        state.removeAttachment("/tmp/old.txt"); await settle();
        await state.attachFiles(["/tmp/new.txt"]); await settle();
        state.setProjectId("p", "b"); await until(() => state.sessionId === "b", "thread b"); await settle();
        assert(state.promptStashes.some((entry) => entry.attachments.some((file) => file.name === "new.txt")), "the swapped file was lost");
      }],
      ["Typing on while the agent starts", async () => {
        queues.clear(); await open("b"); deliver = undefined;
        let start!: () => void;
        const api = window.capsule as unknown as Record<string, unknown>;
        api.spawnHarness = () => new Promise<void>((resolve) => { start = resolve; });
        api.setHarnessOption = async () => {};
        state.setDraftHarnessConfig({ model: "fast", options: {} }); state.setDraft("the message"); await settle();
        const kept = () => Object.entries({ ...localStorage }).filter(([key, value]) => key.startsWith("capsule.unsent.") && value.includes("the message"));
        const sending = state.send(); await until(() => start, "agent starting"); await settle();
        const left = state.draft;
        assert(kept().length === 1, "closing Capsule now would lose the message");
        state.setDraft("the next one"); await settle();
        start(); await until(() => deliver, "sent"); deliver!(); await sending; await settle(); deliver = undefined;
        assert(left === "" && (state.draft as string) === "the next one", `the composer held “${left}”, then “${state.draft}”`);
        assert(kept().length === 0, "a sent message would come back");
        state.setDraft(""); await settle();
      }],
      ["The agent not starting", async () => {
        queues.clear(); await open("b");
        const api = window.capsule as unknown as Record<string, unknown>;
        api.spawnHarness = async () => { throw new Error("The agent did not start."); };
        state.setDraftHarnessConfig({ model: "fast", options: {} }); state.setDraft("the message"); await settle();
        await state.send(); await settle();
        const back = state.draft;
        state.setDraftHarnessConfig({ options: {} }); state.setDraft(""); state.setNotice(undefined); await settle();
        assert(back === "the message", `the composer holds “${back}”`);
      }],
      ["Capsule closing before the agent had a message", async () => {
        await open("b"); root.render(null); await settle();
        localStorage.setItem("capsule.unsent.v1:p:b", JSON.stringify({ prompt: "almost sent", attachments: [] }));
        root.render(<ToastProvider><WorkspaceProvider key="reopened"><Capture /></WorkspaceProvider></ToastProvider>); await settle();
        await until(() => state.ready && state.sessionId, "provider ready"); await open("b");
        assert(state.draft === "almost sent", `the composer holds “${state.draft}”`);
        assert(!Object.keys({ ...localStorage }).some((key) => key.startsWith("capsule.unsent.") && localStorage.getItem(key)!.includes("almost")), "it would come back twice");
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
      const sent: string[] = [];
      const { root, field } = await mount({ sendPrompt: async (text: string) => { sent.push(text); return true; } }, "Before", <QuoteSelection scroller={{ current: thread as HTMLDivElement }} />);
      try {
        const text = thread.querySelector("p")!.firstChild!;
        const pick = async () => { document.getSelection()!.setBaseAndExtent(text, 10, text, 20); document.dispatchEvent(new Event("selectionchange")); await settle(); await settle(); };
        const press = async (label: string) => { Array.from(document.querySelectorAll<HTMLButtonElement>(".quote-selection button")).find((button) => button.textContent === label)!.click(); await settle(); };
        await pick();
        await press("Comment");
        const note = document.querySelector<HTMLInputElement>(".quote-selection-note input")!;
        await until(() => document.activeElement === note, "the comment field did not take the cursor");
        fill(note, "Use the median"); await settle();
        note.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true })); await settle();
        assert(sent.join() === "> weekly average\n\nComment: Use the median" && String(field.value) === "Before", `⌘Enter sent ${JSON.stringify(sent)} and left ${JSON.stringify(field.value)}`);
        await pick(); await press("Comment");
        fill(document.querySelector<HTMLInputElement>(".quote-selection-note input")!, "Use the median"); await settle();
        await press("Add"); await settle();
        const block = await until(() => document.querySelector(".quote-block"), "the comment is not above the message");
        assert(String(field.value) === "Before" && block.textContent === "weekly averageUse the median", `the comment became ${block.textContent} over ${JSON.stringify(field.value)}`);
        await until(() => document.activeElement === field, "the cursor did not return to the message after the comment");
        block.querySelector<HTMLButtonElement>('[aria-label="Remove quote"]')!.click(); await settle();
        assert(!document.querySelector(".quote-block") && String(field.value) === "Before" && document.activeElement === field, "removing the quote changed the message or lost the cursor");
        assert(!document.querySelector(".quote-selection"), "the toolbar stayed open");
      } finally { root.unmount(); thread.remove(); }
    }],
    ["Commenting while the reply scrolls", async () => {
      const thread = document.createElement("div");
      host.before(thread);
      thread.style.cssText = "position:fixed;inset:100px 0 auto 0;height:300px;overflow:auto";
      thread.innerHTML = '<div class="msg assistant" style="padding:200px 0 900px"><p>Use the weekly average here.</p></div>';
      const { root } = await mount({}, "", <QuoteSelection scroller={{ current: thread as HTMLDivElement }} />);
      try {
        const text = thread.querySelector("p")!.firstChild!;
        const painted = () => Array.from((CSS as unknown as { highlights: { get(name: string): Iterable<Range> | undefined } }).highlights.get("capsule-comment") ?? []).join();
        document.getSelection()!.setBaseAndExtent(text, 10, text, 20); document.dispatchEvent(new Event("selectionchange")); await settle(); await settle();
        Array.from(document.querySelectorAll<HTMLButtonElement>(".quote-selection button")).find((button) => button.textContent === "Comment")!.click(); await settle();
        // Read as set: this page has no stylesheet for the form.
        const top = () => Number.parseFloat(document.querySelector<HTMLElement>(".quote-selection-note")!.style.top);
        assert(painted() === "weekly average", `the text a comment is about is not marked: ${JSON.stringify(painted())}`);
        const start = top();
        thread.scrollTop = 60;
        await until(() => Math.abs(top() - (start - 60)) < 1, "the comment did not move with its text");
        thread.scrollTop = 700;
        await until(() => top() < start - 100, "the comment stayed where its text had been");
        assert(top() >= 100 && top() < 360, "the comment left the conversation with its text");
        thread.scrollTop = 0;
        await until(() => Math.abs(top() - start) < 1, "the comment did not come back to its text");
        const note = document.querySelector<HTMLInputElement>(".quote-selection-note input")!;
        note.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); await settle();
        assert(!document.querySelector(".quote-selection-note") && !painted(), "the mark outlived the comment");
      } finally { root.unmount(); thread.remove(); }
    }],
    ["Saving a queued edit that starts with !", async () => {
      const { root, enter } = await mount({ queuedEdit: { id: "q" } }, "!important: keep the tests");
      try { await enter(); assert(calls.join() === "save", `Enter did ${calls.join() || "nothing"}`); }
      finally { root.unmount(); }
    }],
    ["A question that arrives in the middle of a message", async () => {
      const asked = { pending: [] as unknown[] };
      const answers: unknown[] = [];
      const { root, field, enter } = await mount({
        get pendingApprovals() { return asked.pending; }, refresh: async () => {},
        api: { answerAgentQuestion: async (_id: string, value: unknown) => { answers.push(value); } },
      }, "Also update the");
      const type = async (value: string) => { fill(field, value); await settle(); };
      try {
        asked.pending = [{ id: "ask", sessionId: "context-thread", details: { questions: [{ id: "q", question: "Which database?", allowOther: true, options: [] }] } }];
        await type("Also update the docs"); await enter();
        assert(!answers.length && calls.join() === "send", "a message begun before the question was given as its answer");
        await type(""); await type("SQLite"); await enter();
        assert(JSON.stringify(answers) === '[{"q":["SQLite"]}]', `the answer sent was ${JSON.stringify(answers)}`);
      } finally { root.unmount(); }
    }],
    ["Moving the caret onto a command already written", async () => {
      const { root, field } = await mount({}, "/st");
      const at = async (position: number) => { field.setSelectionRange(position, position); field.dispatchEvent(new Event("select", { bubbles: true })); await settle(); };
      try {
        await at(0); await at(2);
        assert(!document.querySelector(".suggest-menu"), "moving the caret opened the menu");
        document.execCommand("insertText", false, "t"); await settle();
        assert(document.querySelector(".suggest-menu, .suggest-empty"), "typing in the command did not open its menu");
      } finally { root.unmount(); }
    }],
    ["The @ button after the caret has moved", async () => {
      const { root, field } = await mount({}, "hello world");
      try {
        field.setSelectionRange(5, 5);
        host.querySelector<HTMLButtonElement>('[aria-label="Mention a file"]')!.click(); await settle();
        assert(field.value === "hello @ world", `the message became “${field.value}”`);
      } finally { root.unmount(); }
    }],
    ["A narrower message box", async () => {
      const { root, field } = await mount({}, "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen");
      const width = host.style.width;
      try {
        host.style.width = "720px"; await settle(); await settle();
        const before = field.clientHeight;
        host.style.width = "260px"; await until(() => field.clientHeight > before, "the box grew with its wrapped text");
        assert(field.scrollHeight <= field.clientHeight + 1, "lines are hidden under the box's edge");
      } finally { host.style.width = width; root.unmount(); }
    }],
    ["The arrows in a recalled message that wraps", async () => {
      const long = Array.from({ length: 80 }, (_, index) => `word${index}`).join(" ");
      const { root, field } = await mount({ messages: [
        { id: "old", sessionId: "context-thread", role: "user", content: "older ask", createdAt: "2026-01-01T00:00:00Z" },
        { id: "new", sessionId: "context-thread", role: "user", content: long, createdAt: "2026-01-01T00:00:01Z" },
      ] }, "");
      const up = async () => { field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })); await settle(); };
      try {
        await up(); assert(field.value === long, "↑ did not recall the last message");
        field.setSelectionRange(long.length, long.length); await up();
        assert(field.value === long, "↑ inside a wrapped line went to another message");
        field.setSelectionRange(0, 0); await up();
        assert(field.value === "older ask", "↑ at the start did not go on to the message before");
      } finally { root.unmount(); }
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
      const { root, field, enter } = await mount({ api: { searchFiles: () => new Promise(() => {}), listFiles: () => new Promise(() => {}) } }, "look at ");
      try {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "look at @read");
        field.setSelectionRange(13, 13);
        field.dispatchEvent(new Event("input", { bubbles: true })); await settle();
        await enter();
        assert(!calls.includes("send"), "Enter sent the half-typed name");
      } finally { root.unmount(); }
    }],
    ["A file name with a space after @", async () => {
      const searches: string[] = [];
      const bridge = window.capsule as unknown as { searchFiles?: unknown };
      bridge.searchFiles = async (_project: string, query: string) => { searches.push(query); return [{ path: "docs/Release notes.md", name: "Release notes.md", type: "file" }, { path: "README.md", name: "README.md", type: "file" }]; };
      const { root, field, enter } = await mount({ attachFiles: async (paths: string[]) => { calls.push(...paths); return true; } }, "");
      const type = async (text: string) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
        field.setSelectionRange(text.length, text.length); field.dispatchEvent(new Event("input", { bubbles: true })); await settle();
      };
      const listed = () => host.querySelector('[role="listbox"]')?.textContent ?? "";
      try {
        await type("see @Release"); await until(() => listed().includes("Release notes.md"), "the first word found files");
        await type("see @Release no"); assert(listed().includes("Release notes.md") && !listed().includes("README"), "the list closed at the space");
        await enter(); assert(!calls.length && field.value === "see @docs/Release notes.md ", `picking gave “${field.value}” and ${calls.join()}`);
        await type(`${field.value}and shorten it`); await new Promise((resolve) => setTimeout(resolve, 200));
        assert(!listed(), "the list came back over the rest of the sentence");
        await enter(); assert(calls.join() === "send", "a message that names a file could not be sent"); calls.length = 0;
        await type("");
        // Typed too quickly for the first word to be looked up.
        await type("see @Release not"); await until(() => listed().includes("Release notes.md"), "a whole name found its file");
        calls.length = 0;
        await type("@README please check it"); await new Promise((resolve) => setTimeout(resolve, 200));
        const asked = searches.length;
        await type("@README please check it again"); await new Promise((resolve) => setTimeout(resolve, 200));
        assert(!listed() && searches.length === asked, "a sentence after a mention kept searching");
        await enter(); assert(calls.join() === "send", `Enter did ${calls.join() || "nothing"}`);
      } finally { root.unmount(); delete bridge.searchFiles; }
    }],
    ["Picking a picture after @", async () => {
      const bridge = window.capsule as unknown as { searchFiles?: unknown };
      bridge.searchFiles = async () => [{ path: "docs/Screen.PNG", name: "Screen.PNG", type: "file" }];
      const { root, field, enter } = await mount({ attachFiles: async (paths: string[]) => { calls.push(...paths); return true; } }, "");
      try {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "match @Screen");
        field.setSelectionRange(13, 13); field.dispatchEvent(new Event("input", { bubbles: true })); await settle();
        await until(() => host.querySelector('[role="listbox"]')?.textContent?.includes("Screen.PNG"), "the picture was not found");
        await enter();
        assert(calls.join() === "/tmp/Example Project/docs/Screen.PNG" && field.value === "match @docs/Screen.PNG ", `picking gave “${field.value}” and ${calls.join()}`);
      } finally { root.unmount(); delete bridge.searchFiles; }
    }],
    ["A long paste before the first message", async () => {
      const long = "word ".repeat(8000);
      const { root, field } = await mount({ attachPastedText: async (text: string) => { calls.push(`file:${text.length}`); return true; },
        session: undefined, agentId: "one", harnesses: [{ id: "one", name: "One", readiness: "ready" }], agents: [{ id: "one", name: "One" }],
        api: { discoverHarness: async () => ({ reported: { embeddedContext: true } }) } }, "");
      try {
        await settle(); await settle();
        const data = new DataTransfer(); data.setData("text/plain", long);
        const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
        field.dispatchEvent(event); await settle();
        assert(event.defaultPrevented && calls.join() === `file:${long.length}`, "it stayed in the message box");
      } finally { root.unmount(); }
    }],
    ["Dropping a folder from elsewhere", async () => {
      const { root, field } = await mount({ api: { getPathForFile: () => "/Users/test/Shared Assets" } }, "Use");
      try {
        const data = new DataTransfer(); data.items.add(new File([], "Shared Assets"));
        const event = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data });
        const entry = DataTransferItem.prototype.webkitGetAsEntry;
        DataTransferItem.prototype.webkitGetAsEntry = () => ({ isDirectory: true }) as FileSystemEntry;
        try { field.dispatchEvent(event); await settle(); } finally { DataTransferItem.prototype.webkitGetAsEntry = entry; }
        assert(field.value === "Use `/Users/test/Shared Assets` ", `the message became “${field.value}”`);
      } finally { root.unmount(); }
    }],
    ["Recalling past the loaded messages", async () => {
      const row = (id: string, role: string, content: string) => ({ id, role, content, sessionId: "context-thread", createdAt: `2026-01-0${id}T00:00:00Z` });
      let give!: () => void;
      const { root, field } = await mount({ messages: [row("5", "user", "newest")], hasOlderMessages: true, api: { listMessagePage: async (_id: string, options: { before: { id: string } }) => {
        calls.push(options.before.id);
        if (options.before.id === "5") return { messages: [row("4", "assistant", "reply")], hasMore: true };
        await new Promise<void>((resolve) => { give = resolve; });
        return { messages: [row("3", "user", "much older")], hasMore: false };
      } } }, "");
      const up = async () => { field.setSelectionRange(0, 0); field.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })); await settle(); };
      const set = async (text: string) => { fill(field, text); await settle(); };
      try {
        await up(); assert(field.value === "newest", "the last prompt did not come back");
        await up(); await until(() => calls.join() === "5,4", "older pages were read");
        await set("typed meanwhile"); give(); await settle(); await settle();
        assert((field.value as string) === "typed meanwhile", "an older prompt replaced what was typed while it loaded");
        await set(""); await up(); await up();
        assert((field.value as string) === "much older" && calls.length === 2, `the message box holds “${field.value}”`);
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
