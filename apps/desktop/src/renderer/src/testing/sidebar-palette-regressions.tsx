import type { SearchResults, Session, ThreadTriageAction } from "@capsule/shared";
import { ContentSearch } from "../features/shell/ContentSearch";
import { FilePicker } from "../features/shell/FilePicker";
import { Palette } from "../features/shell/Palette";
import { Sidebar } from "../features/shell/Sidebar";
import { ThreadActionsProvider } from "../features/threads/ThreadActions";
import { useCloseTab } from "../features/triage/useCloseTab";
import { isMac } from "../lib/keybindings";
import { SIDEBAR_GROUPING_KEY } from "../lib/sidebar";
import { assert, fill, settle, until } from "./control-harness";
import { PROJECT, thread, withWorkspace } from "./thread-navigation-regressions";

const OTHER = "other-project";
const query = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const dialog = (name: string) => query(`[role="dialog"][aria-label="${name}"]`);
const options = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'), (item) => item.querySelector(".search-dialog-copy > span")?.textContent ?? "");
const key = async (target: EventTarget, name: string, init: KeyboardEventInit = {}) => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, code: /^[a-z]$/i.test(name) ? `Key${name.toUpperCase()}` : name, bubbles: true, cancelable: true, ...init }));
  await settle();
};
const message = (id: string, sessionId: string, excerpt: string) => ({ id, sessionId, projectId: PROJECT, sessionTitle: sessionId, role: "assistant", excerpt });

