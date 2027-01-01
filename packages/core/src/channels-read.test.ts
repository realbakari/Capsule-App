import { describe, expect, it, vi } from "vitest";
import type { TeamMessage } from "@capsule/shared";
import type { CapsuleEngine } from "./engine.js";
import type { Teams } from "./teams.js";
import { engineIn, repositoryFixture } from "./test-fixture.js";

type Row = { number: number; thread?: number; from: string; text: string };

const quiet = (engine: CapsuleEngine, ids: string[]) => vi.waitFor(() => {
  for (const id of ids) {
    expect(engine.getFollowUps(id).queue).toHaveLength(0);
    expect(engine.listRuns(id).every((run) => ["completed", "failed", "cancelled"].includes(run.status))).toBe(true);
  }
}, { timeout: 15_000 });

/** A channel with two agents. `write` puts messages in it without waking anyone. */
async function open() {
  const { dir, repository } = repositoryFixture("capsule-channel-read-");
  const engine = engineIn(dir);
  await engine.start();
  const { id: projectId } = engine.createProject({ name: "Site", workingDirectory: repository });
  const { channel } = await engine.createChannel({ name: "launch", topic: "Ship the launch page", members: [{ projectId, harnessId: "claude" }, { projectId, harnessId: "codex" }] });
  const [claude, codex] = channel.members.map((member) => member.sessionId) as [string, string];
  const write = (count: number, more: Partial<TeamMessage> = {}) => Array.from({ length: count }, (_, index) =>
    engine.repos.appendTeamMessage({ teamId: channel.id, from: "you", text: `Note ${index + 1}`, mentions: [], createdAt: new Date().toISOString(), ...more }).seq);
  const read = async (sessionId: string, args: Record<string, unknown> = {}, on = engine) => {
    const result = await on.callTeamTool(sessionId, "channel_read", args);
    const rows = (result.data ?? []) as Row[];
    return { ok: result.ok, detail: result.detail, rows, numbers: rows.map((row) => row.number) };
  };
  const member = (name: string, on = engine) => on.repos.listTeams().find((team) => team.id === channel.id)!.members.find((item) => item.name === name)!;
  return {
    engine, projectId, channel, claude, codex, write, read, member,
    say: (text: string, replyTo?: number) => engine.updateChannel(channel.id, { type: "post", text, ...(replyTo ? { replyTo } : {}) }),
    posts: () => engine.readChannel(channel.id).posts,
    reopen: async () => { await engine.stop(); const next = engineIn(dir); await next.start(); return next; },
  };
}

