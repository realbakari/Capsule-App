import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { CapsuleEngine } from "./engine.js";

const openPr = { number: 1, url: "https://github.com/example/repo/pull/1", state: "OPEN" };
const remote = vi.hoisted(() => ({ poll: vi.fn(), merge: vi.fn(), enrich: vi.fn(), own: vi.fn(async (): Promise<boolean | undefined> => true) }));
vi.mock("@capsule/filesystem", async (original) => ({
  ...await original<typeof import("@capsule/filesystem")>(),
  pollPullRequest: remote.poll,
  enrichGitStatus: async (status: object) => ({ ...status, ...(remote.enrich(status) ?? { pullRequest: { number: 1, url: "https://github.com/example/repo/pull/1", state: "OPEN" }, pullRequestKnown: true }) }),
  pushCurrentBranch: async () => ({ ok: true }),
  createPullRequest: async () => ({ ok: true, url: "https://github.com/example/repo/pull/1" }),
  mergePullRequest: remote.merge,
  openedPullRequest: remote.own,
}));

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); remote.poll.mockReset(); remote.merge.mockReset(); remote.enrich.mockReset(); });

async function setup(worktree = false) {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-watch-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: directory, stdio: "pipe" });
  git("init"); git("config", "user.email", "capsule@example.test"); git("config", "user.name", "Capsule Test");
  writeFileSync(path.join(directory, "README.md"), "initial\n");
  git("add", "README.md"); git("commit", "-m", "initial");
  // A pull request opens from a feature branch; the default branch refuses one.
  git("checkout", "-b", "feature");
  const engine = new CapsuleEngine({ databasePath: ":memory:", userDataDir: directory, autoConnect: false });
  await engine.start();
  await engine.updateSettings({ prWatchAndFix: true, prAutoMerge: false, prReviewDelivery: "current" });
  const project = engine.createProject({ name: "Watch fixture", workingDirectory: directory });
  const session = await engine.createSession({ projectId: project.id, workspaceMode: worktree ? "worktree" : "local" });
  return { engine, project, session, async dispose() { await engine.stop();
    // A turn the watcher just sent may still be taking its Git snapshot in here.
    rmSync(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } };
}

it("watches the thread's checkout and does not overlap a slow refresh", async () => {
  const fixture = await setup(true);
  let finish!: (value: { known: boolean }) => void;
  remote.poll.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    await fixture.engine.gitCreatePullRequest(fixture.project.id, { sessionId: fixture.session.id });
    expect(remote.poll).toHaveBeenCalledWith(fixture.session.workingDirectory);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(remote.poll).toHaveBeenCalledTimes(1);
    finish({ known: false });
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(45_000);
    expect(remote.poll).toHaveBeenCalledTimes(2);
    finish({ known: false });
  } finally { await fixture.dispose(); }
});

it("Stop invalidates a pending watch and ordinary status refreshes do not wake it again", async () => {
  const fixture = await setup();
  let finish!: (value: unknown) => void;
  remote.poll.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  try {
    const turn = await fixture.engine.sendMessage({ sessionId: fixture.session.id, content: "Hello", mode: "chat" });
    await vi.waitFor(() => expect(fixture.engine.getRun(turn.run.id)?.completedAt).toBeTruthy(), { timeout: 5000 });
    await fixture.engine.gitCreatePullRequest(fixture.project.id, { sessionId: fixture.session.id });
    const send = vi.spyOn(fixture.engine, "sendMessage");
    await fixture.engine.stopRun(turn.run.id);
    finish({ known: true, value: { number: 1, url: "https://github.com/example/repo/pull/1", state: "OPEN", checks: "failure" } });
    await new Promise((resolve) => setImmediate(resolve));
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(send).not.toHaveBeenCalled();
    expect(remote.poll).toHaveBeenCalledTimes(1);
    expect(remote.merge).not.toHaveBeenCalled();
    // Deliberately creating another PR is a new watch, not an old timer revival.
    remote.poll.mockResolvedValue({ known: false });
    await fixture.engine.gitCreatePullRequest(fixture.project.id, { sessionId: fixture.session.id });
    expect(remote.poll).toHaveBeenCalledTimes(2);
  } finally { await fixture.dispose(); }
});

