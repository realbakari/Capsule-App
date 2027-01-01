import MarkdownIt from "markdown-it";
import { fixtureMessage, fixtureRun, fixtureSession, openApp } from "./app-fixture";
import { requestClone } from "../lib/clone-request";
import { isMac } from "../lib/keybindings";
import { assert, each, fill, settle, until } from "./control-harness";

declare global { interface Window { runControlRegressions: () => Promise<string> } }

const running = () => ({
  sessions: [fixtureSession("a", { harnessState: "running" }), fixtureSession("b")],
  messages: [fixtureMessage("ask", "a", "user", "Write a plan", "run-a"), fixtureMessage("old", "b", "user", "Earlier", "run-b"), fixtureMessage("old-reply", "b", "assistant", "Done **earlier**", "run-b")],
  runs: [fixtureRun("run-a", "a", { status: "running", completedAt: undefined, result: undefined }), fixtureRun("run-b", "b")],
});

/** The folder can move while Capsule is behind another window, and come back the same way. */
async function noticesAMovedFolder() {
  let folderMissing = false;
  const app = await openApp({ sessions: [fixtureSession("a")] }, { gitStatus: async () => ({ available: !folderMissing, folderMissing, isRepo: false }) });
  const find = () => Array.from(app.host.querySelectorAll("button")).find((button) => button.textContent === "Find folder");
  try {
    await app.open("a");
    assert(!find(), "a folder that is there was called missing");
    folderMissing = true;
    window.dispatchEvent(new Event("focus"));
    await until(find, "a folder that moved was not noticed on coming back");
    folderMissing = false;
    window.dispatchEvent(new Event("focus"));
    await until(() => !find(), "the message stayed after the folder came back");
  } finally { app.close(); }
}

async function showsAReplyAsItIsWritten() {
  const app = await openApp(running());
  try {
    await app.open("a");
    const live = () => app.host.querySelector<HTMLElement>(".live-reply");
    assert(!live(), "a reply shows before there is one");
    await app.emit("reply", { sessionId: "a", runId: "run-a", text: "# Plan\n\nFirst **step** and" });
    const shown = await until(live, "the text did not show while it was written");
    assert(shown.querySelector("h1, h2.md-h, .md-h")?.textContent === "Plan" && shown.querySelector("strong")?.textContent === "step", `it shows “${shown.innerHTML}”`);
    assert(/Writing/.test(app.host.querySelector(".turn-status")?.textContent ?? ""), `the status line says “${app.host.querySelector(".turn-status")?.textContent}”`);
    const heading = shown.querySelector(".md-h");
    await app.emit("reply", { sessionId: "a", runId: "run-a", text: "# Plan\n\nFirst **step** and the second." });
    assert(live()?.textContent?.includes("and the second.") && live()!.querySelector(".md-h") === heading, "the finished part was drawn again");
    assert(!live()!.closest("[aria-live], [role=status], [role=log]"), "a screen reader would hear every piece");

    // Another conversation is not disturbed, and this one still has its text on the way back.
    await app.open("b");
    assert(!live(), "it shows in another conversation");
    await app.open("a");
    await until(live, "the text was gone after looking at another conversation");

    // Never both, and never neither, in any frame.
    const counts = new Set<number>();
    const count = () => counts.add(Array.from(app.host.querySelectorAll(".msg.assistant")).filter((node) => node.textContent?.includes("and the second.")).length);
    const observer = new MutationObserver(count);
    observer.observe(app.host, { childList: true, subtree: true, characterData: true });
    const finished = fixtureMessage("reply-a", "a", "assistant", "# Plan\n\nFirst **step** and the second.", "run-a");
    await app.emit("message", finished);
    await until(() => app.host.querySelector('[data-message-id="reply-a"]'), "the finished message");
    observer.disconnect(); count();
    assert([...counts].join() === "1", `the reply was on screen ${[...counts].join(" then ")} times`);
    assert(!app.host.querySelector('[data-message-id="reply-a"]')!.classList.contains("motion-enter-conversation"), "the text already read animates in again");

    await app.emit("reply", { sessionId: "a", runId: "run-a", text: "One more" });
    assert(live()?.textContent?.includes("One more"), "the next message did not show");
    await app.emit("run", { ...fixtureRun("run-a", "a"), status: "cancelled", updatedAt: "2027-01-01T00:00:00Z" });
    await until(() => !live(), "text of a stopped turn stayed");
  } finally { app.close(); }
}

