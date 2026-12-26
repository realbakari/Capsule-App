import { createRoot } from "react-dom/client";
import type { PullRequestAction } from "@capsule/shared";
import type { ReviewConfirm } from "../features/pull-request/PullRequestReview";
import { GitPullRequestDetail } from "../features/shell/PullRequestDetail";
import { Toasts } from "../features/toasts/Toasts";
import { ToastProvider } from "../lib/toasts";
import { assert, button, settle, until, workspace } from "./control-harness";

const summary = { number: 7, title: "Add dark mode", url: "https://github.com/acme/web/pull/7", state: "OPEN", isDraft: false, headRefName: "dark", updatedAt: "2026-09-01T00:00:00Z" };
const head = "a".repeat(40);

/** Changing a pull request from its page: nothing goes without a yes, and it goes with the commit on screen. */
export async function runPullRequestRegressions(host: HTMLElement) {
  const root = createRoot(host);
  window.testWorkspace = workspace({}, {});
  const ran: PullRequestAction[] = [], asked: ReviewConfirm[] = [];
  const count = () => `${ran.length} done, ${asked.length} asked`;
  let fail = false;
  const refreshes: string[] = [];
  const show = async (change: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
    const detail = { ...summary, headCommit: head, baseRefName: "main", body: "", activity: [], commits: [], files: [], labels: [], reviewers: [], diff: "", additions: 1, deletions: 0, changedFiles: 1,
      checks: "failure", checkRuns: [{ name: "unit", state: "failure" }], ...change };
    root.render(<ToastProvider><GitPullRequestDetail {...({ summary: { ...summary, ...change }, detail, loading: false, onRefresh: () => { refreshes.push("read"); }, onBack() {}, onOpenBrowser() {}, onOpenUrl() {}, onLoadCommitDiff: async () => "",
      confirm: (request: ReviewConfirm) => asked.push(request),
      actions: { merge: { method: "squash", auto: false }, run: async (action: PullRequestAction) => { ran.push(action); if (fail) throw new Error("New commits arrived since you read this. Nothing was changed."); return "Done on GitHub."; } },
      ...props } as unknown as Parameters<typeof GitPullRequestDetail>[0])} /><Toasts /></ToastProvider>);
    await settle();
  };
  const find = (name: string) => button(document, name);
  try {
    await show();
    (await until(() => find("Merge…"), "No merge button on an open pull request")).click(); await settle();
    assert(count() === "0 done, 1 asked" && /into main/.test(asked[0]!.title) && /Checks are failing/.test(asked[0]!.detail) && asked[0]!.danger, "Merging did not ask, or did not say what it does");
    // A newer commit is on screen by the time the question is answered.
    await show({ headCommit: "b".repeat(40) });
    asked[0]!.onConfirm(); await settle();
    assert(JSON.stringify(ran) === JSON.stringify([{ kind: "merge", url: summary.url, number: 7, headCommit: head }]), `The merge was not for the commit the question described: ${JSON.stringify(ran)}`);
    await until(() => refreshes.includes("read") && document.body.textContent?.includes("Done on GitHub."), "The result was not shown and read again");

    await show();
    find("Run failed checks again…")!.click(); await settle();
    document.querySelector<HTMLButtonElement>('[aria-label="More pull request options"]')!.click(); await settle();
    find("Close pull request…")!.click(); await settle();
    assert(count() === "1 done, 3 asked", "Checks or closing went ahead without asking");
    fail = true; asked[2]!.onConfirm(); await settle();
    assert(ran[1]?.kind === "close", "Close did something else");
    await until(() => document.body.textContent?.includes("Nothing was changed."), "A refusal was not shown");

    await show({ isDraft: true, checkRuns: [] });
    assert(find("Ready for review…") && !find("Merge…") && !find("Run failed checks again…"), "A draft offers the wrong actions");
    await show({}, { actions: undefined });
    assert(!find("Merge…") && !find("Run failed checks again…"), "A read-only viewer offers to change the pull request");
    await show({ state: "MERGED" });
    assert(!find("Merge…"), "A merged pull request can be merged again");
  } finally { root.unmount(); }
}
