import { appendFileSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { isTurnReview, threadShelf, type TurnReview } from "@capsule/shared";
import { MockAgentRuntime } from "@capsule/openclaw";
import { engineIn, repositoryFixture } from "./test-fixture.js";

afterEach(() => vi.restoreAllMocks());

const FIX = "`app.ts:1` divides by zero.\n\nVerdict: fix";
const CLEAR = "Nothing is wrong.\n\n**Verdict: clear**";

/** Turns that each change a file, read by an agent that gives these answers in turn. */
async function open(answers: string[], options: { edits?: boolean; hold?: () => Promise<void> | undefined; onlyLooks?: Promise<void> } = {}) {
  const { dir, repository } = repositoryFixture("capsule-turn-review-");
  const engine = engineIn(dir);
  await engine.start();
  const project = engine.createProject({ name: "Checked", workingDirectory: repository });
  engine.updateProject(project.id, { checkedBy: "codex" });
  const session = await engine.createSession({ projectId: project.id, agentId: "claude" });
  const reviews = () => engine.listSessions().filter((item) => item.origin?.kind === "review");
  const runtime = MockAgentRuntime.prototype as unknown as { finishSuccess(runId: string, text: string): Promise<void> };
  const finish = runtime.finishSuccess;
  vi.spyOn(runtime, "finishSuccess").mockImplementation(function (this: typeof runtime, runId, text) {
    const ending = engine.repos.listActiveRuns().find((run) => run.id === runId || run.openclawRunId === runId);
    if (isTurnReview(ending?.prompt)) return Promise.resolve(options.hold?.()).then(() => finish.call(this, runId, answers.shift() ?? text));
    if (ending?.prompt === "Look around") return Promise.resolve(options.onlyLooks).then(() => finish.call(this, runId, "Nothing to change."));
    if (options.edits !== false) appendFileSync(path.join(repository, "app.ts"), "export const a = 1;\n");
    return finish.call(this, runId, "I handled the empty list.");
  });
  const turns = () => engine.listRuns(session.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const settled = (states: TurnReview["state"][]) => vi.waitFor(() => expect(turns().map((run) => run.review?.state)).toEqual(states), { timeout: 40_000, interval: 100 });
  return { dir, engine, project, session, reviews, turns, settled };
}

it("sends findings back, reads the fix in the same conversation, and stops when nothing is left", { timeout: 60_000 }, async () => {
  const { engine, session, reviews, turns, settled } = await open([FIX, CLEAR]);
  await engine.sendMessage({ sessionId: session.id, content: "Add an average" });
  await settled(["returned", "clear"]);
  expect(turns()[1]!.prompt).toMatch(/^Codex reviewed your changes[\s\S]*divides by zero\.$/u);
  const [review, ...others] = reviews();
  expect(others).toEqual([]);
  expect(review).toMatchObject({ harnessId: "codex", turnMode: "plan", permissionProfile: "default" });
  // Its answer is under the turn, so the conversation it came from is not one more thing to read.
  expect(threadShelf(review!)).toBe("settled");
  const asked = engine.listRuns(review!.id).map((run) => run.prompt).sort((a) => a.startsWith("Review") ? -1 : 1);
  expect(asked[0]).toContain("Add an average");
  // It judges the first change unprompted, and hears the author only once it has said something.
  expect(asked[0]).not.toContain("empty list");
  expect(asked[1]).toContain("empty list");
  expect(asked[1]).not.toContain("Codex reviewed your changes");
});

it("reads finished work once the last agent in the folder is done, though that one changed nothing", { timeout: 60_000 }, async () => {
  let done!: () => void;
  const { engine, project, session, reviews, settled } = await open([CLEAR], { onlyLooks: new Promise((resolve) => { done = resolve; }) });
  const other = await engine.createSession({ projectId: project.id, agentId: "codex" });
  await engine.sendMessage({ sessionId: other.id, content: "Look around" });
  await vi.waitFor(() => expect(engine.listRuns(other.id)[0]?.status).toBe("running"));
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "Add an average" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"), { timeout: 20_000 });
  expect(reviews()).toEqual([]);
  (engine as unknown as { appendEvent(...input: unknown[]): void }).appendEvent(run.id, "tool", "Edit app.ts", { kind: "edit" });
  done();
  // One reader for all of it, and it answers the agent that did the work.
  await settled(["clear"]);
  expect(reviews()).toHaveLength(1);
  expect(engine.listRuns(other.id)[0]?.review).toBeUndefined();
});

it("leaves what is still wrong to the person after three tries, and starts again on their word", { timeout: 90_000 }, async () => {
  const { engine, session, settled } = await open([FIX, FIX, FIX, FIX, CLEAR]);
  await engine.sendMessage({ sessionId: session.id, content: "Add an average" });
  await settled(["returned", "returned", "returned", "open"]);
  await engine.sendMessage({ sessionId: session.id, content: "Use a guard" });
  await settled(["returned", "returned", "returned", "open", "clear"]);
});

it("acts on no answer it cannot read", { timeout: 60_000 }, async () => {
  const { engine, session, settled } = await open(["I looked around."]);
  await engine.sendMessage({ sessionId: session.id, content: "Go" });
  await settled(["unfinished"]);
  expect(engine.getFollowUps(session.id).queue).toEqual([]);
});

it("does not take a second read that says nothing for the first one's answer", { timeout: 60_000 }, async () => {
  const { engine, session, settled } = await open([FIX, ""]);
  await engine.sendMessage({ sessionId: session.id, content: "Add an average" });
  await settled(["returned", "unfinished"]);
});

it("reads no turn that changed nothing", { timeout: 60_000 }, async () => {
  const { engine, session, turns, reviews } = await open([], { edits: false });
  await engine.sendMessage({ sessionId: session.id, content: "Explain this" });
  await vi.waitFor(() => expect(turns()[0]!.status).toBe("completed"), { timeout: 15_000 });
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  expect(reviews()).toEqual([]);
});

it("says so when Capsule quit while a turn was being read, and forgets a choice that was taken back", async () => {
  const { dir, engine, project, session } = await open([], { edits: false });
  const { run } = await engine.sendMessage({ sessionId: session.id, content: "Go" });
  await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"), { timeout: 15_000 });
  engine.repos.setRunReview(run.id, { by: "codex", state: "reading" });
  engine.updateProject(project.id, { checkedBy: null });
  expect(() => engine.updateProject(project.id, { checkedBy: "../x" as never })).toThrow("Choose an agent");
  await engine.stop();
  const next = engineIn(dir);
  await next.start();
  expect(next.getRun(run.id)?.review).toMatchObject({ state: "unfinished", note: expect.stringContaining("quit") });
  expect(next.listProjects().find((item) => item.id === project.id)?.checkedBy).toBeUndefined();
});

it("reads a turn that ended while the one before it was still being read, and leaves both restorable", { timeout: 60_000 }, async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const { engine, project, session, reviews, turns, settled } = await open([CLEAR, CLEAR], { hold: () => held });
  engine.updateProject(project.id, { actions: [{ id: "tests", name: "Tests", command: "true", check: true }] });
  await engine.sendMessage({ sessionId: session.id, content: "Add an average" });
  await settled(["reading"]);
  await engine.sendMessage({ sessionId: session.id, content: "Name it mean" });
  await vi.waitFor(() => expect(turns()[1]).toMatchObject({ status: "completed", checkpointRef: expect.any(String) }), { timeout: 15_000 });
  // The project's own check does not wait for an agent that only reads.
  expect(engine["finishedTurns"].busy(turns()[1]!)).toBe(false);
  expect(await engine.verifyRun(turns()[1]!.id, "tests")).toMatchObject({ status: "passed" });
  // A finished turn is announced more than once. None of those is left to pick it up later.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  release();
  await settled(["unfinished", "clear"]);
  expect(reviews()).toHaveLength(1);
  // A review only reads, so it has nothing for a restore to undo.
  const { folderRestoreRefusal } = engine as unknown as { folderRestoreRefusal(sessionId: string, cwd: string, since: string): string | undefined };
  expect(folderRestoreRefusal.call(engine, session.id, turns()[0]!.workingDirectory!, turns()[0]!.completedAt!)).toBeUndefined();
});

it("spends no turn on a review whose answer would reach nobody", { timeout: 60_000 }, async () => {
  const { engine, session, reviews, settled } = await open([CLEAR]);
  engine.updateSettings({ autoResumeOnLimit: true });
  await engine.sendMessage({ sessionId: session.id, content: "Go" });
  await settled(["clear"]);
  const [run] = engine.listRuns(reviews()[0]!.id);
  engine["followUps"]["considerAutoResume"]({ ...run!, id: "run_limit", status: "failed", error: "You have hit your usage limit. Resets in 2 hours." });
  expect(engine.getFollowUps(reviews()[0]!.id).resume).toBeUndefined();
});