describe("reading a channel", { timeout: 60_000 }, () => {
  it("gives each agent every message once, oldest first, 30 at a time", async () => {
    const { engine, write, read, claude, codex } = await open();
    const seqs = write(31);
    const first = await read(claude);
    expect(first.numbers).toEqual(seqs.slice(0, 30));
    expect(first.detail).toContain("1 more");
    expect((await read(claude)).numbers).toEqual(seqs.slice(30));
    const none = await read(claude);
    expect(none.rows).toEqual([]);
    expect(none.detail).toContain("Nothing new");
    expect(none.detail).toContain("31 older");
    // One agent's reading is not the other's.
    expect((await read(codex)).numbers).toEqual(seqs.slice(0, 30));
    await engine.stop();
  });

  it("reads through a backlog of more than 500 without losing one", async () => {
    const { engine, write, read, claude } = await open();
    const seqs = write(520);
    const got: number[] = [];
    for (let calls = 0; calls < 18; calls += 1) got.push(...(await read(claude)).numbers);
    expect(got).toEqual(seqs);
    expect((await read(claude)).rows).toEqual([]);
    await engine.stop();
  });

  it("leaves out the agent's own posts, and says how many older messages there are", async () => {
    const { engine, write, read, claude, codex } = await open();
    write(2);
    await read(claude);
    await engine.callTeamTool(claude, "channel_post", { text: "Working on it" });
    await engine.callTeamTool(codex, "channel_post", { text: "Good" });
    const next = await read(claude);
    expect(next.rows).toMatchObject([{ from: "@codex", text: "Good" }]);
    expect(next.detail).toContain("3 older");
    await engine.stop();
  });

  it("still gives a message that a wake for another thread went past", async () => {
    const { engine, write, read, say, posts, claude, codex } = await open();
    const [skipped] = write(1, { text: "The address changed" });
    await say("@codex is the endpoint ready?");
    const asked = posts().at(-1)!.seq;
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(codex)[0]!.prompt).not.toContain("The address changed");
    const { numbers } = await read(codex);
    expect(numbers).toContain(skipped);
    // The wake already gave it this one.
    expect(numbers).not.toContain(asked);
    await engine.stop();
  });

  it("counts a thread read and an older page as given, and nothing else", async () => {
    const { engine, write, read, claude, codex } = await open();
    const [root] = write(1);
    const [apart] = write(1);
    const [reply] = write(1, { thread: root });
    expect((await read(claude, { thread: reply })).numbers).toEqual([root, reply]);
    expect((await read(claude)).numbers).toEqual([apart]);
    expect((await read(codex, { before: reply })).numbers).toEqual([root, apart]);
    expect((await read(codex)).numbers).toEqual([reply]);
    await engine.stop();
  });

  it("pages back through the channel and a long thread, and always gives the message asked for", async () => {
    const { engine, write, read, claude } = await open();
    const [root] = write(1);
    const replies = write(505, { thread: root });
    const task = replies[2]!;
    engine.repos.saveTeamTask(engine.listChannels()[0]!.channel.id, task, { state: "done", owner: "codex", result: "All of the result" });
    const whole = await read(claude, { thread: task });
    expect(whole.rows.find((row) => row.number === task)).toMatchObject({ task: { result: "All of the result" } });
    expect(whole.detail).toContain("earlier");
    expect((await read(claude, { thread: root, before: replies[5] })).numbers).toEqual([root, ...replies.slice(0, 5)]);
    expect((await read(claude, { before: replies[40] })).numbers).toEqual(replies.slice(10, 40));
    expect((await read(claude, { before: root })).rows).toEqual([]);
    await engine.stop();
  });

  it("refuses a place that is not a message number, and moves nothing", async () => {
    const { engine, write, read, member, claude } = await open();
    const seqs = write(3);
    const before = member("claude");
    for (const args of [{ before: 0 }, { before: -4 }, { before: 1.5 }, { before: "2" }, { thread: "x" }, { thread: 99_999 }, { thread: 99_999, before: 2 }]) {
      expect(await read(claude, args)).toMatchObject({ ok: false, rows: [] });
    }
    expect(member("claude")).toEqual(before);
    expect((await read(claude)).numbers).toEqual(seqs);
    await engine.stop();
  });

  it("starts a late agent at its arrival and tells it what came before", async () => {
    const { engine, projectId, channel, write, read } = await open();
    write(4);
    await engine.updateChannel(channel.id, { type: "add", member: { projectId, harnessId: "codex" } });
    const late = engine.listChannels()[0]!.channel.members.at(-1)!.sessionId;
    const first = await read(late);
    expect(first.rows).toEqual([]);
    expect(first.detail).toContain("4 older");
    expect(first.detail).toMatch(/before: \d+/);
    const [next] = write(1);
    expect((await read(late)).numbers).toEqual([next]);
    await engine.stop();
  });

  it("goes on from where a channel saved by an older version stood", async () => {
    const { engine, channel, write, read, claude, codex, reopen } = await open();
    const seqs = write(5);
    const team = engine.repos.listTeams().find((item) => item.id === channel.id)!;
    const [one, two] = team.members;
    engine.repos.saveTeam({ ...team, members: [{ ...one!, readTo: seqs[1]! }, { ...two!, readTo: seqs[1]!, seen: [seqs[3]!] } as typeof two & object] });
    const next = await reopen();
    const first = await read(claude, {}, next);
    expect(first.numbers).toEqual(seqs.slice(2));
    expect(first.detail).toContain(`2 older messages; pass before: ${seqs[2]}`);
    expect((await read(codex, {}, next)).numbers).toEqual([seqs[2], seqs[4]]);
    await next.stop();
  });

  it("keeps its place across a restart", async () => {
    const { engine, write, read, claude, reopen } = await open();
    const seqs = write(33);
    await read(claude);
    const next = await reopen();
    expect(engine).not.toBe(next);
    expect((await read(claude, {}, next)).numbers).toEqual(seqs.slice(30));
    await next.stop();
  });

  it("keeps a waiting tag that a read did not reach, across Stop and Continue", async () => {
    const { engine, channel, write, read, say, posts, member, claude, codex } = await open();
    await engine.sendMessage({ sessionId: codex, content: "Own work" });
    const early = write(30);
    await say("@codex check the form");
    const tag = posts().at(-1)!.seq;
    expect((await read(codex)).numbers).toEqual(early);
    expect(member("codex").waiting).toEqual([tag]);
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain("> @codex check the form");
    expect(engine.getFollowUps(codex).queue[0]!.content).not.toContain("already read");
    await engine.updateChannel(channel.id, { type: "stop" });
    await engine.updateChannel(channel.id, { type: "continue" });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(codex).filter((run) => run.prompt.includes("check the form"))).toHaveLength(1);
    expect((await read(codex)).numbers).not.toContain(tag);
    await engine.stop();
  });

  it("does not take a wake without message numbers for the tags that wait", async () => {
    const { engine, channel, read, say, posts, member, claude, codex } = await open();
    await engine.sendMessage({ sessionId: codex, content: "Own work" });
    await say("@codex check the form");
    const tag = posts().at(-1)!.seq;
    // No version sends such a wake. Written here by hand, as if a saved queue held one.
    const { teams } = engine as unknown as { teams: Teams };
    teams.received(codex, "New in the channel #launch:\n\n**The person**:\n> older note");
    expect(member("codex").waiting).toEqual([tag]);
    expect(member("codex").turnTags).toBeUndefined();
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(codex).filter((run) => run.prompt.includes("check the form"))).toHaveLength(1);
    expect(engine.readChannelThread(channel.id, tag).filter((message) => message.from === "codex")).toHaveLength(1);
    expect((await read(codex)).numbers).not.toContain(tag);
    await engine.stop();
  });

  it("lists tasks in short, and does not count that as reading them", async () => {
    const { engine, channel, write, read, claude } = await open();
    const [task] = write(1, { text: `Start ${"a".repeat(900)}`, task: { state: "open", owner: "codex" } });
    engine.repos.saveTeamTask(channel.id, task!, { state: "done", owner: "codex", result: `Result ${"b".repeat(900)}` });
    const { data } = await engine.callTeamTool(claude, "channel_tasks", {});
    expect(data).toMatchObject([{ number: task, from: "The person", state: "done", owner: "codex" }]);
    expect(JSON.stringify(data).length).toBeLessThan(700);
    expect((await read(claude)).rows).toMatchObject([{ number: task, task: { result: expect.stringMatching(/b{900}/) } }]);
    await engine.stop();
  });

  it("tells an agent that names others to point by number", async () => {
    const { engine, claude } = await open();
    expect((await engine.callTeamTool(claude, "channel_post", { text: "@codex check this" })).detail).toContain("by number");
    expect((await engine.callTeamTool(claude, "channel_post", { text: "Done" })).detail).not.toContain("by number");
  });

  it("tells an agent how long its refused message was", async () => {
    const { engine, claude } = await open();
    expect(await engine.callTeamTool(claude, "channel_post", { text: "x".repeat(4321) })).toMatchObject({ ok: false, detail: expect.stringContaining("has 4321 characters, and 4000 is the most") });
    await engine.stop();
  });
});
