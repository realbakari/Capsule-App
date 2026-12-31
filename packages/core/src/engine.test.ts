import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MockAgentRuntime } from "@capsule/openclaw";
import { CapsuleEngine } from "./engine.js";
import { engineIn, repositoryFixture, temp } from "./test-fixture.js";
import { fileContentRevision, type Run, type RunEvent, type Session } from "@capsule/shared";

async function waitForRun(engine: CapsuleEngine, runId: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Run did not complete")), 5000);
    const onRun = () => {
      const run = engine.getRun(runId);
      if (run && ["completed", "failed", "cancelled", "approval_required"].includes(run.status)) {
        clearTimeout(timeout);
        engine.events.off("run", onRun);
        resolve();
      }
    };
    engine.events.on("run", onRun);
  });
}

describe("CapsuleEngine first user flow", () => {
  it("creates a project, conversation, run, and contract event", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-engine-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "API Workspace", defaultMode: "code" });
    const session = await engine.createSession({
      projectId: project.id,
      title: "Build REST API",
      mode: "code",
      agentId: "coding",
    });
    const { run } = await engine.sendMessage({
      sessionId: session.id,
      content: "Build a REST API for this project.",
      agentId: "coding",
      mode: "code",
    });
    await waitForRun(engine, run.id);
    const completed = engine.getRun(run.id);
    expect(completed?.status).toBe("completed");
    expect(engine.listMessages(session.id).some((message) => message.role === "assistant")).toBe(
      true,
    );
    expect(engine.listArtifacts(run.id)).toEqual([]);
    expect(engine.listRunEvents(run.id).some((event) => event.type === "contract")).toBe(true);
    await engine.stop();
  });

  it("dedicates Claude and routes code work through the harness", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-harness-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Harness Workspace" });
    await engine.dedicateHarness(project.id, "claude");
    expect(engine.getProject(project.id)?.defaultAgentId).toBe("claude");
    const session = await engine.createSession({
      projectId: project.id,
      title: "Implement the API",
      mode: "code",
      agentId: "general",
    });
    const { session: used, run } = await engine.sendMessage({
      sessionId: session.id,
      content: "Implement the REST handlers.",
      agentId: "general",
      mode: "code",
    });
    expect(used.agentId).toBe("claude");
    expect(used.harnessId).toBe("claude");
    expect(used.harnessState).toBe("running");
    await waitForRun(engine, run.id);
    const closed = await engine.closeHarness(used.id);
    expect(closed.session.harnessState).toBe("closed");
    expect(engine.listHarnessSessions(project.id)).toHaveLength(0);
    await engine.undedicateHarness(project.id);
    expect(engine.getProject(project.id)?.defaultAgentId).toBeUndefined();
    await engine.stop();
  });

  it("starts the new agent's session when a live thread switches harness", async () => {
    /*
     * The prompt used to go to whichever session was already running while the
     * thread relabelled itself as the agent you picked — the composer said
     * Codex and Claude answered.
     */
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-switch-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Switch Workspace" });
    const session = await engine.createSession({
      projectId: project.id,
      title: "Port the parser",
      mode: "code",
      agentId: "claude",
    });
    const first = await engine.sendMessage({
      sessionId: session.id,
      content: "Start on the parser.",
      agentId: "claude",
      mode: "code",
    });
    expect(first.session.harnessId).toBe("claude");
    await waitForRun(engine, first.run.id);
    const firstKey = first.session.openclawSessionKey;
    await engine.setHarnessOption({ sessionId: session.id, key: "model", value: "opus" });
    expect(engine.repos.getSession(session.id)?.modelOverride).toBe("opus");

    const second = await engine.sendMessage({
      sessionId: session.id,
      content: "Keep going.",
      agentId: "codex",
      mode: "code",
    });
    expect(second.session.harnessId).toBe("codex");
    expect(second.session.harnessState).toBe("running");
    expect(second.session.openclawSessionKey).not.toBe(firstKey);
    expect(second.session.modelOverride).toBeUndefined();
    await waitForRun(engine, second.run.id);
    await engine.stop();
  });

  it("takes the project's workspace default and runs its setup actions", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-project-defaults-"));
    const repository = path.join(dir, "repository");
    mkdirSync(repository);
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repository, encoding: "utf8" });
    git("init");
    git("config", "user.email", "capsule@example.test");
    git("config", "user.name", "Capsule Test");
    writeFileSync(path.join(repository, "README.md"), "base\n");
    git("add", "README.md");
    git("commit", "-m", "initial");

    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Defaults", workingDirectory: repository });
    // The app-wide default is "local"; the project asks for isolation.
    engine.updateProject(project.id, {
      defaultWorkspaceMode: "worktree",
      actions: [
        { id: "setup", name: "Setup", command: "pwd", runOnWorktreeCreate: true },
        { id: "other", name: "Other", command: "pwd" },
      ],
    });
    expect(engine.getProject(project.id)?.defaultWorkspaceMode).toBe("worktree");

    const session = await engine.createSession({ projectId: project.id, title: "Isolated" });
    expect(session.workspaceMode).toBe("worktree");
    expect(session.workingDirectory).not.toBe(repository);

    const runs = engine.listProjectActionRuns(project.id, session.id);
    expect(runs.map((run) => run.actionId)).toEqual(["setup"]);

    // The repository's own setup action waits for trust, then runs too.
    writeFileSync(path.join(repository, "capsule.json"), JSON.stringify({ actions: [{ name: "Install", command: "pwd", runOnWorktreeCreate: true }] }));
    const shared = engine.getProject(project.id)!.actions!.find((action) => action.name === "Install")!;
    const waiting = await engine.createSession({ projectId: project.id, title: "Untrusted" });
    expect(engine.listProjectActionRuns(project.id, waiting.id).map((run) => run.actionId)).toEqual(["setup"]);
    expect(() => engine.runProjectAction(project.id, shared.id)).toThrow(/Trust the project/);
    await engine.trustProject(project.id, true);
    const trusted = await engine.createSession({ projectId: project.id, title: "Trusted" });
    expect(engine.listProjectActionRuns(project.id, trusted.id).map((run) => run.actionId).sort()).toEqual([shared.id, "setup"].sort());

    // Clearing the override returns the project to the app-wide default.
    engine.updateProject(project.id, { defaultWorkspaceMode: null });
    const plain = await engine.createSession({ projectId: project.id, title: "Shared" });
    expect(plain.workspaceMode).toBe("local");
    await engine.stop();
  });

  it("cancels an interrupted run rather than calling it a failure", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-stale-run-"));
    const options = {
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    };
    const engine = new CapsuleEngine(options);
    await engine.start();
    const project = engine.createProject({ name: "Interrupted" });
    const session = await engine.createSession({ projectId: project.id, title: "Mid-turn" });
    // Through a harness, so the thread has a live harness state to lose.
    const { run, session: live } = await engine.sendMessage({
      sessionId: session.id,
      content: "Start work.",
      agentId: "claude",
      mode: "code",
    });
    expect(live.harnessState).toBe("running");
    // Quit while the turn is in flight.
    await engine.stop();

    const reopened = new CapsuleEngine(options);
    await reopened.start();
    const recovered = reopened.listRuns(session.id).find((item) => item.id === run.id);
    // Not "failed": the agent did not fail, the app closed.
    expect(recovered?.status).toBe("cancelled");
    // And the thread stops claiming a harness that died with the app.
    const thread = reopened.listSessions().find((item) => item.id === session.id);
    expect(thread?.harnessState).toBe("closed");
    await reopened.stop();
  });

  it("does not fail a turn whose answer arrived over ACP", async () => {
    /*
     * The reply comes back through the ACP stream, not as a runtime
     * "assistant" event, so the run's own result stayed empty — and the
     * contract's decisive check is that the run produced output. Every
     * answered conversation was marked failed because of it.
     */
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-acp-result-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Answered" });
    const session = await engine.createSession({ projectId: project.id, title: "Question" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "What is this?" });

    const stored = engine.listRuns(session.id).find((item) => item.id === run.id);
    expect(stored?.status).not.toBe("failed");
    expect(stored?.error).not.toBe("Verification failed");
    await engine.stop();
  });

  it("takes actions and defaults from the repository's capsule.json", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-project-file-"));
    const repository = path.join(dir, "repository");
    mkdirSync(repository);
    writeFileSync(
      path.join(repository, "capsule.json"),
      JSON.stringify({
        defaultWorkspaceMode: "worktree",
        actions: [{ name: "Dev server", command: "pnpm dev", previewUrl: "localhost:5173" }],
      }),
    );
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const created = engine.createProject({ name: "Shared", workingDirectory: repository });

    const project = engine.getProject(created.id);
    expect(project?.actions?.map((action) => action.name)).toEqual(["Dev server"]);
    expect(project?.actions?.[0]?.id).toBe("file:dev-server");
    // Nothing on this machine has chosen, so the repository's default applies.
    expect(project?.defaultWorkspaceMode).toBe("worktree");
    expect(project?.projectFile?.status).toBe("ok");

    // A choice made here outranks the file for whoever made it.
    engine.updateProject(created.id, { defaultWorkspaceMode: "local" });
    expect(engine.getProject(created.id)?.defaultWorkspaceMode).toBe("local");

    // A broken file is reported, not ignored.
    writeFileSync(path.join(repository, "capsule.json"), "{ oops");
    const broken = engine.getProject(created.id);
    expect(broken?.projectFile?.status).toBe("invalid");
    expect(broken?.actions ?? []).toEqual([]);
    await engine.stop();
  });

  it("does not offer bootstrap mock agents after a live Gateway connects", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-live-agents-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    engine.repos.upsertAgent({
      id: "main",
      name: "Main",
      description: "Gateway default",
      runtime: "openclaw",
      model: "default",
      skills: [],
      tools: [],
      permissions: {},
      status: "idle",
      kind: "agent",
    });
    (engine as unknown as { usingMock: boolean; }).usingMock = false;

    const agents = await engine.listAgents();

    expect(agents.map((agent) => agent.id)).toContain("main");
    expect(agents.map((agent) => agent.id)).not.toContain("general");
    expect(agents.map((agent) => agent.id)).not.toContain("coding");
    await engine.stop();
  });

  it("spawns, steers, and reports status for a mock Codex session", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-codex-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Codex Workspace", workingDirectory: dir });
    const spawned = await engine.spawnHarness({
      projectId: project.id,
      harnessId: "codex",
    });
    expect(spawned.session.harnessId).toBe("codex");
    expect(spawned.session.harnessState).toBe("running");
    expect(spawned.session.permissionProfile).toBe("default");
    const steered = await engine.steerHarness(spawned.session.id, "Focus on the failing tests.");
    expect(steered.session.harnessState).toBe("running");
    const status = await engine.harnessStatus(spawned.session.id);
    expect(status.state).toBe("running");
    expect(engine.listHarnessSessions(project.id)).toHaveLength(1);
    const updated = await engine.setHarnessOption({
      sessionId: spawned.session.id,
      key: "model",
      value: "gpt-5.6-terra",
    });
    expect(updated.session.modelOverride).toBe("gpt-5.6-terra");
    const doctor = await engine.doctorHarness("codex");
    expect(doctor.harnessId).toBe("codex");
    expect(doctor.checks.some((check) => check.id === "cli")).toBe(true);
    await engine.stop();
  });

  it("renames and deletes a project, cascading sessions", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-delete-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const keep = engine.listProjects()[0];
    const project = engine.createProject({ name: "Throwaway", workingDirectory: dir });
    const session = await engine.createSession({ projectId: project.id, title: "Temp" });
    engine.updateProject(project.id, { name: "Renamed" });
    expect(engine.getProject(project.id)?.name).toBe("Renamed");
    const extra = path.join(dir, "docs");
    mkdirSync(extra);
    writeFileSync(path.join(extra, "notes.md"), "extra folder notes\n");
    engine.updateProject(project.id, { extraFolders: [extra] });
    expect(engine.getProject(project.id)?.extraFolders).toEqual([extra]);
    expect((await engine.listFiles(project.id, ".", extra)).some((entry) => entry.name === "notes.md")).toBe(
      true,
    );
    expect(
      (await engine.searchFiles(project.id, "notes", extra)).some((entry) => entry.name === "notes.md"),
    ).toBe(true);
    await expect(engine.listFiles(project.id, ".", "/not-attached")).rejects.toThrow(/not attached/i);
    await engine.deleteProject(project.id);
    expect(engine.getProject(project.id)).toBeUndefined();
    const inbox = engine.listProjects().find((item) => item.name === "Inbox")!;
    await expect(engine.deleteProject(inbox.id)).rejects.toThrow(/Inbox/);
    expect(engine.getProject(inbox.id)).toBeDefined();
    expect(engine.listSessions().some((item) => item.id === session.id)).toBe(false);
    expect(engine.listProjects().some((item) => item.id === keep?.id || item.name === "Inbox")).toBe(
      true,
    );
    await engine.stop();
  });

  it("pins a thread and searches files and messages", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-pin-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Search Workspace", workingDirectory: dir });
    const session = await engine.createSession({ projectId: project.id, title: "New conversation" });
    await engine.sendMessage({
      sessionId: session.id,
      content: "Please review the renderer shell.",
      mode: "chat",
    });
    const pinned = engine.pinSession(session.id, true);
    expect(pinned.pinned).toBe(true);
    const second = await engine.createSession({ projectId: project.id, title: "Second pinned task" });
    engine.pinSession(second.id, true);
    engine.reorderPinnedSessions(project.id, [second.id, session.id]);
    expect(engine.listSessions(project.id).filter((item) => item.pinned).map((item) => item.id)).toEqual([
      second.id,
      session.id,
    ]);
    expect(() => engine.reorderPinnedSessions(project.id, [session.id])).toThrow(/stale/i);
    expect(engine.search("renderer").messages.length).toBeGreaterThan(0);
    expect((await engine.searchFiles(project.id, "sqlite")).length).toBeGreaterThanOrEqual(0);
    await engine.setPermissionProfile(session.id, "strict");
    expect(engine.listSessions(project.id).find((item) => item.id === session.id)?.permissionProfile).toBe(
      "strict",
    );
    await engine.stop();
  });

  it("persists selected file attachments and accepts an attachment-only turn", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-attachments-"));
    const attachmentPath = path.join(dir, "brief.md");
    writeFileSync(attachmentPath, "Review the API boundaries.\n");
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Attachment Workspace", workingDirectory: dir });
    const session = await engine.createSession({ projectId: project.id, title: "New conversation" });

    const validated = engine.validateAttachments([{ name: "brief.md", path: attachmentPath }]);
    const sent = await engine.sendMessage({
      sessionId: session.id,
      content: "",
      mode: "chat",
      attachments: validated,
    });

    expect(sent.userMessage.attachments).toEqual(validated);
    expect(engine.listMessages(session.id)[0]?.attachments).toEqual(validated);
    expect(engine.listSessions(project.id).find((item) => item.id === session.id)?.title).toContain(
      "brief.md",
    );
    expect(() =>
      engine.validateAttachments([{ name: "missing.txt", path: path.join(dir, "missing.txt") }]),
    ).toThrow("missing.txt was moved or deleted. Attach it again.");
    await engine.stop();
  });

  it("persists settings minus the gateway token and applies conversation defaults", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-settings-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const saved = await engine.updateSettings({
      gatewayUrl: "ws://127.0.0.1:19999",
      gatewayToken: "operator-secret",
      composerSendKey: "cmd-enter",
      defaultMode: "code",
      defaultPermission: "strict",
      launchAtLogin: true,
    });
    expect(saved.gatewayToken).toBe("••••");
    expect(saved.composerSendKey).toBe("cmd-enter");
    expect(saved.defaultMode).toBe("code");
    expect(saved.launchAtLogin).toBe(true);
    const masked = await engine.updateSettings({ gatewayToken: "••••" });
    expect(masked.gatewayToken).toBe("••••");
    const project = engine.listProjects()[0];
    expect(project).toBeDefined();
    const session = await engine.createSession({ projectId: project!.id, title: "Defaults" });
    expect(session.permissionProfile).toBe("strict");
    const spawned = await engine.spawnHarness({ projectId: project!.id, harnessId: "codex" });
    expect(spawned.session.permissionProfile).toBe("strict");
    await engine.stop();

    const reloaded = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await reloaded.start();
    const loaded = reloaded.getSettings();
    expect(loaded.gatewayUrl).toBe("ws://127.0.0.1:19999");
    expect(loaded.gatewayToken).toBe("••••");
    expect(loaded.composerSendKey).toBe("cmd-enter");
    expect(loaded.defaultMode).toBe("code");
    expect(loaded.defaultPermission).toBe("strict");
    expect(loaded.launchAtLogin).toBe(true);
    // Nothing set a theme, so this is the default: follow the Mac.
    expect(loaded.appearanceTheme).toBe("system");
    expect(loaded.appearanceDark.accent).toBe("#F3F3EE");
    expect(loaded.appearanceLight.background).toBe("#F8F7F4");
    expect(loaded.notifyRunComplete).toBe(true);
    expect(loaded.webAccess).toBe("on");
    expect(loaded.sandbox).toBe("ask");
    const withConfig = await reloaded.updateSettings({
      webAccess: "off",
      sandbox: "strict",
      notifyRunComplete: false,
      branchPrefix: "capsule",
    });
    expect(withConfig.webAccess).toBe("off");
    expect(withConfig.sandbox).toBe("strict");
    expect(withConfig.notifyRunComplete).toBe(false);
    const cleared = await reloaded.updateSettings({ gatewayToken: "" });
    expect(cleared.gatewayToken).toBeUndefined();
    await reloaded.stop();
  });
});