/** A note's button stands beside it, the plan is in the conversation once, and a command's row says what it did. */
async function keepsWorkReadable() {
  const base = running();
  const event = (id: string, values: Record<string, unknown>) => ({ id, runId: "run-a", sessionId: "a", timestamp: new Date(Date.UTC(2026, 0, 1, 0, 2, 5)).toISOString(), type: "tool.completed", message: "", data: values });
  const command = "/bin/zsh -lc 'd=/private/tmp/work; export CACHE=\"$d/cache\"; pnpm bench'";
  const app = await openApp({ ...base, messages: [...base.messages, fixtureMessage("note", "a", "assistant", "I will measure it first.", "run-a"),
    { ...fixtureMessage("next", "a", "assistant", "Now I know what to fix.", "run-a"), createdAt: new Date(Date.UTC(2026, 0, 1, 0, 2, 8)).toISOString() }],
    events: [event("plan", { streamKind: "plan", entries: [{ content: "Measure it", status: "in_progress" }, { content: "Fix it", status: "pending" }] }),
      event("step", { streamKind: "tool", toolCallId: "step", title: command, kind: "execute", status: "completed", rawInput: { command } })] });
  try {
    await app.open("a");
    const title = await until(() => app.host.querySelector(".activity-step-title"), "the command's row");
    assert(title.textContent === "pnpm bench", `the row says “${title.textContent}”`);
    assert(app.host.querySelectorAll(".turn-plan").length === 1 && app.host.querySelector(".conversation .turn-plan [aria-current=step]")?.textContent?.includes("Measure it"), "the plan is not in the conversation once, at its current step");
    const note = app.host.querySelector<HTMLElement>('[data-message-id="note"]')!;
    const button = note.querySelector<HTMLElement>('[aria-label="Turn actions"]')!.getBoundingClientRect(), text = note.getBoundingClientRect(), list = app.host.querySelector<HTMLElement>(".conversation")!;
    assert(button.left >= text.right - 0.5 && button.top >= text.top - 0.5 && button.bottom <= text.bottom + 4, "a note's button lies over the conversation");
    assert(list.scrollWidth === list.clientWidth, "a note's button makes the conversation scroll sideways");
    const row = title.closest(".inline-activity")!.getBoundingClientRect(), next = app.host.querySelector('[data-message-id="next"]')!.getBoundingClientRect();
    const above = row.top - text.bottom, below = next.top - row.bottom;
    assert(above >= 10 && Math.abs(above - below) < 0.5, `the work between two notes has ${above}px above it and ${below}px below`);
    assert(!note.querySelector("time"), "a note between steps still carries the row of an answer");
    note.querySelector<HTMLElement>('[aria-label="Turn actions"]')!.click();
    await until(() => Array.from(document.querySelectorAll("[role=menuitem]")).some((item) => item.textContent?.includes("Copy message")), "a note cannot be copied");
  } finally { app.close(); }
}

/** Words with nowhere to break stay in their own row, column or cell. */
async function keepsLongWordsInPlace() {
  const base = running(), long = `packages/${"deep/".repeat(40)}file.tsx`;
  const event = (id: string, type: string, data: Record<string, unknown>) => ({ id, runId: "run-a", sessionId: "a", timestamp: new Date(Date.UTC(2026, 0, 1, 0, 2, 5)).toISOString(), type, message: "", data });
  const app = await openApp({ ...base, messages: [...base.messages, fixtureMessage("table", "a", "assistant", `| File | Why |\n|---|---|\n| \`${long}\` | It leaked |`, "run-a")],
    events: [event("plan", "plan", { streamKind: "plan", entries: [{ content: `Change ${long}`, status: "in_progress" }] }),
      event("agent", "tool", { toolCallId: "agent", title: "Subagent", status: "in_progress", delegation: { role: "reviewer", title: "review", step: `/bin/zsh -lc "cat ${long}"` } })] });
  try {
    await app.open("a");
    const agent = await until(() => app.host.querySelector<HTMLElement>(".turn-status-agents button"), "the subagent's row"), list = app.host.querySelector<HTMLElement>(".conversation")!;
    assert(agent.textContent?.includes("cat packages/") && !agent.textContent.includes("zsh"), `the subagent's row says “${agent.textContent}”`);
    assert(list.scrollWidth === list.clientWidth, `the conversation scrolls ${list.scrollWidth - list.clientWidth}px sideways`);
    const [file, why] = Array.from(app.host.querySelectorAll<HTMLElement>(".md-table td"));
    assert(file!.querySelector("code")!.getBoundingClientRect().right <= why!.getBoundingClientRect().left + 0.5, "a long name in a table prints over the next column");
  } finally { app.close(); }
}

