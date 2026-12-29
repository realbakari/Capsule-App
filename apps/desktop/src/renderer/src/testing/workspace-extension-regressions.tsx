import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { Run } from "@capsule/shared";
import { ImagePreview } from "../features/shell/ImagePreview";
import { ThreadAgents } from "../features/shell/ThreadAgents";
import { Composer } from "../features/conversation/Composer";
import { Inspector } from "../features/shell/Inspector";
import { replaceTyped } from "../lib/draft-delivery";
import { INSERT_COMMAND_EVENT } from "../lib/keybindings";
import { until } from "./control-harness";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function button(text: string) { return Array.from(document.querySelectorAll("button")).find((item) => item.textContent?.trim() === text)!; }
function changeSelect(selector: string, value: string) {
  const select = document.querySelector<HTMLSelectElement>(selector)!;
  select.value = value; select.dispatchEvent(new Event("change", { bubbles: true }));
}
function PasteFixture({ base }: { base: Record<string, unknown> }) {
  const [draft, setDraft] = useState("Keep selection here");
  const replaceDraftText = (at: number, typed: string, text: string) => {
    const next = replaceTyped(draft, at, typed, text);
    if (next !== undefined) setDraft(next);
    return next;
  };
  window.testWorkspace = { ...base, draft, setDraft, replaceDraftText };
  return <Composer />;
}