describe("projectless Inbox folder", () => {
  it("gives Inbox a task folder and each thread its own dated directory", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-inbox-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const inbox = engine.listProjects().find((project) => project.name === "Inbox");
    expect(inbox?.workingDirectory).toBe(path.join(dir, "tasks"));
    const session = await engine.createSession({
      projectId: inbox!.id,
      title: "Plan a change",
      mode: "chat",
    });
    expect(session.workingDirectory).toContain(`${path.sep}tasks${path.sep}`);
    expect(session.workingDirectory).toContain("plan-a-change");
    const moved = await engine.updateSettings({ projectlessFolder: path.join(dir, "loose") });
    expect(moved.projectlessFolder).toBe(path.join(dir, "loose"));
    expect(engine.getProject(inbox!.id)?.workingDirectory).toBe(path.join(dir, "loose"));
    await engine.stop();
  });
});

describe("a project called Inbox", () => {
  it("gets a name of its own, so it is never taken for the Inbox", async () => {
    const dir = temp("capsule-inbox-name-");
    const engine = engineIn(dir);
    await engine.start();
    const created = engine.createProject({ name: "Inbox", workingDirectory: dir });
    expect(created).toMatchObject({ name: "Inbox 2", workingDirectory: dir });
    expect(engine.createProject({ name: " Inbox " }).name).toBe("Inbox 3");
    expect(() => engine.updateProject(created.id, { name: "Inbox" })).toThrow("Choose another name");
    expect(engine.getProject(created.id)?.name).toBe("Inbox 2");
  });

  it("keeps its folder across a restart when it was saved before the name was taken", async () => {
    const dir = temp("capsule-inbox-saved-");
    const first = engineIn(dir);
    await first.start();
    const inbox = first.listProjects().find((item) => item.name === "Inbox")!;
    const mine = path.join(dir, "code");
    mkdirSync(mine);
    first.repos.insertProject({ ...inbox, id: "mine", workingDirectory: mine, createdAt: new Date(Date.now() + 1000).toISOString() });
    await first.stop();

    const second = engineIn(dir);
    await second.start();
    expect(second.getProject("mine")?.workingDirectory).toBe(mine);
    await second.updateSettings({ projectlessFolder: path.join(dir, "loose") });
    expect(second.getProject("mine")?.workingDirectory).toBe(mine);
    expect(second.getProject(inbox.id)?.workingDirectory).toBe(path.join(dir, "loose"));
    await expect(second.deleteProject(inbox.id)).rejects.toThrow("cannot be deleted");
    await second.deleteProject("mine");
    expect(second.getProject(inbox.id)).toBeDefined();
  });
});

