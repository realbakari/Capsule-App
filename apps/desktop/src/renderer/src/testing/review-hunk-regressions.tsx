import { createRoot } from "react-dom/client";
import type { HunkApply } from "@capsule/shared";
import { ReviewDiff } from "../features/review/ReviewDiff";
import { SavedTurnDiff } from "../features/conversation/SavedTurnDiff";
import { Palette } from "../features/shell/Palette";
import { ignoreWhitespaceFor, reviewScope, setReviewScope, useReviewChoices } from "../lib/review-scope";
import { until } from "./control-harness";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }

const head = "diff --git a/app.ts b/app.ts\n--- a/app.ts\n+++ b/app.ts\n";
const stagedHunk = "@@ -1,3 +1,3 @@\n one\n-two\n+TWO\n three\n";
const unstagedHunk = "@@ -20,3 +20,4 @@\n twenty\n twenty-one\n+inserted\n twenty-two\n";
const PATCHES = { uncommitted: head + stagedHunk + unstagedHunk, staged: head + stagedHunk, unstaged: head + unstagedHunk };

function press(target: Element, key: string) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}
const viewTrigger = () => document.querySelector<HTMLButtonElement>(".review-diff-bar .review-view-trigger")!;
const viewOption = (label: string) => Array.from(document.querySelectorAll<HTMLLabelElement>('[role="dialog"][aria-label="Diff view"] label')).find((item) => item.textContent?.startsWith(label))?.querySelector("input");
/** Review as the panel hosts it: the whitespace choice comes from the conversation's own record. */
function ChoosingReview({ thread }: { thread: string }) {
  useReviewChoices();
  return <ReviewDiff projectId="review-fixture" sessionId="review-thread" thread={thread} selection={{ kind: "uncommitted" }} ignoreWhitespace={ignoreWhitespaceFor(thread, false)} onShowAll={() => {}} />;
}
const heads = () => Array.from(document.querySelectorAll<HTMLElement>(".review-diff [data-hunk]"));