it("delivers repairs in a new chat without leaving the watched worktree", async () => {
  const fixture = await setup(true);
  try {
    await fixture.engine.updateSettings({ prReviewDelivery: "new-chat" });
    remote.poll.mockResolvedValue({ known: true, value: {
      number: 1, url: "https://github.com/example/repo/pull/1", state: "OPEN", checks: "failure", checksSummary: "tests failed",
    } });
    const send = vi.spyOn(fixture.engine, "sendMessage");
    await fixture.engine.gitCreatePullRequest(fixture.project.id, { sessionId: fixture.session.id });
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    const repair = fixture.engine.listSessions(fixture.project.id).find((session) => session.id !== fixture.session.id)!;
    expect(repair.workingDirectory).toBe(fixture.session.workingDirectory);
    expect(repair.workspaceMode).toBe("local");
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ sessionId: repair.id }));
    await fixture.engine.deleteSession(fixture.session.id);
    expect(existsSync(repair.workingDirectory!)).toBe(true);
  } finally { await fixture.dispose(); }
});

it("keeps watching through an unknown reading and never re-sends the same fix after a restart", async () => {
  const fixture = await setup();
  try {
    remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks: "failure", checksSummary: "tests failed" } });
    const send = vi.spyOn(fixture.engine, "sendMessage");
    await fixture.engine.gitCreatePullRequest(fixture.project.id, { sessionId: fixture.session.id });
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    // Nobody wrote it, so a later history does not take it for the person's last instruction.
    await vi.waitFor(() => expect(fixture.engine.listMessages(fixture.session.id).find((message) => message.role === "user")?.kind).toBe("automatic"));
    const watching = () => (fixture.engine as unknown as { prWatches: Map<string, unknown> }).prWatches.size > 0;

    // An overlapping read: not known yet, so not "no pull request".
    remote.enrich.mockReturnValue({ pullRequest: undefined, pullRequestKnown: false });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(watching()).toBe(true);

    // A reading that landed with no PR stops it; the PR showing again restarts it.
    remote.enrich.mockReturnValue({ pullRequest: undefined, pullRequestKnown: true });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(watching()).toBe(false);
    remote.enrich.mockReturnValue({ pullRequest: openPr, pullRequestKnown: true });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    await vi.waitFor(() => expect(remote.poll.mock.calls.length).toBeGreaterThanOrEqual(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(send).toHaveBeenCalledOnce();
  } finally { await fixture.dispose(); }
});

it("keeps the pull request a worktree thread's status read, for the sidebar", async () => {
  const fixture = await setup(true);
  const stored = () => fixture.engine.listSessions(fixture.project.id).find((item) => item.id === fixture.session.id)?.pullRequest;
  try {
    remote.enrich.mockReturnValue({ pullRequest: { number: 4, url: "https://github.com/example/repo/pull/4", state: "OPEN", isDraft: true, title: "x" }, pullRequestKnown: true });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(stored()).toMatchObject({ number: 4, isDraft: true });
    // A reading that did not land says nothing about the pull request.
    remote.enrich.mockReturnValue({ pullRequestKnown: false });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(stored()?.number).toBe(4);
    remote.enrich.mockReturnValue({ pullRequest: undefined, pullRequestKnown: true });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(stored()).toBeUndefined();
  } finally { await fixture.dispose(); }
});

it("does not give a thread on the shared checkout the branch's pull request", async () => {
  const fixture = await setup(false);
  try {
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    expect(fixture.engine.listSessions(fixture.project.id)[0]?.pullRequest).toBeUndefined();
  } finally { await fixture.dispose(); }
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

it("auto-merges once checks pass, and never while none are reported", async () => {
  const fixture = await setup();
  const logs = vi.spyOn(fixture.engine as unknown as { log(message: string): void }, "log");
  const tick = () => (fixture.engine as unknown as { tickPrWatch(id: string): Promise<void> }).tickPrWatch(`${fixture.project.id}:${fixture.session.workingDirectory ?? fixture.project.workingDirectory}`);
  remote.merge.mockResolvedValue({ ok: true, detail: "Merged." });
  try {
    await fixture.engine.updateSettings({ prAutoMerge: true });
    for (const checks of ["none", undefined, "pending"]) {
      remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks } });
      if (checks === "none") await fixture.engine.gitCreatePullRequest(fixture.project.id, { sessionId: fixture.session.id });
      await settled();
      await tick();
    }
    expect(remote.merge).not.toHaveBeenCalled();
    expect(logs.mock.calls.filter(([message]) => message?.includes("reports no checks"))).toHaveLength(1);
    remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks: "success" } });
    // Asked again while GitHub does not say whose it is.
    remote.own.mockResolvedValueOnce(undefined);
    await tick();
    expect(remote.merge).not.toHaveBeenCalled();
    await tick(); await tick();
    expect(remote.merge).toHaveBeenCalledOnce();
  } finally { await fixture.dispose(); }
});