export async function runWorkspaceExtensionRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const root = createRoot(host);
  const originalApi = window.capsule;
  window.capsule = base.api as typeof window.capsule;
  try {
    const canvas = document.createElement("canvas"); canvas.width = 2400; canvas.height = 1600;
    canvas.getContext("2d")!.fillRect(0, 0, 2400, 1600);
    root.render(<ImagePreview src={canvas.toDataURL()} name="large.png" />);
    await until(() => document.querySelector('[aria-label="Inspect image large.png"]'));
    document.querySelector<HTMLButtonElement>('[aria-label="Inspect image large.png"]')!.click();
    await until(() => document.querySelector<HTMLDialogElement>(".image-inspector")?.open);
    const viewport = document.querySelector<HTMLDivElement>(".image-inspector-viewport")!;
    const image = viewport.querySelector("img")!;
    await until(() => image.naturalWidth === 2400);
    assert(image.getBoundingClientRect().width <= viewport.clientWidth, "Fit image exceeds its viewport");
    button("100%").click();
    await until(() => image.getBoundingClientRect().width === 2400);
    viewport.focus(); viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    await until(() => viewport.scrollLeft > 0);
    button("Fit").click(); await until(() => viewport.dataset.fit === "true");
    button("Close").click(); await until(() => !document.querySelector<HTMLDialogElement>(".image-inspector")?.open);
    await until(() => document.activeElement?.getAttribute("aria-label") === "Inspect image large.png");

    let finishPaste!: (value: boolean) => void;
    let pasted = "";
    const pasteSession = { id: "paste", harnessId: "codex", harnessState: "waiting", openclawSessionKey: "direct:acp:codex:paste" };
    const composerBase = { ...base, agentId: "codex", activeRun: undefined, session: pasteSession,
      harnessStatuses: { paste: { session: pasteSession, parsed: { reported: { embeddedContext: true, configOptions: [] }, availableCommands: [{ name: "compact", description: "Compact context" }] } } },
      attachPastedText: async (text: string) => { pasted = text; return new Promise<boolean>((resolve) => { finishPaste = resolve; }); },
    };
    root.render(<PasteFixture base={composerBase} />);
    await until(() => document.querySelector('textarea[aria-label="Message"]'));
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!;
    const paste = () => {
      const data = new DataTransfer(); data.setData("text/plain", "Large paste\n".repeat(4000));
      const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
      textarea.dispatchEvent(event); return event;
    };
    textarea.focus(); textarea.setSelectionRange(5, 14);
    assert(paste().defaultPrevented, "Supported large paste stayed inline");
    await until(() => pasted.length > 32000);
    assert(textarea.value === "Keep selection here", "Paste removed the selection before attachment admission");
    finishPaste(true);
    await until(() => textarea.value === "Keep  here" && textarea.selectionStart === 5);
    pasted = "";
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "v", metaKey: true, shiftKey: true, bubbles: true }));
    assert(!paste().defaultPrevented && !pasted, "Explicit inline paste was converted");
    root.render(<PasteFixture base={{ ...composerBase, harnessStatuses: {} }} />);
    await until(() => Object.keys(window.testWorkspace.harnessStatuses as object).length === 0);
    assert(!paste().defaultPrevented && !pasted, "Unsupported agent received a text resource");

    const commandBase = composerBase;
    const commandState = (names: string[]) => ({ paste: { session: pasteSession, parsed: { reported: { embeddedContext: true, configOptions: [] },
      availableCommands: names.map((name) => ({ name, description: `Run ${name}`, inputHint: "Optional input" })),
    } } });
    root.render(<PasteFixture base={{ ...commandBase, harnessStatuses: commandState(["compact", "review"]) }} />);
    await until(() => document.querySelector('[aria-label="Agent and model"]'));
    document.querySelector<HTMLElement>('[aria-label="Agent and model"]')!.click();
    await until(() => document.querySelector('.agent-model-picker'));
    assert(!button("Agent commands") && !button("Compact conversation"), "Agent commands and compact are still drawn inside the model picker");
    document.querySelector('.agent-model-picker')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await until(() => !document.querySelector('.agent-model-picker'));
    /* An agent's own commands are in the "/" menu; the palette's entry puts the slash there and keeps what was being written. */
    const setAside: string[] = [];
    root.render(<PasteFixture base={{ ...commandBase, harnessStatuses: commandState(["compact", "review"]),
      setAsideDraft: () => { setAside.push(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!.value); return true; } }} />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    window.dispatchEvent(new CustomEvent(INSERT_COMMAND_EVENT, { detail: { text: "/" } }));
    await until(() => Array.from(document.querySelectorAll('.suggest-menu [role="option"]')).some((option) => option.textContent?.includes("review")));
    const message = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')!;
    assert(message.value === "/" && document.activeElement === message, "The commands entry did not open the menu in the message box");
    assert(setAside.length === 1 && setAside[0] === "Keep  here", "Opening the commands dropped the draft");
    assert(document.querySelector('[aria-label="Attach files"]') && document.querySelector('[aria-label="Send message"]'), "Composer hid a primary action");
    /* Claude's and Codex's own sessions list theirs too, once each, and only for the agent the message goes to. */
    const offered = () => Array.from(document.querySelectorAll('.suggest-menu [role="option"]'), (option) => option.textContent ?? "");
    for (const [id, picked] of [["claude", "claude"], ["codex", "codex"], ["claude", "codex"]] as const) {
      const session = { id: "paste", harnessId: id, harnessState: "waiting", openclawSessionKey: `direct:${id}:${id}:paste` };
      const status = commandState(["compact", "review"]).paste;
      root.render(<PasteFixture key={`${id}-${picked}`} base={{ ...commandBase, agentId: picked, session, harnessStatuses: { paste: { ...status, session } }, setAsideDraft: () => true }} />);
      await new Promise((resolve) => setTimeout(resolve, 20));
      window.dispatchEvent(new CustomEvent(INSERT_COMMAND_EVENT, { detail: { text: "/" } }));
      await until(() => offered().some((text) => text.includes("/new")));
      const count = (name: string) => offered().filter((text) => text.startsWith(name)).length;
      const wanted = id === picked ? 1 : 0;
      assert(count("/review") === wanted && count("/compact") === wanted, `The menu for a native ${id} session with ${picked} selected listed ${offered().join(" | ")}`);
    }

    const latest = { id: "latest", sessionId: "history-thread", projectId: "history-project", status: "completed", agentId: "codex", prompt: "Latest" } as Run;
    const old = { ...latest, id: "old", prompt: "Earlier review" };
    let read = 0;
    const child = (id: string, title: string) => ({ id, runId: old.id, sessionId: old.sessionId, type: "tool", timestamp: "2026-05-01T10:00:00.000Z", data: { toolCallId: id, status: "in_progress", delegation: { title, role: "reviewer" } } });
    const historyBase = { ...base, projectId: latest.projectId, session: { id: latest.sessionId }, activeRun: undefined, messages: [], showMessage: () => {},
      runs: [latest, old], events: [], api: { listRunEventPage: async () => { read++; return { hasMore: true, events: read === 1 ? [child("child", "Recorded review")] : [] }; } } };
    window.testWorkspace = historyBase;
    root.render(<ThreadAgents />);
    await until(() => document.querySelector('[aria-label="Delegated task"]')?.textContent?.includes("Recorded review"));
    assert(read === 5, `A long turn was read ${read} pages deep, not a bounded 5`);
    assert(document.body.textContent?.includes("Last reported") && document.body.textContent?.includes("Some of its subagents may be missing"), "Historical child status or retention was overstated");
    // A read that ends after the person has moved on belongs to the conversation it was for.
    let finish!: (value: unknown) => void;
    window.testWorkspace = { ...historyBase, session: { id: "history-thread-2" }, runs: [latest, old].map((run) => ({ ...run, sessionId: "history-thread-2" })), api: { listRunEventPage: () => new Promise((resolve) => { finish = resolve; }) } };
    root.render(<ThreadAgents />);
    await until(() => document.body.textContent?.includes("Looking through this conversation") && finish);
    window.testWorkspace = { ...historyBase, session: { id: "another-thread" } };
    root.render(<ThreadAgents />);
    await until(() => !document.querySelector('[aria-label="Delegated task"]'));
    finish({ hasMore: false, events: [child("foreign", "Stale child")] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert(!document.body.textContent?.includes("Stale child"), "Historical completion crossed threads");

    let draft = "Unfinished implementation notes";
    const pr = { number: 42, title: "Review fixture", url: "https://example.test/pull/42", state: "OPEN", isDraft: false };
    window.testWorkspace = { ...base, setInspectorTab: () => {}, inspectorTab: "changes", git: { isRepo: true, branch: "fixture", files: [] },
      setDraft: (update: string | ((value: string) => string)) => { draft = typeof update === "function" ? update(draft) : update; },
      api: { ...(base.api as object), gitDiff: async () => "", listPullRequests: async () => ({ items: [pr] }), getPullRequest: async () => undefined } };
    root.render(<Inspector />);
    await until(() => document.querySelector(".panel-pr-row"));
    document.querySelector<HTMLButtonElement>(".panel-pr-row")!.click();
    await until(() => document.querySelector('[aria-label="More pull request options"]'));
    document.querySelector<HTMLButtonElement>('[aria-label="More pull request options"]')!.click();
    await until(() => button("Explain this PR"));
    button("Explain this PR").click();
    assert(draft.startsWith("Unfinished implementation notes\n\n") && draft.includes("Please explain PR #42"), "PR action replaced the existing draft");

    // A slow stack action must refresh the PR now being reviewed, not switch
    // back to its original selection and discard the new review draft.
    let finishMerge!: (value: boolean) => void;
    let confirmation: { onConfirm(): void } | undefined;
    const other = { ...pr, number: 43, title: "Next layer", url: "https://example.test/pull/43" };
    const stack = { number: 1, base: "main", layers: [pr, other].map((item) => ({
      number: item.number, title: item.title, state: "open" as const,
      headBranch: "layer-" + item.number, headSha: String(item.number).repeat(20),
    })) };
    let detailReads = 0;
    window.testWorkspace = { ...window.testWorkspace,
      setConfirm: (value: typeof confirmation) => { confirmation = value; },
      gitMergePullRequestStack: () => new Promise<boolean>((resolve) => { finishMerge = resolve; }),
      api: { ...(base.api as object), gitDiff: async () => "", listPullRequests: async () => ({ items: [pr, other] }),
        getPullRequest: async (_project: string, number: number) => {
          detailReads++;
          return { ...(number === 42 ? pr : other), stackDetail: stack,
            body: "Fixture", labels: [], checkRuns: [], activity: [], commits: [], reviewers: [], files: [], diff: "", additions: 0, deletions: 0 };
        } },
    };
    root.render(<Inspector />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.querySelector<HTMLButtonElement>('[aria-label="Retry loading pull request"], [aria-label="Refresh pull request"]')!.click();
    await until(() => button("Merge stack"));
    button("Merge stack").click();
    await until(() => confirmation);
    confirmation!.onConfirm();
    await until(() => finishMerge);
    Array.from(document.querySelectorAll<HTMLButtonElement>(".pr-stack-layer")).find((item) => item.textContent?.includes("#43"))!.click();
    await until(() => document.querySelector('.pr-stack-layer[aria-current="page"]')?.textContent?.includes("#43"));
    button("Code").click();
    await until(() => document.querySelector(".pr-floating-review-btn"));
    document.querySelector<HTMLButtonElement>(".pr-floating-review-btn")!.click();
    await until(() => document.querySelector('[aria-label="Review summary"]'));
    const comment = document.querySelector<HTMLTextAreaElement>('[aria-label="Review summary"]')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(comment, "Keep this new review draft");
    comment.dispatchEvent(new Event("input", { bubbles: true }));
    const beforeRefresh = detailReads;
    finishMerge(false); // Partial failure must also refresh current state.
    await until(() => detailReads > beforeRefresh);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert(document.querySelector('.pr-stack-layer[aria-current="page"]')?.textContent?.includes("#43"), "Stack completion reselected the original PR");
    assert(document.querySelector<HTMLTextAreaElement>('[aria-label="Review summary"]')?.value === "Keep this new review draft", "Stack refresh discarded another PR's draft");
  } finally { root.unmount(); window.capsule = originalApi; }
}
