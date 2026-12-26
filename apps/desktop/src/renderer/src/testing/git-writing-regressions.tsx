import { createRoot } from "react-dom/client";
import type { GitStatus } from "@capsule/shared";
import { NewPullRequest } from "../features/git-writing/NewPullRequest";
import { ReviewCommitForm } from "../features/shell/ReviewCommitForm";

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

function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

const git: GitStatus = {
  available: true, isRepo: true, branch: "feature", dirty: true, changed: 2, summary: "",
  files: [{ path: "src/a.ts", code: "M " }, { path: "src/b.ts", code: " M" }],
  branches: ["main", "feature"], upstream: "origin/feature", pushRemote: "origin", defaultBranch: "main", ahead: 0, behind: 0, ghAvailable: true,
};

/** Text written on request, in the commit box and in the new pull request form. */
export async function runGitWritingRegressions(host: HTMLElement) {
  const holder = window as unknown as { testWorkspace?: Record<string, unknown> };
  const previous = holder.testWorkspace;
  const calls: Array<[string, ...unknown[]]> = [];
  const named = (name: string) => calls.filter(([item]) => item === name);
  let answer: { resolve(value: unknown): void; reject(error: Error): void } | undefined;
  let opens = true;
  const claude = { id: "claude", name: "Claude Code", binaryPath: "/bin/claude", loginState: "logged_in" };
  const workspace = (more: object = {}) => ({
    api: {
      isDesktop: true,
      writeGitText: (...args: unknown[]) => { calls.push(["write", ...args]); return new Promise((resolve, reject) => { answer = { resolve, reject }; }); },
      cancelGitText: async (...args: unknown[]) => { calls.push(["cancel", ...args]); },
      pullRequestStart: async (_project: string, _session?: string, base = "main") => ({ title: "Rate limit", body: base === "main" ? "- Add limit\n- Test limit" : "- Test limit", draft: true, head: "feature", base, bases: ["develop", "main"], commits: base === "main" ? 2 : 1 }),
    },
    git, harnesses: [claude], projectId: "p", project: { id: "p", workingDirectory: "/work" }, session: { id: "s", title: "Rate limit" }, settings: { branchPrefix: "capsule" },
    pullRequestForm: {}, setPullRequestForm: (value?: object) => { calls.push(["form", value]); },
    gitCreateBranch: async (name: string) => { calls.push(["branch", name]); return true; },
    gitCreatePullRequest: async (input: object) => { calls.push(["open", input]); return opens; },
    gitFailure: () => "GitHub refused it.", ...more,
  });
  let root = createRoot(host);
  try {
    // The commit box: written from what would be committed, with the typed words as notes, and Undo puts them back.
    const form = <ReviewCommitForm files={git.files} folder="/writing-test" onCommit={async () => true} />;
    holder.testWorkspace = workspace();
    root.render(form);
    await until(() => host.querySelector(".git-write"));
    const box = () => host.querySelector<HTMLTextAreaElement>("textarea")!;
    const button = () => host.querySelector<HTMLButtonElement>(".git-write")!;
    const commit = () => host.querySelector<HTMLButtonElement>(".review-commit-button")!;
    typeInto(box(), "rounding");
    await until(() => !commit().disabled);
    assert(button().getAttribute("aria-label") === "Write a commit message with Claude Code", `The button does not say who writes: ${button().getAttribute("aria-label")}`);
    button().click();
    await until(() => box().readOnly);
    assert(JSON.stringify(named("write")[0]) === JSON.stringify(["write", "p", { kind: "commit", scope: { staged: true }, notes: "rounding" }, "s"]), `Asked for ${JSON.stringify(named("write")[0])}`);
    assert(commit().disabled && button().getAttribute("aria-label") === "Stop writing", "A message being written can be committed, or not stopped");
    answer!.resolve({ title: "Fix rounding", body: "Halves went down.", writer: "Claude Code" });
    await until(() => box().value === "Fix rounding\n\nHalves went down.");
    assert(host.querySelector(".git-write-note")?.textContent?.startsWith("Written by Claude Code."), "Written text does not say who wrote it");
    host.querySelector<HTMLButtonElement>(".git-write-note button")!.click();
    await until(() => box().value === "rounding" && !host.querySelector(".git-write-note"));

    // Stopped: the box keeps what it had, and a late answer is ignored.
    button().click();
    await until(() => box().readOnly);
    button().click();
    await until(() => named("cancel").length === 1 && !box().readOnly);
    answer!.resolve({ title: "Too late", body: "", writer: "Claude Code" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert(box().value === "rounding", "An answer that was stopped replaced the message");

    // Failed: the reason is shown and nothing is lost. Editing the text afterwards is the person's own.
    button().click();
    await until(() => box().readOnly);
    answer!.reject(new Error("Claude Code could not write this: Please run /login"));
    await until(() => host.querySelector('.git-write-note[role="alert"]')?.textContent?.includes("/login"));
    assert(box().value === "rounding", "A failure lost the message");
    root.unmount();

    // A commit held by a hook can be cancelled from beside its button; when it is too late, that is said instead.
    for (const stops of [true, false]) {
      let end!: (ok: boolean) => void;
      root = createRoot(host);
      holder.testWorkspace = workspace({ gitCancel: async () => { calls.push(["stop"]); return stops; } });
      root.render(<ReviewCommitForm files={git.files} folder="/cancel-test" onCommit={() => new Promise((resolve) => { end = resolve; })} failure={() => "Commit cancelled."} />);
      await until(() => host.querySelector("textarea"));
      assert(!host.querySelector(".chip"), "Cancel is offered with nothing running");
      typeInto(box(), "Slow hook");
      await until(() => !commit().disabled);
      commit().click();
      await until(() => host.querySelector(".chip")?.textContent === "Cancel");
      host.querySelector<HTMLButtonElement>(".chip")!.click();
      await until(() => host.querySelector(".chip")?.textContent === (stops ? "Stopping…" : "Finishing…"));
      assert(named("stop").length === (stops ? 1 : 2), "Cancel did not reach the running commit");
      end(!stops);
      await until(() => !host.querySelector(".chip"));
      assert(box().value === (stops ? "Slow hook" : ""), "A cancelled commit lost its message, or a finished one kept it");
      root.unmount();
    }

    // Nobody to write, or a paired device: no button at all.
    for (const more of [{ harnesses: [{ ...claude, loginState: "logged_out" }] }, { api: { isDesktop: false } }]) {
      root = createRoot(host);
      holder.testWorkspace = workspace(more);
      root.render(form);
      await until(() => host.querySelector("textarea"));
      assert(!host.querySelector(".git-write"), "Writing is offered where nobody can write");
      root.unmount();
    }

    // The form starts from the branch's commits and opens nothing until told.
    const dialog = () => document.querySelector<HTMLElement>(".new-pull-request")!;
    const title = () => dialog().querySelector<HTMLInputElement>('input[type="text"]')!;
    const body = () => dialog().querySelector<HTMLTextAreaElement>("textarea")!;
    const action = (text: string) => Array.from(dialog().querySelectorAll<HTMLButtonElement>("button")).find((item) => item.textContent === text)!;
    const show = async (more: object = {}) => {
      root = createRoot(host);
      holder.testWorkspace = workspace(more);
      root.render(<NewPullRequest />);
      await until(() => document.querySelector(".new-pull-request"));
    };
    calls.length = 0;
    await show();
    await until(() => title().value === "Rate limit");
    assert(body().value === "- Add limit\n- Test limit" && dialog().textContent?.includes("feature into main, 2\u00a0commits"), `The form starts with ${body().value}`);
    assert(dialog().textContent?.includes("2 changed files aren’t committed, so they stay out."), "Uncommitted work goes unsaid");
    assert(dialog().querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked, "The draft setting is ignored");
    // Another branch to merge into: the commits are counted again, and words nobody has changed follow them.
    const into = (name: string) => {
      dialog().querySelector<HTMLButtonElement>('[aria-label="Branch to merge into"]')!.click();
      return until(() => document.querySelector(".menu-select-pop")).then(() => Array.from(document.querySelectorAll<HTMLButtonElement>('.menu-select-pop [role="option"]')).find((item) => item.textContent === name)!.click());
    };
    await into("develop");
    await until(() => dialog().textContent?.includes("feature into develop, 1\u00a0commit"));
    assert(body().value === "- Test limit", `The description still lists the other base's commits: ${body().value}`);
    await into("main");
    await until(() => dialog().textContent?.includes("into main, 2\u00a0commits") && body().value === "- Add limit\n- Test limit");
    action("Write with Claude Code").click();
    await until(() => body().readOnly);
    assert(JSON.stringify(named("write").at(-1)?.[2]).includes('"base":"main"'), "The writer is not told which branch it merges into");
    assert(action("Open pull request").disabled, "It can be opened while it is being written");
    answer!.resolve({ title: "Limit requests", body: "Stops runaway clients.", writer: "Claude Code" });
    await until(() => title().value === "Limit requests" && body().value === "Stops runaway clients.");
    assert(!named("open").length, "Writing opened the pull request");

    // A key in a public description is pointed out.
    typeInto(body(), `Use ghp_${"a1B2c3D4e5".repeat(4).slice(0, 36)}`);
    await until(() => dialog().textContent?.includes("Anyone who can read the pull request will see it."));
    typeInto(body(), "My words");
    await until(() => body().value === "My words");

    // Refused: the reason shows, the words stay, and they are still there when the form opens again.
    opens = false;
    action("Open pull request").click();
    await until(() => dialog().querySelector('[role="alert"]')?.textContent === "GitHub refused it.");
    assert(body().value === "My words", "A refusal lost the description");
    root.unmount();
    await show();
    await until(() => title().value === "Limit requests" && body().value === "My words");
    opens = true;
    action("Open pull request").click();
    await until(() => named("form").length === 1);
    assert(JSON.stringify(named("open").at(-1)) === JSON.stringify(["open", { title: "Limit requests", body: "My words", draft: true, exact: true, base: "main" }]), `Opened ${JSON.stringify(named("open").at(-1))}`);
    assert(!named("branch").length, "A branch was made for work already on its own");
    root.unmount();

    // On the default branch it says where the work goes, then moves it there first.
    calls.length = 0;
    await show({ git: { ...git, branch: "main", dirty: false, changed: 0, files: [] } });
    await until(() => title().value === "Rate limit");
    assert(dialog().textContent?.includes("capsule/rate-limit into main") && dialog().textContent?.includes("main is the default branch, so this gets a new branch of its own."), `The move goes unsaid: ${dialog().textContent}`);
    action("Open pull request").click();
    await until(() => named("form").length);
    assert(calls.map(([name]) => name).join() === "branch,open,form", `It ran ${calls.map(([name]) => name).join()}`);
    root.unmount();

    // Nothing to open a pull request with.
    await show({ api: { ...workspace().api, pullRequestStart: async () => ({ title: "", body: "", draft: false, head: "feature", base: "main", commits: 0 }) } });
    await until(() => dialog().textContent?.includes("Nothing here is new to main. Commit first."));
    assert(action("Open pull request").disabled && action("Write with Claude Code").disabled, "An empty branch can be opened");
    root.unmount();
    return "Git writing regressions passed";
  } finally {
    holder.testWorkspace = previous;
  }
}
