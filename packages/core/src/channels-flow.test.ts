import { describe, expect, it, vi } from "vitest";
import { TEAM_WAKE_LIMIT, type ChannelOp } from "@capsule/shared";
import type { CapsuleEngine } from "./engine.js";
import { engineIn, repositoryFixture } from "./test-fixture.js";

const quiet = (engine: CapsuleEngine, ids: string[]) => vi.waitFor(() => {
  for (const id of ids) {
    expect(engine.getFollowUps(id).queue).toHaveLength(0);
    expect(engine.listRuns(id).every((run) => ["completed", "failed", "cancelled"].includes(run.status))).toBe(true);
  }
}, { timeout: 15_000 });

/** A channel with an agent in each of two projects. */
async function open() {
  const { dir, repository } = repositoryFixture("capsule-channels-");
  const engine = engineIn(dir);
  await engine.start();
  const site = engine.createProject({ name: "Site", workingDirectory: repository });
  const api = engine.createProject({ name: "Service" });
  const { channel } = await engine.createChannel({ name: "launch", topic: "Ship the launch page", members: [{ projectId: site.id, harnessId: "claude" }, { projectId: api.id, harnessId: "codex", role: "Service" }] });
  const [claude, codex] = channel.members.map((member) => member.sessionId) as [string, string];
  return {
    engine, site, api, channel, claude, codex,
    say: (text: string, more: Partial<Extract<ChannelOp, { type: "post" }>> = {}) => engine.updateChannel(channel.id, { type: "post", text, ...more }),
    posts: () => engine.readChannel(channel.id).posts,
    thread: (root: number) => engine.readChannelThread(channel.id, root),
    reopen: async () => { await engine.stop(); const next = engineIn(dir); await next.start(); return next; },
  };
}

