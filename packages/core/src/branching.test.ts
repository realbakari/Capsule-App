import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000 });
import { CapsuleRepositories } from "@capsule/database";
import { MockAgentRuntime } from "@capsule/openclaw";
import type { Session, Skill } from "@capsule/shared";
import { transcriptContext } from "./branching.js";
import { CapsuleEngine } from "./engine.js";

const engines: CapsuleEngine[] = [];
const send = MockAgentRuntime.prototype.sendMessage;
/** Runs once the next turn's prompt reaches the agent, so what it writes is the turn's own work. */
function during(work: () => void | Promise<void>): void {
  vi.spyOn(MockAgentRuntime.prototype, "sendMessage").mockImplementationOnce(async function (this: MockAgentRuntime, ...args) { await work(); return send.apply(this, args); });
}
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.stop()));
});

async function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-branching-"));
  const repo = path.join(dir, "repo");
  mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: repo });
  execFileSync("git", ["config", "user.email", "t@example.com"], { cwd: repo });
  execFileSync("git", ["config", "user.name", "T"], { cwd: repo });
  writeFileSync(path.join(repo, "notes.txt"), "base\n");
  execFileSync("git", ["add", "."], { cwd: repo });
  execFileSync("git", ["commit", "-qm", "base"], { cwd: repo });
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  engines.push(engine);
  await engine.start();
  const project = engine.createProject({ name: "Repo", workingDirectory: repo });
  const session = await engine.createSession({ projectId: project.id, title: "Thread", mode: "chat", agentId: "general" });
  /** One turn that leaves notes.txt reading `text`, with its checkpoint recorded. */
  const turn = async (text: string, target: Session = session) => {
    during(() => writeFileSync(path.join(repo, "notes.txt"), `${text}\n`));
    const { run } = await engine.sendMessage({ sessionId: target.id, content: text });
    for (let waited = 0; !engine.getRun(run.id)?.checkpointRef && waited < 10_000; waited += 50) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(engine.getRun(run.id)?.checkpointRef).toBeTruthy();
    return run.id;
  };
  const notes = () => readFileSync(path.join(repo, "notes.txt"), "utf8").trim();
  const prompts = (id = session.id) => engine.listMessages(id).filter((message) => message.role === "user").map((message) => message.content);
  return { dir, repo, engine, project, session, turn, notes, prompts };
}