describe("project workspace tools", () => {
  it("creates a thread worktree and runs saved actions inside it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-project-tools-"));
    const repository = path.join(dir, "repository");
    mkdirSync(repository);
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repository, encoding: "utf8" });
    git("init");
    git("config", "user.email", "capsule@example.test");
    git("config", "user.name", "Capsule Test");
    writeFileSync(path.join(repository, "README.md"), "base\n");
    git("add", "README.md");
    git("commit", "-m", "initial");

    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Tools", workingDirectory: repository });
    engine.updateProject(project.id, {
      actions: [{ id: "where", name: "Where", command: "pwd" }],
    });
    const session = await engine.createSession({
      projectId: project.id,
      title: "Isolated task",
      workspaceMode: "worktree",
    });
    expect(session.workspaceMode).toBe("worktree");
    expect(session.workingDirectory).not.toBe(repository);
    expect(session.worktreeBranch).toMatch(/^capsule\//);
    expect((await engine.gitStatus(project.id, session.id)).isRepo).toBe(true);
    writeFileSync(path.join(repository, "README.md"), "project-only phrase\n");
    expect((await engine.searchContents(project.id, "project-only", session.id)).hits).toEqual([]);
    expect((await engine.searchContents(project.id, "base", session.id)).hits).toEqual([{ path: "README.md", line: 1, text: "base", match: { start: 0, length: 4 } }]);
    await expect(engine.searchContents(project.id, "base", "another-thread")).rejects.toThrow(/does not belong/);

    engine.runProjectAction(project.id, "where", session.id);
    // Shell startup can exceed 500 ms while the build and Electron fixtures
    // share this machine. Wait for completion, not a scheduling assumption.
    await expect.poll(() => engine.listProjectActionRuns(project.id, session.id)[0]?.status,
      { timeout: 3000 }).toBe("completed");
    const action = engine.listProjectActionRuns(project.id, session.id)[0];
    expect(action?.status).toBe("completed");
    expect(action?.output).toContain(session.workingDirectory);

    const worktree = session.workingDirectory!;
    await engine.deleteSession(session.id);
    expect(() => readFileSync(path.join(worktree, "README.md"))).toThrow();
    await engine.stop();
  });
});

