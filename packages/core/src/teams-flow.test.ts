import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TEAM_WAKE_LIMIT, TEAM_WAKE_OPEN } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

async function open() {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-teams-"));
  const repository = path.join(dir, "repository");
  mkdirSync(repository);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "capsule@example.test");
  git("config", "user.name", "Capsule Test");
  writeFileSync(path.join(repository, "README.md"), "base\n");
  git("add", "README.md");
  git("commit", "-qm", "initial");
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanups.push(() => engine.stop());
  const reopen = async () => {
    await engine.stop();
    const next = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await next.start();
    cleanups.push(() => next.stop());
    return next;
  };
  return { engine, reopen, project: engine.createProject({ name: "Team", workingDirectory: repository }) };
}

const quiet = (engine: CapsuleEngine, ids: string[]) => vi.waitFor(() => {
  for (const id of ids) expect(engine.listRuns(id).every((run) => ["completed", "failed", "cancelled"].includes(run.status))).toBe(true);
}, { timeout: 15_000 });

const standing = (engine: CapsuleEngine, runId: string) => engine.listRunEvents(runId).find((event) => event.type === "standing.instructions")?.data ?? { notes: false };

describe("teams", { timeout: 60_000 }, () => {
  it("gives the lead the goal, and starts a turn for the teammate it names", async () => {
    const { engine, project } = await open();
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Add a greeting", members: [{ harnessId: "claude" }, { harnessId: "codex", role: "Tests" }] });
    const [lead, mate] = team.members as [typeof team.members[0], typeof team.members[0]];
    expect([lead.name, mate.name]).toEqual(["claude", "codex"]);
    const [leadSession, mateSession] = [engine.repos.getSession(lead.sessionId)!, engine.repos.getSession(mate.sessionId)!];
    expect(mateSession.workingDirectory).toBe(leadSession.workingDirectory);
    expect(mateSession).toMatchObject({ origin: { kind: "team", sessionId: lead.sessionId }, permissionProfile: leadSession.permissionProfile });
    await vi.waitFor(() => expect(engine.listRuns(lead.sessionId)).toHaveLength(1));
    // Nobody pays for a teammate that was given nothing.
    expect(engine.listRuns(mate.sessionId)).toHaveLength(0);

    expect(await engine.callTeamTool(lead.sessionId, "post_message", { text: "@codex cover the empty name in tests" })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(engine.listRuns(mate.sessionId)[0]?.prompt).toContain("cover the empty name"), { timeout: 15_000 });
    expect(engine.listRuns(mate.sessionId)[0]!.prompt.startsWith(TEAM_WAKE_OPEN)).toBe(true);
    // It said nothing on the board itself, so its reply is reported to the lead.
    await vi.waitFor(() => expect(engine.listTeams()[0]!.messages.some((message) => message.from === "codex" && message.mentions.includes("claude"))).toBe(true), { timeout: 15_000 });
    await quiet(engine, [lead.sessionId, mate.sessionId]);
  });

  it("refuses the board to a conversation that is not on the team", async () => {
    const { engine, project } = await open();
    await engine.startTeam({ projectId: project.id, goal: "Go", members: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    const other = await engine.createSession({ projectId: project.id });
    expect(engine.onTeam(other.id)).toBe(false);
    expect(await engine.callTeamTool(other.id, "post_message", { text: "@claude hello" })).toMatchObject({ ok: false });
    expect(engine.listTeams()[0]!.messages).toHaveLength(0);
  });

  it("stops waking members after its limit, and the person's word starts them again", async () => {
    const { engine, project } = await open();
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Go", members: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    const [lead, mate] = team.members as [typeof team.members[0], typeof team.members[0]];
    await quiet(engine, [lead.sessionId]);
    engine.repos.saveTeam({ ...engine.listTeams()[0]!.team, wakes: TEAM_WAKE_LIMIT });
    expect((await engine.callTeamTool(lead.sessionId, "post_message", { text: "@codex one more" })).detail).toContain("waits for the person");
    expect(engine.getFollowUps(mate.sessionId).queue).toHaveLength(0);
    expect(engine.listTeams()[0]!.team.paused).toBeTruthy();
    const after = engine.updateTeam(team.id, { type: "continue" });
    expect(after.team.paused).toBeUndefined();
    expect(engine.getFollowUps(mate.sessionId).queue[0]?.content).toContain("one more");
  });

  it("puts later messages into the wake already waiting, and drops it once they are read", async () => {
    const { engine, project } = await open();
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Go", members: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    const [lead, mate] = team.members as [typeof team.members[0], typeof team.members[0]];
    engine.updateTeam(team.id, { type: "post", text: "@codex first" });
    await engine.callTeamTool(lead.sessionId, "post_message", { text: "@codex second" });
    const queue = engine.getFollowUps(mate.sessionId).queue;
    expect(queue).toHaveLength(1);
    expect(queue[0]!.content).toContain("first");
    expect(queue[0]!.content).toContain("second");
    const read = await engine.callTeamTool(mate.sessionId, "read_messages", {});
    expect((read.data as unknown[]).length).toBe(2);
    expect(engine.getFollowUps(mate.sessionId).queue).toHaveLength(0);
    expect((await engine.callTeamTool(mate.sessionId, "read_messages", {})).detail).toContain("Nothing new");
  });

  it("shows a question for the person until they answer, and ends with its lead", async () => {
    const { engine, project } = await open();
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Go", members: [{ harnessId: "claude" }, { harnessId: "codex" }] });
    const lead = team.members[0]!;
    await engine.callTeamTool(lead.sessionId, "post_message", { text: "@you which port?" });
    expect(engine.listTeams()[0]!.asked?.text).toContain("which port");
    expect(engine.updateTeam(team.id, { type: "post", text: "8080" }).asked).toBeUndefined();
    await quiet(engine, [lead.sessionId]);
    await engine.deleteSession(lead.sessionId);
    expect(engine.listTeams()[0]!.team.endedAt).toBeTruthy();
  });
});

describe("a team's safeguards", { timeout: 60_000 }, () => {
  const members = [{ harnessId: "claude" as const }, { harnessId: "codex" as const }];

  it("starts teammates in the lead's mode", async () => {
    const { engine, project } = await open();
    await engine.updateSettings({ startInPlanMode: true });
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Go", members });
    expect(team.members.map((member) => engine.repos.getSession(member.sessionId)?.turnMode)).toEqual(["plan", "plan"]);
    await quiet(engine, [team.members[0]!.sessionId]);
  });

  it("tells the lead about a teammate cut off by a quit, and waits for the person", async () => {
    const { engine, project, reopen } = await open();
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Go", members });
    const [lead, mate] = team.members as [typeof team.members[0], typeof team.members[0]];
    const { run } = await engine.sendMessage({ sessionId: mate.sessionId, content: "Write the tests" });
    // Its report gives the lead a turn, which has to be over before the quit.
    await vi.waitFor(() => expect(engine.listRuns(lead.sessionId)).toHaveLength(2), { timeout: 15_000 });
    await quiet(engine, [lead.sessionId, mate.sessionId]);
    engine.repos.updateRun({ ...engine.repos.getRun(run.id)!, status: "running", completedAt: undefined });
    const next = await reopen();
    const view = next.listTeams()[0]!;
    expect(view.messages.at(-1)).toMatchObject({ from: "capsule", mentions: ["claude"] });
    expect(view.messages.at(-1)!.text).toContain("@codex was interrupted");
    expect(view.team.paused).toBeTruthy();
    expect(next.getFollowUps(lead.sessionId).queue).toHaveLength(0);
    next.updateTeam(team.id, { type: "continue" });
    expect(next.getFollowUps(lead.sessionId).queue[0]?.content).toContain("@codex was interrupted");
  });

  it("clears a question once the person answers in that member's conversation", async () => {
    const { engine, project } = await open();
    const { team } = await engine.startTeam({ projectId: project.id, goal: "Go", members });
    const mate = team.members[1]!;
    await engine.callTeamTool(mate.sessionId, "post_message", { text: "@you which port?" });
    expect(engine.listTeams()[0]!.asked?.from).toBe("codex");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await engine.sendMessage({ sessionId: mate.sessionId, content: "8080" });
    expect(engine.listTeams()[0]!.asked).toBeUndefined();
    await quiet(engine, team.members.map((member) => member.sessionId));
  });
});

describe("notes every agent shares", { timeout: 60_000 }, () => {
  it("holds an agent's note until the person keeps it, then gives it to another agent's first turn", async () => {
    const { engine, project } = await open();
    const first = await engine.createSession({ projectId: project.id, agentId: "codex" });
    expect(await engine.callTeamTool(first.id, "remember", { note: "Run the tests with make check." })).toMatchObject({ ok: true });
    const [note] = engine.listProjectNotes(project.id);
    expect(note).toMatchObject({ state: "suggested", from: { sessionId: first.id } });
    expect((await engine.callTeamTool(first.id, "read_notes", {})).data).toBeUndefined();

    const before = await engine.createSession({ projectId: project.id, agentId: "claude" });
    const early = await engine.sendMessage({ sessionId: before.id, content: "Hello" });
    expect(standing(engine, early.run.id)).toMatchObject({ notes: false });

    engine.updateProjectNotes(project.id, { type: "keep", id: note!.id });
    const later = await engine.createSession({ projectId: project.id, agentId: "claude" });
    const { run } = await engine.sendMessage({ sessionId: later.id, content: "Hello" });
    expect(standing(engine, run.id)).toMatchObject({ notes: true });
    await quiet(engine, [before.id, later.id]);
  });

  it("writes nothing down from a temporary conversation", async () => {
    const { engine, project } = await open();
    const session = await engine.createSession({ projectId: project.id, temporary: true });
    expect(await engine.callTeamTool(session.id, "remember", { note: "Uses tabs" })).toMatchObject({ ok: false });
    expect(engine.listProjectNotes(project.id)).toEqual([]);
  });

  it("refuses a password, a repeat and another project's note", async () => {
    const { engine, project } = await open();
    const session = await engine.createSession({ projectId: project.id });
    expect(await engine.callTeamTool(session.id, "remember", { note: "password: hunter2hunter2" })).toMatchObject({ ok: false });
    const [note] = engine.updateProjectNotes(project.id, { type: "add", text: "Use tabs." });
    expect(() => engine.updateProjectNotes(project.id, { type: "add", text: "use tabs" })).toThrow("already");
    const other = engine.createProject({ name: "Other" });
    expect(() => engine.updateProjectNotes(other.id, { type: "remove", id: note!.id })).toThrow("no longer here");
    expect(engine.listProjectNotes(other.id)).toEqual([]);
  });
});

describe("a second opinion", { timeout: 60_000 }, () => {
  it("is as temporary as the conversation it reads", async () => {
    const { engine, project, reopen } = await open();
    const source = await engine.createSession({ projectId: project.id, agentId: "codex", temporary: true });
    await engine.sendMessage({ sessionId: source.id, content: "Private request" });
    await quiet(engine, [source.id]);
    const review = await engine.startSecondOpinion({ sessionId: source.id, harnessId: "claude" });
    expect(review.temporary).toBe(true);
    await quiet(engine, [review.id]);
    const next = await reopen();
    expect(next.repos.getSession(review.id)).toBeUndefined();
  });

  it("reviews in a read-only conversation of its own and hands the findings back", async () => {
    const { engine, project } = await open();
    const source = await engine.createSession({ projectId: project.id, agentId: "codex", permissionProfile: "approve-all" });
    await engine.sendMessage({ sessionId: source.id, content: "Add a greeting" });
    await quiet(engine, [source.id]);
    const review = await engine.startSecondOpinion({ sessionId: source.id, harnessId: "claude" });
    expect(review).toMatchObject({ harnessId: "claude", permissionProfile: "strict", turnMode: "plan", origin: { kind: "review", sessionId: source.id } });
    expect(engine.listRuns(review.id)[0]!.prompt).toContain("Add a greeting");
    await quiet(engine, [review.id]);
    expect(engine.returnSecondOpinion(review.id).id).toBe(source.id);
    expect(engine.getFollowUps(source.id).queue[0]?.content).toContain("reviewed your changes");
    expect(() => engine.returnSecondOpinion(source.id)).toThrow("not a review");
    // A later review is told what the person asked, not what the first review said.
    await vi.waitFor(() => expect(engine.getFollowUps(source.id).queue).toHaveLength(0), { timeout: 15_000 });
    await quiet(engine, [source.id]);
    const again = await engine.startSecondOpinion({ sessionId: source.id, harnessId: "claude" });
    expect(engine.listRuns(again.id)[0]!.prompt).toContain("Add a greeting");
    expect(engine.listRuns(again.id)[0]!.prompt).not.toContain("reviewed your changes");
    await quiet(engine, [again.id]);
  });
});