/** Hunk controls in the real component and CSS, against a synthetic two-hunk file. */
export async function runReviewHunkRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const styles = document.querySelector<HTMLStyleElement>("#composer-test-styles")!;
  const previousMedia = styles.media;
  styles.media = "all";
  const previousHost = host.style.cssText;
  host.style.cssText = "width:340px;display:block;position:relative";
  const root = createRoot(host);
  const applied: HunkApply[] = [];
  let refuse: string | undefined;
  let reads = 0;
  const api = { ...(base.api as object), isDesktop: true,
    gitScopedDiff: async (_project: string, scope: keyof typeof PATCHES) => { reads++; return { patch: PATCHES[scope] }; } };
  const workspace = { ...base, api, runs: [], git: { files: [] }, setConfirm: () => {},
    gitApplyHunk: async (apply: HunkApply) => { if (refuse) throw new Error(refuse); applied.push(apply); } };
  try {
    window.testWorkspace = workspace;
    root.render(<ReviewDiff projectId="review-fixture" sessionId="review-thread" thread="review-thread" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => heads().length === 2);
    assert(document.querySelector(".review-diff-stat")?.textContent?.replace(/\s+/g, " ").trim() === "1 file +2 −1", "Review does not total what the scope changed");
    assert(document.querySelector(".review-diff .file-diff-body.is-unified"), "A 340px panel opened side by side");
    assert(document.querySelector(".review-diff .file-diff-head .file-type-icon"), "A diff file header lost its type icon");
    const [staged, unstaged] = heads() as [HTMLElement, HTMLElement];
    assert(staged.textContent?.includes("Staged") && staged.textContent.includes("Unstage") && !staged.textContent.includes("Keep"), "A staged hunk offers Keep or hides its state");
    assert(unstaged.textContent?.includes("Keep") && unstaged.textContent.includes("Reject"), "An unstaged hunk lacks Keep or Reject");
    assert(document.querySelector(".file-diff-tools")?.textContent?.includes("Reject all"), "A two-hunk file has no file-wide actions");
    for (const row of heads()) {
      const tools = row.querySelector(".hunk-tools")!.getBoundingClientRect();
      assert(tools.right <= host.getBoundingClientRect().right + 0.5, "Hunk controls overflow a 340px panel");
    }

    unstaged.focus();
    press(unstaged, "j");
    await until(() => document.activeElement === unstaged, "j moved past the last hunk");
    press(unstaged, "ArrowUp");
    await until(() => document.activeElement === staged, "ArrowUp did not move to the previous hunk");
    press(staged, "j");
    await until(() => document.activeElement === unstaged, "j did not move to the next hunk");

    const before = reads;
    press(unstaged, "k");
    await until(() => applied.length === 1 && reads > before);
    assert(applied[0]!.index && !applied[0]!.index.reverse && applied[0]!.index.patch.includes("+inserted") && !applied[0]!.worktree, "k did not stage only the unstaged hunk");

    refuse = "patch failed: app.ts:20\npatch does not apply";
    const afterKeep = reads;
    heads()[1]!.focus();
    press(heads()[1]!, "x");
    await until(() => document.querySelector(".hunk-error"));
    assert(document.querySelector(".hunk-error")?.textContent?.includes("patch does not apply"), "A refused hunk does not show git's reason");
    assert(heads()[1]!.contains(document.querySelector(".hunk-error")), "The refusal is not shown on the hunk that failed");
    assert(reads === afterKeep && applied.length === 1, "A refused action reloaded or applied anyway");

    // Totals, progress and tools share one row; how the diff reads is in one menu.
    const bar = document.querySelector<HTMLElement>(".review-diff-bar")!;
    assert(bar.querySelector(".diff-viewed-count")?.textContent === "0 of 1 viewed" && !document.querySelector(".review-diff .diff-list-controls"), "Review still splits its controls over two rows");
    const barItems = Array.from(bar.children).filter((item) => !item.classList.contains("sr-only")).map((item) => item.getBoundingClientRect());
    assert(barItems.every((item) => item.top < barItems[0]!.bottom && item.right <= host.getBoundingClientRect().right + 0.5), "Review's controls wrap or overflow at 340px");
    viewTrigger().focus();
    viewTrigger().click();
    await until(() => viewOption("Side by side"));
    assert(document.activeElement?.closest('[role="dialog"]'), "The View menu did not take focus");
    assert(viewOption("Wrap long lines")?.checked && viewOption("Ignore whitespace") && !viewOption("Side by side")!.checked, "The View menu lost an option or its state");
    viewOption("Side by side")!.click();
    await until(() => document.querySelector(".review-diff .file-diff-body.is-split"));
    assert(heads().length === 2 && viewOption("Side by side")?.checked, "Side by side lost the hunk controls or its state");
    viewOption("Wrap long lines")!.click();
    await until(() => document.querySelector(".review-diff .file-diff-body.is-scrollable"));
    viewOption("Side by side")!.click();
    await until(() => document.querySelector(".review-diff .file-diff-body.is-unified"));
    press(document.activeElement!, "Escape");
    await until(() => !viewOption("Side by side") && document.activeElement === viewTrigger());

    const previousTrigger = viewTrigger();
    root.render(<ChoosingReview key="whitespace" thread="review-whitespace" />);
    await until(() => viewTrigger() !== previousTrigger && heads().length === 2);
    assert(viewTrigger().getAttribute("aria-label") === "View", "View reports something hidden when nothing is");
    viewTrigger().click();
    await until(() => viewOption("Ignore whitespace"));
    viewOption("Ignore whitespace")!.click();
    await until(() => ignoreWhitespaceFor("review-whitespace", false) && viewTrigger().getAttribute("aria-label") === "View. Whitespace changes hidden");
    await until(() => document.querySelector(".review-diff .file-diff") && !document.querySelector(".hunk-action"));
    viewOption("Ignore whitespace")!.click();
    await until(() => !ignoreWhitespaceFor("review-whitespace", false) && document.querySelector(".hunk-action"));

    const styled = "diff --git a/page.css b/page.css\n--- a/page.css\n+++ b/page.css\n@@ -1,1 +1,2 @@\n .page {\n+  transition: all 1s;\n";
    const designed = (builtInGuides: boolean) => ({ ...workspace, settings: { ...(base.settings as object), builtInGuides }, api: { ...api, gitScopedDiff: async () => ({ patch: styled }) } });
    window.testWorkspace = designed(true);
    root.render(<ReviewDiff key="design" projectId="review-fixture" sessionId="review-thread" thread="review-design" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => document.querySelector(".design-notes summary")?.textContent === "1 design note");
    document.querySelector<HTMLButtonElement>(".design-notes .chip")!.click();
    await until(() => !document.querySelector(".design-notes") && document.querySelector(".review-notes-tray"));
    assert(document.querySelector(".review-diff-files")!.textContent!.includes("This animates every property"), "A design note did not go to its line");
    window.testWorkspace = designed(false);
    root.render(<ReviewDiff key="undesigned" projectId="review-fixture" sessionId="review-thread" thread="review-undesigned" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => heads().length === 1);
    assert(!document.querySelector(".design-notes"), "Design notes show with the setting off");

    window.testWorkspace = { ...workspace, api: { ...api, gitScopedDiff: async () => ({ patch: PATCHES.uncommitted, base: "main" }) } };
    root.render(<ReviewDiff key="branch" projectId="review-fixture" sessionId="review-thread" thread="review-thread" selection={{ kind: "branch" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => document.querySelector(".review-diff")?.textContent?.includes("Since this branch left main."));
    assert(!document.querySelector(".hunk-action"), "A branch diff offers hunk actions");

    window.testWorkspace = { ...workspace, api: { ...api, gitScopedDiff: async () => { throw new Error("Error invoking remote method 'capsule:gitScopedDiff': Error: `git diff` took longer than 30 seconds and was stopped."); } } };
    root.render(<ReviewDiff key="failing" projectId="review-fixture" sessionId="review-thread" thread="review-thread" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => document.querySelector(".review-diff-error"));
    assert(document.querySelector(".review-diff-error p")?.textContent === "`git diff` took longer than 30 seconds and was stopped.", "Review's error kept the IPC wrapper");
    assert(document.querySelector(".review-diff-error button")?.textContent === "Try again", "Review's error offers no way to retry");

    window.testWorkspace = { ...workspace, api: { ...api, isDesktop: false } };
    root.render(<ReviewDiff key="viewer" projectId="review-fixture" sessionId="review-thread" thread="review-thread" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => document.querySelector(".review-diff .file-diff") && !document.querySelector(".hunk-action"));
    assert(heads().length === 0, "A read-only viewer can focus hunk actions");

    window.testWorkspace = workspace;
    root.render(<ReviewDiff key="turn" projectId="review-fixture" sessionId="review-thread" thread="review-thread" selection={{ kind: "turn" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    await until(() => document.querySelector(".review-diff")?.textContent?.includes("No turn in this conversation has saved changes yet."));

    // The latest turn: Reject only where git says the hunk still reverses cleanly.
    const turnPatch = head + stagedHunk + unstagedHunk;
    let checks = 0;
    window.testWorkspace = { ...workspace, projectId: "review-fixture", session: { id: "review-thread" },
      api: { ...api, gitCheckHunks: async (_project: string, applies: HunkApply[]) => { checks++; return applies.map((_, index) => index === 0 && !applied.some((item) => item.worktree)); } } };
    refuse = undefined;
    root.render(<SavedTurnDiff runId="turn-fixture" initialPatch={turnPatch} rejectable />);
    await until(() => document.querySelectorAll(".hunk-action--reject").length === 1);
    assert(!document.querySelectorAll("[data-hunk]")[1]?.querySelector(".hunk-action"), "A hunk that no longer applies offers Reject");
    document.querySelector<HTMLButtonElement>(".hunk-action--reject")!.click();
    await until(() => document.querySelector("[data-hunk]")?.textContent?.includes("Rejected") && checks >= 2);
    const rejected = applied.at(-1)!;
    assert(rejected.worktree?.reverse && rejected.worktree.patch.includes("+TWO") && !rejected.index, "Turn Reject did not reverse only that hunk in the working tree");
    root.render(<SavedTurnDiff key="older" runId="turn-fixture" initialPatch={turnPatch} rejectable={false} />);
    await until(() => document.querySelector(".file-diff") && !document.querySelector(".hunk-action"));

    // A large change: what fits shows, the rest is listed with a way to see each file.
    const testHead = "diff --git a/app.test.ts b/app.test.ts\n--- a/app.test.ts\n+++ b/app.test.ts\n@@ -1 +1 @@\n-old\n+new\n";
    const binary = "diff --git a/image.png b/image.png\nnew file mode 100644\nindex 0000000..1234567\nBinary files /dev/null and b/image.png differ\n";
    const shownFiles: string[] = [];
    const opens: unknown[][] = [];
    const copied: string[] = [];
    let draft = "draft so far";
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied.push(text); } } });
    window.testWorkspace = { ...workspace, project: { id: "review-fixture", workingDirectory: "/fixture/repo" }, session: { id: "review-thread" }, settings: {},
      setNotice: (message: string) => { throw new Error(`Unexpected notice: ${message}`); },
      setDraft: (value: string | ((current: string) => string)) => { draft = typeof value === "function" ? value(draft) : value; },
      api: { ...api, openInApp: async (...args: unknown[]) => { opens.push(args); },
        gitScopedDiff: async (_project: string, scope: keyof typeof PATCHES) => ({ patch: (scope === "uncommitted" ? PATCHES.uncommitted + testHead + binary : PATCHES[scope]),
          omitted: scope === "uncommitted" ? [{ path: "big.log", reason: "too-large", bytes: 2 * 1024 * 1024 }, ...Array.from({ length: 22 }, (_, index) => ({ path: `gen/${index}.ts`, reason: "limit" }))] : undefined }) } };
    const drawLarge = () => root.render(<ReviewDiff key="large" projectId="review-fixture" sessionId="review-thread" thread="review-large" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} onShowFile={(file) => shownFiles.push(file)} />);
    drawLarge();
    await until(() => document.querySelector(".review-omitted"));
    const omittedBox = document.querySelector<HTMLElement>(".review-omitted")!;
    assert(omittedBox.querySelector(".review-omitted-head")?.textContent === "23 files not shown", "The omitted files are not counted");
    assert(omittedBox.textContent?.includes("Too large to show (2.0 MB)"), "A too-large file does not say why it is missing");
    const omittedButton = (label: string) => Array.from(omittedBox.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === label);
    omittedButton("Show")!.click();
    assert(shownFiles[0] === "gen/0.ts", "Show did not read the left-out file on its own");
    assert(omittedButton("3 more files not shown"), "The omitted list is not capped with a count of the rest");
    omittedButton("Open in editor")!.click();
    await until(() => opens.length === 1);
    assert(opens[0]![3] === "/fixture/repo/big.log", "Open in editor did not open the left-out file");
    const imageHead = Array.from(document.querySelectorAll(".review-diff .file-diff-head")).find((item) => item.textContent?.includes("image.png"));
    assert(imageHead?.querySelector(".file-diff-status--binary")?.textContent === "Binary", "A binary file is not marked as one");

    document.querySelector<HTMLButtonElement>('[aria-label="Copy path of app.ts"]')!.click();
    await until(() => copied[0] === "app.ts");
    const headRow = document.querySelector<HTMLElement>(".review-diff .file-diff-head-row")!;
    assert(getComputedStyle(headRow.querySelector(".file-diff-head-actions")!).opacity === "0", "Header actions show before the header is pointed at");
    // In a project that is a folder of its repository, Git names the file from further up.
    const pencil = () => document.querySelector<HTMLButtonElement>('[aria-label="Edit app.ts in Files"]');
    const edits: string[] = [];
    const shown = window.testWorkspace;
    const inFolder = (prefix?: string) => { window.testWorkspace = { ...shown, git: { files: [], prefix }, openFile: (file: string) => { edits.push(file); } }; drawLarge(); };
    inFolder();
    await until(pencil);
    pencil()!.click();
    assert(/^\/fixture\/repo\/app\.ts:\d+$/.test(edits[0] ?? ""), `The pencil opens ${edits[0]}, not this folder's own file`);
    inFolder("packages/app/");
    await until(() => !pencil());
    inFolder();
    await until(pencil);
    const openApp = document.querySelector<HTMLButtonElement>('[aria-label="Open app.ts in editor"]')!;
    openApp.click();
    await until(() => opens.length === 2);
    assert(typeof opens[1]![4] === "number", "Open in editor did not say which line changed");
    openApp.focus();
    await until(() => getComputedStyle(headRow.querySelector(".file-diff-head-actions")!).opacity === "1");

    viewTrigger().click();
    await until(() => viewOption("Hide test files"));
    viewOption("Hide test files")!.click();
    await until(() => !Array.from(document.querySelectorAll(".review-diff .file-diff-head")).some((item) => item.textContent?.includes("app.test.ts")));
    assert(document.querySelector(".review-diff")?.textContent?.includes("1 test file hidden."), "Hidden tests are not counted");
    assert(viewTrigger().getAttribute("aria-label") === "View. 1 test file hidden", "The View button does not mark that something is hidden");
    viewOption("Hide test files")!.click();
    await until(() => Array.from(document.querySelectorAll(".review-diff .file-diff-head")).some((item) => item.textContent?.includes("app.test.ts")));
    press(document.activeElement!, "Escape");
    await until(() => !viewOption("Hide test files"));

    // A note on a line goes to the composer as one block, after it can be edited.
    const inserted = Array.from(document.querySelectorAll<HTMLElement>(".review-diff .diff-row--add")).find((row) => row.textContent?.includes("inserted"))!;
    inserted.querySelector<HTMLButtonElement>(".diff-gutter-add-btn")!.click();
    await until(() => document.querySelector(".review-note-editor textarea"));
    const field = document.querySelector<HTMLTextAreaElement>(".review-note-editor textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Why is this here?");
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => !document.querySelector<HTMLButtonElement>(".review-note-editor .send")?.disabled);
    document.querySelector<HTMLButtonElement>(".review-note-editor .send")!.click();
    await until(() => document.querySelector(".review-note p")?.textContent === "Why is this here?");
    const tray = () => document.querySelector<HTMLElement>(".review-notes-tray");
    assert(tray()?.textContent?.includes("1 note"), "The notes tray does not count the note");
    Array.from(document.querySelectorAll<HTMLButtonElement>(".review-note button")).find((item) => item.textContent === "Edit")!.click();
    await until(() => document.querySelector(".review-note-editor textarea"));
    const editField = document.querySelector<HTMLTextAreaElement>(".review-note-editor textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(editField, "Why is this line here?");
    editField.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => document.querySelector<HTMLButtonElement>(".review-note-editor .send")?.textContent === "Save" && !document.querySelector<HTMLButtonElement>(".review-note-editor .send")!.disabled);
    document.querySelector<HTMLButtonElement>(".review-note-editor .send")!.click();
    await until(() => document.querySelector(".review-note p")?.textContent === "Why is this line here?");
    Array.from(tray()!.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === "Add to message")!.click();
    await until(() => !tray());
    assert(draft === "draft so far\n\nReview comments:\n- app.ts:22 — Why is this line here?", `The composer got the wrong notes block: ${JSON.stringify(draft)}`);
    assert(!document.querySelector(".review-note"), "Sent notes stayed on their lines");
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard); else delete (navigator as { clipboard?: unknown }).clipboard;
    window.testWorkspace = workspace;

    // Half-written notes outlive another +, a folded file and a closed panel, and stay with their line's text.
    let noted = PATCHES.uncommitted;
    draft = "";
    window.testWorkspace = { ...workspace, settings: {}, setDraft: (value: string | ((current: string) => string)) => { draft = typeof value === "function" ? value(draft) : value; },
      api: { ...api, gitScopedDiff: async (_project: string, scope: keyof typeof PATCHES) => ({ patch: scope === "uncommitted" ? noted : PATCHES[scope] }) } };
    const showNotes = (key: string) => root.render(<ReviewDiff key={key} projectId="review-fixture" sessionId="review-thread" thread="review-notes" selection={{ kind: "uncommitted" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    const addOn = (text: string) => Array.from(host.querySelectorAll<HTMLElement>(".review-diff .diff-row")).find((row) => row.querySelector(".diff-text")?.textContent?.includes(text))!.querySelector<HTMLButtonElement>(".diff-gutter-add-btn")!.click();
    const editor = (line: number) => host.querySelector<HTMLTextAreaElement>(`.diff-line-note textarea[aria-label="Note on app.ts line ${line}"]`);
    const write = (target: HTMLTextAreaElement, text: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(target, text);
      target.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const noteButton = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === label)!;
    showNotes("notes");
    await until(() => heads().length === 2 && !host.querySelector(".review-omitted"));
    addOn("inserted");
    await until(() => editor(22));
    write(editor(22)!, "half a thought");
    addOn("twenty-one");
    await until(() => editor(21));
    assert(editor(22)?.value === "half a thought", "+ on another line threw away a half-written note");
    noteButton(editor(21)!.closest(".review-note-editor")!, "Cancel").click();
    await until(() => !editor(21));
    host.querySelector<HTMLButtonElement>(".review-diff .file-diff-head")!.click();
    await until(() => !editor(22));
    host.querySelector<HTMLButtonElement>(".review-diff .file-diff-head")!.click();
    await until(() => editor(22));
    assert(editor(22)!.value === "half a thought", "Folding the file threw away a half-written note");
    showNotes("notes-again");
    await until(() => editor(22)?.value === "half a thought");
    noteButton(editor(22)!.closest(".review-note-editor")!, "Add note").click();
    await until(() => host.querySelector(".diff-line-note .review-note p")?.textContent === "half a thought");

    // An edit above moves line 22: the note does not settle on whatever is there now.
    noted = head + "@@ -20,3 +20,4 @@\n twenty\n twenty-one\n+something else\n twenty-two\n";
    showNotes("notes-moved");
    await until(() => host.textContent?.includes("something else"));
    assert(!host.querySelector(".diff-line-note"), "A note moved to a different line that has the same number");
    assert(host.querySelector(".review-notes-tray")?.textContent?.includes("1 note"), "A note whose line is gone left the tray");
    noteButton(host.querySelector(".review-notes-tray")!, "1 note").click();
    await until(() => host.querySelector(".review-notes-tray")?.textContent?.includes("Not in this diff"));
    noteButton(host.querySelector(".review-notes-tray")!, "Add to message").click();
    await until(() => draft);
    assert(draft === 'Review comments:\n- app.ts:22 ("inserted") — half a thought', `A moved note does not say which line it was about: ${JSON.stringify(draft)}`);

    // Side by side, an unchanged line is the same line from either column, not a removed one.
    noted = PATCHES.uncommitted;
    draft = "";
    showNotes("notes-split");
    await until(() => heads().length === 2);
    viewTrigger().click();
    await until(() => viewOption("Side by side"));
    viewOption("Side by side")!.click();
    await until(() => host.querySelector(".file-diff-body.is-split"));
    press(document.activeElement!, "Escape");
    Array.from(host.querySelectorAll<HTMLElement>(".diff-split-row")).find((row) => row.textContent?.includes("twenty-two"))!.querySelector<HTMLButtonElement>(".diff-gutter-add-btn")!.click();
    await until(() => host.querySelector(".diff-line-note textarea"));
    write(host.querySelector<HTMLTextAreaElement>(".diff-line-note textarea")!, "unchanged");
    await until(() => !noteButton(host.querySelector(".diff-line-note")!, "Add note").disabled);
    noteButton(host.querySelector(".diff-line-note")!, "Add note").click();
    await until(() => host.querySelector(".review-notes-tray"));
    noteButton(host.querySelector(".review-notes-tray")!, "Add to message").click();
    await until(() => draft);
    assert(draft === "Review comments:\n- app.ts:23 — unchanged", `A note on an unchanged line reads as removed: ${JSON.stringify(draft)}`);
    window.testWorkspace = workspace;

    // A historical diff can be long even with a clean working tree.
    const changes = Array.from({ length: 12 }, (_, i) => head.replaceAll("app.ts", `src/module-${i}/app.ts`) + stagedHunk).join("");
    window.testWorkspace = { ...workspace, api: { ...api, isDesktop: false, turnDiff: async () => ({ patch: changes }) } };
    root.render(<ReviewDiff key="finder" projectId="review-fixture" sessionId="review-thread" thread="review-finder"
      selection={{ kind: "turn", runId: "saved" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    const toggleFinder = () => host.querySelector<HTMLButtonElement>('.review-diff-bar [aria-label="Jump to file"]');
    await until(() => host.querySelector('[data-review-file="src/module-0/app.ts"]') && toggleFinder());
    const foldAll = () => host.querySelector<HTMLButtonElement>('.review-diff-bar [aria-label$=" all"]')!;
    assert(foldAll().getAttribute("aria-label") === "Collapse all", "The fold control is unnamed");
    foldAll().click();
    await until(() => !host.querySelector(".file-diff-body") && foldAll().getAttribute("aria-label") === "Expand all");
    toggleFinder()!.click();
    const finderField = () => host.querySelector<HTMLInputElement>(".review-finder input");
    await until(() => finderField() && document.activeElement === finderField());
    assert(host.querySelectorAll(".review-finder-item").length === 12, "File search did not cover files further down");
    const edited = host.querySelector<HTMLElement>(".review-finder-item")!;
    assert(edited.title === "src/module-0/app.ts" && !edited.textContent?.includes("→"), `An edited file reads as renamed: ${edited.title}`);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(finderField(), "APP module-11");
    finderField()!.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => host.querySelectorAll(".review-finder-item").length === 1);
    press(finderField()!, "Enter");
    await until(() => document.activeElement?.closest("[data-review-file]")?.getAttribute("data-review-file") === "src/module-11/app.ts");
    assert(!finderField() && !host.querySelector(".hunk-tools"), "Jump exposed write tools or left the finder open");
    const viewed = host.querySelector<HTMLInputElement>('[aria-label="Viewed src/module-11/app.ts"]')!;
    if (!viewed.checked) viewed.click();
    toggleFinder()!.click();
    await until(finderField);
    host.querySelector<HTMLButtonElement>(".review-finder-bar .pr-wrap-toggle")!.click();
    await until(() => host.querySelectorAll(".review-finder-item").length === 11);
    assert(!host.querySelector('.review-finder-item[title="src/module-11/app.ts"]'), "Viewed file remained in Unviewed");
    press(finderField()!, "Escape");
    await until(() => !finderField() && document.activeElement === toggleFinder());
    viewed.click();
    window.testWorkspace = workspace;

    // An edited line says which of its words changed, and each column says whether its line came or went.
    const worded = head + "@@ -1,3 +1,3 @@\n import { round } from './round';\n-const tax = subtotal * 0.2;\n+const tax = subtotal * rate;\n done\n";
    window.testWorkspace = { ...workspace, api: { ...api, gitScopedDiff: async () => ({ patch: worded }) } };
    const showWords = (key: string) => root.render(<ReviewDiff key={key} projectId="review-fixture" sessionId="review-thread" thread="review-words" selection={{ kind: "unstaged" }} ignoreWhitespace={false} onShowAll={() => {}} />);
    showWords("words");
    await until(() => host.querySelector(".diff-row--add"));
    const changedIn = (selector: string) => Array.from(host.querySelectorAll(`${selector} .diff-word`)).map((word) => word.textContent).join("|");
    assert(changedIn(".diff-row--del") === "0.2" && changedIn(".diff-row--add") === "rate", `The changed words read ${changedIn(".diff-row--del")} and ${changedIn(".diff-row--add")}`);
    assert(!host.querySelector(".diff-row--context .diff-word") && host.querySelector(".diff-row--add .diff-text")?.textContent === "+const tax = subtotal * rate;", "Marking words changed the line's own text");
    assert(host.querySelector(".diff-row--add .tok-kw")?.textContent === "const", "Marking words lost the code's colours");
    const barUnder = (selector: string) => getComputedStyle(host.querySelector(`${selector} .diff-word`)!).boxShadow;
    assert(barUnder(".diff-row--add") !== "none" && barUnder(".diff-row--add") !== barUnder(".diff-row--del"), "A changed word looks like the rest of its line");
    viewTrigger().click();
    await until(() => viewOption("Side by side"));
    viewOption("Side by side")!.click();
    await until(() => host.querySelector(".file-diff-body.is-split"));
    viewOption("Wrap long lines")!.click();
    await until(() => host.querySelector(".file-diff-body.is-scrollable"));
    const sign = (side: string, kind: string) => host.querySelector(`.diff-half--${kind}.diff-text[data-side="${side}"] .diff-marker`)?.textContent;
    assert(sign("left", "del") === "−" && sign("right", "add") === "+", "Side by side tells an added line from a removed one by colour alone");
    assert(changedIn(".diff-half--del") === "0.2" && changedIn(".diff-half--add") === "rate", "Side by side does not mark the changed words");

    // Looking at another panel takes Review away; it comes back as it was left.
    host.querySelector<HTMLButtonElement>(".file-diff-head")!.click();
    await until(() => !host.querySelector(".file-diff-body"));
    root.render(null);
    await until(() => !host.querySelector(".review-diff"));
    showWords("words-again");
    await until(() => host.querySelector(".file-diff-head"));
    assert(!host.querySelector(".file-diff-body"), "Review forgot which files were folded");
    host.querySelector<HTMLButtonElement>(".file-diff-head")!.click();
    await until(() => host.querySelector(".file-diff-body"));
    assert(host.querySelector(".file-diff-body.is-split.is-scrollable"), "Review forgot how its diff was laid out");
    // A viewed file folds; when an agent changes it again the mark goes, and so does the fold.
    host.querySelector<HTMLInputElement>('[aria-label="Viewed app.ts"]')!.click();
    await until(() => !host.querySelector(".file-diff-body"));
    root.render(null);
    await until(() => !host.querySelector(".review-diff"));
    window.testWorkspace = { ...workspace, api: { ...api, gitScopedDiff: async () => ({ patch: worded.replace("rate;", "taxRate;") }) } };
    showWords("words-changed");
    await until(() => host.querySelector(".file-diff-head"));
    assert(host.querySelector(".file-diff-body") && !host.querySelector<HTMLInputElement>('[aria-label="Viewed app.ts"]')!.checked, "A file that changed after it was viewed stayed folded");
    // A lock file is not what anyone came to read, unless it is all there is.
    const locked = worded.replaceAll("app.ts", "pnpm-lock.yaml");
    for (const [key, patch] of [["lock-beside", `${locked}\n${worded.replace("rate;", "otherRate;")}`], ["lock-alone", locked]] as const) {
      root.render(null);
      await until(() => !host.querySelector(".review-diff"));
      window.testWorkspace = { ...workspace, api: { ...api, gitScopedDiff: async () => ({ patch }) } };
      showWords(key);
      await until(() => host.querySelector(".file-diff-body"));
      assert(host.querySelectorAll(".file-diff-body").length === 1 && Boolean(host.querySelector('[data-review-file="pnpm-lock.yaml"] .file-diff-body')) === (key === "lock-alone"), `Review folds the wrong files: ${key}`);
    }
    window.testWorkspace = workspace;

    // Each scope is a palette command that selects it and opens Review.
    let opened: string | undefined;
    window.testWorkspace = { ...workspace, palette: true, paletteQuery: "review", setPaletteQuery: () => {}, setPalette: () => {},
      projects: [], sessions: [], project: { id: "review-fixture", name: "Review fixture" }, session: { id: "review-thread" },
      openInspector: (tab: string) => { opened = tab; }, api: { ...api, search: async () => ({ sessions: [], messages: [] }) } };
    root.render(<Palette />);
    await until(() => document.querySelectorAll('[role="option"]').length >= 5);
    const stagedCommand = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((option) => option.textContent?.includes("Review staged changes"));
    assert(stagedCommand, "The palette has no Review staged changes entry");
    stagedCommand.click();
    await until(() => opened === "changes" && reviewScope("review-fixture") === "staged");
  } finally {
    root.unmount();
    setReviewScope("review-fixture", "uncommitted");
    host.style.cssText = previousHost;
    styles.media = previousMedia;
  }
}
