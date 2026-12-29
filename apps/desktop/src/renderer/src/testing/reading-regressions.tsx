import { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { parseUnifiedDiff, type FilePreview } from "@capsule/shared";
import { DIFF_PAGE_ROWS } from "../features/shell/DiffPager";
import { PagedFileDiffs } from "../features/shell/PagedFileDiffs";
import { DiffView } from "../features/shell/DiffView";
import { FilePreviewView } from "../features/shell/FilePreview";
import { ReviewDiff } from "../features/review/ReviewDiff";
import { PersistentTerminals } from "../features/terminal/TerminalDock";
import { findInPane } from "../lib/pane-find";
import { clearRememberedScroll, useRememberedScroll } from "../lib/remembered-scroll";
import { stepTerminalTab } from "../lib/terminal-requests";
import { ToastProvider } from "../lib/toasts";
import { assert, button, fill, settle, until, workspace } from "./control-harness";

/** Reading a long diff or an open file: its place, what a copy holds, and find. */
export async function runReadingRegressions(host: HTMLElement) {
  await keepsThePage(host);
  await comesBackToItsPlace(host);
  await copiesOnlyCode(host);
  await findsInReview(host);
  await findsInAFile(host);
  await opensAtALine(host);
  await stepsThroughTerminals(host);
}

/** The panel stays while its tools take turns, and what a tool shows is read again each time. */
async function comesBackToItsPlace(host: HTMLElement) {
  const root = createRoot(host);
  let arrive = () => {};
  function Diff() {
    const [rows, setRows] = useState(0);
    useLayoutEffect(() => { arrive = () => setRows(60); }, []);
    return <div>{rows ? Array.from({ length: rows }, (_, row) => <div key={row} style={{ height: 40 }}>{row}</div>) : "Reading…"}</div>;
  }
  function Panel({ tool, thread }: { tool: string; thread: string }) {
    const scroll = useRememberedScroll<HTMLDivElement>(`fixture:${thread}`);
    return tool === "review" ? <div ref={scroll} data-place style={{ height: 200, overflow: "auto" }}><Diff key={thread} /></div> : <p>{tool}</p>;
  }
  const show = async (tool: string, thread = "one") => { root.render(<Panel tool={tool} thread={thread} />); await settle(); };
  const read = async () => { arrive(); await settle(); };
  const pane = () => host.querySelector<HTMLElement>("[data-place]")!;
  try {
    clearRememberedScroll();
    await show("files"); await show("review"); await read();
    pane().scrollTop = 500; await settle();
    await show("files"); await show("review");
    assert(pane().scrollTop === 0, "The fixture's diff was there before it was read");
    await read();
    assert(pane().scrollTop === 500, `Review came back at ${pane().scrollTop}, not where it was left`);
    await show("review", "two"); await read();
    assert(pane().scrollTop === 0, "Another conversation's place was used");
    pane().scrollTop = 120; await settle();
    await show("review", "one"); await read();
    assert(pane().scrollTop === 500, `Changing conversation lost the place: ${pane().scrollTop}`);
    await show("review", "two");
    pane().dispatchEvent(new WheelEvent("wheel", { bubbles: true })); await read();
    assert(pane().scrollTop === 0, "Review moved under a reader who had started scrolling");
  } finally { root.unmount(); clearRememberedScroll(); }
}

const find = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
const count = () => document.querySelector(".browser-find-count")?.textContent;
const press = (node: Element, key: string, shiftKey = false) => node.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }));

/** Lines on a later page and in a folded file are found, and shown. */
async function findsInReview(host: HTMLElement) {
  const root = createRoot(host);
  const patch = longPatch(DIFF_PAGE_ROWS + 20) + longPatch(3, "other.ts");
  window.testWorkspace = workspace({ git: { files: [] }, reloadGit: async () => {} }, { gitScopedDiff: async () => ({ patch }) });
  try {
    root.render(<ToastProvider><div data-find-pane tabIndex={-1}><ReviewDiff projectId="p" sessionId="s" thread="find-thread" selection={{ kind: "unstaged" }} ignoreWhitespace={false} onShowAll={() => {}} /></div></ToastProvider>);
    const heads = await until(() => { const found = host.querySelectorAll<HTMLButtonElement>(".file-diff-head"); return found.length === 2 && found; }, "The diff did not open");
    heads[1]!.click(); await settle();
    assert(!findInPane(document.body), "Find opened in a pane that has no focus");
    host.querySelector<HTMLElement>("[data-find-pane]")!.focus();
    assert(findInPane(document.activeElement), "Review does not take the find key"); await settle();
    const field = await until(() => find("Find in changes"), "Review has no find");
    fill(field, "LINE2 "); await settle();
    assert(count() === "1 of 2", `Find counted ${count()}`);
    press(field, "Enter"); await settle();
    assert(count() === "2 of 2" && host.querySelector('[data-review-file="other.ts"] [data-found]')?.textContent?.includes("line2 "), "The match in a folded file was not opened");
    fill(field, `line${DIFF_PAGE_ROWS + 9} `); await settle();
    assert(host.querySelector('[data-review-file="long.ts"] [data-found]')?.textContent?.includes(`line${DIFF_PAGE_ROWS + 9} `), "The page holding the match did not open");
    press(field, "Escape"); await settle();
    assert(!find("Find in changes") && !host.querySelector("[data-found]") && document.activeElement?.hasAttribute("data-find-pane"), "Escape did not close find and return the keyboard");
  } finally { root.unmount(); await settle(); }
}