async function typingReadsNoMessageAgain() {
  const app = await openApp({ ...running(), messages: [...running().messages, ...Array.from({ length: 6 }, (_, index) => fixtureMessage(`long-${index}`, "b", "assistant", `Paragraph ${index} with \`code\` and **words**.`, "run-b"))] });
  try {
    await app.open("b");
    const field = await until(() => app.host.querySelector<HTMLTextAreaElement>(".composer-field"), "the message box");
    await settle();
    const parse = MarkdownIt.prototype.parse;
    let reads = 0;
    MarkdownIt.prototype.parse = function (...args) { reads += 1; return parse.apply(this, args); };
    const stored = Storage.prototype.getItem;
    const looked: string[] = [];
    Storage.prototype.getItem = function (key) { if (key.startsWith("capsule.promptDraft") && !key.endsWith(":b")) looked.push(key); return stored.call(this, key); };
    try { for (const text of ["H", "He", "Hel", "Hell", "Hello"]) { fill(field, text); await settle(); } }
    finally { Storage.prototype.getItem = stored; MarkdownIt.prototype.parse = parse; }
    assert(field.value === "Hello", "the message box lost what was typed");
    assert(reads === 0, `typing five letters read ${reads} messages again`);
    assert(!looked.length, `typing read other conversations' drafts: ${looked.join()}`);
    // Leaving an unsent message marks its row.
    await app.open("a");
    await until(() => /Holds an unsent message/.test(app.host.querySelector("[data-thread-id=b]")!.parentElement!.innerHTML), "the conversation left with text in it has no mark");
  } finally { app.close(); }
}

const REPLY = [
  "The fix is in `apps/web/src/lib/session.ts:42`, see [the guide](https://example.com/guide) for **more** words.",
  "3. Read `src/index.ts`\n4. Run it\n   - with care\n5. Done",
  "- [x] Tested\n- [ ] Shipped",
  "```ts\nconst a = 1;\nconst b = 2;\n```",
  "| Name | Path |\n| --- | --- |\n| One | `packages/core/src/one.ts` |\n| Two | none |",
  "> A quoted line",
  "- [ ] Release\n  - Tag it\n  - Post it\n- [x] Announce",
  "Before the title\n\n### Next steps\n\nAfter the title",
  "```sh\npnpm install\n```\n\nAfter the code\n\n> Kept words\n\nAfter the quote",
  "$$\n\\text{area}\n$$\n\nAfter the formula",
  "```text\nlines of text\n```",
  "| Last | Table |\n| --- | --- |\n| x | y |",
].join("\n\n");