describe("restoring a turn", () => {
  it("restores only the files, keeps every message, and Redo puts the folder back", async () => {
    const { engine, session, repo, turn, notes, prompts } = await setup();
    const first = await turn("one");
    await turn("two");
    await turn("three");
    writeFileSync(path.join(repo, "notes.txt"), "edited by hand\n");
    const compare = await engine.compareCheckpoint(first);
    expect(compare.files.map((file) => file.path)).toEqual(["notes.txt"]);
    expect(compare.patch).toContain("-edited by hand");
    expect(compare.patch).toContain("+one");

    const result = await engine.restoreToTurn({ runId: first, scope: "files" });
    expect(result).toMatchObject({ ok: true });
    expect(notes()).toBe("one");
    expect(prompts()).toEqual(["one", "two", "three"]);
    expect(engine.redoPoint(session.id)).toMatchObject({ scope: "files", filesSaved: true, targetRunId: first });

    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(notes()).toBe("edited by hand");
    expect(engine.redoPoint(session.id)).toBeUndefined();
  });

  it("leaves edits made by hand between turns out of a turn's changes, and keeps them when that turn is edited away", async () => {
    const { engine, session, repo, turn, notes } = await setup();
    await turn("one");
    writeFileSync(path.join(repo, "mine.txt"), "typed by hand\n");
    const second = await turn("two");
    expect((await engine.turnDiff(second)).files.map((file) => file.path)).toEqual(["notes.txt"]);
    const prompt = engine.listMessages(session.id).find((item) => item.role === "user" && item.content === "two")!;
    expect(await engine.rewindSession(session.id, prompt.id, { restoreFiles: true })).toMatchObject({ ok: true });
    expect(notes()).toBe("one");
    expect(readFileSync(path.join(repo, "mine.txt"), "utf8")).toBe("typed by hand\n");
  });

  it("keeps a turn's changes readable in a fork, without edits made by hand before it", async () => {
    const { engine, session, repo, turn } = await setup();
    await turn("one");
    writeFileSync(path.join(repo, "mine.txt"), "typed by hand\n");
    const second = await turn("two");
    const fork = await engine.forkSession({ sessionId: session.id, runId: second, workspace: "same" });
    const copied = engine.listRuns(fork.id).find((run) => run.prompt === "two")!;
    expect((await engine.turnDiff(copied.id)).files.map((file) => file.path)).toEqual(["notes.txt"]);
  });

  it("refuses to restore over a turn elsewhere that began earlier but finished later", async () => {
    const { engine, project, turn, notes } = await setup();
    const other = await engine.createSession({ projectId: project.id, title: "Long one", mode: "chat", agentId: "general" });
    const long = await turn("one", other);
    const short = await turn("two");
    const at = (minute: number) => `2026-01-05T10:${String(minute).padStart(2, "0")}:00.000Z`;
    const stamp = (id: string, from: number, to: number) => engine.repos.updateRun({ ...engine.repos.getRun(id)!, createdAt: at(from), completedAt: at(to), updatedAt: at(to) });
    const { db } = engine.repos as unknown as { db: { sqlite: { prepare(sql: string): { run(...args: unknown[]): void } } } };
    for (const [id, from] of [[long, 0], [short, 5]] as const) db.sqlite.prepare("UPDATE runs SET created_at = ? WHERE id = ?").run(at(from), id);
    db.sqlite.prepare("UPDATE sessions SET created_at = ?").run("2026-01-05T09:00:00.000Z");
    stamp(long, 0, 30);
    stamp(short, 5, 10);
    expect(await engine.restoreToTurn({ runId: short, scope: "files" })).toMatchObject({ ok: false, detail: expect.stringContaining('"Long one" changed this folder') });
    // Work that was already finished is in the snapshot, so nothing of it would go.
    stamp(long, 0, 8);
    expect(await engine.restoreToTurn({ runId: short, scope: "files" })).toMatchObject({ ok: true });
    expect(notes()).toBe("two");
  });

  it("refuses to restore over a temporary conversation's work, which has no snapshot", async () => {
    const { repo, engine, project, turn, notes } = await setup();
    const first = await turn("one");
    const aside = await engine.createSession({ projectId: project.id, title: "Scratch", mode: "chat", agentId: "general", temporary: true });
    during(() => writeFileSync(path.join(repo, "notes.txt"), "scratch work\n"));
    const { run } = await engine.sendMessage({ sessionId: aside.id, content: "Try it" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt).toBeTruthy(), { timeout: 5000 });
    expect(await engine.restoreToTurn({ runId: first, scope: "files" })).toMatchObject({ ok: false, detail: expect.stringContaining('"Scratch" changed this folder') });
    expect(notes()).toBe("scratch work");
  });

  it("keeps edits made after a restore when Redo replaces them", async () => {
    const { engine, session, repo, turn, notes } = await setup();
    const first = await turn("one");
    await turn("two");
    await engine.restoreToTurn({ runId: first, scope: "files" });
    writeFileSync(path.join(repo, "notes.txt"), "written after the restore\n");
    writeFileSync(path.join(repo, "new.txt"), "also new\n");

    const redone = await engine.redoRestore(session.id);
    expect(redone).toMatchObject({ ok: true });
    expect(redone.detail).toContain("edits you made since");
    expect(notes()).toBe("two");
    expect(engine.redoPoint(session.id)).toMatchObject({ scope: "files", filesSaved: true });

    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(notes()).toBe("written after the restore");
    expect(readFileSync(path.join(repo, "new.txt"), "utf8")).toBe("also new\n");
    // Neither version is ever dropped: Redo goes on switching between the two.
    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(notes()).toBe("two");
  });

  it("loses nothing over two restores in a row, with edits before each", async () => {
    const { engine, session, repo, turn, notes } = await setup();
    const first = await turn("one");
    const second = await turn("two");
    writeFileSync(path.join(repo, "notes.txt"), "before the first restore\n");
    expect((await engine.restoreToTurn({ runId: second, scope: "files" })).ok).toBe(true);
    writeFileSync(path.join(repo, "notes.txt"), "between the restores\n");
    writeFileSync(path.join(repo, "new.txt"), "new\n");
    expect((await engine.restoreToTurn({ runId: first, scope: "files" })).ok).toBe(true);
    expect([notes(), existsSync(path.join(repo, "new.txt"))]).toEqual(["one", false]);

    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect([notes(), readFileSync(path.join(repo, "new.txt"), "utf8")]).toEqual(["between the restores", "new\n"]);
    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(notes()).toBe("before the first restore");
    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect([notes(), readFileSync(path.join(repo, "new.txt"), "utf8")]).toEqual(["between the restores", "new\n"]);
  });

  it("runs one of two restores asked for at once, and Redo returns to the edits before it", async () => {
    const { engine, session, repo, turn, notes } = await setup();
    const first = await turn("one");
    const second = await turn("two");
    writeFileSync(path.join(repo, "notes.txt"), "by hand\n");
    const results = await Promise.all([first, second].map((runId) => engine.restoreToTurn({ runId, scope: "files" })));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(notes()).toBe(results[0]!.ok ? "one" : "two");
    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(notes()).toBe("by hand");
  });

  it("changes nothing when the folder cannot be saved first", async () => {
    const { engine, session, repo, turn, notes } = await setup();
    const first = await turn("one");
    await turn("two");
    // Git cannot save under a name that is already a file.
    writeFileSync(path.join(repo, ".git", "refs", "capsule", "checkpoints", session.id, "redo"), "0".repeat(40));
    writeFileSync(path.join(repo, "notes.txt"), "by hand\n");
    expect(await engine.restoreToTurn({ runId: first, scope: "files" })).toMatchObject({ ok: false, detail: expect.stringContaining("nothing was changed") });
    expect(notes()).toBe("by hand");
    expect(engine.redoPoint(session.id)).toBeUndefined();
  });

  it("restores only the conversation, leaves the files, and Redo brings the turns back", async () => {
    const { engine, session, turn, notes, prompts } = await setup();
    const first = await turn("one");
    const second = await turn("two");
    await turn("three");

    const result = await engine.restoreToTurn({ runId: first, scope: "conversation" });
    expect(result).toMatchObject({ ok: true });
    expect(notes()).toBe("three");
    expect(prompts()).toEqual(["one"]);
    expect(engine.getRun(second)).toBeUndefined();
    const restored = engine.listSessions().find((item) => item.id === session.id)!;
    expect(restored.openclawSessionKey).toBeUndefined();
    expect(restored.carryOver?.replayTranscript).toBe(true);

    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(prompts()).toEqual(["one", "two", "three"]);
    expect(engine.getRun(second)?.checkpointRef).toBeTruthy();
    expect(notes()).toBe("three");
  });

  it("removes nothing when the copy that Redo needs cannot be saved, and puts the files back", async () => {
    const { engine, session, turn, notes, prompts } = await setup();
    const first = await turn("one");
    await turn("two");
    const before = engine.listMessages(session.id);
    const full = vi.spyOn(CapsuleRepositories.prototype, "insertRestorePoint").mockImplementation(() => { throw new Error("database or disk is full"); });
    try {
      const result = await engine.restoreToTurn({ runId: first, scope: "both" });
      expect(result.ok).toBe(false);
      expect(result.detail).toContain("nothing was removed");
    } finally { full.mockRestore(); }
    expect(engine.listMessages(session.id)).toEqual(before);
    expect(notes()).toBe("two");
    // Nothing is left half done: the same restore works once there is room.
    expect((await engine.restoreToTurn({ runId: first, scope: "both" })).ok).toBe(true);
    expect(prompts()).toEqual(["one"]);

    // A Redo that stops halfway can be tried again too.
    const stop = vi.spyOn(CapsuleRepositories.prototype, "deleteRestorePoint").mockImplementationOnce(() => { throw new Error("stopped"); });
    await expect(engine.redoRestore(session.id)).rejects.toThrow("stopped");
    stop.mockRestore();
    expect(prompts()).toEqual(["one"]);
    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(prompts()).toEqual(["one", "two"]);
  });

  it("restores both, and Redo reverses both", async () => {
    const { engine, session, turn, notes, prompts } = await setup();
    const first = await turn("one");
    await turn("two");

    expect((await engine.restoreToTurn({ runId: first, scope: "both" })).ok).toBe(true);
    expect(notes()).toBe("one");
    expect(prompts()).toEqual(["one"]);

    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(notes()).toBe("two");
    expect(prompts()).toEqual(["one", "two"]);
  });

  it("forgets Redo once a new turn happens, and says so", async () => {
    const { engine, session, turn, prompts } = await setup();
    const first = await turn("one");
    await turn("two");
    expect((await engine.restoreToTurn({ runId: first, scope: "both" })).ok).toBe(true);
    await turn("another way");
    expect(engine.redoPoint(session.id)).toBeUndefined();
    const refused = await engine.redoRestore(session.id);
    expect(refused.ok).toBe(false);
    expect(prompts()).toEqual(["one", "another way"]);
  });

  it("tells the next prompt about the kept turns once", async () => {
    const { engine, session, turn } = await setup();
    const first = await turn("one");
    await turn("two");
    await engine.restoreToTurn({ runId: first, scope: "conversation" });
    const next = await turn("next");
    const events = engine.listRunEvents(next).map((event) => event.message);
    expect(events.some((message) => message.startsWith("Carried the earlier conversation"))).toBe(true);
    expect(engine.listSessions().find((item) => item.id === session.id)!.carryOver?.replayTranscript).toBeUndefined();
    const after = await turn("after");
    expect(engine.listRunEvents(after).some((event) => event.message.startsWith("Carried"))).toBe(false);
  });

  it("makes Edit from here redoable too", async () => {
    const { engine, session, turn, prompts } = await setup();
    await turn("one");
    await turn("two");
    const prompt = engine.listMessages(session.id).find((message) => message.content === "two")!;
    const result = await engine.rewindSession(session.id, prompt.id);
    expect(result).toMatchObject({ ok: true, prompt: "two" });
    expect(result.redo).toMatchObject({ edit: true, scope: "conversation" });
    expect(prompts()).toEqual(["one"]);
    expect((await engine.redoRestore(session.id)).ok).toBe(true);
    expect(prompts()).toEqual(["one", "two"]);
  });
});