async function findsInAFile(host: HTMLElement) {
  const root = createRoot(host);
  const noop = () => {};
  const doc: FilePreview = { path: "a.ts", kind: "text", language: "ts", truncated: false, size: 40, revision: "1", contents: "const total = 1;\nreturn Total;\n" };
  window.testWorkspace = workspace({}, {});
  const show = (editing: boolean, contents = doc.contents!) => root.render(<FilePreviewView doc={{ ...doc, contents }} editing={editing} contents={contents} saveState="idle"
    onChange={noop} onMention={noop} onOpen={noop} onEdit={noop} onView={noop} onReload={noop} onOverwrite={noop} />);
  try {
    show(false); await settle();
    findInPane(host.querySelector(".file-preview-code")); await settle();
    fill(await until(() => find("Find in this file"), "An open file has no find"), "total"); await settle();
    assert(count() === "1 of 2", `Find counted ${count()}`);
    press(find("Find in this file")!, "Enter", true); await settle();
    assert(count() === "2 of 2", `The match before the first is ${count()}`);
    press(find("Find in this file")!, "Escape"); await settle();

    /* A long file: find begins where it is being read, not at its first line. Its lines wrap, so the parts that are not drawn are taller than their guessed height. */
    host.className = "panel-file-preview-pane";
    host.style.cssText = "display: flex; flex-direction: column; height: 300px; width: 340px";
    show(false, Array.from({ length: 900 }, (_, index) => `const total${index + 1} = ${index % 2 ? "even" : "odd"}; // ${"wide ".repeat(index % 3 * 12)}`).join("\n")); await settle();
    const page = host.querySelector<HTMLElement>(".file-preview-code")!;
    const line = (number: number) => page.querySelector<HTMLElement>(`.code-line[data-line="${number}"]`)!;
    line(600).scrollIntoView({ block: "start" }); await settle();
    assert(page.scrollTop > 1000, "The long file does not scroll in its own box");
    findInPane(page); await settle();
    const box = find("Find in this file")!;
    fill(box, "t"); await settle();
    const first = Number(count()?.split(" of ")[0]);
    fill(box, "total"); await settle();
    const nearest = Number(count()?.split(" of ")[0]);
    assert(nearest >= 599 && nearest <= 602, `Find began at match ${count()} with line 600 at the top, and ${first} for its first letter`);
    /* Typed a letter at a time, it stays with the match it is on. */
    line(600).scrollIntoView({ block: "start" }); await settle();
    fill(box, ""); await settle();
    for (const typed of ["t", "to", "tot", "tota", "total"]) { fill(box, typed); await settle(); }
    const stayed = Number(count()?.split(" of ")[0]);
    assert(stayed >= 599 && stayed <= 602, `Typing letter by letter moved from line 600 to match ${count()}`);
    fill(box, "total601"); await settle();
    assert(count() === "1 of 1", `Typing on found ${count()}`);
    fill(box, "even"); await settle();
    assert(count() === "301 of 450", `Another word began at ${count()}, not at the match in view`);
    line(1).scrollIntoView({ block: "start" }); await settle();
    fill(box, "odd"); await settle();
    assert(count() === "1 of 450", `Find went on from a match scrolled out of view: ${count()}`);
    line(898).scrollIntoView({ block: "start" }); await settle();
    fill(box, "total12 "); await settle();
    assert(count() === "1 of 1", "A match only above the screen was not found");
    press(box, "Escape"); await settle();
    host.className = ""; host.style.cssText = "";
    show(true, "draft\nmore draft\n"); await settle();
    findInPane(host.querySelector("textarea")); await settle();
    fill(find("Find in this file")!, "draft"); await settle();
    press(find("Find in this file")!, "Enter"); await settle();
    assert(count() === "2 of 2" && host.querySelector(".file-preview-code")?.textContent?.startsWith("draft"), "Find does not read the draft");
    press(find("Find in this file")!, "Escape"); await settle();
    const area = host.querySelector("textarea")!;
    await until(() => document.activeElement === area && area.selectionStart === 11 && area.selectionEnd === 16, `Closing find left the cursor at ${area.selectionStart}`);
    /* A draft has a cursor, and find begins there. */
    area.setSelectionRange(8, 8);
    findInPane(area); await settle();
    fill(find("Find in this file")!, "draft"); await settle();
    assert(count() === "2 of 2", `Find in a draft began at ${count()}, not at the cursor`);
  } finally { host.className = ""; host.style.cssText = ""; root.unmount(); await settle(); }
}