it("does not watch, refresh or settle again for a pull request that is already merged", async () => {
  const fixture = await setup(true);
  const refreshes = vi.fn();
  fixture.engine.events.on("state", (event: { command: string }) => { if (event.command === "git-updated") refreshes(); });
  try {
    remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks: "success" } });
    await fixture.engine.gitStatus(fixture.project.id, fixture.session.id);
    await settled();
    refreshes.mockClear();
    remote.enrich.mockReturnValue({ pullRequest: { ...openPr, state: "MERGED" }, pullRequestKnown: true });
    remote.poll.mockResolvedValue({ known: true, value: { ...openPr, state: "MERGED" } });
    await (fixture.engine as unknown as { tickPrWatch(id: string): Promise<void> }).tickPrWatch(`${fixture.project.id}:${fixture.session.workingDirectory ?? fixture.project.workingDirectory}`);
    const read = () => fixture.engine.repos.getSession(fixture.session.id);
    expect(read()?.settledAt).toBeTruthy();
    fixture.engine.triageSession(fixture.session.id, { kind: "unsettle" });
    refreshes.mockClear();
    for (let index = 0; index < 3; index += 1) { await fixture.engine.gitStatus(fixture.project.id, fixture.session.id); await settled(); }
    expect(refreshes).not.toHaveBeenCalled();
    expect(read()?.settledAt).toBeFalsy();
  } finally { await fixture.dispose(); }
});

it("follows a project's own stricter settings, and lets an untrusted project loosen nothing", async () => {
  const fixture = await setup();
  const root = fixture.project.workingDirectory!;
  const policy = () => (fixture.engine as unknown as { projectPolicy(project: unknown): Record<string, unknown> }).projectPolicy(fixture.project);
  const project = (values: Record<string, unknown>) => fixture.engine.config.setValues("project", values, root);
  try {
    await fixture.engine.updateSettings({ prAutoMerge: true, prWatchAndFix: false, sandbox: "ask", prDraft: true });
    project({ prAutoMerge: false, sandbox: "strict", branchPrefix: "team", prMergeMethod: "rebase" });
    await vi.waitFor(() => expect(policy()).toMatchObject({ prAutoMerge: false, sandbox: "strict", prMergeMethod: "rebase" }), { timeout: 4000 });
    expect(() => fixture.engine.beginLocalCommand(root)).toThrow("Strict sandbox");
    const thread = await fixture.engine.createSession({ projectId: fixture.project.id, workspaceMode: "worktree" });
    expect(thread.worktreeBranch).toMatch(/^team\//);

    await fixture.engine.updateSettings({ prAutoMerge: false, sandbox: "strict" });
    project({ prAutoMerge: true, prWatchAndFix: true, sandbox: "off", prDraft: false });
    await vi.waitFor(() => expect(fixture.engine.config.forProject(root).settings.sandbox).toBe("off"), { timeout: 4000 });
    expect(policy()).toMatchObject({ prAutoMerge: false, prWatchAndFix: false, sandbox: "strict", prDraft: true });
    fixture.engine.config.trust(root, true);
    expect(policy()).toMatchObject({ prAutoMerge: true, prWatchAndFix: true, sandbox: "off", prDraft: false });
  } finally { await fixture.dispose(); }
});

it("names branches without a prefix when the prefix was cleared", async () => {
  const fixture = await setup();
  try {
    const before = await fixture.engine.createSession({ projectId: fixture.project.id, workspaceMode: "worktree" });
    expect(before.worktreeBranch).toMatch(/^capsule\//);
    await fixture.engine.updateSettings({ branchPrefix: "" });
    const after = await fixture.engine.createSession({ projectId: fixture.project.id, workspaceMode: "worktree" });
    expect(after.worktreeBranch).not.toContain("/");
  } finally { await fixture.dispose(); }
});

it("switches a new conversation to a worktree, back, and to a worktree again", async () => {
  const fixture = await setup();
  try {
    const first = await fixture.engine.setSessionWorkspaceMode(fixture.session.id, "worktree");
    await fixture.engine.setSessionWorkspaceMode(fixture.session.id, "local");
    const second = await fixture.engine.setSessionWorkspaceMode(fixture.session.id, "worktree");
    expect(second.worktreeBranch).toContain(first.worktreeBranch!);
    expect(existsSync(second.workingDirectory!)).toBe(true);
  } finally { await fixture.dispose(); }
});

it("watches each worktree's pull request, and stopping one thread leaves the other's watched", async () => {
  const fixture = await setup(true);
  const { engine, project, session } = fixture;
  try {
    const other = await engine.createSession({ projectId: project.id, workspaceMode: "worktree" });
    const pr = (cwd: string, more = {}) => ({ ...openPr, ...(cwd === other.workingDirectory ? { number: 2, url: "https://github.com/example/repo/pull/2" } : {}), ...more });
    remote.poll.mockImplementation(async (cwd: string) => ({ known: true, value: pr(cwd, { checks: "pending" }) }));
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Hello", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt).toBeTruthy(), { timeout: 5000 });
    for (const thread of [session, other]) await engine.gitCreatePullRequest(project.id, { sessionId: thread.id });
    expect(new Set(remote.poll.mock.calls.map(([cwd]) => cwd))).toEqual(new Set([session.workingDirectory, other.workingDirectory]));
    await engine.stopRun(run.id);
    const send = vi.spyOn(engine, "sendMessage");
    remote.poll.mockImplementation(async (cwd: string) => ({ known: true, value: pr(cwd, { checks: "failure", checksSummary: "test" }) }));
    for (const thread of [session, other]) await (engine as unknown as { tickPrWatch(id: string): Promise<void> }).tickPrWatch(`${project.id}:${thread.workingDirectory}`);
    expect(send.mock.calls.map(([input]) => input.sessionId)).toEqual([other.id]);
    expect(send.mock.calls[0]![0].content).toContain("#2");
  } finally { await fixture.dispose(); }
});

it("asks again when a check still fails on a newer commit, stops after three tries and says so, and starts over once checks pass", async () => {
  const fixture = await setup();
  const { engine, project, session } = fixture;
  try {
    let head = "a";
    const reading = (checks: string) => remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks, checksSummary: "test", headCommit: head } });
    const tick = async () => {
      await vi.waitFor(() => expect(engine.listRuns(session.id).every((run) => run.completedAt)).toBe(true), { timeout: 5000 });
      await (engine as unknown as { tickPrWatch(id: string): Promise<void> }).tickPrWatch(`${project.id}:${session.workingDirectory ?? project.workingDirectory}`);
    };
    const send = vi.spyOn(engine, "sendMessage");
    reading("pending");
    await engine.gitCreatePullRequest(project.id, { sessionId: session.id });
    await settled();
    for (const commit of ["a", "a", "b", "c", "d", "e"]) { head = commit; reading("failure"); await tick(); }
    expect(send).toHaveBeenCalledTimes(3);
    const notices = () => engine.listRuns(session.id).flatMap((run) => engine.listRunEvents(run.id)).filter((event) => event.type === "notice").map((event) => event.message);
    expect(notices().filter((text) => text.includes("still fail after 3 tries")).length).toBeGreaterThan(0);
    head = "f"; reading("success"); await tick();
    head = "g"; reading("failure"); await tick();
    expect(send).toHaveBeenCalledTimes(4);
    // The same commit's checks ran again and failed again: another try, and still only three in a row.
    for (let round = 0; round < 4; round += 1) { reading("pending"); await tick(); reading("failure"); await tick(); await tick(); }
    expect(send).toHaveBeenCalledTimes(6);
  } finally { await fixture.dispose(); }
}, 20_000);