describe("what goes back with a prompt", () => {
  it("hands the skill and each file's origin back to the composer", async () => {
    const { engine, session, repo } = await setup();
    engine["repos"].upsertSkill({ id: "review", name: "review", description: "Review", source: "owner/repo", content: "# Review", status: "installed", requirements: [], permissions: [], tags: [], installs: 0 } as unknown as Skill);
    const context = { kind: "diff" as const, label: "Branch", excerpt: "base\n" };
    const { run, userMessage } = await engine.sendMessage({ sessionId: session.id, content: "Review this", skillId: "review", attachments: [{ name: "Diff.md", path: path.join(repo, "notes.txt"), size: 5, context }] });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.completedAt).toBeTruthy(), { timeout: 10_000 });
    // The message is readable from a paired device, so it does not carry the file's words.
    expect(JSON.stringify(engine.listMessages(session.id))).not.toContain("base");
    const result = await engine.rewindSession(session.id, userMessage.id, {});
    expect(result).toMatchObject({ ok: true, prompt: "Review this", skillId: "review", attachments: [{ name: "Diff.md", context }] });
  });

  it("forgets a scheduled resume of a removed turn, and holds what was queued behind it until it is let go", async () => {
    const { engine, session, turn } = await setup();
    const runId = await turn("one");
    engine.updateFollowUps(session.id, { type: "schedule", resume: { runId, prompt: "one", at: Date.now() + 3_600_000 } });
    engine.updateFollowUps(session.id, { type: "add", prompt: { content: "then this", attachments: [] } });
    const prompt = engine.listMessages(session.id).find((message) => message.role === "user")!;
    expect((await engine.rewindSession(session.id, prompt.id, {})).ok).toBe(true);
    expect(engine.getFollowUps(session.id).resume).toBeUndefined();
    expect(engine.getFollowUps(session.id)).toMatchObject({ held: expect.stringContaining("removed"), queue: [{ content: "then this" }] });
    await engine.sendMessage({ sessionId: session.id, content: "one, reworded" }, "person");
    expect(engine.getFollowUps(session.id)).toMatchObject({ held: expect.stringContaining("removed"), queue: [{ content: "then this" }] });
    expect(engine.updateFollowUps(session.id, { type: "release" }).held).toBeUndefined();
  });
});

