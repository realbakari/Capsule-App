import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectAction } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

vi.setConfig({ testTimeout: 30_000 });
const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const step of cleanup.splice(0).reverse()) await step(); });

async function setup(action: Partial<ProjectAction>) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-setup-wait-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const work = path.join(root, "work");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: work, stdio: "pipe" });
  execFileSync("git", ["init", "-q", "-b", "main", work]);
  git("config", "user.name", "Test"); git("config", "user.email", "test@example.test");
  writeFileSync(path.join(work, "readme.md"), "one\n");
  writeFileSync(path.join(work, ".gitignore"), ".env\n");
  writeFileSync(path.join(work, ".env"), "LOCAL=1\n");
  git("add", "."); git("commit", "-qm", "initial");
  const engine = new CapsuleEngine({ databasePath: ":memory:", userDataDir: path.join(root, "profile"), autoConnect: false });
  await engine.start();
  cleanup.push(() => engine.stop());
  const project = engine.createProject({ name: "Fixture", workingDirectory: work });
  engine.updateProject(project.id, { actions: [{ id: "install", name: "Install", command: "true", runOnWorktreeCreate: true, ...action }] });
  const session = await engine.createSession({ projectId: project.id, title: "Work", workspaceMode: "worktree" });
  const folder = session.workingDirectory!;
  const events = () => engine.listRuns(session.id).flatMap((run) => engine.listRunEvents(run.id));
  return { root, engine, project, session, folder, events, send: () => engine.sendMessage({ sessionId: session.id, content: "Run the tests" }),
    question: () => expect.poll(() => engine.listApprovals("pending")[0]?.details?.questions?.[0]?.question, { timeout: 10_000 }) };
}

describe.skipIf(process.platform === "win32")("a worktree's setup actions", () => {
  it("know the project folder and the worktree", async () => {
    const { engine, project, session, folder } = await setup({ command: 'cp "$CAPSULE_PROJECT_DIR/.env" "$CAPSULE_WORKTREE_DIR/.env"' });
    await expect.poll(() => engine.listProjectActionRuns(project.id, session.id)[0]?.status).toBe("completed");
    expect(readFileSync(path.join(folder, ".env"), "utf8")).toBe("LOCAL=1\n");
  });

  it("hold the first message only when asked to", async () => {
    const { folder, send, events } = await setup({ command: "sleep 1.5 && touch installed" });
    await send();
    expect(existsSync(path.join(folder, "installed"))).toBe(false);
    expect(events().some((event) => event.message.includes("Waiting for setup"))).toBe(false);
  });

  it("hold the first message until they finish, and say so", async () => {
    const { folder, send, events } = await setup({ command: "sleep 0.7 && touch installed", waitBeforeFirstTurn: true });
    await send();
    expect(existsSync(path.join(folder, "installed"))).toBe(true);
    expect(events().map((event) => event.message)).toContain("Waiting for setup “Install” to finish.");
    expect(events().filter((event) => event.type === "notice").at(-1)?.data).toMatchObject({ waiting: false });
  });

  it("ask what to do when they fail, and can run again", async () => {
    const { root, engine, session, send, question } = await setup({ command: "echo no network; false", waitBeforeFirstTurn: true });
    const sent = send();
    await question().toContain("Setup “Install” failed");
    expect(engine.listApprovals("pending")[0]!.details!.questions![0]!.question).toContain("no network");
    const first = engine.listApprovals("pending")[0]!;
    engine.updateProject(session.projectId, { actions: [{ id: "install", name: "Install", command: `touch ${JSON.stringify(path.join(root, "again"))}`, runOnWorktreeCreate: true, waitBeforeFirstTurn: true }] });
    await engine.answerAgentQuestion(first.id, { setup: ["Run it again"] });
    expect((await sent).run.id).toBe(first.runId);
    expect(existsSync(path.join(root, "again"))).toBe(true);
    expect(engine.listApprovals("pending")).toEqual([]);
  });

  it("let the message go when told to, and never ask again", async () => {
    const { engine, send, question } = await setup({ command: "false", waitBeforeFirstTurn: true });
    const sent = send();
    await question().toContain("failed");
    await engine.answerAgentQuestion(engine.listApprovals("pending")[0]!.id, { setup: ["Continue without it"] });
    expect((await sent).run.contractId).toBeTruthy();
  });

  it("keep the message back when nobody chooses", async () => {
    const { engine, send, question } = await setup({ command: "false", waitBeforeFirstTurn: true });
    const sent = send();
    const refused = expect(sent).rejects.toThrow("your message was not sent");
    await question().toContain("failed");
    await engine.resolveApproval(engine.listApprovals("pending")[0]!.id, "denied");
    await refused;
  });

  it("do not keep a stopped turn waiting", async () => {
    const { engine, session, folder, send } = await setup({ command: "sleep 20 && touch installed", waitBeforeFirstTurn: true });
    const sent = send();
    await expect.poll(() => engine.listRuns(session.id).flatMap((run) => engine.listRunEvents(run.id)).some((event) => event.message.includes("Waiting for setup")), { timeout: 10_000 }).toBe(true);
    await engine.stopRun(engine.listRuns(session.id)[0]!.id);
    expect((await sent).run.status).toBe("cancelled");
    expect(existsSync(path.join(folder, "installed"))).toBe(false);
  });

  it("say when they were skipped", async () => {
    const { engine, project, session, send, events } = await setup({ waitBeforeFirstTurn: true });
    await send();
    expect(events().some((event) => event.message.includes("skipped"))).toBe(false);
    await engine.updateSettings({ sandbox: "strict" });
    const other = await engine.createSession({ projectId: project.id, title: "Other", workspaceMode: "worktree" });
    await engine.sendMessage({ sessionId: other.id, content: "Run the tests" });
    const said = engine.listRuns(other.id).flatMap((run) => engine.listRunEvents(run.id)).map((event) => event.message);
    expect(said).toContain("Setup “Install” was skipped. Strict sandbox blocks project actions.");
    expect(session.id).not.toBe(other.id);
  });
});