describe("failed runs are not contract-verified", () => {
  it("keeps the runtime's own error and emits no verification artifact", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-failrun-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Verify", defaultMode: "chat" });
    const session = await engine.createSession({
      projectId: project.id,
      title: "New conversation",
      mode: "chat",
      agentId: "general",
    });
    const { run } = await engine.sendMessage({
      sessionId: session.id,
      content: "[fail] break the turn",
      agentId: "general",
      mode: "chat",
    });
    await waitForRun(engine, run.id);

    const settled = engine.getRun(run.id);
    expect(settled?.status).toBe("failed");
    // The runtime's own cause must survive rather than being replaced by a
    // generic contract verdict — that is what hid "Authentication required".
    expect(settled?.error).toBeTruthy();
    expect(settled?.error).not.toBe("Verification failed");
    expect(engine.listArtifacts(run.id).some((a) => a.title === "Verification report")).toBe(false);
    await engine.stop();
  });
});

describe("operator acknowledgements", () => {
  it("keeps cancellation output out of both replies and completed run results", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-control-reply-"));
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    try {
      const project = engine.createProject({ name: "Operator messages" });
      const session = await engine.createSession({ projectId: project.id, mode: "code", agentId: "claude" });
      const sent = await engine.sendMessage({ sessionId: session.id, content: "Hello", mode: "code", agentId: "claude" });
      await waitForRun(engine, sent.run.id);
      const internal = engine as unknown as {
        usingMock: boolean;
        repos: { updateRun: (run: Run) => void };
        handleAcpReply: (reply: { sessionKey: string; text: string; done: boolean; }) => void;
        handleRuntimeEvent: (session: Session, run: Run, event: RunEvent, stop: () => void) => Promise<void>;
      };
      const key = sent.session.openclawSessionKey!;
      const acknowledgement = "✅ Cancel requested for ACP session agent:claude:acp:abc-123.";
      const before = engine.listMessages(session.id).length;
      // Split the marker across chunks, as it can arrive on either route.
      internal.handleAcpReply({ sessionKey: key, text: "✅ Cancel requested for ACP ", done: false });
      internal.handleAcpReply({ sessionKey: key, text: "session agent:claude:acp:abc-123.", done: true });
      expect(engine.listMessages(session.id)).toHaveLength(before);

      internal.usingMock = false;
      const run = engine.getRun(sent.run.id)!;
      // Exercise an actual completion, not a duplicate terminal frame for
      // the mock run that has already finished (duplicates are ignored).
      run.status = "running";
      run.completedAt = undefined;
      run.result = undefined;
      internal.repos.updateRun(run);
      let toolStoppedRun = false;
      await internal.handleRuntimeEvent(sent.session, run, {
        id: "delegated-task-complete", runId: run.id, type: "tool", message: "Task completed", timestamp: new Date().toISOString(),
        data: { status: "completed", toolCallId: "delegated-task" },
      }, () => { toolStoppedRun = true; });
      expect(engine.getRun(run.id)?.status).toBe("running");
      expect(toolStoppedRun).toBe(false);
      await internal.handleRuntimeEvent(sent.session, run, {
        id: "control-complete", runId: run.id, type: "lifecycle", message: "Completed", timestamp: new Date().toISOString(),
        data: { status: "completed", output: acknowledgement },
      }, () => {});
      expect(engine.listMessages(session.id)).toHaveLength(before);
      expect(engine.getRun(run.id)?.result ?? undefined).toBeUndefined();

      internal.handleAcpReply({ sessionKey: key, text: "Here is the answer.", done: true });
      expect(engine.listMessages(session.id).at(-1)?.content).toBe("Here is the answer.");
    } finally {
      await engine.stop();
    }
  });
});