/** Lines that wrap make a part of the file taller than the height it is given before it is drawn. */
async function opensAtALine(host: HTMLElement) {
  const root = createRoot(host);
  const noop = () => {};
  const contents = Array.from({ length: 900 }, (_, index) => `const value${index + 1} = "${"wide ".repeat(18)}";`).join("\n");
  host.className = "panel-file-preview-pane";
  host.style.cssText = "display: flex; flex-direction: column; height: 300px; width: 340px";
  window.testWorkspace = workspace({}, {});
  try {
    const show = (number: number) => root.render(<FilePreviewView doc={{ path: "long.ts", kind: "text", language: "ts", truncated: false, size: 40, revision: "1", contents }} line={{ line: number }} editing={false} contents={contents} saveState="idle"
      onChange={noop} onMention={noop} onOpen={noop} onEdit={noop} onView={noop} onReload={noop} onOverwrite={noop} />);
    show(590);
    const page = await until(() => host.querySelector<HTMLElement>(".file-preview-code"), "The long file did not open");
    const middle = page.getBoundingClientRect().top + page.clientHeight / 2;
    const over = (node: Element) => { const box = node.getBoundingClientRect(); return box.top <= middle && box.bottom > middle; };
    // Only the part that is drawn there counts, since the lines of the others measure outside their part.
    const shown = () => Array.from(Array.from(page.querySelectorAll(".code-chunk")).find(over)?.querySelectorAll<HTMLElement>(".code-line") ?? []).find(over)?.dataset.line;
    await until(() => page.scrollTop > 0, "The file did not go to its line"); await settle(); await settle();
    assert(Math.abs(Number(shown()) - 590) <= 1, `A link to line 590 shows line ${shown()}`);
    const band = page.querySelector(".file-preview-line")!.getBoundingClientRect(), target = page.querySelector("[data-target]")!.getBoundingClientRect();
    assert(Math.abs(band.top - target.top) < 6, `The mark is ${Math.round(band.top - target.top)}px from its line`);
    const rest = async () => { for (let count = 0; count < 8; count++) await settle(); };
    // The part that ends at line 400 has not been drawn, and its last lines measure as if they were on screen here.
    show(440); await rest();
    findInPane(page); await settle();
    fill(await until(() => find("Find in this file"), "The long file has no find"), "value"); await settle();
    const began = Number(count()?.split(" of ")[0]);
    assert(began >= 430 && began <= 440, `Find began at match ${count()} with line 440 on screen`);
    press(find("Find in this file")!, "Escape"); await settle();
    // Line 410 brings that part on screen, and it pushes the line down as it takes its real height.
    show(410); await rest();
    assert(Math.abs(Number(shown()) - 410) <= 1, `A second link, to line 410, shows line ${shown()}`);
    show(590); await settle(); page.scrollTop = 0; await rest();
    assert(page.scrollTop === 0, `Scrolling right after opening a line was undone, to ${page.scrollTop}`);
  } finally { host.className = ""; host.style.cssText = ""; root.unmount(); await settle(); }
}