it("counts a fix whose turn could not start as a try, instead of sending it again at every look", async () => {
  const { engine, project, session, dispose } = await setup();
  try {
    remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks: "failure", headCommit: "a" } });
    const send = vi.spyOn(engine, "sendMessage").mockRejectedValue(new Error("The agent did not start."));
    await engine.gitCreatePullRequest(project.id, { sessionId: session.id });
    await settled();
    for (let look = 0; look < 3; look += 1) await (engine as unknown as { tickPrWatch(id: string): Promise<void> }).tickPrWatch(`${project.id}:${session.workingDirectory ?? project.workingDirectory}`);
    expect(send).toHaveBeenCalledOnce();
  } finally { await dispose(); }
});

it("neither merges nor fixes a pull request someone else opened", async () => {
  const { engine, project, session, dispose } = await setup();
  remote.own.mockResolvedValue(false);
  try {
    await engine.updateSettings({ prAutoMerge: true });
    const send = vi.spyOn(engine, "sendMessage");
    for (const checks of ["success", "failure"]) {
      remote.poll.mockResolvedValue({ known: true, value: { ...openPr, checks, headCommit: "a" } });
      await engine.gitCreatePullRequest(project.id, { sessionId: session.id });
      await settled();
      await (engine as unknown as { tickPrWatch(id: string): Promise<void> }).tickPrWatch(`${project.id}:${session.workingDirectory ?? project.workingDirectory}`);
    }
    expect([remote.merge.mock.calls.length, send.mock.calls.length]).toEqual([0, 0]);
  } finally { remote.own.mockResolvedValue(true); await dispose(); }
});
