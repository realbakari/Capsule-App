import { useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ConfirmDialog } from "../features/shell/ConfirmDialog";
import { MenuSelect } from "../features/shell/MenuSelect";
import { SearchDialog, type SearchDialogItem } from "../features/shell/SearchDialog";
import { useGitActions } from "../features/shell/use-git-actions";
import { ignoreHeldKeys } from "../lib/held-keys";
import { useModalFocus } from "../lib/modal-focus";
import { assert, button, each, fill, hold, press, settle, until, workspace } from "./control-harness";

type Show = (node: ReactNode, values?: Record<string, unknown>) => Promise<void>;
type Ask = { title: string; onConfirm: () => void };

const branches = ["alpha", "beta", "gamma"].map((id) => ({ id, label: id }));
const search = { label: "Filter branches", placeholder: "Search", empty: "None" };
const key = (target: EventTarget, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));

/** A question the workspace holds, as it holds the real one. */
function Asking({ children, values }: { children: ReactNode; values?: Record<string, unknown> }) {
  const [confirm, setConfirm] = useState<Ask>();
  window.testWorkspace = workspace({ confirm, setConfirm, ...values });
  return <>{children}<ConfirmDialog /></>;
}

const checks: Record<string, (scope: HTMLElement, show: Show) => Promise<void>> = {
  "Enter held on Push asks and does not answer": async (scope, show) => {
    const pushes: unknown[] = [];
    const Push = () => { const actions = useGitActions(); return <button type="button" onClick={() => void actions.push()}>Push</button>; };
    await show(<Asking values={{ git: { branch: "main", defaultBranch: "main", branches: ["main"], remoteBranches: [], ahead: 1, pushRemote: "origin" }, gitPush: async (options: unknown) => { pushes.push(options); return true; } }}><Push /></Asking>);
    button(scope, "Push")!.focus();
    await hold("Enter");
    assert(scope.querySelector('[role="alertdialog"]'), "The question did not stay open");
    assert(!pushes.length, "Holding Enter pushed to the default branch");
    await press("Enter");
    assert(pushes.length === 1, "A second press did not answer the question");
  },
  "Enter held on an answer does not answer the question after it": async (scope, show) => {
    const answered: string[] = [];
    const Two = () => <button type="button" onClick={() => {
      const { setConfirm } = window.testWorkspace as unknown as { setConfirm: (ask?: Ask) => void };
      setConfirm({ title: "First", onConfirm: () => { answered.push("first"); setConfirm({ title: "Second", onConfirm: () => { answered.push("second"); setConfirm(undefined); } }); } });
    }}>Ask</button>;
    await show(<Asking><Two /></Asking>);
    button(scope, "Ask")!.click();
    await settle();
    await hold("Enter");
    assert(answered.join() === "first", `It answered ${answered.join()}`);
  },
  "Enter held in the palette opens a page and picks nothing on it": async (scope, show) => {
    const opened: string[] = [];
    function Pages() {
      const [page, setPage] = useState(false);
      const items: SearchDialogItem[] = page
        ? [{ id: "one", label: "Project one", group: "New conversation in", onSelect: () => { opened.push("one"); } }]
        : [{ id: "new-in", label: "New conversation in…", group: "Actions", keepOpen: true, onSelect: () => setPage(true) }];
      return <SearchDialog title="Commands" placeholder="" query="" onQueryChange={() => {}} empty="" onClose={() => {}} items={items} />;
    }
    await show(<Pages />);
    await hold("Enter");
    assert(scope.textContent!.includes("Project one"), "Enter did not open the page");
    assert(!opened.length, "Holding Enter also picked the first project");
    await press("Enter");
    assert(opened.length === 1, "A second press did not pick the project");
  },
  "Escape held goes back one page and leaves the palette open": async (scope, show) => {
    const left: string[] = [];
    function Pages() {
      const [page, setPage] = useState(true);
      return <SearchDialog title="Commands" placeholder="" query="" onQueryChange={() => {}} empty="" onClose={() => left.push("closed")} items={[]}
        onBack={page ? () => { left.push("back"); setPage(false); } : undefined} />;
    }
    await show(<Pages />);
    await hold("Escape");
    assert(left.join() === "back", `Holding Escape did ${left.join()}`);
    await press("Escape");
    assert(left.join() === "back,closed", "A second press did not close the palette");
  },
  "Escape held closes a menu and leaves its dialog open": async (scope, show) => {
    let closed = 0;
    function Dialog() {
      const ref = useRef<HTMLDivElement>(null);
      useModalFocus(ref, true, () => { closed += 1; });
      return <div ref={ref} role="dialog" tabIndex={-1}><MenuSelect ariaLabel="Base" value="beta" options={branches} onChange={() => {}} /></div>;
    }
    await show(<Dialog />);
    scope.querySelector<HTMLButtonElement>(".menu-select-trigger")!.click();
    await until(() => document.querySelector(".menu-select-pop"), "No menu");
    await hold("Escape");
    assert(!document.querySelector(".menu-select-pop"), "Escape did not close the menu");
    assert(!closed, "Holding Escape also closed the dialog");
    await press("Escape");
    assert(closed === 1, "A second press did not close the dialog");
  },
  "Enter held on a searchable menu opens it and picks nothing": async (scope, show) => {
    const picked: string[] = [];
    await show(<MenuSelect ariaLabel="Base" value="beta" options={branches} onChange={(id) => picked.push(id)} search={search} />);
    scope.querySelector<HTMLButtonElement>(".menu-select-trigger")!.focus();
    await hold("Enter");
    assert(document.querySelector(".menu-select-pop"), "Holding Enter did not leave the menu open");
    assert(!picked.length, `Holding Enter picked ${picked.join()}`);
    await press("Enter");
    assert(!picked.length, `With nothing typed, a second press picked ${picked.join()}`);
    assert(!document.querySelector(".menu-select-pop") && document.activeElement?.matches(".menu-select-trigger"), "A second press did not close the menu");
  },
  "Enter picks from a searchable menu only once something is typed": async (scope, show) => {
    const picked: string[] = [];
    await show(<MenuSelect ariaLabel="Base" value="beta" options={branches} onChange={(id) => picked.push(id)} search={search} />);
    const trigger = scope.querySelector<HTMLButtonElement>(".menu-select-trigger")!;
    for (const [typed, expected] of [[" ", ""], ["a", "alpha"]] as const) {
      trigger.click();
      const field = await until(() => document.querySelector<HTMLInputElement>(".menu-select-search input"), "No search field");
      fill(field, typed); await settle();
      await press("Enter");
      assert(picked.join() === expected, `After typing “${typed}” Enter picked ${picked.join() || "nothing"}`);
      assert(!document.querySelector(".menu-select-pop"), `After typing “${typed}” Enter left the menu open`);
    }
  },
  "only a plain Enter picks the first match of a searchable menu": async (scope, show) => {
    const picked: string[] = [];
    await show(<MenuSelect ariaLabel="Base" value="beta" options={branches} onChange={(id) => picked.push(id)} search={search} />);
    scope.querySelector<HTMLButtonElement>(".menu-select-trigger")!.click();
    const field = await until(() => document.querySelector<HTMLInputElement>(".menu-select-search input"), "No search field");
    fill(field, "ga"); await settle();
    for (const [name, init] of [["Shift", { shiftKey: true }], ["Command", { metaKey: true }], ["Control", { ctrlKey: true }], ["Option", { altKey: true }], ["a composed word", { isComposing: true }], ["key code 229", { keyCode: 229 }]] as Array<[string, KeyboardEventInit]>) {
      key(field, { key: "Enter", ...init }); await settle();
      assert(!picked.length, `Enter with ${name} picked ${picked.join()}`);
    }
    key(field, { key: "Escape", isComposing: true }); await settle();
    assert(field.isConnected, "Escape for the input method closed the menu");
    key(field, { key: "Enter" }); await settle();
    assert(picked.join() === "gamma", "Enter no longer picks the first match");
  },
  "a held key still types lines, and a terminal gets every repeat": async (scope, show) => {
    const reached: string[] = [];
    await show(<><textarea aria-label="Notes" />
      <div data-keymap-context="terminal"><textarea aria-label="Shell" onKeyDown={(event) => reached.push(event.key)} /></div></>);
    const [notes, shell] = Array.from(scope.querySelectorAll("textarea"));
    notes!.focus();
    await hold("Enter");
    assert(notes!.value === "\n\n\n\n", `Holding Enter typed ${notes!.value.length} lines`);
    shell!.focus();
    await hold("Escape");
    assert(reached.length === 4, `The terminal got ${reached.length} of 4 keys`);
  },
  "a terminal that takes focus while Escape is held is not interrupted": async (scope, show) => {
    const reached: string[] = [];
    await show(<><button type="button" onKeyDown={() => scope.querySelector("textarea")!.focus()}>Close</button>
      <div data-keymap-context="terminal"><textarea aria-label="Shell" onKeyDown={(event) => reached.push(event.key)} /></div></>);
    button(scope, "Close")!.focus();
    await hold("Escape");
    assert(!reached.length, `The terminal got ${reached.length} keys pressed elsewhere`);
  },
};

window.runControlRegressions = async () => {
  const host = document.getElementById("root")!;
  // As main.tsx does, before anything is drawn.
  ignoreHeldKeys(window);
  const failures: string[] = [];
  await each(Object.entries(checks).map(([name, check]) => [name, async () => {
    const scope = document.createElement("div");
    host.append(scope);
    const root = createRoot(scope);
    window.testWorkspace = workspace();
    try { await check(scope, async (node) => { root.render(node); await settle(); }); }
    finally { root.unmount(); scope.remove(); await settle(); }
  }]), failures);
  if (failures.length) throw new Error(failures.join("\n\n"));
  return "Held key regressions passed";
};