describe("channels", { timeout: 60_000 }, () => {
  it("gives each agent a conversation in its own project, and starts nobody", async () => {
    const { engine, site, api, channel, claude, codex } = await open();
    expect(engine.listTeams()).toEqual([]);
    expect(engine.boardOf(claude)).toBe("channel");
    expect([claude, codex].map((id) => engine.repos.getSession(id))).toMatchObject([
      { projectId: site.id, title: "#launch · claude", origin: { kind: "channel", channelId: channel.id } },
      { projectId: api.id, title: "#launch · Service" },
    ]);
    expect([claude, codex].flatMap((id) => engine.listRuns(id))).toEqual([]);
    await expect(engine.createChannel({ name: "launch", topic: "", members: [{ projectId: site.id, harnessId: "claude" }] })).rejects.toThrow("already a channel named #launch");
  });

  it("starts only the agent a message names, and puts its answer in that message's thread", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    const heard: unknown[] = [];
    engine.events.on("state", (event: { said?: unknown }) => { if (event.said) heard.push(event.said); });
    await say("Notes for later");
    await say("@codex is the endpoint ready?");
    const asked = posts().at(-1)!;
    const view = () => engine.listChannels()[0]!;
    expect(view()).toMatchObject({ answering: { [codex]: asked.seq }, last: { from: "you", text: "@codex is the endpoint ready?", at: asked.createdAt } });
    await vi.waitFor(() => expect(thread(asked.seq)).toHaveLength(2), { timeout: 15_000 });
    expect(thread(asked.seq)[1]).toMatchObject({ from: "codex", thread: asked.seq, mentions: [], runId: engine.listRuns(codex)[0]!.id });
    expect(engine.listRuns(codex)[0]!.prompt).toContain(`New in the channel #launch:\n\n**The person** (message ${asked.seq}):\n> @codex is the endpoint ready?`);
    // It is given what names it, not everything said in the channel.
    expect(engine.listRuns(codex)[0]!.prompt).not.toContain("Notes for later");
    expect(engine.listRuns(claude)).toEqual([]);
    // Answering in the thread goes to who spoke there, without naming it again.
    await say("And the tests?", { replyTo: asked.seq });
    await vi.waitFor(() => expect(engine.listRuns(codex)).toHaveLength(2), { timeout: 15_000 });
    await quiet(engine, [claude, codex]);
    expect(posts()).toMatchObject([{ text: "Notes for later", replies: 0 }, { seq: asked.seq, replies: 3 }]);
    // Whoever is elsewhere hears what the agent wrote, and not what the person did.
    expect(heard).toHaveLength(2);
    // Work the person starts in the agent's own conversation is not the channel's.
    expect(view()).toMatchObject({ answering: {}, last: { from: "codex" } });
    await engine.sendMessage({ sessionId: codex, content: "Tidy the notes" });
    expect(view().states[codex]).toBe("working");
    expect(view().answering).toEqual({});
    expect(heard[0]).toMatchObject({ channelId: channel.id, channel: "launch", thread: asked.seq, from: "codex", sessionId: codex, harnessId: "codex", asks: false });
  });

  it("carries an answer back to the agent that asked, and ends there", async () => {
    const { engine, claude, codex, posts, thread } = await open();
    expect(await engine.callTeamTool(claude, "channel_post", { text: "@codex which port?" })).toMatchObject({ ok: true, detail: expect.stringContaining("@codex will get a turn") });
    const root = posts()[0]!.seq;
    // The question, codex's answer, and claude's last word. Nobody is started by that.
    await vi.waitFor(() => expect(thread(root)).toHaveLength(3), { timeout: 15_000 });
    await quiet(engine, [claude, codex]);
    expect(thread(root).map((message) => [message.from, message.mentions])).toEqual([["claude", ["codex"]], ["codex", ["claude"]], ["claude", []]]);
    expect([claude, codex].map((id) => engine.listRuns(id).length)).toEqual([1, 1]);
  });

  it("keeps a task with its owner and result, and tells the agent that asked", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    await engine.callTeamTool(claude, "channel_post", { text: "@codex add the endpoint", task: true });
    const task = posts()[0]!;
    expect(task.task).toEqual({ state: "open", owner: "codex" });
    await quiet(engine, [claude, codex]);
    expect(await engine.callTeamTool(claude, "channel_finish_task", { task: task.seq, result: "Done" })).toMatchObject({ ok: false, detail: expect.stringContaining("@codex's to finish") });
    expect(await engine.callTeamTool(codex, "channel_finish_task", { task: task.seq, result: "Added it. The tests pass." })).toMatchObject({ ok: true });
    expect(engine.readChannel(channel.id).tasks[0]!.task).toEqual({ state: "done", owner: "codex", result: "Added it. The tests pass." });
    expect(thread(task.seq).at(-1)).toMatchObject({ from: "codex", text: "Added it. The tests pass.", mentions: ["claude"] });
    expect(await engine.callTeamTool(codex, "channel_finish_task", { task: task.seq, result: "Again" })).toMatchObject({ ok: false, detail: expect.stringContaining("already done") });
    await say("@claude write the page", { task: true });
    const mine = posts().at(-1)!;
    await engine.updateChannel(channel.id, { type: "task", seq: mine.seq, state: "done" });
    expect(engine.readChannel(channel.id).tasks.map((item) => item.task!.state)).toEqual(["done", "done"]);
    await quiet(engine, [claude, codex]);
  });

  it("stops everyone at once, and starts again only who is named", async () => {
    const { engine, channel, claude, codex, say } = await open();
    await say("@claude [long] draft the page");
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude @codex check the links");
    const stopped = await engine.updateChannel(channel.id, { type: "stop" });
    expect(stopped.channel.paused).toContain("You stopped everyone");
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]!.status).toBe("cancelled"), { timeout: 15_000 });
    await quiet(engine, [claude, codex]);
    const before = engine.listRuns(claude).length;
    // An agent cannot start the others again. The person can.
    expect((await engine.callTeamTool(claude, "channel_post", { text: "@codex go on" })).detail).toContain("You stopped everyone");
    await say("@codex only you");
    await vi.waitFor(() => expect(engine.listRuns(codex)[0]?.prompt).toContain("only you"), { timeout: 15_000 });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(before);
    expect(engine.listChannels()[0]!.channel.paused).toBeUndefined();
  });

  it("picks up what Stop cut off on Continue, and drops it once the person writes instead", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    const stopWork = async (text: string) => {
      const before = engine.listRuns(claude).length;
      await say(text);
      await vi.waitFor(() => expect(engine.listRuns(claude).filter((run) => run.status === "running")).toHaveLength(1), { timeout: 15_000 });
      expect(engine.listRuns(claude)).toHaveLength(before + 1);
      await engine.updateChannel(channel.id, { type: "stop" });
      await quiet(engine, [claude, codex]);
      const asked = posts().at(-1)!;
      expect(thread(asked.seq).at(-1)).toMatchObject({ from: "capsule", text: "@claude was stopped before finishing." });
      return asked.seq;
    };
    const first = await stopWork("@claude draft the page [long]");
    await engine.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(thread(first).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    await stopWork("@claude redraw the chart [long]");
    await say("@claude leave the chart");
    await quiet(engine, [claude, codex]);
    const prompts = engine.listRuns(claude).map((run) => run.prompt);
    expect(prompts.filter((prompt) => prompt.includes("draft the page"))).toHaveLength(2);
    expect(prompts.filter((prompt) => prompt.includes("redraw the chart"))).toHaveLength(1);
  });

  it("renames its conversations with it, but not one the person named, and is not paused when it is restored", async () => {
    const { engine, channel, claude, codex } = await open();
    engine.renameSession(claude, "The page");
    await engine.updateChannel(channel.id, { type: "edit", name: "release", topic: "" });
    expect([claude, codex].map((id) => engine.repos.getSession(id)!.title)).toEqual(["The page", "#release · Service"]);
    await engine.updateChannel(channel.id, { type: "archive" });
    const restored = (await engine.updateChannel(channel.id, { type: "restore" })).channel;
    expect([restored.name, restored.paused, restored.stopped, restored.endedAt]).toEqual(["release", undefined, undefined, undefined]);
  });

  it("waits for the person after the limit on turns the agents start", async () => {
    const { engine, channel, claude, codex } = await open();
    engine.repos.saveTeam({ ...channel, wakes: TEAM_WAKE_LIMIT });
    expect((await engine.callTeamTool(claude, "channel_post", { text: "@codex one more" })).detail).toContain("wait for the person");
    expect(engine.getFollowUps(codex).queue).toHaveLength(0);
    await engine.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(engine.listRuns(codex)[0]?.prompt).toContain("one more"), { timeout: 15_000 });
    await quiet(engine, [claude, codex]);
  });

  it("counts what the person has not seen, and forgets it once they have", async () => {
    const { engine, channel, claude } = await open();
    await engine.callTeamTool(claude, "channel_post", { text: "The page is up" });
    await engine.callTeamTool(claude, "channel_post", { text: "@you is the title right?" });
    expect(engine.listChannels()[0]).toMatchObject({ unread: 2, asked: 1 });
    expect(await engine.updateChannel(channel.id, { type: "seen" })).toMatchObject({ unread: 0, asked: 0 });
  });

  it("stays when a project or a conversation goes, and after a restart", async () => {
    const { engine, api, channel, claude, codex, say, reopen } = await open();
    await say("@all hello");
    await quiet(engine, [claude, codex]);
    await engine.deleteProject(api.id);
    expect(engine.listChannels()[0]!.channel.members.map((member) => member.name)).toEqual(["claude"]);
    const next = await reopen();
    await next.deleteSession(claude);
    expect(next.listChannels()[0]!.channel).toMatchObject({ name: "launch", members: [] });
    expect(next.listChannels()[0]!.channel.endedAt).toBeUndefined();
    expect(next.readChannel(channel.id).posts[0]!.text).toBe("@all hello");
  });

  it("is closed to agents once archived, opens again, and leaves the conversations when deleted", async () => {
    const { engine, channel, claude, codex, say } = await open();
    await engine.updateChannel(channel.id, { type: "archive" });
    expect(engine.boardOf(claude)).toBeUndefined();
    expect(await engine.callTeamTool(claude, "channel_post", { text: "hello" })).toMatchObject({ ok: false });
    await expect(say("hello")).rejects.toThrow("archived");
    await engine.updateChannel(channel.id, { type: "restore" });
    await engine.updateChannel(channel.id, { type: "remove", name: "codex" });
    expect([claude, codex].map((id) => engine.boardOf(id))).toEqual(["channel", undefined]);
    engine.deleteChannel(channel.id);
    expect(engine.listChannels()).toEqual([]);
    expect(engine.repos.listTeamMessages(channel.id)).toEqual([]);
    expect(engine.repos.getSession(claude)).toBeTruthy();
  });

  it("keeps an agent to its own channel's messages", async () => {
    const { engine, site, claude, posts } = await open();
    const other = await engine.createChannel({ name: "Other", topic: "", members: [{ projectId: site.id, harnessId: "claude" }] });
    await engine.callTeamTool(claude, "channel_post", { text: "Private to launch" });
    const seq = posts()[0]!.seq;
    const outsider = other.channel.members[0]!.sessionId;
    expect(await engine.callTeamTool(outsider, "channel_read", { thread: seq })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(outsider, "channel_post", { text: "hi", reply_to: seq })).toMatchObject({ ok: false });
    expect((await engine.callTeamTool(outsider, "channel_read", {})).data).toEqual([]);
    expect(await engine.callTeamTool(claude, "post_message", { text: "hi" })).toMatchObject({ ok: false });
  });
});
