import { createRoot } from "react-dom/client";
import type { GitCommitScope, GitStatus } from "@capsule/shared";
import type { ConfirmState } from "../lib/workspace";
import { ReviewCommitForm } from "../features/shell/ReviewCommitForm";
import { ReviewGitActions } from "../features/shell/ReviewGitActions";
import { Palette } from "../features/shell/Palette";
import { OPEN_BRANCH_MENU_EVENT } from "../lib/git-palette";
import { gitStanding } from "../lib/git-plan";
import { requestCommit, takeCommitRequest } from "../lib/commit-draft";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

async function until(check: () => unknown) {
  const end = Date.now() + 3000;
  while (!check()) {
    if (Date.now() > end) throw new Error(`UI did not settle: ${check.toString()}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function typeInto(selector: string, value: string) {
  const field = document.querySelector<HTMLTextAreaElement>(selector)!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

const menuButton = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>("[data-commit-fixture] button")).find((button) => button.textContent?.includes(text));

const base: GitStatus = {
  available: true, isRepo: true, branch: "feature", dirty: true, changed: 3, summary: "",
  files: [{ path: "src/a.ts", code: "M " }, { path: "src/b.ts", code: " M" }, { path: "notes.md", code: "??" }],
  branches: ["main", "feature"], upstream: "origin/feature", pushRemote: "origin", defaultBranch: "main", ahead: 0, behind: 0,
};

/** The one place that commits: staged-only commits, the checklist, Commit and push, Pull, and the default-branch question. */
export async function runCommitControlRegressions(host: HTMLElement) {
  const previous = (window as unknown as { testWorkspace?: Record<string, unknown> }).testWorkspace;
  const calls: Array<[string, ...unknown[]]> = [];
  let confirm: ConfirmState | undefined;
  let notice: string | undefined;
  let pushWorks = true;
  let api: object = { isDesktop: true };
  const workspace = (git: GitStatus) => ({
    api, git, notice: undefined, project: { id: "p" }, session: { id: "s", title: "Rate limit" },
    settings: { branchPrefix: "capsule" },
    setConfirm: (value?: ConfirmState) => { confirm = value; },
    gitFetch: async () => { calls.push(["fetch"]); }, gitFailure: (prefix = "") => `${prefix}The remote refused it.`, setNotice: (value?: string) => { notice = value; },
    gitCommit: async (message: string, scope?: GitCommitScope) => { calls.push(["commit", message, scope]); return true; },
    gitPush: async (options?: { toDefaultBranch?: boolean }) => { calls.push(["push", options?.toDefaultBranch ?? false]); return pushWorks; },
    gitPull: async (mode?: string) => { calls.push(["pull", mode]); return true; },
    gitOperation: async (action: string) => { calls.push(["operation", action]); return true; },
    gitCreateBranch: async (name: string) => { calls.push(["branch", name]); return true; },
    setPullRequestForm: (value?: object) => { calls.push(["form", value]); },
  });
  const show = async (git: GitStatus) => {
    const value = workspace(git);
    (window as unknown as { testWorkspace: unknown }).testWorkspace = value;
    const root = createRoot(host);
    root.render(<div data-commit-fixture><ReviewCommitForm key={JSON.stringify(git)} files={git.files} folder="/commit-test" onCommit={value.gitCommit} failure={value.gitFailure}
      operation={Boolean(git.operation)} footer={(commitAndPush, busy) => <ReviewGitActions lead={commitAndPush} disabled={busy} />} /></div>);
    await until(() => host.querySelector(".git-actions"));
    return root;
  };
  try {
    // Something staged: the commit takes the index, and says so.
    let root = await show(base);
    assert(calls.some(([name]) => name === "fetch"), "Opening Review did not refresh remote refs");
    assert(menuButton("Commit 1 staged"), "A staged commit does not say it takes only what is staged");
    assert(!document.querySelector(".commit-files"), "The checklist showed while something is staged");
    typeInto("[data-commit-fixture] textarea", "Subject\n\nBody");
    await until(() => !menuButton("Commit 1 staged")?.disabled);
    document.querySelector("[data-commit-fixture] textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    await until(() => calls.some(([name]) => name === "commit"));
    const staged = calls.find(([name]) => name === "commit")!;
    assert(staged[1] === "Subject\n\nBody" && JSON.stringify(staged[2]) === JSON.stringify({ staged: true }), `Staged commit sent ${JSON.stringify(staged)}`);
    root.unmount();

    // Part-way through a rebase: no commit or push, only Continue once nothing conflicts, and Abort, which asks.
    calls.length = 0;
    const rebasing: GitStatus = { ...base, branch: "HEAD", operation: { kind: "rebase", branch: "feature", step: 1, total: 2 }, files: [{ path: "src/a.ts", code: "UU" }] };
    root = await show(rebasing);
    const state = () => document.querySelector(".git-state")!;
    assert(gitStanding(rebasing) === "Rebase in progress", "Conversation details does not say a rebase is in progress");
    assert(state().textContent?.includes("A rebase of feature is in progress (1 of 2). Resolve the conflicts in 1 file"), `The notice says ${state().textContent}`);
    assert(!document.querySelector("[data-commit-fixture] textarea") && menuButton("Continue")?.disabled, "A commit or Continue is offered with conflicts left");
    assert(menuButton("Push")?.disabled && menuButton("Push")?.title === "Continue or abort the rebase first.", "Push does not name the rebase");
    menuButton("Abort…")!.click();
    await until(() => confirm);
    assert(confirm!.detail?.includes("Conflicts resolved since then are lost") && !calls.some(([name]) => name === "operation"), "Abort did not say what is lost first");
    confirm!.onConfirm();
    await until(() => calls.some(([name, action]) => name === "operation" && action === "abort"));
    confirm = undefined as ConfirmState | undefined;
    root.unmount();
    root = await show({ ...rebasing, files: [{ path: "src/a.ts", code: "M " }] });
    menuButton("Continue")!.click();
    await until(() => calls.some(([name, action]) => name === "operation" && action === "continue"));
    root.unmount();

    // On no branch: the commit is still possible, after saying where it would go, with a branch one press away.
    root = await show({ ...base, branch: "HEAD" });
    assert(state().textContent?.includes("No branch is checked out"), "A commit on no branch is not warned about");
    menuButton("New branch")!.click();
    await until(() => calls.some(([name, value]) => name === "branch" && value === "capsule/rate-limit"));
    root.unmount();

    // Nothing staged: every file ticked, untracked apart; unticking leaves it out.
    calls.length = 0;
    root = await show({ ...base, files: [{ path: "src/a.ts", code: " M" }, { path: "notes.md", code: "??" }] });
    assert(menuButton("Commit all 2") && !document.querySelector<HTMLDetailsElement>(".commit-files")!.open, "With nothing staged, every file is not the folded default");
    const untracked = Array.from(document.querySelectorAll<HTMLLabelElement>(".commit-files label")).find((label) => label.textContent?.includes("notes.md"))!;
    assert(untracked.textContent?.includes("New"), "A file Git does not track yet is not marked");
    untracked.querySelector("input")!.click();
    await until(() => menuButton("Commit 1 of 2"));
    typeInto("[data-commit-fixture] textarea", "Only a");
    await until(() => !menuButton("Commit 1 of 2")?.disabled);
    menuButton("Commit 1 of 2")!.click();
    await until(() => calls.some(([name]) => name === "commit"));
    assert(JSON.stringify(calls.find(([name]) => name === "commit")![2]) === JSON.stringify({ paths: ["src/a.ts"] }), "Unticked file was committed");
    root.unmount();

    // Committed, then the push fails: the message is used up, and the reason says the commit was made.
    calls.length = 0;
    pushWorks = false;
    root = await show(base);
    assert(document.querySelector<HTMLTextAreaElement>("[data-commit-fixture] textarea")!.value === "", "A committed message came back");
    typeInto("[data-commit-fixture] textarea", "Kept in the folder");
    await until(() => !menuButton("Commit and push")?.disabled);
    root.unmount();
    root = await show({ ...base, changed: 4 });
    assert(document.querySelector<HTMLTextAreaElement>("[data-commit-fixture] textarea")!.value === "Kept in the folder", "Closing Review lost the message being written");
    menuButton("Commit and push")!.click();
    await until(() => notice);
    assert(notice === "Your commit is saved here, but it was not pushed. The remote refused it.", `A failed push said ${notice}`);
    await until(() => document.querySelector<HTMLTextAreaElement>("[data-commit-fixture] textarea")!.value === "");
    pushWorks = true;
    root.unmount();

    // An unresolved merge cannot be committed, and says what to do.
    root = await show({ ...base, files: [{ path: "src/a.ts", code: "UU" }, { path: "src/b.ts", code: "M " }] });
    assert(document.querySelector("[data-commit-fixture]")?.textContent?.includes("Resolve the conflicts in 1 file, then stage it to commit."), "An unresolved merge is not explained");
    assert(menuButton("Commit and push")!.disabled, "An unresolved merge can be committed");
    root.unmount();

    // Behind: Pull is offered and Push is held back with the reason.
    calls.length = 0;
    root = await show({ ...base, dirty: false, files: [], behind: 2 });
    assert(menuButton("Pull 2"), "Behind did not offer Pull");
    assert(menuButton("Push")!.disabled && document.body.textContent?.includes("Pull first: origin/feature has 2 commits"), "Push was not held back while behind");
    menuButton("Pull 2")!.click();
    await until(() => calls.some(([name, mode]) => name === "pull" && mode === "ff-only"));
    root.unmount();

    // Clean and level with its remote: details has nothing to add, and there is no commit form to fill in.
    calls.length = 0;
    root = await show({ ...base, dirty: false, changed: 0, files: [], ghAvailable: true });
    assert(gitStanding({ ...base, dirty: false }) === undefined, "A clean, synced branch is said to need something");
    assert(!document.querySelector("[data-commit-fixture] textarea") && !menuButton("Commit"), "A clean tree offers a commit");
    menuButton("Pull request")!.click();
    await until(() => calls.some(([name]) => name === "form"));
    root.unmount();

    // Changes with nowhere to push them can only be committed; so can a detached head's.
    for (const nowhere of [{ upstream: undefined, pushRemote: undefined }, { branch: "HEAD", upstream: undefined }] as { branch?: string; upstream: undefined }[]) {
      root = await show({ ...base, ...nowhere });
      typeInto("[data-commit-fixture] textarea", "Stays here");
      await until(() => !menuButton("Commit 1 staged")?.disabled);
      if (nowhere.branch) assert(menuButton("Commit and push")!.disabled && menuButton("Commit and push")!.title, "A detached head offers a push, or does not say why not");
      else assert(!menuButton("Commit and push") && !menuButton("Push") && !menuButton("Pull request") && document.body.textContent!.includes("No remote is set for this branch"), "A repository with no remote offers a push, or does not say why not");
      assert(gitStanding({ ...base, ...nowhere }) === undefined, "A branch that cannot be pushed is said to need something");
      typeInto("[data-commit-fixture] textarea", "");
      root.unmount();
    }

    // A merged pull request is not open, and does not stop the next one.
    calls.length = 0;
    const merged = { number: 41, title: "Earlier work", url: "https://github.com/example/repo/pull/41", isDraft: false, state: "MERGED" };
    root = await show({ ...base, dirty: false, files: [], ahead: 1, ghAvailable: true, pullRequest: merged });
    assert(menuButton("Pull request"), "A merged pull request blocks creating the next one");
    root.unmount();

    // Diverged: rebase is offered by name.
    calls.length = 0;
    root = await show({ ...base, dirty: false, files: [], ahead: 1, behind: 1 });
    menuButton("Rebase onto origin/feature")!.click();
    await until(() => calls.some(([name, mode]) => name === "pull" && mode === "rebase"));
    root.unmount();

    // Never pushed: Publish, not a disabled Push.
    root = await show({ ...base, dirty: false, files: [], upstream: undefined, ahead: undefined, behind: undefined });
    assert(menuButton("Publish") && !menuButton("Publish")!.disabled, "A never-pushed branch cannot be published");
    root.unmount();

    // On the default branch, Push asks, and offers a new branch named from the work.
    calls.length = 0;
    root = await show({ ...base, branch: "main", upstream: "origin/main", dirty: false, files: [], ahead: 2 });
    menuButton("Push 2 commits")!.click();
    await until(() => confirm);
    assert(confirm?.title === "Push to main?", `Default-branch push did not ask: ${confirm?.title}`);
    assert(confirm.secondary?.label === "Push to capsule/rate-limit", `New-branch option was ${confirm.secondary?.label}`);
    assert(!calls.some(([name]) => name === "push"), "Pushed before the answer");
    confirm!.secondary!.onConfirm();
    await until(() => calls.some(([name]) => name === "push"));
    assert(JSON.stringify(calls.filter(([name]) => name !== "fetch")) === JSON.stringify([["branch", "capsule/rate-limit"], ["push", false]]), `New-branch push ran ${JSON.stringify(calls)}`);
    root.unmount();

    // A paired browser with control commits and pushes; pulling, rebasing, branches and pull requests stay on the computer.
    calls.length = 0;
    confirm = undefined as ConfirmState | undefined;
    api = { isDesktop: false, remoteMode: "control" };
    root = await show({ ...base, branch: "main", upstream: "origin/main", ghAvailable: true });
    typeInto("[data-commit-fixture] textarea", "From the other room");
    await until(() => !menuButton("Commit and push")?.disabled);
    assert(!menuButton("Pull request"), "A paired browser is offered a pull request it cannot open");
    menuButton("Commit and push")!.click();
    await until(() => confirm);
    assert(confirm!.title === "Commit and push to main?" && !confirm!.secondary && !confirm!.detail?.includes("new branch"), "A paired browser is offered a branch it cannot make");
    confirm!.onConfirm();
    await until(() => calls.some(([name]) => name === "push"));
    assert(JSON.stringify(calls.filter(([name]) => name !== "fetch")) === JSON.stringify([["commit", "From the other room", { staged: true }], ["push", true]]), `A paired commit ran ${JSON.stringify(calls)}`);
    root.unmount();
    root = await show({ ...base, dirty: false, files: [], ahead: 1, behind: 1 });
    assert(!menuButton("Rebase onto") && document.querySelector("[data-commit-fixture]")?.textContent?.includes("have both changed"), "A paired browser is offered a rebase, or not told why it cannot push");
    root.unmount();

    // "Commit…" elsewhere lands in the message, whether Review was open or is only now being drawn.
    api = { isDesktop: true };
    requestCommit();
    root = await show(base);
    const box = () => document.querySelector<HTMLTextAreaElement>("[data-commit-fixture] textarea")!;
    await until(() => document.activeElement === box());
    box().blur();
    requestCommit();
    await until(() => document.activeElement === box());
    assert(!takeCommitRequest(), "An answered request waits to take focus again");
    root.unmount();
    return "Commit control regressions passed";
  } finally {
    (window as unknown as { testWorkspace?: unknown }).testWorkspace = previous;
  }
}

/** Review's merge asks first, and says what goes where and how. */
export async function runMergeRegressions(host: HTMLElement) {
  const previous = (window as unknown as { testWorkspace?: Record<string, unknown> }).testWorkspace;
  const root = createRoot(host);
  const seen: { confirm?: ConfirmState } = {};
  const merges: unknown[] = [];
  let finish = () => {};
  let readable = true;
  const pullRequest = { number: 42, title: "Improve file search", url: "https://github.com/example/repo/pull/42", isDraft: false, state: "OPEN", headCommit: "a".repeat(40) };
  const chip = (text: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === text);
  const workspace = {
    projectId: "p", project: { id: "p" }, session: { id: "s" }, git: { ...base, dirty: false, files: [], pullRequest },
    settings: { prMergeMethod: "merge", prAutoMerge: false }, projectSettings: { prMergeMethod: "squash", prAutoMerge: false },
    setConfirm: (value?: ConfirmState) => { seen.confirm = value; },
    gitFetch: async () => {},
    gitMergePullRequest: (shown: unknown) => { merges.push(shown); return new Promise<void>((resolve) => { finish = resolve; }); },
    api: { isDesktop: true, getPullRequest: async () => { if (!readable) throw new Error("offline"); return { ...pullRequest, baseRefName: "release", headCommit: "b".repeat(40), checks: "failure", mergeState: "BLOCKED" }; } },
  };
  try {
    (window as unknown as { testWorkspace: unknown }).testWorkspace = workspace;
    root.render(<ReviewGitActions />);
    await until(() => chip("Merge #42") ?? chip("Merge PR"));
    (chip("Merge #42") ?? chip("Merge PR"))!.click();
    await until(() => seen.confirm || merges.length);
    const confirm = seen.confirm;
    assert(!merges.length && confirm, "One click merged the pull request");
    assert(confirm.title === "Merge #42 into release?" && confirm.confirmLabel === "Squash and merge", `The question does not name the base and method: ${confirm.title} / ${confirm.confirmLabel}`);
    assert(confirm.detail.includes("Improve file search") && confirm.detail.includes("Checks are failing"), `The question leaves out the pull request or its checks: ${confirm.detail}`);
    assert(confirm.detail.includes("New commits"), `Commits that arrived since Review read it go unsaid: ${confirm.detail}`);
    // What was asked about is what merges, whatever the branch does while the question is open.
    (window as unknown as { testWorkspace: unknown }).testWorkspace = { ...workspace, git: { ...workspace.git, pullRequest: { ...pullRequest, headCommit: "c".repeat(40) } } };
    root.render(<ReviewGitActions />);
    confirm.onConfirm();
    await until(() => chip("Merging…")?.disabled);
    assert(JSON.stringify(merges[0]) === JSON.stringify({ url: pullRequest.url, headCommit: "b".repeat(40) }), `Merged ${JSON.stringify(merges[0])}`);
    assert(merges.length === 1 && !seen.confirm, "Confirming did not merge once and close the question");
    finish();
    await until(() => chip("Merge #42") && !chip("Merge #42")!.disabled);

    // Without details from GitHub it still asks, and does not guess the base.
    readable = false;
    (window as unknown as { testWorkspace: unknown }).testWorkspace = { ...workspace, projectSettings: { prMergeMethod: "rebase", prAutoMerge: true } };
    const earlier = chip("Merge #42");
    root.render(<ReviewGitActions key="offline" />);
    await until(() => chip("Merge #42") && chip("Merge #42") !== earlier);
    chip("Merge #42")!.click();
    const unread = await until(() => seen.confirm).then(() => seen.confirm!);
    assert(unread.title === "Merge #42?" && unread.detail.includes("could not be read") && unread.detail.includes("once its requirements are met"), `An unread pull request was described as known: ${unread.title} ${unread.detail}`);
    return "Merge regressions passed";
  } finally {
    root.unmount();
    (window as unknown as { testWorkspace?: unknown }).testWorkspace = previous;
  }
}

/** The palette's git rows: present, disabled with a reason when they cannot run, and wired to the same actions. */
export async function runGitPaletteRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = (window as unknown as { testWorkspace?: Record<string, unknown> }).testWorkspace;
  const root = createRoot(host);
  const pulls: string[] = [];
  const menus: string[] = [];
  const onMenu = () => menus.push("branch");
  window.addEventListener(OPEN_BRANCH_MENU_EVENT, onMenu);
  const row = (text: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((node) => node.textContent?.startsWith(text));
  const show = async (patch: Record<string, unknown>) => {
    root.render(null);
    await until(() => !row("Commit…"));
    (window as unknown as { testWorkspace: unknown }).testWorkspace = {
      ...base, palette: true, paletteQuery: ">git", setPalette: () => {}, setPaletteQuery: () => {}, setView: () => {}, openInspector: (tab: string) => menus.push(tab),
      project: { id: "p", name: "Fixture", workingDirectory: "/fixture" }, api: { ...(base.api as object), isDesktop: true },
      gitPull: async (mode: string) => { pulls.push(mode); return true; }, ...patch,
    };
    root.render(<Palette key={JSON.stringify(patch.git ?? null) + String((patch.api as { isDesktop?: boolean } | undefined)?.isDesktop)} />);
    await until(() => row("Commit…"));
  };
  try {
    await show({ git: { ...fixtureGit(), behind: 2, dirty: true, changed: 3 } });
    assert(row("Pull 2 commits")?.getAttribute("aria-disabled") === "false", "Palette did not offer Pull while behind");
    assert(row("Push")?.getAttribute("aria-disabled") === "true" && row("Push")?.textContent?.includes("Pull first"), "Palette Push was not held back while behind");
    row("Pull 2 commits")!.click();
    await until(() => pulls.includes("ff-only"));
    row("Commit…")!.click();
    await until(() => menus.includes("changes"));
    row("Switch branch…")!.click();
    await until(() => menus.includes("branch"));

    await show({ git: { ...fixtureGit(), dirty: false, changed: 0, files: [] } });
    assert(row("Commit…")?.textContent?.includes("Nothing to commit"), "Clean tree did not say why Commit is off");
    assert(row("Push")?.textContent?.includes("Nothing to push"), "Synced branch did not say why Push is off");

    await show({ git: { ...fixtureGit(), upstream: undefined, ahead: undefined, behind: undefined } });
    assert(row("Publish branch")?.getAttribute("aria-disabled") === "false", "Palette could not publish a new branch");

    await show({ git: fixtureGit(), api: { ...(base.api as object), isDesktop: false } });
    assert(row("Commit…")?.textContent?.includes("Available in the desktop app."), "A paired device was offered git writes");
    return "Git palette regressions passed";
  } finally {
    window.removeEventListener(OPEN_BRANCH_MENU_EVENT, onMenu);
    takeCommitRequest();
    root.unmount();
    (window as unknown as { testWorkspace?: unknown }).testWorkspace = previous;
  }
}

function fixtureGit(): GitStatus {
  return { ...base, files: [...base.files] };
}