/** What a person selects is what was written: whole paths, markers, fences and addresses. */
async function copiesWhatWasWritten() {
  const app = await openApp({ ...running(), messages: [fixtureMessage("ask", "b", "user", "Show me", "run-b"), fixtureMessage("rich", "b", "assistant", REPLY, "run-b")] }, { sendMessage: async () => undefined });
  try {
    await app.open("b");
    const body = await until(() => app.host.querySelector<HTMLElement>('[data-message-id="rich"] .body'), "the reply");
    const find = (text: string) => { const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); while (walker.nextNode()) { const at = (walker.currentNode as Text).data.indexOf(text); if (at >= 0) return { node: walker.currentNode, at }; } throw new Error(`no “${text}”`); };
    const copyRange = (from: Node, at: number, to: Node, end: number) => {
      document.getSelection()!.setBaseAndExtent(from, at, to, end);
      const data = new DataTransfer();
      const event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data });
      from.parentElement!.dispatchEvent(event);
      return { text: event.defaultPrevented ? data.getData("text/plain") : undefined, html: data.getData("text/html") };
    };
    const copy = (from: string, to: string) => { const start = find(from), end = find(to); return copyRange(start.node, start.at, end.node, end.at + to.length); };
    const said = (from: string, to: string, wanted: string) => { const { text } = copy(from, to); assert(text === wanted, `“${from}” to “${to}” copies ${JSON.stringify(text)}`); };
    said("fix is", "more", "fix is in apps/web/src/lib/session.ts:42, see [the guide](https://example.com/guide) for more");
    said("Read", "Done", "3. Read src/index.ts\n4. Run it\n   - with care\n5. Done");
    said("Tested", "Shipped", "- [x] Tested\n- [ ] Shipped");
    said("Shipped", " b =", "- [ ] Shipped\n\n```ts\nconst a = 1;\nconst b =\n```");
    said("One", "none", "| One | packages/core/src/one.ts |\n| --- | --- |\n| Two | none |");
    said("Two", "quoted line", "| Two | none |\n| --- | --- |\n\n> A quoted line");
    said("Tag", "Announce", "- Tag it\n- Post it\n- [x] Announce");
    // A drag past the end of a line reaches the next block and picks none of it.
    const edge = (from: string, to: string, wanted: string) => {
      const start = find(from), end = find(to);
      const { text, html } = copyRange(start.node, start.at, end.node, end.at);
      assert(text === wanted, `“${from}” up to “${to}” copies ${JSON.stringify(text)}`);
      assert(!/<(h\d|pre|blockquote|li|p)>\s*<\/\1>/.test(html), `an app that takes formatting gets an empty block: ${html}`);
    };
    edge("Before the title", "Next steps", "Before the title");
    edge("After the title", "pnpm install", "After the title");
    edge("After the code", "Kept words", "After the code");
    edge("Announce", "Before the title", "- [x] Announce");
    edge("After the quote", "area", "After the quote");
    edge("After the formula", "lines of text", "After the formula");
    edge("lines of text", "Last", "```text\nlines of text\n```");
    assert(copy(" a =", " b =").text === undefined, "code picked inside one block is changed on its way out");
    const { html } = copy("Read", "Done");
    assert(/^<ol[^>]*><li>.*src\/index\.ts/.test(html) && !/class=|style=|aria/.test(html), `an app that takes formatting gets ${html}`);
    // The toolbar over a selection says the same, with a word cut in half made whole.
    // Like a person, it picks words that are on screen: the toolbar goes when they scroll out of view.
    document.getSelection()!.removeAllRanges();
    find("ix is").node.parentElement!.scrollIntoView({ block: "center" }); await settle();
    await until(() => !app.host.querySelector(".quote-selection"), "the toolbar of the selection before stayed");
    copy("ix is", "mor"); document.dispatchEvent(new Event("selectionchange"));
    const quote = await until(() => Array.from(app.host.querySelectorAll<HTMLButtonElement>(".quote-selection button")).find((item) => item.textContent === "Quote"), "the toolbar over a selection");
    quote.click(); await settle();
    const field = app.host.querySelector<HTMLTextAreaElement>(".composer-field")!;
    const block = await until(() => app.host.querySelector(".composer-dock .quote-block"), "the quote is not above the message");
    assert(block.textContent === "fix is in apps/web/src/lib/session.ts:42, see the guide (https://example.com/guide) for more" && field.value === "", `the quote is ${block.textContent} over ${JSON.stringify(field.value)}`);
    fill(field, "Why there?"); await settle();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle();
    const sent = await until(() => app.called("sendMessage")[0]?.[0] as { content: string } | undefined, "the message was not sent");
    assert(sent.content === "> fix is in apps/web/src/lib/session.ts:42, see [the guide](https://example.com/guide) for more\n\nWhy there?", `the agent was sent ${JSON.stringify(sent.content)}`);
    await app.emit("message", fixtureMessage("asked", "b", "user", sent.content));
    const shown = await until(() => app.host.querySelector(".msg.user > .quote-blocks")?.parentElement, "the sent message does not show its quote as a block");
    assert(shown.querySelector(".body")?.textContent === "Why there?" && !app.host.querySelector(".composer-dock .quote-block"), `the sent message says ${JSON.stringify(shown.querySelector(".body")?.textContent)}, and the box holds ${JSON.stringify(app.host.querySelector(".composer-dock .quote-block")?.textContent)}`);
  } finally { app.close(); }
}

