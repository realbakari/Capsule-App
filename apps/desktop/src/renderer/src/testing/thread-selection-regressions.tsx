import type { ThreadTriageAction } from "@capsule/shared";
import { Sidebar } from "../features/shell/Sidebar";
import { ThreadActionsProvider } from "../features/threads/ThreadActions";
import { SnoozeDialog } from "../features/triage/SnoozeDialog";
import { assert, settle, until } from "./control-harness";
import { promptDraftKey } from "../lib/prompt-stash";
import { PROJECT, thread, undo, withWorkspace } from "./thread-navigation-regressions";

/** Several conversations picked in the sidebar are settled, archived or deleted in one step, with one Undo. */
export async function runThreadSelectionRegressions(host: HTMLElement) {
  const triaged: string[] = [];
  let refuse = "";
  const names = ["one", "two", "three", "four", "five"];
  const threads = names.map((id) => thread(id, { ...(id === "two" ? { snoozedUntil: undefined } : {}), ...(id === "five" ? { workspaceMode: "worktree" as const } : {}) }));
  const row = (id: string) => host.querySelector<HTMLElement>(`[data-thread-id="${id}"]`)!;
  const picked = () => Array.from(host.querySelectorAll<HTMLElement>(".thread-row.picked"), (node) => node.dataset.threadId).join();
  const click = async (id: string, keys: MouseEventInit = {}) => { row(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...keys })); await settle(); };
  const key = async (node: Element, name: string, keys: KeyboardEventInit = {}) => { node.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...keys })); await settle(); };
  const items = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
  const menu = async (id: string) => { row(id).querySelector<HTMLButtonElement>('[aria-label="Conversation actions"]')!.click(); await until(() => items().length, "The menu did not open"); return items().map((item) => item.textContent?.trim() ?? ""); };
  const choose = async (label: string) => { items().find((item) => item.textContent?.trim() === label)!.click(); await settle(); };
  const toasts = () => Array.from(document.querySelectorAll(".toast:not(.is-leaving)"), (node) => node.textContent ?? "").join(" | ");

  await withWorkspace(host, threads, async (state, calls, store) => {
    await until(() => row("one") && state().sessionId === "one", "The sidebar did not list the conversations");
    const mac = { metaKey: true };
    await click("three", mac);
    assert(picked() === "one,three" && state().sessionId === "one", `⌘-click picked ${picked()} and opened ${state().sessionId}`);
    assert(host.querySelector('.sidebar [role="status"]')?.textContent === "2 conversations selected", "Picking was not announced");
    assert(row("three").getAttribute("aria-label")?.includes("selected"), "A picked row did not say so");
    await key(row("three"), "Escape");
    assert(picked() === "", "Escape did not let go");
    await click("three", { shiftKey: true });
    assert(picked() === "one,two,three", `Shift-click from the open conversation picked ${picked()}`);
    await key(row("three"), "ArrowDown", { shiftKey: true });
    assert(picked() === "one,two,three,four", `Shift-arrow picked ${picked()}`);
    await click("two", mac);
    assert(picked() === "one,three,four", "⌘-click did not take a row out");

    assert((await menu("two")).includes("Rename") && picked() === "", "A menu on another row was still about the selection");
    await key(document.activeElement ?? document.body, "Escape");

    await click("three", mac);
    const offered = await menu("three");
    assert(offered.join() === "Settle,Snooze…,Tags…,Archive,Delete 2 conversations…", `The menu for two offered ${offered.join()}`);
    refuse = "three";
    await choose("Settle");
    await until(() => toasts().includes("Settled 1 of 2 conversations"), `One that failed was not named: ${toasts()}`);
    assert(toasts().includes("“three”") && triaged.join() === "settle:one", `Settling did ${triaged.join()}`);
    assert(picked() === "", "The selection stayed after its action");
    refuse = "";
    (await until(undo, "Settling offered no Undo")).click();
    await until(() => triaged.join() === "settle:one,unsettle:one", "Undo did not return what was settled");

    await click("two", mac); await menu("two"); await choose("Archive");
    await until(() => calls.join() === "archived:one,archived:two" && state().sessionId === "three", `Archiving two did ${calls.join()} and opened ${state().sessionId}`);
    assert(document.querySelectorAll(".toast:not(.is-leaving)").length === 1, "One action raised more than one message");
    (await until(undo, "Archiving offered no Undo")).click();
    await until(() => calls.slice(2).join() === "active:one,active:two", "Undo did not restore both");
    await until(() => state().sessionId === "one", "Undo left the person in another conversation");

    await until(() => row("one"), "The restored conversations did not come back");
    await click("five", mac); await menu("five"); await choose("Delete 2 conversations…");
    const question = await until(() => state().confirm, "Delete did not ask");
    assert(question.title === "Delete 2 conversations?" && question.detail?.includes("“five”: Its worktree folder is removed. Commits stay on its branch. .env is not in Git"), `Delete asked: ${question.title} ${question.detail}`);
    assert(!calls.some((call) => call.startsWith("deleted")), "Delete went ahead before the answer");
    const draftKey = (id: string) => promptDraftKey(PROJECT, id);
    for (const id of ["one", "two", "five"]) localStorage.setItem(draftKey(id), JSON.stringify({ prompt: `Unsent in ${id}`, attachments: [] }));
    question.onConfirm();
    await until(() => calls.filter((call) => call.startsWith("deleted")).join() === "deleted:one,deleted:five", `Delete removed ${calls.join()}`);
    await until(() => !localStorage.getItem(draftKey("one")) && !localStorage.getItem(draftKey("five")), "Unsent text of a deleted conversation stayed on disk");
    assert(localStorage.getItem(draftKey("two")), "Deleting some conversations took another one's draft");
    localStorage.removeItem(draftKey("two"));
    assert(store.sessions.length === 3 && !undo(), "Delete left something behind, or offered an Undo it cannot keep");
  }, {
    lenient: true,
    page: () => <ThreadActionsProvider><Sidebar /><SnoozeDialog /></ThreadActionsProvider>,
    api: {
      isDesktop: true, updateStatus: async () => ({ state: "current" }),
      triageSession: async (id: string, action: ThreadTriageAction) => {
        if (id === refuse) throw new Error("It is busy.");
        // Opening a conversation marks it read by itself; that is not part of this.
        if (action.kind !== "viewed") triaged.push(`${action.kind}:${id}`);
        return threads.find((item) => item.id === id);
      },
      inspectSessionRemoval: async () => ({ path: "/w/five", uncommitted: [], uncommittedCount: 0, localFiles: [".env"], localCount: 1, rebuilt: [] }),
    },
  });
}