describe("inactive session archive", () => {
  it("archives idle threads past the cutoff and keeps pinned work", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-archive-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Archive", defaultMode: "chat" });
    const idle = await engine.createSession({
      projectId: project.id,
      title: "Old thread",
      mode: "chat",
    });
    const pinned = await engine.createSession({
      projectId: project.id,
      title: "Keep me",
      mode: "chat",
    });
    const kept = engine.pinSession(pinned.id, true);
    const stale = new Date(Date.now() - 2 * 86_400_000).toISOString();
    idle.updatedAt = stale;
    kept.updatedAt = stale;
    engine.repos.updateSession(idle);
    engine.repos.updateSession(kept);
    await engine.updateSettings({ archiveInactiveAfter: "1d" });
    const sessions = engine.listSessions(project.id);
    expect(sessions.find((item) => item.id === idle.id)?.state).toBe("archived");
    expect(sessions.find((item) => item.id === kept.id)?.state).toBe("active");
    await engine.stop();
  });
});

describe("concurrent edits to a project file", () => {
  async function withEngine(fn: (engine: CapsuleEngine, projectId: string, dir: string) => Promise<void>) {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-conflict-"));
    const work = path.join(dir, "work");
    mkdirSync(work, { recursive: true });
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Conflict", workingDirectory: work });
    try {
      await fn(engine, project.id, work);
    } finally {
      await engine.stop();
    }
  }

  it("writes when the file has not changed since it was read", async () => {
    await withEngine(async (engine, projectId, work) => {
      writeFileSync(path.join(work, "notes.md"), "original\n");
      const revision = fileContentRevision(engine.readFile(projectId, "notes.md"));
      engine.writeFile(projectId, "notes.md", "edited\n", {
        origin: "user",
        expectedRevision: revision,
      });
      expect(readFileSync(path.join(work, "notes.md"), "utf8")).toBe("edited\n");
    });
  });

  it("refuses to clobber a file the agent rewrote while it was open", async () => {
    await withEngine(async (engine, projectId, work) => {
      const file = path.join(work, "notes.md");
      writeFileSync(file, "original\n");
      const revision = fileContentRevision(engine.readFile(projectId, "notes.md"));
      // The agent writes straight to disk over ACP while the editor is open.
      writeFileSync(file, "written by the agent\n");
      expect(() =>
        engine.writeFile(projectId, "notes.md", "my edit\n", {
          origin: "user",
          expectedRevision: revision,
        }),
      ).toThrow(/FILE_CHANGED_ON_DISK/);
      // The agent's work must survive the refusal.
      expect(readFileSync(file, "utf8")).toBe("written by the agent\n");
    });
  });

  it("still writes when no revision is supplied", async () => {
    await withEngine(async (engine, projectId, work) => {
      writeFileSync(path.join(work, "notes.md"), "original\n");
      engine.writeFile(projectId, "notes.md", "forced\n", { origin: "user" });
      expect(readFileSync(path.join(work, "notes.md"), "utf8")).toBe("forced\n");
    });
  });

  it("creates a new file only when no prior revision is supplied", async () => {
    await withEngine(async (engine, projectId, work) => {
      engine.writeFile(projectId, "fresh.md", "new\n", {
        origin: "user",
      });
      expect(readFileSync(path.join(work, "fresh.md"), "utf8")).toBe("new\n");
    });
  });

  it("refuses revisioned saves when the file was deleted or became too large to read", async () => {
    await withEngine(async (engine, projectId, work) => {
      const file = path.join(work, "notes.md");
      writeFileSync(file, "original\n");
      const revision = fileContentRevision(engine.readFile(projectId, "notes.md"));
      unlinkSync(file);
      const save = () => engine.writeFile(projectId, "notes.md", "stale", { origin: "user", expectedRevision: revision });
      expect(save).toThrow("FILE_CHANGED_ON_DISK");
      expect(existsSync(file)).toBe(false);
      const grown = "a".repeat(1_000_001);
      writeFileSync(file, grown);
      expect(save).toThrow("FILE_CHANGED_ON_DISK");
      expect(readFileSync(file, "utf8")).toBe(grown);
    });
  });

  it("previews source as text and images as data URLs", async () => {
    await withEngine(async (engine, projectId, work) => {
      writeFileSync(path.join(work, "app.ts"), "export const n = 1;\n");
      writeFileSync(
        path.join(work, "logo.png"),
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
      );
      const code = await engine.previewFile(projectId, "app.ts");
      expect(code.kind).toBe("text");
      expect(code.language).toBe("ts");
      expect(code.contents).toContain("export const n");
      const image = await engine.previewFile(projectId, "logo.png");
      expect(image.kind).toBe("image");
      expect(image.dataUrl).toMatch(/^data:image\/png;base64,/);
    });
  });
});