/** A long turn's first steps can be reached, and until they are the count does not claim to be all of them. */
async function opensEarlierSteps() {
  const at = (step: number) => new Date(Date.UTC(2026, 0, 1, 0, 2, 0, step)).toISOString();
  const events = Array.from({ length: 450 }, (_, step) => ({ id: `e${step}`, runId: "run-b", timestamp: at(step), type: "tool.completed", message: `Read file${step}.ts`,
    data: { streamKind: "tool.completed", toolCallId: `call-${step}`, name: "Read", status: "completed", input: { file_path: `file${step}.ts` } } }));
  let refuse = false;
  const app = await openApp(running(), { listRunEventPage: async (id: string, before?: { id: string }) => {
    if (id !== "run-b") return { events: [], hasMore: false };
    if (refuse) { refuse = false; throw new Error("The computer is asleep"); }
    const end = before ? events.findIndex((event) => event.id === before.id) : events.length;
    const page = events.slice(Math.max(0, end - 200), end);
    return { events: page, hasMore: end > 200, ...(end > 200 ? { before: { timestamp: page[0]!.timestamp, id: page[0]!.id } } : {}) };
  } });
  try {
    await app.open("b");
    const work = await until(() => app.host.querySelector<HTMLElement>(".turn-work-toggle"), "the finished work");
    if (work.getAttribute("aria-expanded") !== "true") work.click();
    const more = () => Array.from(app.host.querySelectorAll<HTMLButtonElement>(".turn-work-body button")).find((item) => /earlier steps|Retry/.test(item.textContent ?? ""));
    await until(more, "nothing offers the earlier steps");
    assert(/at least 100 steps/.test(work.textContent!), `the heading says “${work.textContent}”`);
    refuse = true;
    more()!.click();
    await until(() => app.host.querySelector(".turn-work-body [role=alert]")?.textContent?.includes("The computer is asleep"), "a failed read says nothing");
    more()!.click();
    await until(() => /at least 400 steps/.test(work.textContent!), `after one page the heading says “${work.textContent}”`);
    more()!.click();
    await until(() => /· 450 steps/.test(work.textContent!) && !more(), `with everything read the heading says “${work.textContent}”`);
  } finally { app.close(); }
}

