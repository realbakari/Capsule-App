import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { ChatMessage } from "@capsule/shared";
import { Composer } from "../features/conversation/Composer";
import { assert, pause, until } from "./control-harness";

const field = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!;
const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).map((item) => item.querySelector(".suggest-name")?.textContent ?? "");

/* Typing as the keyboard does, through the editor, so it lands in the field's undo history. */
function typeKeys(text: string) {
  field().focus();
  assert(document.execCommand("insertText", false, text), "The field refused typed text");
}
function clear() {
  field().focus();
  field().select();
  document.execCommand("delete");
}
function key(name: string, init: KeyboardEventInit = {}) {
  field().dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }));
}

const messages: ChatMessage[] = [
  { id: "k1", sessionId: "context-thread", role: "user", content: "older ask", createdAt: "2026-10-12T00:00:00Z" },
  { id: "k2", sessionId: "context-thread", role: "user", content: "first line\nsecond line\nthird line", createdAt: "2026-10-12T00:00:02Z" },
];

function Fixture({ base }: { base: Record<string, unknown> }) {
  const [draft, setDraft] = useState("");
  window.testWorkspace = { ...base, draft, setDraft };
  return <Composer />;
}

/** The composer's keys: Enter, Escape, the arrows, undo after an edit Capsule made, drops, and the menu's roles. */
export async function runComposerKeyboardRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const root = createRoot(host);
  const originalApi = window.capsule;
  const sent: string[] = [];
  const stops: string[] = [];
  /* Read through a call: assert() narrows a bare `stops.length` to the literal it last checked. */
  const stopCount = () => stops.length;
  const api = { ...(base.api as object), isDesktop: true };
  window.capsule = { ...api, homeDir: "/Users/test" } as unknown as typeof window.capsule;
  const fixture = {
    ...base, api, messages, promptStashes: [], queue: [], harnesses: [], harnessStatuses: {}, attachments: [], skillId: undefined, setSkillId: () => {},
    settings: { ...(base.settings as object), composerPrompts: [{ name: "Greet", prompt: "Say hello to the team" }] },
    send: async () => { sent.push((window.testWorkspace.draft as string) ?? ""); return true; },
    stopRun: async () => { stops.push("stop"); },
  };
  try {
    root.render(<Fixture base={fixture} />);
    await until(() => field(), "composer mounted");
    const textarea = field();
    assert(textarea.getAttribute("aria-autocomplete") === "list" && textarea.getAttribute("aria-haspopup") === "listbox", "The message field does not say it has a suggestion list");
    assert(textarea.getAttribute("aria-expanded") === "false", "The message field claims an open list with none showing");
    assert(textarea.getAttribute("enterkeyhint") === "send", "Return is not labelled Send on a desktop keyboard");

    typeKeys("/gre");
    await until(() => options().includes("/greet"), "/ lists the saved prompt");
    assert(field().getAttribute("aria-expanded") === "true", "The open / menu is not announced as expanded");
    key("Enter");
    await until(() => field().value === "Say hello to the team", "picking a saved prompt filled the draft");
    key("Enter", { repeat: true });
    await pause(30);
    assert(!sent.length, "The Enter that picked a prompt, held a moment longer, also sent it");
    assert(document.execCommand("undo"), "Undo was refused after a menu pick");
    await until(() => field().value === "/gre", "⌘Z after a menu pick gives back what was typed");
    clear();
    await until(() => field().value === "", "draft cleared");

    // An agent Capsule runs reports its own commands, on its own protocol as well as over ACP. The Gateway shares no list.
    for (const [route, listed] of [["direct:acp:codex:t", true], ["direct:codex:codex:t", true], ["direct:claude:claude:t", true], ["agent:codex:acp:t", false]] as const) {
      const session = { id: "commands", projectId: "app", harnessId: "codex", harnessState: "running", openclawSessionKey: route };
      root.render(<Fixture key={route} base={{ ...fixture, session, sessionId: session.id, agentId: session.harnessId, loadHarnessStatus: async () => {}, refreshHarnessStatus: async () => {},
        settings: { ...(base.settings as object), composerPrompts: [{ name: "Tidy own", prompt: "Tidy" }] },
        harnessStatuses: { commands: { session, parsed: { availableCommands: [{ name: "tidy-up", description: "Tidy the notes" }] } } } }} />);
      await pause(30);
      typeKeys("/tidy");
      await until(() => options().includes("/tidy-own"), `${route}: / opens the menu`);
      assert(options().includes("/tidy-up") === listed, `${route}: the agent's own command is ${listed ? "missing from" : "offered in"} the / menu`);
      clear();
    }
    root.render(<Fixture base={fixture} />);
    await until(() => field()?.value === "", "composer back");

    // A saved prompt can be found without replacing a draft or sending it.
    const restored: string[] = [];
    root.render(<Fixture base={{ ...fixture, promptStashes: [
      { id: "a", prompt: "Review the API", attachments: [] },
      { id: "b", prompt: "Check the cart", attachments: [] },
    ], restorePromptStash: (id: string) => restored.push(id) }} />);
    await until(() => document.querySelector(".stash-trigger"), "stash appears with saved prompts");
    typeKeys("unfinished");
    await until(() => field().value === "unfinished", "draft exists");
    document.querySelector<HTMLButtonElement>(".stash-trigger")!.click();
    await until(() => document.activeElement?.matches(".stash-search input"), "stash search focused");
    assert(document.querySelector<HTMLButtonElement>(".composer-stash-restore")?.disabled, "Restore could overwrite the draft");
    key("Escape");
    clear();
    await until(() => field().value === "" && !document.querySelector(".stash-panel"), "stash dismissed");
    typeKeys("/stash");
    await until(() => options()[0] === "/stash", "slash stash available");
    key("Enter");
    await until(() => document.activeElement?.matches(".stash-search input") && field().value === "", "slash stash focused");
    assert(document.execCommand("insertText", false, "cart"), "Search rejected input");
    await until(() => document.querySelectorAll(".composer-stash-restore").length === 1, "stash filtered");
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await until(() => restored[0] === "b" && field().value === "Check the cart" && document.activeElement === field(), "restore and refocus");
    assert(!sent.length, "Searching the stash sent a message");
    clear();
    root.render(<Fixture base={fixture} />);
    await until(() => !document.querySelector(".stash-trigger"), "empty stash has no badge");

    // A pasted path is not a command, and Enter with nothing to pick sends.
    typeKeys("/Users/me/app.log");
    await pause(30);
    assert(!document.querySelector(".suggest-menu"), "A pasted path opened the / menu");
    clear();
    typeKeys("/nothing-matches-this");
    await until(() => document.querySelector(".suggest-empty"), "an empty / menu says so");
    key("Enter");
    await until(() => sent.includes("/nothing-matches-this"), "Enter sends when the open menu has nothing to pick");
    clear();
    // Dozens of installed skills can match one letter; only the best are drawn, as `$` does.
    const many = Array.from({ length: 120 }, (_, index) => ({ id: `s${index}`, name: `step-${index}`, description: "", status: "installed", source: "Local", requirements: [], permissions: {} }));
    root.render(<Fixture base={{ ...fixture, skills: many }} />);
    typeKeys("/step");
    await until(() => options().includes("/step-0"), "/ lists matching skills");
    assert(options().length === 40, `A typed / drew ${options().length} skills`);
    clear();
    typeKeys("/step-119");
    await until(() => options()[0] === "/step-119", "a skill past the first 40 is still found by name");
    clear();
    root.render(<Fixture base={fixture} />);
    await until(() => field().value === "", "draft cleared");

    typeKeys("costs $5");
    await pause(30);
    assert(!document.querySelector(".suggest-menu"), "An amount of money opened the skill menu");
    clear();
    await until(() => field().value === "", "draft cleared");

    // The key that makes a new line keeps a list going, and ends it on an empty item.
    typeKeys("- one");
    key("Enter", { shiftKey: true });
    await until(() => field().value === "- one\n- ", "Shift-Enter continued the list");
    await until(() => field().selectionStart === 8, "the caret follows the new item");
    key("Enter", { shiftKey: true });
    await until(() => field().value === "- one\n", "an empty item ends the list");
    clear();
    await until(() => field().value === "", "draft cleared");

    // A key pasted by mistake is named before it is sent, and can be hidden in one press.
    typeKeys(`use ghp_${"a1B2".repeat(9)} now`);
    await until(() => document.querySelector(".composer-preflight")?.textContent?.includes("GitHub token"), "a pasted key is pointed out");
    assert(!document.querySelector(".composer-preflight")!.textContent!.includes("a1B2"), "The warning repeats the key");
    Array.from(document.querySelectorAll<HTMLButtonElement>(".composer-preflight button")).find((item) => item.textContent === "Hide it")!.click();
    await until(() => field().value === "use [hidden key] now" && !document.querySelector(".composer-preflight"), "Hide takes the key out");
    clear();
    await until(() => field().value === "", "draft cleared");

    // Typing with nothing focused goes to the message, and never away from a control that takes keys.
    field().blur();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    assert(document.activeElement !== field(), "Space, which pages the transcript, focused the message");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "h", bubbles: true, cancelable: true }));
    await until(() => document.activeElement === field(), "Typing with nothing focused did not reach the message");
    const other = document.body.appendChild(document.createElement("input"));
    other.focus();
    other.dispatchEvent(new KeyboardEvent("keydown", { key: "h", bubbles: true, cancelable: true }));
    await until(() => document.activeElement === other, "Typing in another field was taken by the message");
    other.remove();

    // A finished turn suggests what follows. Tab takes it unsent, and Escape leaves the field as it was.
    const run = { id: "run-n", sessionId: "context-thread", projectId: "context-project", status: "completed", createdAt: "2026-10-12T00:00:00Z", completedAt: "2026-10-12T00:01:00Z" };
    const suggesting = { ...fixture, session: { ...(base.session as object ?? {}), id: "context-thread" }, runs: [run], activeRun: undefined, sendBlockReason: undefined, busy: false, queue: [],
      events: [{ id: "e1", runId: "run-n", type: "tool.completed", timestamp: "2026-10-12T00:00:30Z", data: { toolCallId: "t1", kind: "edit", title: "Edit cart.ts", status: "completed" } }] };
    root.render(<Fixture base={suggesting} />);
    await until(() => field().placeholder === "Run the tests and fix anything that fails", "a turn that changed files suggests a check");
    const already = sent.length;
    key("Tab");
    await until(() => field().value === "Run the tests and fix anything that fails", "Tab takes the suggestion");
    assert(sent.length === already, "Taking the suggestion sent it");
    clear();
    await until(() => document.querySelector(".composer-suggestion"), "the suggestion returns with the empty field");
    key("Escape");
    await until(() => !document.querySelector(".composer-suggestion") && field().placeholder === "What’s next?", "Escape dismisses the suggestion");
    // Claude's own prediction wins over Capsule's rule. Another turn, since Escape dismissed the last one's.
    const next = { ...run, id: "run-o" };
    root.render(<Fixture base={{ ...suggesting, runs: [next], events: [{ ...suggesting.events[0]!, runId: next.id }, { id: "e2", runId: next.id, type: "suggestion", timestamp: next.completedAt!, message: "Now add a test for the cart" }] }} />);
    await until(() => field().placeholder === "Now add a test for the cart", "the agent's own suggestion shows");
    key("Tab");
    await until(() => field().value === "Now add a test for the cart", "Tab takes the agent's suggestion");
    clear();
    root.render(<Fixture base={fixture} />);
    await pause(30);

    // History: the arrows step only from the first line (up) or the last (down) of a recalled prompt.
    key("ArrowUp");
    await until(() => field().value === "first line\nsecond line\nthird line", "ArrowUp recalls the last prompt");
    field().setSelectionRange(field().value.length, field().value.length);
    key("ArrowUp");
    await pause(30);
    assert(field().value.startsWith("first line"), "ArrowUp on the last line of a recalled prompt stepped history");
    field().setSelectionRange(3, 3);
    key("ArrowUp");
    await until(() => field().value === "older ask", "ArrowUp on the first line steps to the older prompt");
    key("ArrowDown");
    await until(() => field().value.startsWith("first line"), "ArrowDown steps forward");
    field().setSelectionRange(3, 3);
    key("ArrowDown");
    await pause(30);
    assert(field().value.startsWith("first line"), "ArrowDown on the first line of a recalled prompt stepped history");
    field().setSelectionRange(field().value.length, field().value.length);
    key("ArrowDown");
    await until(() => field().value === "", "ArrowDown on the last line comes back to the draft");
    assert(document.execCommand("undo"), "Undo was refused after a recall");
    await until(() => field().value.startsWith("first line"), "⌘Z after leaving a recalled prompt brings it back");
    clear();
    await until(() => field().value === "", "draft cleared");

    // Text dragged in is the field's to insert; only files are taken as attachments.
    const textDrag = new DataTransfer();
    textDrag.setData("text/plain", "dragged words");
    const over = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: textDrag });
    field().dispatchEvent(over);
    assert(!over.defaultPrevented, "The composer swallowed a text drag");
    assert(!document.querySelector(".composer-glass.dropping"), "A text drag showed the file drop state");
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: textDrag });
    field().dispatchEvent(drop);
    assert(!drop.defaultPrevented, "The composer swallowed a text drop");

    // Escape: one that closed something is not followed by a stop; a lone one stops the turn.
    root.render(<Fixture base={{ ...fixture, activeRun: { id: "run-k", status: "running" } }} />);
    await until(() => document.querySelector('[aria-label="Stop"]'), "running composer");
    typeKeys("/");
    await until(() => document.querySelector(".suggest-menu"), "menu open during a turn");
    key("Escape");
    await until(() => !document.querySelector('[role="option"]'), "Escape closed the menu");
    key("Escape");
    await pause(30);
    assert(stops.length === 0, "A second Escape right after closing the menu stopped the turn");
    clear();
    key("s", { metaKey: true });
    await until(() => document.querySelector('[role="dialog"][aria-label="Stashed prompts"]'), "stash opens");
    await pause(700);
    key("Escape");
    await until(() => !document.querySelector('[role="dialog"][aria-label="Stashed prompts"]'), "Escape closes the stash first");
    assert(stops.length === 0, "Escape stopped the turn instead of closing the stash");
    key("Escape", { repeat: true });
    await pause(700);
    key("Escape", { repeat: true });
    assert(stops.length === 0, "A held Escape stopped the turn");
    key("Escape");
    await until(() => stops.length === 1, "A lone Escape stops the turn");

    // A held queue says why and lets the person send it on; a queued message is edited where it stands.
    const queueCalls: string[] = [];
    root.render(<Fixture base={{ ...fixture, activeRun: undefined, followUpsHeld: "Paused after the turn was stopped.",
      queue: [{ id: "q1", content: "then run the tests", attachments: [], createdAt: "2026-10-12T00:00:03Z" }, { id: "q2", content: "and open a PR", attachments: [], createdAt: "2026-10-12T00:00:04Z" }],
      queuedEdit: { id: "q2" }, releaseQueued: (id?: string) => queueCalls.push(`release:${id ?? "all"}`),
      saveQueuedEdit: async () => { queueCalls.push("save"); return true; }, cancelQueuedEdit: () => queueCalls.push("cancel") }} />);
    await until(() => document.body.textContent?.includes("Paused after the turn was stopped."), "held reason shown");
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === "Resume queue")!.click();
    document.querySelectorAll<HTMLElement>(".queued-prompt")[1]!.querySelector<HTMLButtonElement>("button.queued-prompt-steer")!.click();
    assert(queueCalls.join() === "release:all,release:q2", `Held queue controls dispatched ${queueCalls.join()}`);
    assert(document.querySelector(".composer-queued-edit")?.textContent?.includes("Editing queued message"), "The composer does not say a queued message is being edited");
    assert(document.querySelectorAll<HTMLElement>(".queued-prompt")[1]!.getAttribute("aria-current") === "true", "The row being edited is not marked");
    typeKeys("and open a draft PR");
    const update = document.querySelector<HTMLButtonElement>('button[aria-label="Update queued message"]');
    assert(update && !update.disabled, "The primary button is not Update queued message while editing");
    key("Enter");
    await until(() => queueCalls.includes("save"), "Enter saves the queued edit");
    key("Escape");
    await until(() => queueCalls.includes("cancel"), "Escape cancels the queued edit");
    assert(stopCount() === 1, "Escape during a queued edit stopped something");
    clear();

    // Sending waits for a ! command still running, and says why, rather than leaving its output behind.
    const notices: string[] = [];
    root.render(<Fixture base={{ ...fixture, projectId: "context-project", setNotice: (text?: string) => { if (text) notices.push(text); },
      api: { ...api, runComposerCommand: () => new Promise(() => {}) } }} />);
    await until(() => field() && !document.querySelector('[aria-label="Stop"]'), "idle composer");
    typeKeys("!sleep 60");
    key("Enter");
    await until(() => field().value === "" && document.querySelector(".composer-attachments"), "the command is running");
    typeKeys("use the output");
    const sendButton = document.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
    assert(sendButton?.disabled && sendButton.title.includes("!sleep 60"), `Send was not held for the running command: ${sendButton?.title}`);
    const before = sent.length;
    key("Enter");
    await until(() => notices.some((text) => text.includes("to finish attaching")), "Enter explains why it did not send");
    assert(sent.length === before, "Enter sent while a command's output was still on its way");

    /* While the agent waits on one question, what is sent is its answer: steering would sit unread behind it. */
    const answers: unknown[] = [];
    const question = { id: "q1", question: "Which unit?", options: [{ label: "Celsius" }], allowOther: true };
    const asking = (questions: unknown[]) => ({ ...fixture, api: { ...api, answerAgentQuestion: async (...given: unknown[]) => { answers.push(given); } },
      pendingApprovals: [{ id: "ask-1", runId: "run-q", status: "pending", details: { questions } }], refresh: async () => {} });
    const sentBefore = sent.length;
    root.render(<Fixture key="asked" base={asking([question])} />);
    await until(() => field()?.placeholder.startsWith("Answer the question"), "the field says it answers the question");
    typeKeys("Celsius, one decimal"); await pause(30);
    key("Enter");
    await until(() => answers.length === 1 && field().value === "", "typed text answered the question");
    assert(JSON.stringify(answers[0]) === JSON.stringify(["ask-1", { q1: ["Celsius, one decimal"] }]) && sent.length === sentBefore, `The answer went elsewhere: ${JSON.stringify(answers)}`);
    /* A file goes with the answer too, instead of waiting in the queue behind it. */
    const shot = { name: "shot.png", path: "/tmp/shot.png", size: 9, thumbnail: "data:," };
    const removed: string[] = [];
    root.render(<Fixture key="with-file" base={{ ...asking([question]), attachments: [shot], removeAttachment: (path: string) => removed.push(path) }} />);
    await until(() => document.querySelector(".composer-attachments") && field()?.placeholder.startsWith("Answer the question"), "a file leaves the field answering");
    typeKeys("Like this"); await pause(30);
    key("Enter");
    await until(() => answers.length === 2, "the file and text answered the question");
    const withFile = JSON.stringify(answers.pop());
    assert(withFile === JSON.stringify(["ask-1", { q1: ["Like this"] }, { sessionId: "context-thread", files: { q1: [{ name: "shot.png", path: "/tmp/shot.png", size: 9 }] } }]) && removed.join() === "/tmp/shot.png" && sent.length === sentBefore, `The file did not go with the answer: ${withFile}, removed ${removed.join()}, sent ${sent.length - sentBefore}`);
    /* Removing an attachment with the keyboard goes on to the next one, then to the message box. */
    let kept = [shot, { ...shot, name: "two.png", path: "/tmp/two.png" }];
    const chips = () => root.render(<Fixture key="chips" base={{ ...fixture, attachments: kept, removeAttachment: (path: string) => { kept = kept.filter((item) => item.path !== path); chips(); } }} />);
    chips();
    const remove = (name: string) => document.querySelector<HTMLButtonElement>(`.composer-attachments button[aria-label="Remove ${name}"]`);
    await until(() => remove("two.png"), "two attachments");
    remove("shot.png")!.focus(); remove("shot.png")!.click();
    await until(() => !remove("shot.png") && document.activeElement === remove("two.png"), "the next attachment takes the keyboard");
    remove("two.png")!.click();
    await until(() => !remove("two.png") && document.activeElement === field(), "the message box takes the keyboard");
    root.render(<Fixture key="fixed" base={asking([{ ...question, allowOther: false }])} />);
    await until(() => field() && !field().placeholder.startsWith("Answer"), "a question with fixed choices keeps its own card");
    typeKeys("Something else"); await pause(30);
    key("Enter");
    await until(() => sent.length === sentBefore + 1, "text beside a fixed-choice question is sent as a message");
    assert(answers.length === 1, "A fixed-choice question was given free text");
  } finally {
    root.unmount();
    window.capsule = originalApi;
  }
}