describe("the conversation a fresh agent is handed", () => {
  const message = (role: "user" | "assistant", content: string, attachments?: Array<{ name: string; path: string; size: number }>) => ({ id: content, sessionId: "s", role, content, createdAt: "", ...(attachments ? { attachments } : {}) });

  it("names the files each message carried, even one with no words", () => {
    const { text } = transcriptContext([message("user", "", [{ name: "shot.png", path: "/work/shot.png", size: 1 }]), message("assistant", "A login page.")]);
    expect(text).toContain("User: [Attached: shot.png (/work/shot.png)]");
    expect(text).toContain("Assistant: A login page.");
  });

  it("shortens one very long message and still carries what came before it", () => {
    const { text, carried, shortened } = transcriptContext([
      message("user", "Move the login to the new service."), message("assistant", "Started."),
      message("user", `log starts ${"x".repeat(50_000)} log ends`), message("assistant", "Fixed."),
    ]);
    expect([carried, shortened]).toEqual([4, 1]);
    expect(text).toContain("User: Move the login to the new service.");
    expect(text).toContain("Assistant: Started.");
    expect(text).toMatch(/User: log starts x+\n\[… [\d,]+ characters left out …\]\nx+ log ends/);
    expect(text).toContain("Assistant: Fixed.");
    expect(text.length).toBeLessThan(49_000);
  });

  it("keeps the first request and the newest messages when there is no room for all", () => {
    const filler = Array.from({ length: 60 }, (_, index) => message(index % 2 ? "user" : "assistant", `turn ${index} ${"y".repeat(1_500)}`));
    const { text, carried } = transcriptContext([message("user", "The original request."), ...filler, message("user", "third")]);
    expect(text).toMatch(/^<conversation-so-far>[\s\S]*User: The original request\.\n\n\[… \d+ messages left out for length …\]\n\n/);
    expect(text).toContain("User: third");
    expect(text).toContain("turn 59 ");
    expect(text).not.toContain("turn 0 ");
    expect(carried).toBe(text.match(/^(User|Assistant): /gm)?.length);
    expect(text.length).toBeLessThan(49_000);
  });

  it("keeps the last instruction a person wrote when automatic turns crowd it out", () => {
    const sent = (content: string) => ({ ...message("user", content), kind: "automatic" as const });
    const rounds = Array.from({ length: 30 }, (_, index) => [sent(`check failed ${index} ${"y".repeat(1_500)}`), message("assistant", `tried ${index} ${"z".repeat(1_500)}`)]).flat();
    const { text, carried } = transcriptContext([
      message("user", "Build the form."), message("assistant", `Built. ${"w".repeat(7_000)}`), message("user", "Keep the old address working."), ...rounds,
    ]);
    expect(text).toContain("User: Keep the old address working.");
    expect(text).toMatch(/User: Build the form\.\n\n\[… 1 message left out for length …\]\n\nUser: Keep the old address working\.\n\n\[… \d+ messages left out for length …\]\n\n/);
    expect(text).toContain("tried 29 ");
    expect(carried).toBe(text.match(/^(User|User \(automatic\)|Assistant): /gm)?.length);
    expect(text.length).toBeLessThan(49_000);
  });

  it("keeps both ends of a single message that is too long on its own", () => {
    const { text, carried } = transcriptContext([message("assistant", `start ${"a".repeat(60_000)} the end`)]);
    expect(carried).toBe(1);
    expect(text).toContain("Assistant: start");
    expect(text).toContain("the end");
    expect(text.length).toBeLessThan(49_000);
  });
});