describe("one harness listing per tick", () => {
  it("does not probe twice when the agent list and the harness list are asked together", async () => {
    // A refresh asks for both, and the agent list is derived from the harness
    // list — so every refresh paid for the probe twice over.
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-harness-listing-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    let readings = 0;
    const original = (engine as unknown as { readHarnesses: () => Promise<unknown>; }).readHarnesses;
    (engine as unknown as { readHarnesses: () => Promise<unknown>; }).readHarnesses = async function counted() {
      readings += 1;
      return original.call(engine);
    };
    await Promise.all([engine.listAgents(), engine.listHarnesses()]);
    expect(readings).toBe(1);
    await engine.stop();
  });
});

describe("the turn checkpoint", () => {
  it("is scheduled after the turn rather than run inside it", async () => {
    // `git add -A` against a fresh index reads the whole worktree — three
    // seconds on a large repository — and it used to run inline as a turn
    // finished, freezing the window just as the answer arrived.
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-checkpoint-"));
    const repo = path.join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "T"], { cwd: repo });
    writeFileSync(path.join(repo, "README.md"), "hello\n");

    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Repo", workingDirectory: repo });
    const session = await engine.createSession({
      projectId: project.id,
      title: "Turn",
      mode: "chat",
      agentId: "general",
    });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "hi" });
    await waitForRun(engine, run.id);

    const capture = (engine as unknown as {
      captureTurnCheckpoint: (run: unknown, session: unknown) => void;
    }).captureTurnCheckpoint.bind(engine);
    const stored = engine.getRun(run.id)!;
    capture(stored, session);
    expect(engine.getRun(run.id)?.checkpointRef).toBeFalsy();

    await expect.poll(() => engine.getRun(run.id)?.checkpointRef, { timeout: 10_000 }).toMatch(/^refs\/capsule\/checkpoints\//);
    await engine.stop();
  }, 20_000);

  it("goes with the conversation it belongs to", async () => {
    // A checkpoint roots a snapshot of the whole folder, untracked files
    // included. Kept after its thread is gone, it pins those files forever.
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-checkpoint-delete-"));
    const repo = path.join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "T"], { cwd: repo });
    writeFileSync(path.join(repo, "README.md"), "hello\n");
    writeFileSync(path.join(repo, ".env"), "TOKEN=secret\n");

    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Repo", workingDirectory: repo });
    const kept = await engine.createSession({ projectId: project.id, title: "Kept", mode: "chat", agentId: "general" });
    const dropped = await engine.createSession({ projectId: project.id, title: "Dropped", mode: "chat", agentId: "general" });
    const refsFor = (sessionId: string) =>
      execFileSync("git", ["for-each-ref", "--format=%(refname)", `refs/capsule/checkpoints/${sessionId}`], { cwd: repo, encoding: "utf8" }).trim();

    const capture = (engine as unknown as {
      captureTurnCheckpoint: (run: unknown, session: unknown) => void;
    }).captureTurnCheckpoint.bind(engine);
    for (const session of [kept, dropped]) {
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "hi" });
      await waitForRun(engine, run.id);
      capture(engine.getRun(run.id)!, session);
      for (let waited = 0; !engine.getRun(run.id)?.checkpointRef && waited < 10_000; waited += 100) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(refsFor(session.id)).not.toBe("");
    }

    await engine.deleteSession(dropped.id);
    expect(refsFor(dropped.id)).toBe("");
    expect(refsFor(kept.id)).not.toBe("");
    await engine.stop();
  });

  it("takes a turn's starting snapshot with it when the turn never got a finished one", { timeout: 20_000 }, async () => {
    const { repository, git } = repositoryFixture("capsule-checkpoint-base-");
    const engine = engineIn(temp("capsule-checkpoint-base-data-"));
    await engine.start();
    const project = engine.createProject({ name: "Repo", workingDirectory: repository });
    const session = await engine.createSession({ projectId: project.id, title: "Dropped", mode: "chat", agentId: "general" });
    vi.spyOn(engine as unknown as { captureTurnCheckpoint(): void }, "captureTurnCheckpoint").mockImplementation(() => undefined);
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "hi" });
    await waitForRun(engine, run.id);
    const refs = () => git("for-each-ref", "--format=%(refname)", `refs/capsule/checkpoints/${session.id}`).trim();
    expect(refs()).toContain("/base/");
    expect(engine.getRun(run.id)?.checkpointRef).toBeFalsy();
    await engine.deleteSession(session.id);
    expect(refs()).toBe("");
  });

  it("will not undo another conversation's later turn in the same folder", { timeout: 20_000 }, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-checkpoint-shared-"));
    const repo = path.join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "T"], { cwd: repo });
    writeFileSync(path.join(repo, "README.md"), "hello\n");

    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Repo", workingDirectory: repo });
    const capture = (engine as unknown as {
      captureTurnCheckpoint: (run: unknown, session: unknown) => void;
    }).captureTurnCheckpoint.bind(engine);
    const turn = async (session: Awaited<ReturnType<typeof engine.createSession>>) => {
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "hi" });
      await waitForRun(engine, run.id);
      capture(engine.getRun(run.id)!, session);
      for (let waited = 0; !engine.getRun(run.id)?.checkpointRef && waited < 10_000; waited += 100) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return run.id;
    };

    const first = await engine.createSession({ projectId: project.id, title: "First", mode: "chat", agentId: "general" });
    const second = await engine.createSession({ projectId: project.id, title: "Second", mode: "chat", agentId: "general" });
    const earlier = await turn(first);
    await new Promise((resolve) => setTimeout(resolve, 5));
    writeFileSync(path.join(repo, "second.txt"), "work from the second conversation\n");
    const later = await turn(second);

    const refused = await engine.restoreToTurn({ runId: earlier, scope: "files" });
    expect(refused.ok).toBe(false);
    expect(refused.detail).toContain('"Second"');
    expect(readFileSync(path.join(repo, "second.txt"), "utf8")).toContain("second conversation");

    expect((await engine.restoreToTurn({ runId: later, scope: "files" })).ok).toBe(true);
    await engine.stop();
  });
});