/** Runs every check, then names all that failed, so one fault does not hide the next. */
function checks() {
  const failed: string[] = [];
  return {
    check: async (name: string, run: () => Promise<void>) => {
      try { await run(); } catch (error) { failed.push(`${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
    },
    finish: () => assert(!failed.length, `Sidebar and palette:\n${failed.join("\n")}`),
  };
}

function Dialogs() {
  useCloseTab();
  return <><Palette /><FilePicker /><ContentSearch /></>;
}

export async function runSidebarPaletteRegressions(host: HTMLElement) {
  const { check, finish } = checks();
  const mod: KeyboardEventInit = isMac() ? { metaKey: true } : { ctrlKey: true };
  /** False means something in the page took ⌘W, so the window stays. */
  const closeTab = () => window.dispatchEvent(new Event("capsule:close-tab", { cancelable: true }));

  await withWorkspace(host, [thread("harbor notes"), thread("second")], async (state) => {
    await until(() => state().sessionId === "harbor notes", "The conversation did not open");
    const field = () => query<HTMLInputElement>('.palette [role="combobox"]')!;
    const dialogs = [
      { name: "Search workspace", open: () => state().setPalette(true), shut: () => state().setPalette(false) },
      { name: "Search files", open: () => state().setFilePicker(true), shut: () => state().setFilePicker(false), toggle: { key: "p", init: mod } },
      { name: "Search in files", open: () => state().setContentSearch(true), shut: () => state().setContentSearch(false), toggle: { key: "f", init: { ...mod, shiftKey: true } } },
    ];
    for (const { name, open, shut, toggle } of dialogs) {
      await check(`${name} covers the workspace`, async () => {
        open();
        await until(() => dialog(name), "it did not open");
        try {
          const collapsed = state().sidebarCollapsed;
          await key(field(), "b", mod);
          await key(query(".search-dialog-close")!, "b", mod);
          assert(state().sidebarCollapsed === collapsed, "⌘B reached the sidebar behind it");
          for (const other of dialogs) if (other.toggle && other.name !== name) {
            await key(field(), other.toggle.key, other.toggle.init);
            assert(!dialog(other.name), `${other.name} opened over it`);
          }
          if (toggle) {
            await key(field(), toggle.key, toggle.init);
            assert(!dialog(name), "its own key no longer closes it");
            open();
            await until(() => dialog(name), "it did not open again");
          }
          assert(!closeTab(), "⌘W closed the window");
          await settle();
          assert(!dialog(name), "⌘W left it open");
          await key(document.body, "b", mod);
          assert(state().sidebarCollapsed !== collapsed, "⌘B stopped working once it closed");
          await key(document.body, "b", mod);
        } finally { shut(); await settle(); }
      });
    }

    await check("A held Backspace stays on the page", async () => {
      state().setPalette(true);
      await until(() => dialog("Search workspace"), "the palette did not open");
      fill(field(), "new conversation in…"); await settle();
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((item) => item.textContent?.startsWith("New conversation in…"))!.click();
      await until(() => dialog("New conversation in"), "the page did not open");
      await key(field(), "Backspace", { repeat: true });
      assert(dialog("New conversation in"), "holding Backspace left the page");
      await key(field(), "Backspace");
      assert(dialog("Search workspace"), "Backspace in an empty field no longer goes back");
    });
    state().setPalette(false); state().setPaletteQuery(""); await settle();

    await check("The open conversation is found by name", async () => {
      state().setPalette(true);
      await until(() => dialog("Search workspace"), "the palette did not open");
      assert(options().includes("second") && !options().includes("harbor notes"), `the empty list holds ${options().join()}`);
      fill(field(), "harbor"); await settle();
      assert(options().includes("harbor notes"), `searching found ${options().slice(0, 5).join()}`);
    });

    await check("Results of an earlier search are not offered for another", async () => {
      fill(field(), "payload");
      await until(() => options().includes("found payload"), "the message was not found");
      fill(field(), "payloa"); await settle();
      assert(options().includes("found payload"), "results blinked out while the same word was being typed");
      fill(field(), "lantern"); await settle();
      assert(!options().includes("found payload"), "Enter would open the previous search's result");
    });
  }, {
    lenient: true, page: () => <Dialogs />,
    api: { search: async (text: string): Promise<SearchResults> => text === "lantern" ? new Promise<never>(() => {})
      : { runs: [], messages: text.startsWith("payloa") ? [message("hit", "found payload", "the payload shape")] : [] } as unknown as SearchResults },
  });

  let sessions: Session[] = [];
  const sidebar = (grouping: string, threads: Session[]) => {
    sessions = threads;
    return {
      lenient: true,
      page: () => { localStorage.setItem(SIDEBAR_GROUPING_KEY, grouping); return <ThreadActionsProvider><style>{".sidebar-scroll { flex: none !important; height: 80px !important; overflow: auto !important; }"}</style><Sidebar /></ThreadActionsProvider>; },
      api: {
        isDesktop: true, updateStatus: async () => ({ state: "current" }),
        listProjects: async () => [{ id: PROJECT, name: "Fixture" }, { id: OTHER, name: "Other" }],
        listSessions: async () => sessions,
        search: async (text: string) => ({ runs: [], messages: text === "number" ? [message("hit", "number 1", "a number in a reply")] : [] }),
        triageSession: async (id: string, action: ThreadTriageAction) => {
          if (action.kind === "settle") sessions = sessions.map((item) => item.id === id ? { ...item, settledAt: "2026-11-15T00:00:00.000Z" } : item);
          return sessions.find((item) => item.id === id);
        },
      },
    };
  };
  const list = () => query(".sidebar-scroll")!;
  const rows = () => Array.from(document.querySelectorAll<HTMLElement>("[data-thread-item]"));
  const row = (id: string) => query(`[data-thread-id="${id}"]`)!;
  const spoken = () => query('.sidebar > [role="status"]')?.textContent ?? "";
  const mouse = async (id: string, kind: "click" | "dblclick", init: MouseEventInit = {}) => { row(id).dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, detail: 1, ...init })); await settle(); };

  const many = Array.from({ length: 12 }, (_, index) => thread(`number ${index + 1}`, { createdAt: `2026-11-${10 + index}T10:00:00.000Z`, updatedAt: `2026-11-${10 + index}T10:00:00.000Z` }));
  await withWorkspace(host, many, async (state) => {
    await until(() => rows().length === 12 && state().sessionId, "The sidebar did not list the conversations");

    await check("Settings gives the list back where it was", async () => {
      list().scrollTop = 120; await settle();
      const top = list().scrollTop;
      assert(top > 60, `the list did not scroll: ${top}`);
      state().setView("settings");
      await until(() => query('[aria-label="Search settings"]'), "Settings did not take the sidebar");
      state().setView("chat");
      await until(() => rows().length, "the list did not come back");
      await settle();
      assert(Math.abs(list().scrollTop - top) < 2, `it came back at ${list().scrollTop}, not ${top}`);
    });

    await check("A conversation opened from Settings is in sight", async () => {
      const ids = rows().map((item) => item.dataset.threadId!);
      const last = ids.at(-1)!;
      state().setProjectId(PROJECT, ids[0]!);
      await until(() => state().sessionId === ids[0], "the first conversation did not open"); await settle();
      list().scrollTop = 0; await settle();
      state().setView("settings");
      await until(() => query('[aria-label="Search settings"]'), "Settings did not take the sidebar");
      state().setProjectId(PROJECT, last);
      await until(() => state().sessionId === last, "the conversation did not open");
      await settle();
      state().setView("chat");
      await until(() => rows().length, "the list did not come back");
      await settle(); await settle();
      const at = row(last).getBoundingClientRect(), box = list().getBoundingClientRect();
      assert(at.bottom <= box.bottom + 1 && at.top >= box.top - 1, `its row is at ${at.top}–${at.bottom} in ${box.top}–${box.bottom}`);
    });

    await check("Settling from the keyboard keeps focus in the list", async () => {
      const settleAt = async (index: number) => {
        const target = rows()[index]!;
        const id = target.dataset.threadId!;
        const button = target.querySelector<HTMLButtonElement>('[aria-label="Settle conversation"]')!;
        button.focus(); button.click();
        await until(() => sessions.find((item) => item.id === id)?.settledAt, "it was not settled");
        await state().refresh();
        await until(() => !rows().some((item) => item.dataset.threadId === id), "its row stayed");
        await settle();
        return document.activeElement as HTMLElement;
      };
      const next = rows()[3]!.dataset.threadId;
      const focused = await settleAt(2);
      assert(focused === rows()[2] && focused.dataset.threadId === next, `focus went to ${focused.dataset.threadId ?? focused.tagName}`);
      // Someone who has moved on is left alone.
      const search = query<HTMLInputElement>('[aria-label="Search conversations"]')!;
      const button = rows()[1]!.querySelector<HTMLButtonElement>('[aria-label="Settle conversation"]')!;
      const id = rows()[1]!.dataset.threadId!;
      button.focus(); button.click(); search.focus();
      await until(() => sessions.find((item) => item.id === id)?.settledAt, "it was not settled");
      await state().refresh(); await settle();
      await until(() => document.activeElement === search, "focus was taken from the search field");
    });

    const search = query<HTMLInputElement>('[aria-label="Search conversations"]')!;
    await check("Search says what is highlighted and when nothing matches", async () => {
      fill(search, "number 7"); await settle();
      await key(search, "ArrowDown");
      assert(spoken().includes("number 7") && spoken().includes("1 of 1"), `the highlighted conversation was announced as “${spoken()}”`);
      fill(search, "number");
      const hit = await until(() => query("[data-message-hit]"), "the message was not found");
      assert(spoken() === "", `typing announced “${spoken()}”`);
      await key(search, "ArrowUp");
      assert(hit.classList.contains("search-highlight") && spoken().includes("a number in a reply"), `the highlighted message was announced as “${spoken()}”`);
      fill(search, "zzz");
      await until(() => spoken().includes("No conversations match this search."), `an empty search announced “${spoken()}”`);
      await key(search, "Escape");
      assert(spoken() === "", `clearing left “${spoken()}”`);
    });
    fill(search, ""); await settle();

    await check("A quick click on the next row opens it", async () => {
      const [first, second] = rows().map((item) => item.dataset.threadId!).filter((id) => id !== state().sessionId);
      await mouse(first!, "click");
      await until(() => state().sessionId === first, "the first row did not open");
      await mouse(second!, "click", { detail: 2 });
      await until(() => state().sessionId === second, "the second row did not open");
      await mouse(second!, "dblclick", { detail: 2 });
      assert(!query('[aria-label="Conversation title"]'), "two rows clicked once each started a rename");
      await mouse(second!, "click"); await mouse(second!, "click", { detail: 2 }); await mouse(second!, "dblclick", { detail: 2 });
      const title = await until(() => query('[aria-label="Conversation title"]'), "a double click no longer renames");
      await key(title, "Escape");
    });
  }, sidebar("recent", many));

  const placed = [thread("near"), thread("beside"), thread("far", { projectId: OTHER })];
  await withWorkspace(host, placed, async (state) => {
    await until(() => rows().length === 3 && state().sessionId, "The sidebar did not list the conversations");
    await check("Actions reach only the picked rows on screen", async () => {
      state().setProjectId(PROJECT, "beside");
      await until(() => state().sessionId === "beside", "the conversation did not open");
      await mouse("near", "click", { metaKey: true }); await mouse("far", "click", { metaKey: true });
      assert(spoken() === "3 conversations selected", `picking announced “${spoken()}”`);
      query('[data-project-id="other-project"] .project-toggle')!.click(); await settle();
      assert(!row("far"), "the project did not fold");
      assert(spoken() === "2 conversations selected", `with one folded away it still says “${spoken()}”`);
      row("near").querySelector<HTMLButtonElement>('[aria-label="Conversation actions"]')!.click();
      await until(() => query('[role="menuitem"]'), "the menu did not open");
      const offered = Array.from(document.querySelectorAll('[role="menuitem"]'), (item) => item.textContent?.trim());
      assert(offered.includes("Delete 2 conversations…"), `the menu offered ${offered.join()}`);
      await key(document.activeElement ?? document.body, "Escape");
    });
  }, sidebar("project", placed));
  finish();
}