describe("forking a thread", () => {
  it("stays in plan mode and keeps its profile", async () => {
    const { engine, session, turn } = await setup();
    const runId = await turn("one");
    await engine.setSessionTurnMode(session.id, "plan");
    engine["repos"].updateSession({ ...engine["repos"].getSession(session.id)!, profileId: "reviewer" });
    expect(await engine.forkSession({ sessionId: session.id, runId, workspace: "same" })).toMatchObject({ turnMode: "plan", profileId: "reviewer" });
  });

  it("copies exactly up to the turn and leaves the original untouched", async () => {
    const { engine, session, turn, prompts } = await setup();
    await turn("one");
    const second = await turn("two");
    await turn("three");
    const originalMessages = engine.listMessages(session.id);
    const originalRuns = engine.listRuns(session.id);

    const fork = await engine.forkSession({ sessionId: session.id, runId: second, workspace: "same" });
    expect(fork.title).toBe("Thread (fork)");
    expect(fork.forkedFrom).toEqual({ sessionId: session.id, runId: second });
    expect(fork.carryOver?.replayTranscript).toBe(true);
    expect(prompts(fork.id)).toEqual(["one", "two"]);
    const copiedReplies = engine.listMessages(fork.id).filter((message) => message.role === "assistant").map((message) => message.content);
    expect(copiedReplies).toEqual(originalMessages.filter((message) => message.role === "assistant").slice(0, 2).map((message) => message.content));
    expect(engine.listRuns(fork.id)).toHaveLength(2);
    expect(engine.listRuns(fork.id).every((run) => !originalRuns.some((original) => original.id === run.id))).toBe(true);

    expect(engine.listMessages(session.id)).toEqual(originalMessages);
    expect(engine.listRuns(session.id).map((run) => run.id)).toEqual(originalRuns.map((run) => run.id));
  });

  it("starts a worktree fork with the files exactly as the turn left them", async () => {
    const { engine, session, repo, turn, notes } = await setup();
    await turn("one");
    const second = await turn("two");
    writeFileSync(path.join(repo, "extra.txt"), "untracked, written after turn two\n");
    await turn("three");
    const fork = await engine.forkSession({ sessionId: session.id, runId: second, workspace: "worktree" });
    expect(fork.workspaceMode).toBe("worktree");
    expect(fork.workingDirectory).toBeTruthy();
    expect(readFileSync(path.join(fork.workingDirectory!, "notes.txt"), "utf8").trim()).toBe("two");
    expect(existsSync(path.join(fork.workingDirectory!, "extra.txt"))).toBe(false);
    expect(notes()).toBe("three");
    expect(engine.listRuns(fork.id).every((run) => run.workingDirectory === fork.workingDirectory)).toBe(true);
  });

  it("lists branches at the fork point, original first, from either side", async () => {
    const { engine, session, turn } = await setup();
    await turn("one");
    const second = await turn("two");
    await turn("three");
    const a = await engine.forkSession({ sessionId: session.id, runId: second, workspace: "same" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const b = await engine.forkSession({ sessionId: session.id, runId: second, workspace: "same" });
    const copiedSecond = engine.listRuns(a.id).find((run) => run.prompt === "two")!;
    // Forking a fork at a copied turn joins the same group.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const c = await engine.forkSession({ sessionId: a.id, runId: copiedSecond.id, workspace: "same" });
    expect(c.forkedFrom).toEqual({ sessionId: session.id, runId: second });

    const fromOriginal = engine.forkBranches(session.id);
    expect(fromOriginal).toHaveLength(1);
    expect(fromOriginal[0]).toMatchObject({ anchorRunId: second, currentIndex: 0 });
    expect(fromOriginal[0]!.branches.map((branch) => branch.sessionId)).toEqual([session.id, a.id, b.id, c.id]);
    expect(fromOriginal[0]!.branches[0]).toMatchObject({ original: true, turnsSince: 1 });
    expect(fromOriginal[0]!.branches[1]).toMatchObject({ original: false, turnsSince: 0 });

    const fromFork = engine.forkBranches(a.id);
    expect(fromFork[0]).toMatchObject({ anchorRunId: copiedSecond.id, currentIndex: 1 });
  });
});

describe("a snapshot still being saved", () => {
  it.each(["restore", "edit", "fork"] as const)("is waited for before a %s", async (action) => {
    const { engine, session, turn, notes } = await setup();
    const first = await turn("one");
    const second = await turn("two");
    const target = action === "restore" ? second : first;
    const saved = engine.repos.getRun(target)!;
    engine.repos.updateRun({ ...saved, checkpointRef: undefined });
    const { checkpointPending } = engine as unknown as { checkpointPending: Map<string, Promise<void>> };
    checkpointPending.set(saved.workingDirectory!, new Promise((resolve) => setTimeout(() => { engine.repos.updateRun(saved); checkpointPending.delete(saved.workingDirectory!); resolve(); }, 100)));
    if (action === "fork") {
      const fork = await engine.forkSession({ sessionId: session.id, runId: target, workspace: "worktree" });
      expect(readFileSync(path.join(fork.workingDirectory!, "notes.txt"), "utf8").trim()).toBe("one");
      return;
    }
    const prompt = engine.listMessages(session.id).find((item) => item.role === "user" && item.content === "two")!;
    const result = action === "restore"
      ? await engine.restoreToTurn({ runId: target, scope: "files" })
      : await engine.rewindSession(session.id, prompt.id, { restoreFiles: true });
    expect(result).toMatchObject({ ok: true });
    expect(notes()).toBe(action === "restore" ? "two" : "one");
  });
});
