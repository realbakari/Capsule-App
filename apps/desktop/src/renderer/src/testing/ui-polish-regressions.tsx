import { useState } from "react";
import { createRoot } from "react-dom/client";
import { parseUnifiedDiff, type ChatMessage, type GitPullRequest } from "@capsule/shared";
import { PullRequestList } from "../features/shell/PullRequestList";
import { GitPullRequestDetail } from "../features/shell/PullRequestDetail";
import { FileDiff } from "../features/shell/FileDiff";
import { ProjectPullRequests } from "../features/shell/ProjectPullRequests";
import { ToastProvider } from "../lib/toasts";
import { Toasts } from "../features/toasts/Toasts";
import { ReviewCommitForm } from "../features/shell/ReviewCommitForm";
import { HarnessCatalogRow } from "../features/harness/HarnessCatalogRow";
import { ContextWindowMeter } from "../features/conversation/ContextWindowMeter";
import { PromptJump } from "../features/conversation/PromptJump";
import { until } from "./control-harness";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function fill(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Exercise the actual components and computed layout, without screenshots or a live profile. */
export async function runUiPolishRegressions(host: HTMLElement) {
  const root = createRoot(host);
  const originalTheme = document.documentElement.getAttribute("data-theme");
  const pullRequest: GitPullRequest = { number: 42, title: "Improve file search", url: "https://example.test/pull/42", state: "OPEN", isDraft: false, author: "contributor" };
  const pullRequests = Array.from({ length: 9 }, (_, index) => index ? { ...pullRequest, number: 100 + index, title: `Other work ${index}` } : pullRequest);
  let commits = 0;
  const changed = [{ path: "src/search.ts", code: " M" }];
  let completeCommit: (value: boolean) => void = () => {};
  const commit = () => { commits++; return new Promise<boolean>((resolve) => { completeCommit = resolve; }); };
  try {
    // The list is one closed row; a short list has nothing to search or sort.
    root.render(<PullRequestList items={pullRequests.slice(0, 8)} loading={false} onRefresh={() => {}} onSelect={() => {}} />);
    await until(() => document.querySelector(".panel-pr-list"));
    const fold = document.querySelector<HTMLDetailsElement>("details.panel-pr-fold");
    assert(fold && !fold.open, "Open pull requests do not start folded to one row");
    assert(fold.querySelector("summary")!.textContent?.includes("Open pull requests (8)"), "The folded row does not count its pull requests");
    fold.querySelector("summary")!.click();
    await until(() => document.querySelector(".panel-pr-row")!.getBoundingClientRect().height > 0);
    assert(!document.querySelector(".pr-search-field") && !document.querySelector('[aria-label="Sort pull requests"]'), "Eight pull requests show search and sort");
    // What waits for the person comes first, and is said while the list is folded.
    root.render(<PullRequestList items={[pullRequest, { ...pullRequest, number: 7, awaitsReview: true }]} loading={false} onRefresh={() => {}} onSelect={() => {}} />);
    await until(() => document.querySelector("details.panel-pr-fold summary")!.textContent?.includes("1 waits for your review"));
    assert(document.querySelector(".panel-pr-row")!.textContent?.includes("#7") && document.querySelector(".panel-pr-row")!.textContent?.includes("Review requested"), "A pull request that waits for the person is not first");
    root.render(<PullRequestList items={[]} loading={false} error="This folder has no GitHub remote." onRefresh={() => {}} onSelect={() => {}} />);
    await until(() => document.querySelector(".panel-pr-fold summary")?.textContent?.includes("No GitHub remote"));
    assert(!document.querySelector('[role="alert"]'), "A folder without a GitHub remote reads as a failure");
    root.render(<PullRequestList items={undefined} loading={false} error="gh is not signed in to GitHub. Run “gh auth login” in a terminal, then refresh." onRefresh={() => {}} onSelect={() => {}} />);
    await until(() => document.querySelector(".panel-pr-fold summary")?.textContent?.includes("Not signed in"));
    assert(!document.querySelector('[role="alert"]'), "Not being signed in to GitHub reads as a failure");
    root.render(<PullRequestList items={pullRequests} loading={false} error="Could not reach GitHub." onRefresh={() => {}} onSelect={() => {}} />);
    await until(() => document.querySelector('.panel-pr-list [role="alert"]'));
    document.querySelector<HTMLElement>(".panel-pr-fold summary")!.click();
    await until(() => !document.querySelector<HTMLDetailsElement>(".panel-pr-fold")!.open);
    assert(document.querySelector('.panel-pr-list [role="alert"]')!.getBoundingClientRect().height > 0, "A failed read is hidden by the fold");
    const retry = Array.from(document.querySelectorAll<HTMLButtonElement>(".panel-pr-list button")).filter((item) => item.textContent?.includes("Retry"));
    assert(retry.length === 1 && retry[0]!.getBoundingClientRect().height > 0, "A failed read cannot be retried while the list is folded");
    document.querySelector<HTMLElement>(".panel-pr-fold summary")!.click();
    await until(() => document.querySelector<HTMLDetailsElement>(".panel-pr-fold")!.open);

    // The same typography and control geometry must survive both themes and narrow inspectors.
    for (const theme of ["dark", "light"]) {
      document.documentElement.setAttribute("data-theme", theme);
      for (const fontSize of [16, 20]) {
        document.documentElement.style.fontSize = `${fontSize}px`;
        for (const width of [320, 560, 900]) {
          root.render(<div style={{ width }} data-review-fixture>
            <PullRequestList items={pullRequests} loading={false} onRefresh={() => {}} onSelect={() => {}} />
            <ReviewCommitForm folder="/polish-test" files={changed} onCommit={commit} />
          </div>);
          await until(() => document.querySelector<HTMLElement>("[data-review-fixture]")?.style.width === `${width}px`);
          const search = document.querySelector(".pr-search-field")!;
          const sort = document.querySelector(".pr-list-filters select")!;
          assert(Math.abs(search.getBoundingClientRect().height - sort.getBoundingClientRect().height) < 1, "Search and sort heights differ");
          const input = document.querySelector<HTMLTextAreaElement>('[aria-label="Commit message"]')!;
          const submit = document.querySelector<HTMLButtonElement>(".review-commit-button")!;
          assert(Math.abs(input.getBoundingClientRect().height - submit.getBoundingClientRect().height) < 1, "Commit button and input heights differ");
          assert(submit.disabled, "Empty commit is enabled");
          const fixture = document.querySelector<HTMLElement>("[data-review-fixture]")!;
          assert(fixture.scrollWidth <= width + 1, "Review controls overflow their inspector");
          assert(getComputedStyle(document.querySelector(".pr-search-field input")!).backgroundColor === "rgba(0, 0, 0, 0)", "Search field has a second native background");
        }
      }
    }
    fill('[aria-label="Filter pull requests"]', "missing");
    await until(() => document.body.textContent?.includes("No loaded pull requests match"));
    fill('[aria-label="Filter pull requests"]', "42");
    await until(() => document.querySelectorAll(".panel-pr-row").length === 1);

    fill('[aria-label="Commit message"]', "Keep this draft");
    await until(() => !document.querySelector<HTMLButtonElement>(".review-commit-button")!.disabled);
    const form = document.querySelector(".commit-form")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await until(() => document.querySelector('[aria-busy="true"].commit-form'));
    assert(commits === 1, "Duplicate commit submission escaped the busy guard");
    completeCommit(false);
    await until(() => document.querySelector(".review-commit-note[role=alert]"));
    assert(document.querySelector<HTMLTextAreaElement>('[aria-label="Commit message"]')!.value === "Keep this draft", "Failed commit discarded its draft");
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await until(() => commits === 2);
    completeCommit(true);
    await until(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Commit message"]')!.value === "");

    // Re-keying a form isolates a late response from the previous workspace.
    root.render(<ReviewCommitForm key="first" folder="/polish-first" files={changed} onCommit={commit} />);
    await until(() => !document.querySelector("[data-review-fixture]"));
    fill('[aria-label="Commit message"]', "First workspace");
    await until(() => !document.querySelector<HTMLButtonElement>(".review-commit-button")!.disabled);
    document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await until(() => commits === 3);
    root.render(<ReviewCommitForm key="second" folder="/polish-second" files={changed} onCommit={commit} />);
    await until(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Commit message"]')!.value === "");
    fill('[aria-label="Commit message"]', "Second workspace");
    completeCommit(true);
    await until(() => document.querySelector<HTMLTextAreaElement>('[aria-label="Commit message"]')!.value === "Second workspace");

    let selected = "";
    root.render(<aside className="harness-catalog" style={{ width: 250 }}>
      <HarnessCatalogRow id="claude" name="Claude Code" detail="Ready · project default" selected sessionOpen={false} onSelect={() => { selected = "claude"; }} />
      <HarnessCatalogRow id="codex" name="Codex" detail="Ready" selected={false} sessionOpen={false} onSelect={() => { selected = "codex"; }} />
    </aside>);
    await until(() => document.querySelectorAll(".harness-catalog-row").length === 2);
    const [active, other] = Array.from(document.querySelectorAll<HTMLButtonElement>(".harness-catalog-row"));
    assert(active!.getAttribute("aria-pressed") === "true" && other!.getAttribute("aria-pressed") === "false", "Harness selection is ambiguous");
    assert(active!.querySelector(".harness-catalog-indicators svg") && !other!.querySelector(".harness-catalog-indicators svg"), "Selection check missing or duplicated");
    assert(other!.getBoundingClientRect().top > active!.getBoundingClientRect().bottom, "Harness rows touch each other");
    other!.click();
    assert(selected === "codex", "Harness row failed to select");

    // A nearly full context says what to do and offers a fresh conversation beside Compact, inside the card.
    let fresh = 0;
    root.render(<div style={{ position: "relative", marginTop: 300, marginLeft: 300 }}>
      <ContextWindowMeter used={190000} limit={200000} fraction={0.95} tone="critical" onCompact={() => {}} onFresh={() => { fresh += 1; }} />
    </div>);
    await until(() => document.querySelector(".context-meter-ring"));
    document.querySelector<HTMLButtonElement>(".context-meter-ring")!.click();
    await until(() => document.querySelector(".context-card"));
    assert(document.querySelector(".context-card-hint")?.textContent?.includes("Almost full"), "Full context gave no advice");
    // Escape is used up by the card, so nothing behind it takes it as Stop, and the keyboard goes back to the ring.
    let leaked = 0;
    const listen = (event: KeyboardEvent) => { if (!event.defaultPrevented) leaked += 1; };
    window.addEventListener("keydown", listen);
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    window.removeEventListener("keydown", listen);
    await until(() => !document.querySelector(".context-card"));
    assert(leaked === 0 && document.activeElement?.classList.contains("context-meter-ring"), "Escape on the context card reached the page or lost the keyboard");
    document.querySelector<HTMLButtonElement>(".context-meter-ring")!.click();
    await until(() => document.querySelector(".context-card"));
    const card = document.querySelector(".context-card")!.getBoundingClientRect();
    const actions = Array.from(document.querySelectorAll<HTMLButtonElement>(".context-card-actions button"));
    assert(actions.map((button) => button.textContent).join("|") === "New conversation|Compact conversation", `Unexpected context actions: ${actions.map((button) => button.textContent).join("|")}`);
    assert(actions.every((button) => button.getBoundingClientRect().right <= card.right + 0.5), "Context actions overflow their card");
    actions[0]!.click();
    assert(fresh === 1, "New conversation did not start");
    await until(() => !document.querySelector(".context-card"));

    // Open, the card says what fills the context. An agent that cannot say adds nothing.
    let known = true;
    const breakdown = async () => known ? { parts: [{ name: "Messages", tokens: 9000 }, { name: "Memory files", tokens: 1200 }], files: [{ path: "/Users/test/.claude/CLAUDE.md", tokens: 1200 }] } : undefined;
    root.render(<div style={{ position: "relative", marginTop: 300, marginLeft: 300 }}><ContextWindowMeter used={20000} limit={200000} fraction={0.1} onBreakdown={breakdown} /></div>);
    const ringButton = document.querySelector<HTMLButtonElement>(".context-meter-ring")!;
    await until(() => ringButton.title.includes("10.0%"));
    ringButton.click();
    await until(() => document.querySelector(".context-card-parts"));
    assert(document.querySelector(".context-card-parts")!.textContent === "Messages9kMemory files1k" && document.querySelector(".context-card-files summary")!.textContent === "1 instruction file loaded",
      `The context card says ${document.querySelector(".context-card")!.textContent}`);
    known = false; ringButton.click();
    await until(() => !document.querySelector(".context-card"));
    ringButton.click();
    await until(() => document.querySelector(".context-card") && !document.querySelector(".context-card-parts"));
    ringButton.click();

    document.documentElement.style.fontSize = "16px";
    root.render(<GitPullRequestDetail summary={pullRequest} loading={false} onRefresh={() => {}}
      onLoadCommitDiff={async () => ""} onBack={() => {}} onOpenBrowser={() => {}} onOpenUrl={() => {}} />);
    await until(() => document.querySelector('[aria-label="More pull request options"]'));
    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="More pull request options"]')!;
    trigger.click();
    await until(() => document.querySelector('[role="dialog"][aria-label="Pull request actions"]'));
    const menu = document.querySelector<HTMLElement>(".pr-action-menu")!;
    assert(menu.parentElement === document.body, "PR action menu is still clipped by the inspector");
    assert(menu.querySelectorAll("button > svg").length === 4, "PR menu does not use consistent vector icons");
    assert(!/\p{Extended_Pictographic}/u.test(menu.textContent ?? ""), "PR menu still contains emoji icons");
    assert(menu.contains(document.activeElement), "Opening the PR menu did not move keyboard focus inside");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => !document.querySelector(".pr-action-menu"));
    await until(() => document.activeElement === trigger, "Closing PR actions lost focus");

    // A prompt that could not be copied is a failure, and says so as one.
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("denied"); } } });
    try {
      root.render(<ToastProvider><GitPullRequestDetail summary={pullRequest} loading={false} onRefresh={() => {}}
        onLoadCommitDiff={async () => ""} onBack={() => {}} onOpenBrowser={() => {}} onOpenUrl={() => {}} /><Toasts /></ToastProvider>);
      await until(() => { const next = document.querySelector('[aria-label="More pull request options"]'); return next && next !== trigger; });
      document.querySelector<HTMLButtonElement>('[aria-label="More pull request options"]')!.click();
      await until(() => document.querySelector(".pr-action-menu"));
      Array.from(document.querySelectorAll<HTMLButtonElement>(".pr-action-item")).find((item) => item.textContent?.includes("Explain"))!.click();
      await until(() => document.querySelector(".toast"));
      const toast = document.querySelector(".toast")!;
      assert(toast.textContent?.includes("Could not prepare the prompt") && toast.matches(".toast-error"), `A failed copy reads as a success: ${toast.className}`);
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard); else delete (navigator as { clipboard?: unknown }).clipboard;
    }

    // Side by side, an unchanged line is noted as the new file's line from either column.
    const noted: unknown[] = [];
    const file = parseUnifiedDiff("diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,3 @@\n+first\n keep\n-old\n+new\n")[0]!;
    root.render(<FileDiff file={file} split expanded onAddComment={(...line) => noted.push(line)} />);
    await until(() => document.querySelector(".file-diff-body.is-split .diff-gutter-add-btn"));
    const row = Array.from(document.querySelectorAll(".diff-split-row")).find((item) => item.textContent?.includes("keep"))!;
    for (const add of Array.from(row.querySelectorAll<HTMLButtonElement>(".diff-gutter-add-btn"))) add.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: noted.length > 0 }));
    assert(JSON.stringify(noted) === JSON.stringify([["a.ts", 2, "right", false], ["a.ts", 2, "right", true]]), `An unchanged line was noted as ${JSON.stringify(noted)}`);

    // A hunk says which lines it is in words. Git's own heading stays in the tooltip, and a count of nothing is left out.
    const placed = parseUnifiedDiff("diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -20,2 +20,3 @@ function read() {\n keep\n+added\n last\n")[0]!;
    for (const split of [false, true]) {
      root.render(<FileDiff key={String(split)} file={placed} split={split} expanded />);
      const heading = `.file-diff-body${split ? ".is-split" : ":not(.is-split)"} .diff-hunk-place`;
      await until(() => document.querySelector(heading));
      const place = document.querySelector<HTMLElement>(heading)!;
      assert(place.querySelector(".diff-hunk-range")?.textContent === "Lines 20–22" && place.querySelector(".diff-hunk-section")?.textContent === "function read() {", `A hunk is headed ${place.textContent}`);
      assert(place.title === "@@ -20,2 +20,3 @@ function read() {", `A hunk's tooltip says ${place.title}`);
      assert(document.querySelector(".file-diff-chip--add")?.textContent === "+1" && !document.querySelector(".file-diff-chip--del"), "A file with nothing removed still counts it");
    }
    // The lines a patch leaves out come in from the whole file, nearest first, and are not open to notes.
    const everyLine = parseUnifiedDiff(`diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1,30 +1,31 @@\n${Array.from({ length: 20 }, (_, index) => ` line ${index + 1}\n`).join("")}+added\n${Array.from({ length: 10 }, (_, index) => ` line ${index + 21}\n`).join("")}`)[0]!;
    const near = parseUnifiedDiff("diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -20,4 +20,5 @@\n line 20\n+added\n line 21\n line 22\n line 23\n")[0]!;
    for (const split of [false, true]) {
      root.render(<FileDiff key={`more-${split}`} file={near} split={split} expanded onAddComment={() => {}} readWhole={async () => everyLine} />);
      const drawn = () => document.querySelector(`.file-diff-body${split ? ".is-split" : ":not(.is-split)"}`);
      await until(() => drawn()?.querySelector('[aria-label="Show the 19 lines above"]'));
      const notes = drawn()!.querySelectorAll(".diff-gutter-add-btn").length;
      drawn()!.querySelector<HTMLButtonElement>('[aria-label="Show the 19 lines above"]')!.click();
      await until(() => Array.from(drawn()?.querySelectorAll("code") ?? []).some((code) => code.textContent?.trim() === "line 1"));
      assert(!drawn()!.querySelector('[aria-label$=" above"]') && drawn()!.querySelector('[aria-label="Show the 7 lines below"]'), "The lines still left out are not counted from the whole file");
      assert(drawn()!.querySelectorAll(".diff-gutter-add-btn").length === notes, "A line outside the patch can be noted");
    }
    // A prompt that is not loaded yet is still found, a page at a time.
    const asked = (id: string, content: string) => ({ id, sessionId: "jump", role: "user", content, createdAt: "2026-01-01T00:00:00.000Z" }) as ChatMessage;
    const pages = [[asked("new", "Tidy the header")], [asked("mid", "Write the tests")], [asked("old", "Rename the widget")]];
    let loads = 0;
    const Jump = () => {
      const [count, setCount] = useState(1);
      return <PromptJump messages={pages.slice(0, count).reverse().flat()} open hasOlder={count < pages.length} loadingOlder={false}
        onLoadOlder={() => { loads += 1; setCount((value) => value + 1); }} onOpenChange={() => {}} onLocate={() => {}} />;
    };
    root.render(<Jump />);
    await until(() => document.querySelector(".prompt-jump input"));
    assert(loads === 0, "Opening the list loads the whole conversation");
    const filter = document.querySelector<HTMLInputElement>(".prompt-jump input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(filter, "widget");
    filter.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => document.querySelector(".prompt-jump-text")?.textContent === "Rename the widget");
    // Without controls, a hunk at the top of its file has nothing to say.
    root.render(<FileDiff key="top" file={file} split={false} expanded />);
    await until(() => document.querySelector(".file-diff-body:not(.is-split) .diff-row"));
    assert(!document.querySelector(".diff-hunk-head"), "A hunk at the top of a file is headed for no reason");

    // Whatever a fold opens on starts clear of the fold's own border, and so does its end.
    const sheet = document.querySelector<HTMLStyleElement>("#composer-test-styles")!;
    const media = sheet.media;
    try {
      sheet.media = "all";
      root.render(<div className="settings-body" style={{ width: 480 }}>
        <details className="advanced" open><summary>Options</summary><p>Words</p><div><label>Field</label></div></details>
        <div className="card"><details className="advanced" open><summary>Options</summary><div>Rows</div><p>Words</p></details></div>
      </div>);
      await until(() => document.querySelectorAll("details.advanced").length === 2);
      for (const fold of Array.from(document.querySelectorAll<HTMLElement>("details.advanced"))) {
        const box = fold.getBoundingClientRect();
        const inside = Array.from(fold.children).filter((child) => child.tagName !== "SUMMARY").map((child) => child.getBoundingClientRect());
        for (const child of inside) assert(child.left - box.left >= 12 && box.right - child.right >= 12, `An open fold's content sits ${child.left - box.left}px and ${box.right - child.right}px from its edges`);
        assert(box.bottom - inside.at(-1)!.bottom >= 12, `An open fold ends ${box.bottom - inside.at(-1)!.bottom}px under its content`);
      }
    } finally {
      sheet.media = media;
    }

    // The sidebar's list reads no reviews or checks, so it cannot call a pull request ready.
    const workspace = (window as unknown as { testWorkspace?: unknown }).testWorkspace;
    try {
      (window as unknown as { testWorkspace: unknown }).testWorkspace = { api: { listPullRequests: async () => ({ items: [pullRequest, { ...pullRequest, number: 43, isDraft: true }] }) } };
      root.render(<ProjectPullRequests projectId="polish" projectName="Fixture" />);
      await until(() => document.querySelector(".project-pulls"));
      document.querySelector<HTMLButtonElement>(".project-pulls")!.click();
      await until(() => document.querySelectorAll(".project-pulls-row").length === 2);
      const states = Array.from(document.querySelectorAll(".project-pulls-state")).map((item) => item.textContent);
      assert(states.join("|") === "Open|Draft", `The project's list says ${states.join("|")}`);
    } finally {
      root.render(null);
      (window as unknown as { testWorkspace?: unknown }).testWorkspace = workspace;
    }
  } finally {
    root.unmount();
    document.documentElement.style.removeProperty("font-size");
    if (originalTheme) document.documentElement.setAttribute("data-theme", originalTheme);
    else document.documentElement.removeAttribute("data-theme");
  }
}
