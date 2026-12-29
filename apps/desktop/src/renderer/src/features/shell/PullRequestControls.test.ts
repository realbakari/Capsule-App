import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseUnifiedDiff, type GitPullRequestDetail as PullRequestDetail } from "@capsule/shared";
import { FileDiff } from "./FileDiff";
import { PagedFileDiffs, diffBlockKeys } from "./PagedFileDiffs";
import { DiffView } from "./DiffView";
import { DIFF_PAGE_ROWS, DIFF_PAGE_FILES } from "./DiffPager";
import { PullRequestList } from "./PullRequestList";
import { GitPullRequestDetail } from "./PullRequestDetail";
import { ChecksBadge, PullRequestChecks } from "./PullRequestChecks";
import { mergeQuestion } from "../pull-request/merge-question";
import { PullRequestComment } from "./PullRequestActivity";

describe("pull request read controls", () => {
  it("assigns independent identities to same-path type changes and repeated blocks", () => {
    const files = parseUnifiedDiff("diff --git a/link.txt b/link.txt\ndeleted file mode 100644\n--- a/link.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n"
      + "diff --git a/link.txt b/link.txt\nnew file mode 120000\n--- /dev/null\n+++ b/link.txt\n@@ -0,0 +1 @@\n+target\n");
    expect(files).toHaveLength(2);
    expect(new Set(diffBlockKeys([...files, ...files])).size).toBe(4);
  });
  it.each([true, false])("bounds a 20,000-line expanded diff in split=%s", (split) => {
    const file = parseUnifiedDiff(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1,20000 @@\n${Array.from({ length: 20_000 }, (_, i) => `+const item${i} = ${i};`).join("\n")}\n`)[0]!;
    const html = renderToStaticMarkup(createElement(FileDiff, { file, split, expanded: true }));
    expect(html.match(/class="diff-gutter-num"/g)).toHaveLength(DIFF_PAGE_ROWS * 2);
    expect(html).toContain("Diff rows");
    expect(html).not.toContain("item19999");
    expect(html.length).toBeLessThan(150_000);
    const many = renderToStaticMarkup(createElement(PagedFileDiffs, { files: Array.from({ length: 100 }, (_, i) => ({ ...file, path: `${i}.ts` })), split }));
    expect(many.match(/class="file-diff /g)).toHaveLength(DIFF_PAGE_FILES);
    expect(many).not.toContain('class="file-diff-body');
    const plain = renderToStaticMarkup(createElement(DiffView, { text: Array.from({ length: 20_000 }, (_, i) => `+line ${i}`).join("\n") }));
    expect(plain.match(/class="diff-line /g)).toHaveLength(DIFF_PAGE_ROWS);
  });
  it("colours changed lines that start like a file heading, and headings as headings", () => {
    const kinds = (text: string) => [...renderToStaticMarkup(createElement(DiffView, { text })).matchAll(/class="diff-line (\w+)"/g)].map((match) => match[1]);
    const file = (name: string) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n`;
    const patch = `${file("a.sql")}@@ -1,3 +1,2 @@\n--- drop old rows\n-old\n+++i;\n keep\n${file("b.sql")}@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file`;
    expect(kinds(patch)).toEqual(["ctx", "file", "file", "hunk", "del", "del", "add", "ctx", "ctx", "file", "file", "hunk", "del", "add", "ctx"]);
    // A heading after a hunk that promised more lines than it has is still a heading.
    expect(kinds(`@@ -1,9 +1,9 @@\n-a\n${file("c.sql")}`).slice(2, 5)).toEqual(["ctx", "file", "file"]);
    expect(kinds("--- a/x\n+++ b/x\n@@\n-a\n+b")).toEqual(["file", "file", "hunk", "del", "add"]);
  });
  it("does not call checks passed while GitHub holds the merge back", () => {
    const checkRuns = [{ name: "lint", state: "success" as const }, { name: "docs", state: "skipped" as const }];
    const badge = (checks: "success" | "pending", mergeState: string, state = "OPEN") => renderToStaticMarkup(createElement(ChecksBadge, { pullRequest: { checkRuns, checks, mergeState, state } }));
    expect(badge("success", "CLEAN")).toMatch(/checks-badge--success.*1 of 2 passing</);
    expect(badge("pending", "BLOCKED")).toMatch(/checks-badge--pending.*1 of 2 passing, merge blocked</);
    expect(badge("success", "BLOCKED")).toContain("1 of 2 passing, merge blocked");
    expect(badge("success", "BLOCKED", "MERGED")).not.toContain("blocked");
    const pullRequest = { number: 3, url: "u", title: "Fix", isDraft: false, state: "OPEN", mergeState: "BLOCKED" };
    const ask = (checks: "success" | "pending", runs = checkRuns as Array<{ name: string; state: "success" | "skipped" | "pending" }>) => mergeQuestion(pullRequest, { ...pullRequest, checks, checkRuns: runs } as PullRequestDetail, "squash", false).detail;
    for (const checks of ["success", "pending"] as const) {
      expect(ask(checks)).toContain("GitHub is still holding the merge back");
      expect(ask(checks)).not.toContain("still running");
    }
    expect(ask("pending", [{ name: "e2e", state: "pending" }])).toContain("Checks have not all finished.");
  });
  it("says what a change of mode did, alone and beside edits", () => {
    const render = (modes: string, rest = "") => renderToStaticMarkup(createElement(FileDiff, { file: parseUnifiedDiff(`diff --git a/run.sh b/run.sh\n${modes}${rest}`)[0]!, split: false, expanded: true }));
    const alone = render("old mode 100644\nnew mode 100755\n");
    expect(alone).toContain("Made executable");
    expect(alone).not.toContain("No changes to show");
    expect(render("old mode 100755\nnew mode 100644\n")).toContain("No longer executable");
    expect(render("old mode 100600\nnew mode 100644\n")).toContain("Mode 100600 to 100644");
    const edited = render("old mode 100644\nnew mode 100755\n", "--- a/run.sh\n+++ b/run.sh\n@@ -1 +1 @@\n-a\n+b\n");
    expect(edited).toContain("Made executable");
    expect(edited).toContain('class="file-diff-body');
  });
  it("honors controlled collapse and expand states for the same diff", () => {
    const file = parseUnifiedDiff("diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n")[0]!;
    const render = (expanded: boolean) => renderToStaticMarkup(createElement(FileDiff, { file, split: false, expanded }));
    expect(render(false)).toContain('aria-expanded="false"');
    expect(render(false)).not.toContain('class="file-diff-body');
    expect(render(true)).toContain('aria-expanded="true"');
    expect(render(true)).toContain('class="file-diff-body');
  });

  it("shows retry, not a false empty state, after a failed list read", () => {
    const html = renderToStaticMarkup(createElement(PullRequestList, { loading: false, error: "Incomplete response", onRefresh() {}, onSelect() {} }));
    expect(html).toContain("Retry");
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("No open pull requests");
    expect(html).not.toContain("(0)");
  });

  it("shows a stack layer badge without changing a failed list into an empty one", () => {
    const html = renderToStaticMarkup(createElement(PullRequestList, {
      items: [{
        number: 3,
        title: "Service restart",
        url: "https://github.com/example/repo/pull/3",
        state: "OPEN",
        isDraft: false,
        stack: { number: 9, size: 16, position: 3, base: "main" },
      }],
      loading: false,
      onRefresh() {},
      onSelect() {},
    }));
    expect(html).toContain("3/16");
    expect(html).toContain("Stack layer 3 of 16");
  });

  it("renders check rows without requiring a second nested disclosure", () => {
    const html = renderToStaticMarkup(createElement(PullRequestChecks, { checks: [{ name: "Build", state: "failure", url: "https://github.com/example/repo/actions/runs/1" }], onOpenUrl() {} }));
    expect(html).toContain("Build");
    expect(html).not.toContain('aria-expanded="false"');
    expect(html).not.toContain('target="_blank"');
    expect(html).toContain("Failed");
    expect(html).toContain('class="pr-check-copy"');
  });

  const quiet = { number: 5, title: "Tidy", url: "https://github.com/example/repo/pull/5", state: "OPEN", isDraft: false };
  const detailHtml = (patch: Partial<PullRequestDetail>) => renderToStaticMarkup(createElement(GitPullRequestDetail, {
    summary: { ...quiet, number: patch.number ?? quiet.number }, loading: false, onRefresh() {}, onLoadCommitDiff: async () => "", onBack() {}, onOpenBrowser() {}, onOpenUrl() {}, onMergeStack() {}, onRebaseStack() {},
    detail: { ...quiet, baseRefName: "main", body: "", additions: 1, deletions: 0, changedFiles: 1, labels: [], reviewers: [], activity: [], commits: [], files: [], checkRuns: [], diff: "", ...patch },
  }));

  it("renders the stack from the base up and offers merge from an open layer", () => {
    const html = detailHtml({ number: 1, stack: { number: 9, size: 2, position: 1, base: "main" }, stackDetail: { number: 9, base: "main", layers: [
      { number: 1, title: "Base", headBranch: "feat/one", headSha: "a".repeat(40), state: "open" },
      { number: 2, title: "Middle", headBranch: "feat/two", headSha: "b".repeat(40), state: "open" },
    ] } });
    expect(html).toContain("Merge stack");
    expect(html).not.toContain("Rebase stack");
    const layers = html.slice(html.indexOf("pr-stack-layers"));
    expect(layers.indexOf("#2")).toBeLessThan(layers.indexOf("#1"));
    expect(html).toContain("The stack base is at the bottom");
  });

  it("does not offer merge stack when a closed layer sits below the selection", () => {
    const html = detailHtml({ number: 2, stack: { number: 9, size: 2, position: 2, base: "main" }, stackDetail: { number: 9, base: "main", layers: [
      { number: 1, title: "Base", headBranch: "feat/one", headSha: "a".repeat(40), state: "closed" },
      { number: 2, title: "Top", headBranch: "feat/two", headSha: "b".repeat(40), state: "open" },
    ] } });
    expect(html).not.toContain("Merge stack");
  });

  it("folds settled checks so a failing one stands alone", () => {
    const passed = Array.from({ length: 6 }, (_, index) => ({ name: `Suite ${index}`, state: "success" as const }));
    const html = renderToStaticMarkup(createElement(PullRequestChecks, { checks: [...passed, { name: "Docs", state: "skipped" }, { name: "Build", state: "failure" }], onOpenUrl() {} }));
    expect(html).toContain('<details class="pr-checks-settled">');
    expect(html).toContain("6 passed, 1 skipped");
    expect(html.indexOf("Build")).toBeLessThan(html.indexOf("<details"));
    expect(html.indexOf("Suite 0")).toBeGreaterThan(html.indexOf("<details"));
    expect(renderToStaticMarkup(createElement(PullRequestChecks, { checks: passed.slice(0, 3), onOpenUrl() {} }))).not.toContain("<details");
  });

  it("states each fact once and leaves out what is empty", () => {
    const html = detailHtml({});
    expect(html).not.toContain("<h4>Checks</h4>");
    expect(html).not.toContain("<span>Comments</span>");
    expect(detailHtml({ checkRuns: [{ name: "Build", state: "pending" }] })).toContain("<h4>Checks</h4>");
  });

  it("says in one line when an open pull request conflicts or is behind", () => {
    expect(detailHtml({ mergeState: "DIRTY" })).toContain("Conflicts with main");
    expect(detailHtml({ mergeState: "BEHIND" })).toContain("Behind main");
    expect(detailHtml({ mergeState: "CLEAN" })).not.toMatch(/Conflicts with|Behind main/);
    expect(detailHtml({ mergeState: "DIRTY", state: "MERGED" })).not.toContain("Conflicts with");
  });

  it("folds the stack's layers under its position", () => {
    const html = detailHtml({ stack: { number: 9, size: 2, position: 1, base: "main" }, stackDetail: { number: 9, base: "main", layers: [
      { number: 5, headBranch: "one", headSha: "a".repeat(40), state: "open" }, { number: 6, headBranch: "two", headSha: "b".repeat(40), state: "open" },
    ] } });
    expect(html).toContain('<details class="pr-stack-fold"><summary');
    expect(html.match(/Stack 1\/2/g)).toHaveLength(1);
  });

  it.each([true, false])("highlights and preserves code in split=%s with reversible wrapping", (split) => {
    const file = parseUnifiedDiff('diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-const old = 1;\n+const next = "<script>example</script>";\n')[0]!;
    const render = (wrap: boolean) => renderToStaticMarkup(createElement(FileDiff, { file, split, wrap }));
    expect(render(true)).toContain('class="tok-kw">const</span>');
    expect(render(true)).toContain('class="tok-str"');
    expect(render(true)).toContain("&lt;script&gt;");
    expect(render(true)).not.toContain("<script>");
    expect(render(true)).toContain("is-wrapped");
    expect(render(false)).toContain("is-scrollable");
    expect(render(false)).toContain('tabindex="0"');
  });

  it("offers collapsible, safely rendered comments without inventing a resolved state", () => {
    const activity = { id: "r1", kind: "review" as const, author: "reviewer", state: "CHANGES_REQUESTED", body: '<!-- metadata -->#### Findings\n\n**Important**\n\n<a href="https://example.com">Read review</a>' };
    const props = { activity, baseUrl: "https://github.com/example/repo/pull/1", onOpenUrl() {} };
    const html = renderToStaticMarkup(createElement(PullRequestComment, props));
    expect(html).toContain('<details class="pr-comment-card" open="">');
    expect(html).toContain("Changes requested");
    expect(html).toContain('class="md-h" dir="auto">Findings');
    expect(html).not.toMatch(/metadata|&lt;a|Resolved/);
    expect(renderToStaticMarkup(createElement(PullRequestComment, { ...props, defaultOpen: false }))).not.toContain('open=""');
  });
});