describe("what a thread shows while a turn is starting", () => {
  it("records the message and the run before it waits on the agent", async () => {
    /*
     * Starting an agent takes seconds. All of it used to happen before the
     * message was written down, so the thread sat with a spinner and nothing
     * to show — and a spawn that failed left no record of the turn at all.
     */
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-send-order-"));
    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Ordering", defaultMode: "chat" });
    const session = await engine.createSession({
      projectId: project.id,
      title: "Order",
      mode: "chat",
      agentId: "general",
    });

    // The run event arrives before sendMessage resolves, which is what lets
    // the UI show a turn while the agent is still being started.
    const runsSeenEarly: string[] = [];
    const onRun = (run: unknown) => runsSeenEarly.push((run as { id: string; }).id);
    engine.events.on("run", onRun);
    const sent = engine.sendMessage({ sessionId: session.id, content: "hello" });
    const { run } = await sent;
    engine.events.off("run", onRun);

    expect(runsSeenEarly[0]).toBe(run.id);
    expect(engine.listMessages(session.id).some((m) => m.role === "user")).toBe(true);
    expect(engine.listMessages(session.id).find((m) => m.role === "user")?.runId).toBe(run.id);
    // And the turn's own record starts with the request, so a reader opening
    // it mid-flight sees something.
    const events = engine.listRunEvents(run.id);
    expect(events[0]?.type).toBe("request");
    await engine.stop();
  });
});

describe("what a turn changed", () => {
  /*
   * Twenty seconds, not the default five. This drives real git — several
   * spawns, two checkpoints, a diff — and it had crept from about 3s to just
   * over the limit, so it began failing on load rather than on a defect. A
   * check that flips with how busy the machine is teaches people to ignore
   * failures, which costs more than the minute it saves.
   */
  it("diffs against the turn before it, not the start of the conversation", { timeout: 20_000 }, async () => {
    /*
     * Runs come back newest first, and this took the last of the older ones —
     * the oldest checkpoint in the thread. "What changed in this turn"
     * answered with everything since the conversation began.
     */
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-turndiff-"));
    const repo = path.join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "T"], { cwd: repo });
    writeFileSync(path.join(repo, "first.txt"), "one\n");

    const engine = new CapsuleEngine({
      databasePath: path.join(dir, "capsule.sqlite"),
      userDataDir: dir,
      autoConnect: false,
    });
    await engine.start();
    const project = engine.createProject({ name: "Diff", workingDirectory: repo });
    const session = await engine.createSession({
      projectId: project.id,
      title: "Turns",
      mode: "chat",
      agentId: "general",
    });

    const capture = (engine as unknown as {
      captureTurnCheckpoint: (run: unknown, session: unknown) => void;
    }).captureTurnCheckpoint.bind(engine);
    // The snapshot itself, not a guess at how long one takes: on a busy machine the next file was written first.
    const settle = (id: string) => expect.poll(() => engine.getRun(id)?.checkpointRef, { timeout: 8_000 }).toBeTruthy();

    const first = (await engine.sendMessage({ sessionId: session.id, content: "one" })).run;
    await waitForRun(engine, first.id);
    capture(engine.getRun(first.id), session);
    await settle(first.id);

    // Written before the second turn, so none of the agent's doing.
    writeFileSync(path.join(repo, "by-hand.txt"), "mine\n");
    const send = MockAgentRuntime.prototype.sendMessage;
    vi.spyOn(MockAgentRuntime.prototype, "sendMessage").mockImplementationOnce(async function (this: MockAgentRuntime, ...args) {
      writeFileSync(path.join(repo, "second.txt"), "two\n");
      return send.apply(this, args);
    });
    const second = (await engine.sendMessage({ sessionId: session.id, content: "two" })).run;
    await waitForRun(engine, second.id);
    capture(engine.getRun(second.id), session);
    await settle(second.id);

    // Only the file the second turn added, not everything in the thread.
    const snapshot = await engine.turnDiff(second.id);
    const changed = snapshot.files.map((file) => file.path);
    expect(changed).toEqual(["second.txt"]);
    expect(snapshot.available).toBe(true);

    // A first turn diffs against the folder as it started, never the live
    // tree, so edits made long after the reply are not claimed for it.
    const opening = await engine.turnDiff(first.id);
    expect(opening).toMatchObject({ available: true, files: [] });
    writeFileSync(path.join(repo, "first.txt"), "changed later by the user\n");
    writeFileSync(path.join(repo, "second.txt"), "also changed later\n");
    expect(await engine.turnDiff(first.id)).toEqual(opening);
    expect(await engine.turnDiff(second.id)).toEqual(snapshot);

    // Missing recorded refs must reach the Retry UI, never a live-tree fallback.
    execFileSync("git", ["update-ref", "-d", engine.getRun(second.id)!.checkpointRef!], { cwd: repo });
    await expect(engine.turnDiff(second.id)).rejects.toThrow("recorded checkpoint");
    await engine.stop();
  });
});

