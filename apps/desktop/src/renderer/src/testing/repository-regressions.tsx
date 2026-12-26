import { createRoot } from "react-dom/client";
import type { HunkApply } from "@capsule/shared";
import { CloneRepositoryDialog } from "../features/shell/CloneRepositoryDialog";
import { Toasts } from "../features/toasts/Toasts";
import { ReviewDiff } from "../features/review/ReviewDiff";
import { ToastProvider } from "../lib/toasts";
import { assert, button, fill, settle, until, workspace } from "./control-harness";

/** Cloning, and taking back a rejected change. */
export async function runRepositoryRegressions(host: HTMLElement) {
  await closesWhileCloning(host);
  await undoesARejectedHunk(host);
}

async function closesWhileCloning(host: HTMLElement) {
  const root = createRoot(host);
  let closed = 0;
  const listeners = new Set<(payload: unknown) => void>(), stopped: string[] = [], opened: string[] = [];
  let id = "", watched: (() => boolean) | undefined, finish!: (project: { id: string }) => void;
  window.testWorkspace = workspace({
    setProjectId: (project: string) => { opened.push(project); },
    cloneRepository: (input: { id: string }, isWatched: () => boolean) => { id = input.id; watched = isWatched; return new Promise((resolve) => { finish = resolve; }); },
  }, { pickDirectory: async () => "/tmp/code", cancelClone: async (clone: string) => { stopped.push(clone); return true; },
    on: (_name: string, listener: (payload: unknown) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } });
  const tell = async (step: string, percent: number, clone = id) => { for (const listener of listeners) listener({ command: "clone-progress", id: clone, step, percent }); await settle(); };
  try {
    root.render(<ToastProvider><CloneRepositoryDialog onClose={() => { closed += 1; }} /><Toasts /></ToastProvider>);
    const remote = await until(() => document.querySelector<HTMLInputElement>(".palette-backdrop input"), "The clone dialog did not open");
    fill(remote, "https://example.test/owner/repo.git");
    const choose = await until(() => Array.from(document.querySelectorAll<HTMLButtonElement>(".palette-backdrop button")).find((item) => /choose|browse|folder/i.test(item.textContent ?? "")), "No folder button");
    choose.click();
    const submit = await until(() => { const item = document.querySelector<HTMLButtonElement>('.palette-backdrop button[type="submit"]'); return item && !item.disabled && item; }, "Clone is not offered");
    submit.click();
    await settle();
    await tell("downloading", 90, "another");
    await tell("downloading", 42);
    assert(document.querySelector(".clone-progress")?.textContent === "Downloading 42%", `Progress reads ${document.querySelector(".clone-progress")?.textContent}`);
    button(document, "Cancel clone")!.click(); await settle();
    assert(stopped.join() === id && button(document, "Cancel clone")!.disabled, "Cancel did not reach the clone");
    const close = document.querySelector<HTMLButtonElement>('.palette-backdrop [aria-label="Close dialog"]');
    assert(close && !close.disabled, "The dialog cannot be closed while a clone runs");
    close.click();
    assert(closed === 1, "Close did nothing while a clone runs");
    root.render(<ToastProvider><Toasts /></ToastProvider>); await settle();
    await tell("unpacking", 7);
    assert(document.body.textContent?.includes("Unpacking 7%") && button(document, "Cancel"), "A clone left running shows nothing");
    assert(watched?.() === false, "A clone finished behind the person still takes them to its project");
    finish({ id: "new-project" }); await settle();
    button(document, "Open")!.click(); await settle();
    assert(opened.join() === "new-project" && !document.body.textContent?.includes("Unpacking"), "The finished clone cannot be opened from its notice");
  } finally { root.unmount(); await settle(); }
}

const PATCH = "diff --git a/app.ts b/app.ts\n--- a/app.ts\n+++ b/app.ts\n@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n@@ -20,3 +20,4 @@\n twenty\n twenty-one\n+inserted\n twenty-two\n";

async function undoesARejectedHunk(host: HTMLElement) {
  const root = createRoot(host);
  const applied: HunkApply[] = [];
  window.testWorkspace = workspace({ git: { files: [] }, gitApplyHunk: async (apply: HunkApply) => { applied.push(apply); }, reloadGit: async () => {} },
    { gitScopedDiff: async () => ({ patch: PATCH }) });
  try {
    root.render(<ToastProvider><ReviewDiff projectId="p" sessionId="s" thread="undo-thread" selection={{ kind: "unstaged" }} ignoreWhitespace={false} onShowAll={() => {}} /><Toasts /></ToastProvider>);
    const reject = await until(() => button(host, "Reject"), "No Reject on a hunk");
    reject.click();
    await until(() => applied.length === 1, "Reject did not apply");
    const undo = await until(() => button(document, "Undo"), "A rejected change offers no Undo");
    undo.click();
    await until(() => applied.length === 2, "Undo did not apply");
    assert(applied[0]!.worktree!.reverse && !applied[1]!.worktree!.reverse && applied[0]!.worktree!.patch === applied[1]!.worktree!.patch, "Undo is not the reverse of the rejection");
  } finally { root.unmount(); await settle(); }
}