/** A setting still being typed is saved when a shortcut leaves the page, and by Return unless that only accepts typed characters. */
async function keepsASettingLeftHalfway() {
  const app = await openApp({ ...running() });
  const press = (target: EventTarget, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  const settings = async () => { await app.emit("state", { command: "settings" }); };
  const field = async (label: string, tab: string) => {
    (await until(() => Array.from(app.host.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent?.trim() === tab), `Settings has no ${tab}`)).click(); await settle();
    return until(() => { document.querySelectorAll<HTMLDetailsElement>("details").forEach((item) => { item.open = true; }); return app.host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`); }, `no ${label} field`);
  };
  try {
    await app.open("b"); await settings();
    const text = await field("Commit instructions", "Source control");
    text.focus(); fill(text, "Say why"); await settle();
    assert(app.state.settings.commitInstructions === undefined, "it saved while typing");
    await app.emit("state", { command: "history-back" });
    await until(() => !text.isConnected, "Back did not leave Settings");
    assert(app.state.settings.commitInstructions === "Say why", "what was typed is lost");
    await settings();
    const line = await field("Gateway URL", "Gateway");
    line.focus(); fill(line, "ws://127.0.0.1:1"); await settle();
    press(line, { key: "Enter", isComposing: true }); await settle();
    assert(app.state.settings.gatewayUrl === undefined && document.activeElement === line, "a Return that accepts typed characters saved the field");
    press(line, { key: "Enter" }); await settle();
    assert(app.state.settings.gatewayUrl === "ws://127.0.0.1:1", "Return did not save");
  } finally { app.close(); }
}

/** Opening the side chat puts the cursor in it, and closing it leaves the message box alone. */
async function opensTheSideChatReadyToType() {
  const app = await openApp({ ...running() });
  try {
    await app.open("b");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "K", code: "KeyK", shiftKey: true, metaKey: isMac(), ctrlKey: !isMac(), bubbles: true, cancelable: true }));
    await until(() => document.activeElement?.classList.contains("side-chat-field"), "the side chat opened without the cursor in it");
  } finally { app.close(); }
}

/** Asked for where there is no prompt yet, the list once waited and opened itself over the first message. */
async function jumpsOnlyToPromptsThatAreThere() {
  const app = await openApp({ sessions: [fixtureSession("a")] }, { sendMessage: async () => undefined });
  const jump = async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "J", code: "KeyJ", shiftKey: true, metaKey: isMac(), ctrlKey: !isMac(), bubbles: true, cancelable: true })); await settle(); };
  try {
    await app.open("a");
    await jump();
    const field = await until(() => app.host.querySelector<HTMLTextAreaElement>(".composer-field"), "the message box");
    fill(field, "Look at this"); await settle();
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await until(() => !app.host.querySelector(".conversation-empty"), "the message is not shown"); await settle();
    assert(!document.querySelector(".prompt-jump input"), "the list of prompts opened by itself");
    await jump();
    await until(() => document.querySelector(".prompt-jump input"), "the list of prompts does not open");
  } finally { app.close(); }
}

/** The palette asks for the dialog without an address, and that once took the workspace down. */
async function opensTheCloneDialogFromThePalette() {
  const app = await openApp({ ...running() });
  try {
    requestClone();
    await until(() => document.querySelector(".clone-repository-dialog input"), "the clone dialog did not open");
  } finally { app.close(); }
}

/** Return pressed while a file is still being added sends once it is there, and never sends anything else. */
async function sendsWhenTheFileIsReady() {
  const sent: Array<Record<string, any>> = [];
  let finish: Array<(ready: boolean) => void> = [];
  const app = await openApp({ ...running(), sessions: [fixtureSession("a"), fixtureSession("b")], runs: [fixtureRun("run-b", "b")], messages: running().messages.slice(1) }, {
    getPathForFile: (file: File) => `/tmp/${file.name}`,
    validateAttachments: (files: Array<{ name: string; path: string }>) => new Promise((resolve, reject) => { finish.push((ready) => ready ? resolve(files.map((file) => ({ ...file, size: 10, mime: "text/plain" }))) : reject(new Error("It is too large."))); }),
    sendMessage: async (input: Record<string, any>) => { sent.push(input); },
  });
  try {
    await app.open("b");
    const field = await until(() => app.host.querySelector<HTMLTextAreaElement>(".composer-field"), "the message box");
    const attach = async (name: string) => {
      const data = new DataTransfer(); data.items.add(new File(["x"], name));
      field.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
      await until(() => /Preparing 1 attachment/.test(app.host.querySelector(".composer")!.textContent!), "the file is not being added");
    };
    const enter = async () => { field.focus(); field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); await settle(); };
    const waits = () => /Sends when the attachment is ready/.test(app.host.querySelector(".composer")!.textContent!);
    const ready = async (ok = true) => { for (const done of finish) done(ok); finish = []; await settle(); await settle(); };

    await attach("one.txt"); fill(field, "Look at this"); await settle(); await enter();
    assert(waits() && !sent.length, "Return while a file is added is refused or sends without it");
    await ready();
    await until(() => sent.length === 1, "the message never went");
    assert(sent[0]!.content === "Look at this" && sent[0]!.attachments?.[0]?.path === "/tmp/one.txt", `it sent ${JSON.stringify(sent[0])}`);

    const kept = async (what: string, change: () => unknown, ok = true) => {
      await until(() => field.value === "", `the box holds “${field.value}”`);
      await attach(`${what}.txt`); fill(field, "Look at this"); await settle(); await enter();
      assert(waits(), `${what}: nothing says it waits`);
      await change(); await settle();
      if (ok) assert(!waits(), `${what}: it still waits`);
      await ready(ok); await new Promise((resolve) => setTimeout(resolve, 50));
      assert(sent.length === 1 && field.value.startsWith("Look at this"), `${what}: it was sent, or the text was lost`);
      app.host.querySelector<HTMLButtonElement>('.composer [aria-label^="Remove"]')?.click(); fill(field, ""); await settle();
    };
    await kept("edited", () => fill(field, "Look at this instead"));
    await kept("cancelled", () => Array.from(app.host.querySelectorAll<HTMLButtonElement>(".composer button")).find((item) => item.textContent === "Cancel")!.click());
    await kept("refused", () => undefined, false);
    assert(/too large/.test(app.host.textContent!), "a refused file does not say why");
  } finally { app.close(); }
}

/** In a window this narrow the side panel lies over the conversation, and with it over the terminal. */
async function showsTheTerminalOverThePanel() {
  const app = await openApp(running());
  try {
    await app.open("b");
    assert(matchMedia("(max-width: 1100px)").matches, "this window is too wide for the check");
    const toggle = (label: string) => app.host.querySelector<HTMLButtonElement>(`.surface-bar [aria-label="${label}"]`)!;
    const inSight = () => {
      const dock = Array.from(app.host.querySelectorAll(".terminal-dock")).find((node) => node.getClientRects().length);
      const box = dock?.getBoundingClientRect();
      return Boolean(box && dock!.contains(document.elementFromPoint(box.right - 20, box.top + box.height / 2)));
    };
    const open = async (label: string) => { toggle(label).click(); await settle(); };
    await open("Toggle panel");
    assert(app.host.querySelector(".inspector"), "the panel did not open");
    await open("Toggle terminal");
    await until(inSight, "opening the terminal left it behind the panel");
    // Opened again, the panel covers it. The next press shows the terminal, and the one after hides it.
    await open("Toggle panel");
    assert(!inSight() && toggle("Toggle terminal").getAttribute("aria-pressed") === "false", "a covered terminal is shown as open");
    await open("Toggle terminal");
    await until(inSight, "a covered terminal was closed instead of shown");
    await open("Toggle panel");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", code: "KeyJ", metaKey: true, bubbles: true, cancelable: true })); await settle();
    await until(inSight, "the shortcut closed a covered terminal");
    await open("Toggle terminal");
    assert(!Array.from(app.host.querySelectorAll(".terminal-dock")).some((node) => node.getClientRects().length), "the terminal did not close");
  } finally { app.close(); }
}

/** A long reply is fetched before it is read out. Leaving, or asking for something else, gives up on it. */
async function readsOnlyWhereItWasAsked() {
  const spoken: string[] = [];
  let arrive: Array<(text: string) => void> = [];
  let voices = [{ name: "Here", lang: "en-US", localService: true, default: true, voiceURI: "here" }];
  const engine = Object.assign(new EventTarget(), { getVoices: () => voices, cancel: () => {}, speak: (item: { text: string }) => spoken.push(item.text) });
  const synth = Object.getOwnPropertyDescriptor(window, "speechSynthesis"), line = window.SpeechSynthesisUtterance;
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: engine });
  window.SpeechSynthesisUtterance = class { constructor(readonly text: string) {} } as unknown as typeof SpeechSynthesisUtterance;
  const app = await openApp({ ...running(), messages: [fixtureMessage("ask", "b", "user", "Explain", "run-b"), { ...fixtureMessage("long", "b", "assistant", "The start", "run-b"), contentTruncated: true }] },
    { messageText: () => new Promise<string>((resolve) => { arrive.push(resolve); }) });
  const ask = async () => {
    await app.open("b");
    const reply = await until(() => app.host.querySelector<HTMLElement>('[data-message-id="long"]'), "the reply");
    // The page tells of a scroll a frame late. One from before the menu opened leaves it open.
    const view = reply.closest<HTMLElement>(".conversation")!;
    view.style.maxHeight = "8rem"; await settle();
    view.scrollTop -= 10;
    reply.querySelector<HTMLButtonElement>('.msg-actions [aria-haspopup="menu"]')!.click(); await settle();
    view.style.maxHeight = "";
    const item = await until(() => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((node) => /Read aloud/.test(node.textContent!)), "no Read aloud");
    item.click(); await until(() => arrive.length, "the rest was not fetched");
  };
  const deliver = async () => { for (const done of arrive) done("The start and the rest."); arrive = []; await settle(); };
  try {
    await ask(); await deliver();
    assert(spoken.length === 1, `it read ${spoken.length} times`);
    await app.open("a"); await ask(); await app.open("a"); await deliver();
    assert(spoken.length === 1, "it started to read in another conversation");
    // The voices are listed a moment after launch. Until then the reply can be stopped as if it were read.
    const listed = voices; voices = [];
    await ask(); await deliver();
    const stop = await until(() => app.host.querySelector<HTMLButtonElement>(".msg-reading"), "a reply waiting for a voice has no Stop");
    stop.click(); await settle();
    voices = listed; engine.dispatchEvent(new Event("voiceschanged")); await settle();
    assert(spoken.length === 1 && !app.host.querySelector(".msg-reading"), "it read a reply that was stopped");
    voices = []; await ask(); await deliver();
    voices = listed; engine.dispatchEvent(new Event("voiceschanged"));
    await until(() => spoken.length === 2 && app.host.querySelector(".msg-reading"), "it did not read once the voices were listed");
  } finally {
    app.close();
    if (synth) Object.defineProperty(window, "speechSynthesis", synth); else delete (window as unknown as Record<string, unknown>).speechSynthesis;
    window.SpeechSynthesisUtterance = line;
  }
}

/** Two clicks take a whole snippet, and a block says which file it is. */
async function readsCodeAsAWhole() {
  const app = await openApp({ ...running(), messages: [fixtureMessage("ask", "b", "user", "Show me", "run-b"),
    fixtureMessage("code", "b", "assistant", 'Run `pnpm install --frozen-lockfile` first.\n\n```ts title="src/lib/app.ts"\nconst a = 1;\n```\n\n```sh\nls\n```', "run-b")] });
  try {
    await app.open("b");
    const body = await until(() => app.host.querySelector<HTMLElement>('[data-message-id="code"] .body'), "the reply");
    const code = Array.from(body.querySelectorAll("code")).find((node) => node.textContent!.startsWith("pnpm"))!;
    const box = code.getBoundingClientRect();
    document.getSelection()!.setBaseAndExtent(code.firstChild!, 5, code.firstChild!, 12);
    code.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, detail: 2, clientX: box.left + 5, clientY: box.top + 5 }));
    assert(document.getSelection()!.toString() === "pnpm install --frozen-lockfile", `it took “${document.getSelection()}”`);
    const names = Array.from(body.querySelectorAll(".msg-code-lang"), (node) => node.textContent);
    assert(names.join() === "src/lib/app.ts,sh", `the blocks are named ${names.join()}`);
    const copied = async () => {
      document.getSelection()!.selectAllChildren(body);
      const data = new DataTransfer();
      body.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data }));
      return data.getData("text/plain");
    };
    assert((await copied()).includes('```ts title="src/lib/app.ts"\nconst a = 1;\n```'), `it copies ${JSON.stringify(await copied())}`);
  } finally { app.close(); }
}

window.runControlRegressions = async () => {
  const failures: string[] = [];
  await each([
    ["A project folder that moved", noticesAMovedFolder],
    ["A reply while it is written", showsAReplyAsItIsWritten],
    ["Notes, plan and commands", keepsWorkReadable],
    ["Long words", keepsLongWordsInPlace],
    ["Typing", typingReadsNoMessageAgain],
    ["Sending while a file is added", sendsWhenTheFileIsReady],
    ["Settings left halfway", keepsASettingLeftHalfway],
    ["Opening the side chat", opensTheSideChatReadyToType],
    ["Jumping to a prompt", jumpsOnlyToPromptsThatAreThere],
    ["Cloning from the palette", opensTheCloneDialogFromThePalette],
    ["Copying part of a reply", copiesWhatWasWritten],
    ["Earlier steps of a long turn", opensEarlierSteps],
    ["The terminal and the panel", showsTheTerminalOverThePanel],
    ["Reading aloud", readsOnlyWhereItWasAsked],
    ["Code as a whole", readsCodeAsAWhole],
  ], failures);
  if (failures.length) throw new Error(`App: ${failures.join(" | ")}`);
  return "App regressions passed";
};