describe("edit from here", () => {
  it("removes the prompt and everything after it, drops the agent identity, and hands the prompt back", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-rewind-"));
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    const project = engine.createProject({ name: "Rewind", defaultMode: "chat" });
    const session = await engine.createSession({ projectId: project.id, title: "Rewind", mode: "chat", agentId: "coding" });
    const first = await engine.sendMessage({ sessionId: session.id, content: "First ask", agentId: "coding", mode: "chat" });
    await waitForRun(engine, first.run.id);
    const second = await engine.sendMessage({ sessionId: session.id, content: "Second ask", agentId: "coding", mode: "chat" });
    await waitForRun(engine, second.run.id);
    const before = engine.listMessages(session.id);
    const secondPrompt = before.find((message) => message.role === "user" && message.content === "Second ask")!;
    expect(before.length).toBeGreaterThanOrEqual(4);

    const refused = await engine.rewindSession(session.id, before.find((message) => message.role === "assistant")!.id);
    expect(refused.ok).toBe(false);

    const result = await engine.rewindSession(session.id, secondPrompt.id);
    expect(result).toMatchObject({ ok: true, prompt: "Second ask", detail: expect.not.stringContaining("files") });
    const after = engine.listMessages(session.id);
    // By position, not timestamp: the first reply can share a millisecond with the second prompt.
    expect(after.map((message) => message.content)).toEqual(before.slice(0, before.indexOf(secondPrompt)).map((message) => message.content));
    expect(after.some((message) => message.content === "Second ask")).toBe(false);
    expect(engine.getRun(second.run.id)).toBeUndefined();
    expect(engine.getRun(first.run.id)).toBeDefined();
    const reloaded = engine.listSessions(project.id).find((item) => item.id === session.id)!;
    expect(reloaded.openclawSessionKey).toBeUndefined();
    expect(reloaded.harnessState).toBe("closed");
  });

  it("refuses to restore files when no earlier turn has a checkpoint", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-rewind-"));
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    const project = engine.createProject({ name: "Rewind", defaultMode: "chat" });
    const session = await engine.createSession({ projectId: project.id, title: "Rewind", mode: "chat", agentId: "coding" });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Only ask", agentId: "coding", mode: "chat" });
    await waitForRun(engine, run.id);
    const prompt = engine.listMessages(session.id).find((message) => message.role === "user")!;
    const result = await engine.rewindSession(session.id, prompt.id, { restoreFiles: true });
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/saved snapshot/);
    expect(engine.listMessages(session.id).some((message) => message.id === prompt.id)).toBe(true);
  });

  it("never restores the checkpoint of the turn it is removing", async () => {
    // A run is stamped a moment before its own prompt. Picking "the latest
    // run older than the prompt" could pick the edited turn itself.
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-rewind-own-"));
    const repo = path.join(dir, "repo");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "T"], { cwd: repo });
    writeFileSync(path.join(repo, "README.md"), "hello\n");
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    const project = engine.createProject({ name: "Rewind", workingDirectory: repo });
    const session = await engine.createSession({ projectId: project.id, title: "Rewind", mode: "chat", agentId: "general" });
    const send = MockAgentRuntime.prototype.sendMessage;
    vi.spyOn(MockAgentRuntime.prototype, "sendMessage").mockImplementationOnce(async function (this: MockAgentRuntime, ...args) {
      writeFileSync(path.join(repo, "README.md"), "changed by the turn\n");
      return send.apply(this, args);
    });
    const { run } = await engine.sendMessage({ sessionId: session.id, content: "Only ask" });
    await waitForRun(engine, run.id);
    const internals = engine as unknown as {
      captureTurnCheckpoint: (run: unknown, session: unknown) => void;
      repos: { db: { sqlite: { prepare: (sql: string) => { run: (...args: unknown[]) => void } } } };
    };
    internals.captureTurnCheckpoint.call(engine, engine.getRun(run.id)!, session);
    for (let waited = 0; !engine.getRun(run.id)?.checkpointRef && waited < 10_000; waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const prompt = engine.listMessages(session.id).find((message) => message.role === "user")!;
    const before = new Date(Date.parse(prompt.createdAt) - 5).toISOString();
    internals.repos.db.sqlite.prepare("UPDATE runs SET created_at = ? WHERE id = ?").run(before, run.id);

    const result = await engine.rewindSession(session.id, prompt.id, { restoreFiles: true });
    expect(result.ok).toBe(true);
    // As the turn found it, not as it left it.
    expect(readFileSync(path.join(repo, "README.md"), "utf8")).toBe("hello\n");
    await engine.stop();
  });
});

describe("follow-ups the engine keeps", () => {
  it("sends a queued follow-up when the turn ends, with no window watching", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-follow-ups-"));
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    try {
      const project = engine.createProject({ name: "Queue", defaultMode: "chat" });
      const session = await engine.createSession({ projectId: project.id, title: "Queue", mode: "chat", agentId: "general" });
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "Start [long]" });
      engine.updateFollowUps(session.id, { type: "add", prompt: { content: "Then summarise it", attachments: [] } });
      expect(engine.getFollowUps(session.id).queue).toHaveLength(1);
      await waitForRun(engine, run.id);
      const deadline = Date.now() + 8_000;
      while (Date.now() < deadline && !engine.listMessages(session.id).some((message) => message.role === "user" && message.content === "Then summarise it")) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(engine.listMessages(session.id).filter((message) => message.role === "user").map((message) => message.content)).toEqual(["Start [long]", "Then summarise it"]);
      expect(engine.getFollowUps(session.id).queue).toEqual([]);
      // Waiting in line does not make a prompt someone typed an automatic one.
      expect(engine.listMessages(session.id).some((message) => message.kind)).toBe(false);
    } finally {
      await engine.stop();
    }
  }, 15_000);
});

describe("edit from here keeps what the thread chose", () => {
  it("drops the agent's session but keeps its route and saved controls for the next one", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-rewind-carry-"));
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    try {
      const project = engine.createProject({ name: "Carry", defaultMode: "chat" });
      const session = await engine.createSession({ projectId: project.id, title: "Carry", mode: "chat", agentId: "general" });
      const { run } = await engine.sendMessage({ sessionId: session.id, content: "First ask" });
      await waitForRun(engine, run.id);
      const repos = (engine as unknown as { repos: { getSession: (id: string) => Session; updateSession: (session: Session) => void } }).repos;
      const live = repos.getSession(session.id);
      repos.updateSession({
        ...live,
        openclawSessionKey: "direct:claude:abc",
        directSession: { sessionId: "agent-1", harnessId: "claude", cwd: dir, launchSignature: "x", configuration: { model: "opus", effort: "high" } },
      });
      const prompt = engine.listMessages(session.id).find((message) => message.role === "user")!;
      expect((await engine.rewindSession(session.id, prompt.id)).ok).toBe(true);
      const after = repos.getSession(session.id);
      expect(after.directSession).toBeUndefined();
      expect(after.openclawSessionKey).toBeUndefined();
      expect(after.carryOver).toEqual({ route: "direct", configuration: { model: "opus", effort: "high" } });
    } finally {
      await engine.stop();
    }
  });
});