async function stepsThroughTerminals(host: HTMLElement) {
  const root = createRoot(host);
  let started = 0;
  const data: Array<(event: unknown) => void> = [];
  window.testWorkspace = workspace({ setDraft: () => {}, openFile: () => {} }, {
    platform: "darwin", terminalStart: async () => ({ id: `t${++started}` }), terminalStop: async () => {}, terminalInput: async () => {}, terminalReady: async () => true, terminalResize: async () => {},
    terminalAcknowledge: async () => {}, terminalIdle: async () => true, on: (name: string, listener: (event: unknown) => void) => { if (name === "terminalData") data.push(listener); return () => {}; },
  });
  const active = () => host.querySelector(".terminal-tab.active")?.textContent;
  try {
    root.render(<PersistentTerminals cwd="/fixture/app" visible onClose={() => {}} />);
    await until(() => active() === "Terminal 1", "No first terminal");
    host.querySelector<HTMLButtonElement>('[aria-label="New terminal"]')!.click();
    await until(() => active() === "Terminal 2", "No second terminal");
    const dock = host.querySelector(".terminal-dock")!;
    stepTerminalTab(dock, 1);
    await until(() => active() === "Terminal 1", "Next did not go to Terminal 1");
    stepTerminalTab(dock, -1);
    await until(() => active() === "Terminal 2", "Previous did not go to Terminal 2");
    data.at(-1)!({ id: "t2", data: "first error\r\nok\r\nsecond Error\r\n" }); await settle();
    findInPane(dock); await settle();
    fill(await until(() => find("Find in terminal"), "The terminal has no find"), "error");
    await until(() => count() === "2 of 2", "Find did not start from the latest output");
    press(find("Find in terminal")!, "Enter", true); await settle();
    assert(count() === "1 of 2", `The match before is ${count()}`);
  } finally { root.unmount(); await settle(); }
}

const longPatch = (rows: number, name = "long.ts") => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -0,0 +1,${rows} @@\n${Array.from({ length: rows }, (_, index) => `+const line${index + 1} = ${index + 1};`).join("\n")}\n`;
const pageField = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label} page"]`);

async function keepsThePage(host: HTMLElement) {
  const root = createRoot(host);
  window.testWorkspace = workspace({}, {});
  const show = (rows: number) => root.render(<PagedFileDiffs files={parseUnifiedDiff(longPatch(rows) + longPatch(3, "other.ts"))} split={false} />);
  try {
    show(DIFF_PAGE_ROWS * 3);
    const next = await until(() => button(host, "Next"), "A long file is not paged");
    next.click(); await settle();
    assert(pageField("Diff rows")?.value === "2", "The second page did not open");
    button(host, "Collapse all")!.click(); await settle();
    show(DIFF_PAGE_ROWS * 3 + 5); await settle();
    assert(button(host, "Expand all"), "A refresh opened files that were folded");
    button(host, "Expand all")!.click(); await settle();
    button(host, "Next")!.click(); await settle();
    show(DIFF_PAGE_ROWS * 3 + 9); await settle();
    assert(pageField("Diff rows")?.value === "2", `A refresh moved the reader to page ${pageField("Diff rows")?.value}`);
    show(DIFF_PAGE_ROWS + 1); await settle();
    assert(pageField("Diff rows")?.value === "2" && host.textContent?.includes(`line${DIFF_PAGE_ROWS + 1} `), "A shorter diff lost its last page");

    const raw = (rows: number) => root.render(<DiffView text={longPatch(rows)} />);
    raw(DIFF_PAGE_ROWS * 3); await settle();
    button(host, "Next")!.click(); await settle();
    raw(DIFF_PAGE_ROWS * 3 + 1); await settle();
    assert(pageField("Diff lines")?.value === "2", "A refresh moved the raw diff back to its first page");
  } finally { root.unmount(); await settle(); }
}

async function copiesOnlyCode(host: HTMLElement) {
  const root = createRoot(host);
  window.testWorkspace = workspace({}, {});
  const files = parseUnifiedDiff("diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,3 @@\n one\n-old();\n+fresh();\n three\n");
  const copied = (from: Element, to: Element) => {
    const selection = window.getSelection()!;
    selection.setBaseAndExtent(from, 0, to, to.childNodes.length);
    return selection.toString();
  };
  try {
    root.render(<PagedFileDiffs files={files} split={false} />);
    const rows = await until(() => { const found = host.querySelectorAll(".diff-row:not(.diff-row--hunk) .diff-text"); return found.length === 4 && found; }, "The diff did not open");
    const unified = copied(rows[0]!, rows[3]!);
    assert(unified.split("\n").map((line) => line.trimEnd()).join("|") === "one|old();|fresh();|three", `A copy holds ${JSON.stringify(unified)}`);
    root.render(<PagedFileDiffs files={files} split />); await settle();
    const right = Array.from(host.querySelectorAll('.diff-text[data-side="right"]'));
    assert(right.length === 3, `${right.length} lines are on the right`);
    right[0]!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    const split = copied(right[0]!, right[2]!);
    assert(!split.includes("old") && split.includes("fresh();") && split.match(/one/g)?.length === 1, `A copy from the right column holds ${JSON.stringify(split)}`);
  } finally { window.getSelection()?.removeAllRanges(); root.unmount(); await settle(); }
}
