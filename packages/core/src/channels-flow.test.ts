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

  it("never says that an agent stopped while its turn is starting", async () => {
    const { engine, claude, codex, say } = await open();
    const stalled: string[][] = [];
    engine.events.on("state", () => { const now = engine.listChannels()[0]!.stalled; if (now.length) stalled.push(now); });
    await say("@codex is the endpoint ready?");
    await quiet(engine, [claude, codex]);
    await say("@codex and the tests? @claude, the copy?");
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(codex)).toHaveLength(2);
    expect(stalled).toEqual([]);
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
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Added it. The tests pass.", finish_task: task.seq })).toMatchObject({ ok: true });
    expect(engine.readChannel(channel.id).tasks[0]!.task).toEqual({ state: "done", owner: "codex", result: "Added it. The tests pass." });
    expect(thread(task.seq).at(-1)).toMatchObject({ from: "codex", text: "Added it. The tests pass.", mentions: ["claude"] });
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Again", finish_task: task.seq })).toMatchObject({ ok: false, detail: expect.stringContaining("already done") });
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

  it.each(["stop", "archive", "delete"] as const)("%s cancels channel work but lets a member's private turn finish", async (action) => {
    const { engine, channel, claude, codex, say } = await open();
    await say("@claude draft the page [long]");
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    const { run: privateRun } = await engine.sendMessage({ sessionId: codex, content: "Private notes [long]" });
    // A queued channel request does not make the private turn ahead of it channel work.
    await say("@codex review the page");
    expect(engine.getFollowUps(codex).queue).toHaveLength(1);
    expect(engine.listRuns(claude)[0]?.status).toBe("running");
    expect(engine.getRun(privateRun.id)?.status).toBe("running");

    if (action === "delete") engine.deleteChannel(channel.id);
    else await engine.updateChannel(channel.id, { type: action });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude).map((run) => run.status)).toEqual(["cancelled"]);
    expect(engine.listRuns(codex)).toHaveLength(1);
    expect(engine.getRun(privateRun.id)?.status).toBe("completed");
  });

  it("removing an agent mid-turn stops its channel work, tells the thread, and leaves private work running", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    await say("@claude draft the spec [long]");
    const root = posts()[0]!.seq;
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    const { run: privateRun } = await engine.sendMessage({ sessionId: codex, content: "Private notes [long]" });
    expect([engine.listRuns(claude)[0]?.status, engine.getRun(privateRun.id)?.status]).toEqual(["running", "running"]);

    await engine.updateChannel(channel.id, { type: "remove", name: "claude" });
    await engine.updateChannel(channel.id, { type: "remove", name: "codex" });
    await quiet(engine, [claude, codex]);

    expect(engine.getRun(privateRun.id)?.status).toBe("completed");
    expect(engine.listRuns(claude).map((run) => run.status)).toEqual(["cancelled"]);
    expect(thread(root)).toHaveLength(2);
    expect(thread(root)[1]).toMatchObject({ from: "capsule", thread: root, text: expect.stringContaining("@claude") });
  });

  it.each(["remove", "delete"] as const)("tells every thread that waited, and the agent that asked, when an agent goes by %s", async (how) => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    await say("@codex [long] draft the spec");
    await vi.waitFor(() => expect(engine.listRuns(codex)[0]?.status).toBe("running"), { timeout: 15_000 });
    await engine.callTeamTool(claude, "channel_post", { text: "@codex which port?" });
    await say("@codex check the links");
    const [running, asked, waiting] = posts().map((post) => post.seq) as [number, number, number];
    if (how === "remove") await engine.updateChannel(channel.id, { type: "remove", name: "codex" });
    else await engine.deleteSession(codex);
    for (const root of [asked, waiting]) expect(thread(root)[1]).toMatchObject({ from: "capsule", text: "@codex was removed before answering." });
    expect(thread(running).slice(1)).toMatchObject([{ from: "capsule", text: expect.stringContaining("@codex was") }]);
    await quiet(engine, how === "remove" ? [claude, codex] : [claude]);
    // Only the agent that asked gets a turn, and nothing more starts the one that left.
    expect(engine.listRuns(claude)).toHaveLength(1);
    expect(engine.listRuns(claude)[0]!.prompt).toContain("@codex was removed before answering.");
    if (how === "remove") expect(engine.listRuns(codex).map((run) => run.status)).toEqual(["cancelled"]);
    expect(thread(running)).toHaveLength(2);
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

  it("lets the person choose how many turns that is, for one channel, and forgets it when they go back", async () => {
    const { engine, channel, claude, codex } = await open();
    const edit = { type: "edit", name: "launch", topic: channel.goal } as const;
    await engine.updateChannel(channel.id, { ...edit, wakeLimit: 1, notify: "asks" });
    engine.repos.saveTeam({ ...engine.listChannels()[0]!.channel, wakes: 1 });
    expect((await engine.callTeamTool(claude, "channel_post", { text: "@codex one more" })).detail).toContain("started 1 turn on their own");
    expect(engine.getFollowUps(codex).queue).toHaveLength(0);
    const { channel: back } = await engine.updateChannel(channel.id, edit);
    expect([back.wakeLimit, back.notify]).toEqual([undefined, undefined]);
  });

  it("keeps pinned messages at hand, and tells each agent of them once, with its next turn", async () => {
    const { engine, channel, claude, say, posts, reopen } = await open();
    await say("The rules");
    await say("The plan");
    const [rules, plan] = posts().map((post) => post.seq) as [number, number];
    for (const seq of [rules, plan, rules]) await engine.updateChannel(channel.id, { type: "pin", seq, pinned: true });
    expect(engine.readChannel(channel.id).pinned.map((message) => message.text)).toEqual(["The rules", "The plan"]);
    await engine.updateChannel(channel.id, { type: "pin", seq: rules, pinned: false });
    await expect(engine.updateChannel(channel.id, { type: "pin", seq: 9_999, pinned: true })).rejects.toThrow("no longer exists");
    const next = await reopen();
    expect(next.readChannel(channel.id).pinned.map((message) => message.seq)).toEqual([plan]);
    // Pinning starts no turn. One it has had, it is told of nothing, and then of what was pinned since.
    expect(next.listRuns(claude)).toEqual([]);
    const ask = async (text: string) => { await next.updateChannel(channel.id, { type: "post", text }); await quiet(next, [claude]); return next.listRuns(claude).find((run) => run.prompt.includes(text))!.prompt; };
    expect(await ask("@claude begin")).toContain(`The person pinned #${plan}. Read each`);
    expect(await ask("@claude go on")).not.toContain("The person pinned");
    await next.updateChannel(channel.id, { type: "pin", seq: rules, pinned: true });
    expect(await ask("@claude and now?")).toContain(`The person pinned #${rules}. Read each`);
  });

  it("says which message a number points to, wherever that message is, and not for a number from elsewhere", async () => {
    const { engine, channel, claude, say, posts, thread } = await open();
    await say("Pick a title");
    const root = posts()[0]!.seq;
    await engine.callTeamTool(claude, "channel_post", { text: "Harbour light", reply_to: root });
    const reply = thread(root)[1]!.seq;
    await engine.callTeamTool(claude, "channel_post", { text: `As #${reply} says, and not #9999 or PR #${reply}` });
    expect(posts().at(-1)!.refs).toEqual([{ seq: reply, root, from: "claude", text: "Harbour light" }]);
    expect(engine.repos.getTeamMessage(channel.id, posts().at(-1)!.seq)!.refs).toBeUndefined();
  });

  it("offers to start again an agent whose turn failed, with what it was asked", async () => {
    const { engine, channel, claude, say, posts, thread } = await open();
    await say("@claude [fail] build the page");
    await vi.waitFor(() => expect(engine.listChannels()[0]!.stalled).toEqual(["claude"]), { timeout: 15_000 });
    const asked = posts()[0]!.seq, before = engine.listRuns(claude).length;
    expect(thread(asked).at(-1)!.text).toContain("stopped before finishing");
    await engine.updateChannel(channel.id, { type: "retry" });
    await vi.waitFor(() => expect(engine.listRuns(claude).length).toBe(before + 1), { timeout: 15_000 });
    expect(engine.listRuns(claude).every((run) => run.prompt.includes("build the page"))).toBe(true);
    await quiet(engine, [claude]);
  });

  it("keeps Try again for a failed tag after private work succeeds, until the tag is answered", async () => {
    const { engine, channel, claude, say, posts, thread } = await open();
    const stalled = () => engine.listChannels()[0]!.stalled;
    await say("Keep the data private.");
    const pin = posts()[0]!.seq;
    await engine.updateChannel(channel.id, { type: "pin", seq: pin, pinned: true });
    await say("@claude check the form\n[fail once]");
    const root = posts().at(-1)!.seq;
    await vi.waitFor(() => expect(stalled()).toEqual(["claude"]), { timeout: 15_000 });
    const { run } = await engine.sendMessage({ sessionId: claude, content: "Private work" });
    await quiet(engine, [claude]);
    expect(engine.getRun(run.id)?.status).toBe("completed");
    expect(stalled()).toEqual(["claude"]);

    await engine.updateChannel(channel.id, { type: "retry" });
    await vi.waitFor(() => expect(thread(root).at(-1)?.from).toBe("claude"), { timeout: 15_000 });
    await quiet(engine, [claude]);
    expect(stalled()).toEqual([]);
    expect(engine.listRuns(claude).filter((item) => item.prompt.includes(`The person pinned #${pin}.`))).toHaveLength(2);
    await engine.updateChannel(channel.id, { type: "retry" });
    await quiet(engine, [claude]);
    expect(engine.listRuns(claude).filter((item) => item.prompt.includes("check the form"))).toHaveLength(2);
    expect(thread(root).filter((message) => message.from === "claude")).toHaveLength(1);
  });

  it("clears Try again when the agent answers a failed tag directly in its thread", async () => {
    const { engine, channel, claude, say, posts } = await open();
    await say("@claude check the form\n[fail]");
    await vi.waitFor(() => expect(engine.listChannels()[0]!.stalled).toEqual(["claude"]), { timeout: 15_000 });
    const reply = await engine.callTeamTool(claude, "channel_post", { reply_to: posts()[0]!.seq, text: "Checked." });
    expect(reply.ok).toBe(true);
    expect(engine.listChannels()[0]!.stalled).toEqual([]);
    await engine.updateChannel(channel.id, { type: "retry" });
    await quiet(engine, [claude]);
    expect(engine.listRuns(claude)).toHaveLength(1);
  });

  it("sends the full message again on Try again, Continue after Stop, and restart during a turn", async () => {
    const body = "Do not touch the database.\nKeep the existing tests.";
    const sorted = (eng: CapsuleEngine, id: string) => eng.listRuns(id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    // Retry after a failed turn keeps every line of the unanswered tag.
    {
      const { engine, channel, claude, say } = await open();
      await say(`@claude change the address form\n[fail]\n${body}`);
      await vi.waitFor(() => expect(engine.listChannels()[0]!.stalled).toEqual(["claude"]), { timeout: 15_000 });
      await engine.updateChannel(channel.id, { type: "retry" });
      await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(2), { timeout: 15_000 });
      await quiet(engine, [claude]);
      const retried = sorted(engine, claude)[1]!;
      expect(retried.prompt).toContain("Do not touch the database.");
      expect(retried.prompt).toContain("Keep the existing tests.");
      expect(retried.prompt).not.toContain("already read");
    }

    // Stop during a turn, then Continue, keeps every line.
    {
      const { engine, channel, claude, say } = await open();
      await say(`@claude [long] change the address form\n${body}`);
      await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
      await engine.updateChannel(channel.id, { type: "stop" });
      await quiet(engine, [claude]);
      await engine.updateChannel(channel.id, { type: "continue" });
      await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(2), { timeout: 15_000 });
      await quiet(engine, [claude]);
      const resumed = sorted(engine, claude)[1]!;
      expect(resumed.prompt).toContain("Do not touch the database.");
      expect(resumed.prompt).toContain("Keep the existing tests.");
      expect(resumed.prompt).not.toContain("already read");
    }

    // Restart during a turn (auto-continue off, then Continue) keeps every line.
    {
      const { engine, channel, claude, say, reopen } = await open();
      await say(`@claude [long] change the address form\n${body}`);
      await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
      const next = await reopen();
      await quiet(next, [claude]);
      await next.updateChannel(channel.id, { type: "continue" });
      await vi.waitFor(() => expect(next.listRuns(claude)).toHaveLength(2), { timeout: 15_000 });
      await quiet(next, [claude]);
      const resumed = sorted(next, claude)[1]!;
      expect(resumed.prompt).toContain("Do not touch the database.");
      expect(resumed.prompt).toContain("Keep the existing tests.");
      expect(resumed.prompt).not.toContain("already read");
    }

    // Restart during a turn (auto-continue on) keeps every line.
    {
      const { dir, repository } = repositoryFixture("capsule-channels-full-restart-");
      let current = engineIn(dir);
      await current.start();
      await current.updateSettings({ continueAfterRestart: true });
      const site = current.createProject({ name: "Site", workingDirectory: repository });
      const { channel } = await current.createChannel({ name: "launch", topic: "Ship", members: [{ projectId: site.id, harnessId: "claude" }] });
      const claude = channel.members[0]!.sessionId;
      await current.updateChannel(channel.id, { type: "post", text: `@claude [long] change the address form\n${body}` });
      await vi.waitFor(() => expect(current.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
      const session = current.repos.getSession(claude)!;
      current.repos.updateSession({ ...session, harnessState: "running", openclawSessionKey: `direct:claude:${claude}` });
      await current.stop();
      current = engineIn(dir);
      await current.start();
      await vi.waitFor(() => expect(current.listRuns(claude)).toHaveLength(2), { timeout: 15_000 });
      await quiet(current, [claude]);
      const continued = sorted(current, claude)[1]!;
      expect(continued.prompt).toContain("Do not touch the database.");
      expect(continued.prompt).toContain("Keep the existing tests.");
      expect(continued.prompt).not.toContain("already read");
    }
  });

  it("gives an agent added later its own name, not the tasks and words of one that was removed", async () => {
    const { engine, api, channel, claude, codex, say, posts } = await open();
    await say("@codex add the endpoint", { task: true });
    const task = posts()[0]!;
    await quiet(engine, [claude, codex]);
    await engine.callTeamTool(codex, "channel_post", { text: "The endpoint needs a token" });
    await engine.updateChannel(channel.id, { type: "remove", name: "codex" });
    const { channel: now } = await engine.updateChannel(channel.id, { type: "add", member: { projectId: api.id, harnessId: "codex" } });
    const added = now.members.at(-1)!;
    expect(added.sessionId).not.toBe(codex);
    expect(added.name).toBe("codex-2");
    expect(engine.repos.getSession(added.sessionId)?.title).toBe("#launch · codex-2");
    expect(await engine.callTeamTool(added.sessionId, "channel_post", { text: "Done", finish_task: task.seq })).toMatchObject({ ok: false });
    expect(engine.readChannel(channel.id).tasks[0]!.task).toEqual({ state: "open", owner: "codex" });
    await say("Any progress?", { replyTo: task.seq });
    await quiet(engine, [added.sessionId]);
    expect(engine.listRuns(added.sessionId)).toHaveLength(0);
    // A name nobody has used in the channel is free again.
    await engine.updateChannel(channel.id, { type: "remove", name: "claude" });
    const again = await engine.updateChannel(channel.id, { type: "add", member: { projectId: api.id, harnessId: "claude" } });
    expect(again.channel.members.at(-1)!.name).toBe("claude");
  });

  it("reserves authors, recipients and task owners beyond the latest 500 messages in this channel only", async () => {
    const { engine, channel, site, api } = await open();
    const note = { teamId: channel.id, from: "you", text: "Note", mentions: [], createdAt: new Date().toISOString() };
    engine.repos.appendTeamMessage({ ...note, from: "codex-2" });
    engine.repos.appendTeamMessage({ ...note, mentions: ["codex-3"] });
    engine.repos.appendTeamMessage({ ...note, task: { owner: "codex-4", state: "done" } });
    for (let i = 0; i < 501; i++) engine.repos.appendTeamMessage(note);
    const member = { projectId: site.id, harnessId: "codex" } as const;
    const other = await engine.createChannel({ name: "other", topic: "", members: [member] });
    expect(other.channel.members[0]!.name).toBe("codex");
    const added = await engine.updateChannel(channel.id, { type: "add", member: { ...member, projectId: api.id } });
    expect(added.channel.members.at(-1)!.name).toBe("codex-5");
  });

  it("counts what the person has not seen, and forgets it once they have", async () => {
    const { engine, channel, claude } = await open();
    await engine.callTeamTool(claude, "channel_post", { text: "The page is up" });
    await engine.callTeamTool(claude, "channel_post", { text: "@you is the title right?" });
    expect(engine.listChannels()[0]).toMatchObject({ unread: 2, asked: 1 });
    expect(await engine.updateChannel(channel.id, { type: "seen" })).toMatchObject({ unread: 0, asked: 0 });
  });

  it("keeps a question unread when the person writes elsewhere in the channel", async () => {
    const { engine, channel, claude, say, posts } = await open();
    await say("Notes on the title");
    await engine.updateChannel(channel.id, { type: "seen" });
    await engine.callTeamTool(claude, "channel_post", { text: "@you is the title right?", reply_to: posts()[0]!.seq });
    await say("Something else");
    expect(engine.listChannels()[0]).toMatchObject({ unread: 1, asked: 1 });
    expect(await engine.updateChannel(channel.id, { type: "seen" })).toMatchObject({ unread: 0, asked: 0 });
    // The person's own message is never news to them.
    await say("And another thing");
    expect(engine.listChannels()[0]).toMatchObject({ unread: 0, asked: 0 });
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

  it("keeps a waiting tag when a busy agent reads the channel, and sends only its number and one line", async () => {
    const { engine, claude, codex, say, posts, thread } = await open();
    await say("@claude [long] draft the page");
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude you are needed here\nSecond line details that must not repeat");
    const asked = posts().at(-1)!;
    const read = await engine.callTeamTool(claude, "channel_read", {});
    expect(read.ok).toBe(true);
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    await vi.waitFor(() => expect(thread(asked.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    expect(thread(asked.seq)[1]).toMatchObject({ from: "claude", thread: asked.seq });
    const runs = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    expect(runs).toHaveLength(2);
    expect(runs[1]!.prompt).toContain(`message ${asked.seq}`);
    expect(runs[1]!.prompt).toContain("@claude you are needed here");
    expect(runs[1]!.prompt).not.toContain("Second line details that must not repeat");
  });

  it("still answers a tag when the agent posts in another thread", async () => {
    const { engine, claude, codex, say, posts, thread } = await open();
    await say("@claude [long] work on thread one");
    const first = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude [long] check the build");
    const second = posts().at(-1)!;
    await engine.callTeamTool(claude, "channel_post", { reply_to: first.seq, text: "Progress on thread one" });
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(2), { timeout: 20_000 });
    const secondRun = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    await vi.waitFor(() => expect(engine.repos.getRun(secondRun.id)?.status).toBe("running"), { timeout: 15_000 });
    await engine.callTeamTool(claude, "channel_post", { reply_to: first.seq, text: "Another note in thread one" });
    await quiet(engine, [claude, codex]);
    expect(thread(second.seq)).toHaveLength(2);
    expect(thread(second.seq)[1]).toMatchObject({ from: "claude", thread: second.seq });
  });

  it("answers two waiting tags in two threads distinctly from one turn, and flags missing answers when neither is posted", async () => {
    const { engine, claude, codex, say, posts, thread } = await open();
    await engine.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude [long] which port?");
    const first = posts().at(-1)!;
    await say("@claude which database?");
    const second = posts().at(-1)!;
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    const queuedPrompt = engine.getFollowUps(claude).queue[0]!.content;
    expect(queuedPrompt).toContain("which port?");
    expect(queuedPrompt).toContain("which database?");
    expect(queuedPrompt).toContain("reply_to");
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(2), { timeout: 20_000 });
    const batched = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    await vi.waitFor(() => expect(engine.repos.getRun(batched.id)?.status).toBe("running"), { timeout: 15_000 });
    await engine.callTeamTool(claude, "channel_post", { reply_to: first.seq, text: "Port 8080." });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(2);
    expect(thread(first.seq)).toHaveLength(2);
    expect(thread(first.seq)[1]).toMatchObject({ from: "claude", thread: first.seq, text: "Port 8080." });
    expect(thread(second.seq)).toHaveLength(2);
    expect(thread(second.seq)[1]).toMatchObject({ from: "claude", thread: second.seq });
    expect(thread(second.seq)[1]!.text).not.toBe("Port 8080.");

    // When a batched wake ends with 2+ threads still unanswered, keep missing answers visible instead of copying one reply to all.
    await engine.sendMessage({ sessionId: claude, content: "Own work again [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude).filter((r) => r.status === "running")).toHaveLength(1), { timeout: 15_000 });
    const before = engine.listRuns(claude).length;
    await say("@claude check auth");
    const third = posts().at(-1)!;
    await say("@claude check billing");
    const fourth = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(before + 1), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(before + 1);
    expect(thread(third.seq)[1]).toMatchObject({ from: "capsule", thread: third.seq, text: expect.stringContaining("without answering") });
    expect(thread(fourth.seq)[1]).toMatchObject({ from: "capsule", thread: fourth.seq, text: expect.stringContaining("without answering") });
  });

  it("delivers all 41 queued tags in one wake without dropping or stranding any", async () => {
    const { engine, channel, claude, codex, say } = await open();
    await engine.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    for (let index = 1; index <= 41; index += 1) await say(`@claude tag-${String(index).padStart(2, "0")}`);
    const queued = engine.getFollowUps(claude).queue;
    expect(queued).toHaveLength(1);
    expect(queued[0]!.content).toContain("tag-01");
    expect(queued[0]!.content).toContain("tag-41");
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(2), { timeout: 20_000 });
    const wakeRun = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    expect(wakeRun.prompt).toContain("tag-01");
    expect(wakeRun.prompt).toContain("tag-41");
    await quiet(engine, [claude, codex]);
    const member = engine.listChannels().find((view) => view.channel.id === channel.id)!.channel.members.find((m) => m.sessionId === claude)!;
    expect(member.waiting).toBeUndefined();
  });

  it("recovers unanswered tags once on Continue after a failed or usage-limited wake, and skips answered threads after Stop", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    // 1) Continue retries the full prompt after a transient failure.
    await say("@claude recover after failure\nTrigger first failure [fail once]");
    const failedPost = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("failed"), { timeout: 15_000 });
    expect(thread(failedPost.seq).at(-1)).toMatchObject({ from: "capsule", text: expect.stringContaining("stopped before finishing") });
    await engine.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(thread(failedPost.seq).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(2);
    // A second Continue does not send the recovered tag again.
    await engine.updateChannel(channel.id, { type: "continue" });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(2);

    // 2) Actual wake hits a usage limit; Continue recovers once.
    await say("@claude [long] recover after limit");
    const limitedPost = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(3), { timeout: 15_000 });
    const limitedRun = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[2]!;
    await vi.waitFor(() => expect(engine.repos.getRun(limitedRun.id)?.status).toBe("running"), { timeout: 15_000 });
    const hit = { ...engine.repos.getRun(limitedRun.id)!, status: "failed" as const, error: "You have hit your usage limit. Resets in 2 hours.", completedAt: new Date().toISOString() };
    engine.repos.updateRun(hit);
    engine.events.emit("run", hit);
    await engine.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(thread(limitedPost.seq).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    const afterLimit = engine.listRuns(claude).length;
    await engine.updateChannel(channel.id, { type: "continue" });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(afterLimit);

    // 3) Batched wake: agent answers 1 of 2 threads before Stop; Continue retries only the unanswered thread.
    await engine.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude).filter((r) => r.status === "running")).toHaveLength(1), { timeout: 15_000 });
    const beforeBatch = engine.listRuns(claude).length;
    await say("@claude [long] check auth");
    const authPost = posts().at(-1)!;
    await say("@claude check billing");
    const billingPost = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(beforeBatch + 1), { timeout: 20_000 });
    const batchRun = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
    await vi.waitFor(() => expect(engine.repos.getRun(batchRun.id)?.status).toBe("running"), { timeout: 15_000 });
    await engine.callTeamTool(claude, "channel_post", { reply_to: authPost.seq, text: "Auth uses Ed25519." });
    await engine.updateChannel(channel.id, { type: "stop" });
    await quiet(engine, [claude, codex]);
    expect(thread(authPost.seq)).toHaveLength(2);
    expect(thread(billingPost.seq).at(-1)).toMatchObject({ from: "capsule", text: "@claude was stopped before finishing." });
    await engine.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(thread(billingPost.seq).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    const resumedRun = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
    expect(resumedRun.prompt).toContain("check billing");
    expect(resumedRun.prompt).not.toContain("check auth");
    expect(thread(authPost.seq)).toHaveLength(2);
  });

  it("settles a waiting tag when answered in that thread or finished as a task during the running turn", async () => {
    const { engine, claude, codex, say, posts } = await open();
    await engine.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude quick question");
    const first = posts().at(-1)!;
    await say("@claude ship the fix", { task: true });
    const task = posts().at(-1)!;
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    await engine.callTeamTool(claude, "channel_post", { reply_to: first.seq, text: "Quick answer" });
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    expect(engine.getFollowUps(claude).queue[0]!.content).not.toContain("quick question");
    expect(engine.getFollowUps(claude).queue[0]!.content).toContain("ship the fix");
    await engine.callTeamTool(claude, "channel_post", { text: "Shipped.", finish_task: task.seq });
    expect(engine.getFollowUps(claude).queue).toHaveLength(0);
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(claude)).toHaveLength(1);
  });

  it("keeps a tag from another agent across channel_read, and drops it if answered during the turn", async () => {
    const { engine, claude, codex, posts, thread } = await open();
    await engine.sendMessage({ sessionId: codex, content: "Busy [long]" });
    await vi.waitFor(() => expect(engine.listRuns(codex)[0]?.status).toBe("running"), { timeout: 15_000 });
    await engine.callTeamTool(claude, "channel_post", { text: "@codex review this\nLong detail line" });
    const asked = posts().at(-1)!;
    await engine.callTeamTool(codex, "channel_read", {});
    expect(engine.getFollowUps(codex).queue).toHaveLength(1);
    await vi.waitFor(() => expect(thread(asked.seq).some((m) => m.from === "codex")).toBe(true), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    const runs = engine.listRuns(codex).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    expect(runs).toHaveLength(2);
    expect(runs[1]!.prompt).toContain(`message ${asked.seq}`);
    expect(runs[1]!.prompt).not.toContain("Long detail line");

    await engine.sendMessage({ sessionId: codex, content: "Busy again [long]" });
    await vi.waitFor(() => expect(engine.listRuns(codex).filter((r) => r.status === "running")).toHaveLength(1), { timeout: 15_000 });
    const before = engine.listRuns(codex).length;
    await engine.callTeamTool(claude, "channel_post", { text: "@codex quick check" });
    const quick = posts().at(-1)!;
    await engine.callTeamTool(codex, "channel_post", { reply_to: quick.seq, text: "Looks good" });
    expect(engine.getFollowUps(codex).queue).toHaveLength(0);
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(codex)).toHaveLength(before);
  });

  it("keeps a waiting tag across restart, failure and usage limit, and drops it when the person removes it", async () => {
    const { engine, channel, claude, codex, say, posts, reopen } = await open();
    // Restart while a tag is waiting in the queue: delivered once, never lost or duplicated.
    await say("@claude survive restart");
    const first = posts().at(-1)!;
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    const next = await reopen();
    await vi.waitFor(() => expect(next.readChannelThread(channel.id, first.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(next, [claude, codex]);
    expect(next.listRuns(claude)).toHaveLength(1);

    // Failed turn while a tag is waiting: tag survives and runs on Continue.
    const { run: failing } = await next.sendMessage({ sessionId: claude, content: "Break [fail]" });
    await next.updateChannel(channel.id, { type: "post", text: "@claude survive failure" });
    const second = next.readChannel(channel.id).posts.at(-1)!;
    await vi.waitFor(() => expect(next.repos.getRun(failing.id)?.status).toBe("failed"), { timeout: 15_000 });
    expect(next.getFollowUps(claude).queue).toHaveLength(1);
    expect(next.getFollowUps(claude).held).toContain("failed");
    await next.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(next.readChannelThread(channel.id, second.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(next, [claude, codex]);

    // Usage limit while a tag is waiting: tag survives held and runs on Continue.
    const { run: limited } = await next.sendMessage({ sessionId: claude, content: "Work [long]" });
    await vi.waitFor(() => expect(next.repos.getRun(limited.id)?.status).toBe("running"), { timeout: 15_000 });
    await next.updateChannel(channel.id, { type: "post", text: "@claude survive limit" });
    const third = next.readChannel(channel.id).posts.at(-1)!;
    const hit = { ...next.repos.getRun(limited.id)!, status: "failed" as const, error: "You have hit your usage limit. Resets in 2 hours.", completedAt: new Date().toISOString() };
    next.repos.updateRun(hit);
    next.events.emit("run", hit);
    expect(next.getFollowUps(claude).queue).toHaveLength(1);
    expect(next.getFollowUps(claude).held).toContain("usage limit");
    await next.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(next.readChannelThread(channel.id, third.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(next, [claude, codex]);

    // Removing the queued wake settles the tag so it does not return on the next tag.
    await next.sendMessage({ sessionId: claude, content: "Busy [long]" });
    await vi.waitFor(() => expect(next.listRuns(claude).filter((r) => r.status === "running")).toHaveLength(1), { timeout: 15_000 });
    const before = next.listRuns(claude).length;
    await next.updateChannel(channel.id, { type: "post", text: "@claude cancel this" });
    const queued = next.getFollowUps(claude).queue[0]!;
    next.updateFollowUps(claude, { type: "remove", id: queued.id });
    await quiet(next, [claude, codex]);
    expect(next.listRuns(claude)).toHaveLength(before);
    await next.updateChannel(channel.id, { type: "post", text: "@claude fresh ask" });
    const fresh = next.readChannel(channel.id).posts.at(-1)!;
    await vi.waitFor(() => expect(next.readChannelThread(channel.id, fresh.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(next, [claude, codex]);
    const latestRun = next.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
    expect(latestRun.prompt).toContain("fresh ask");
    expect(latestRun.prompt).not.toContain("cancel this");
  });

  it("keeps a read waiting tag across Stop and Continue, and compacts it after a thread read", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    await engine.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude check after stop\nExtra detail line");
    const asked = posts().at(-1)!;
    await engine.callTeamTool(claude, "channel_read", { thread: asked.seq });
    expect(engine.getFollowUps(claude).queue).toHaveLength(1);
    expect(engine.getFollowUps(claude).queue[0]!.content).toContain(`message ${asked.seq}, already read`);
    expect(engine.getFollowUps(claude).queue[0]!.content).not.toContain("Extra detail line");
    await engine.updateChannel(channel.id, { type: "stop" });
    await quiet(engine, [claude, codex]);
    await engine.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(thread(asked.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    expect(thread(asked.seq)[1]).toMatchObject({ from: "claude", thread: asked.seq });
  });

  it("recovers only the unanswered thread on Continue after an active-turn restart with auto-continue off", async () => {
    const { engine, channel, claude, codex, say, posts, reopen } = await open();
    await engine.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(engine.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await say("@claude [long] check auth");
    const authPost = posts().at(-1)!;
    await say("@claude check billing");
    const billingPost = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(claude)).toHaveLength(2), { timeout: 20_000 });
    const batchRun = engine.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    await vi.waitFor(() => expect(engine.repos.getRun(batchRun.id)?.status).toBe("running"), { timeout: 15_000 });
    await engine.callTeamTool(claude, "channel_post", { reply_to: authPost.seq, text: "Auth uses Ed25519." });

    // Quit mid-turn with continueAfterRestart off: no auto-run, only billing marked interrupted.
    const next = await reopen();
    await quiet(next, [claude, codex]);
    expect(next.listRuns(claude)).toHaveLength(2);
    expect(next.readChannelThread(channel.id, authPost.seq)).toHaveLength(2);
    expect(next.readChannelThread(channel.id, billingPost.seq).at(-1)).toMatchObject({ from: "capsule", text: expect.stringContaining("interrupted") });

    // Continue recovers only billing once, without repeating auth.
    await next.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(next.readChannelThread(channel.id, billingPost.seq).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(next, [claude, codex]);
    expect(next.listRuns(claude)).toHaveLength(3);
    const resumed = next.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[2]!;
    expect(resumed.prompt).toContain("check billing");
    expect(resumed.prompt).not.toContain("check auth");
    expect(next.readChannelThread(channel.id, authPost.seq)).toHaveLength(2);

    // A second Continue does not send billing again.
    await next.updateChannel(channel.id, { type: "continue" });
    await quiet(next, [claude, codex]);
    expect(next.listRuns(claude)).toHaveLength(3);
  });

  it("auto-continues only the unanswered thread after an active-turn restart without looping on a second quit, and respects the 20-turn limit", async () => {
    const { dir, repository } = repositoryFixture("capsule-channels-restart-");
    let current = engineIn(dir);
    await current.start();
    await current.updateSettings({ continueAfterRestart: true });
    const site = current.createProject({ name: "Site", workingDirectory: repository });
    const api = current.createProject({ name: "Service" });
    const { channel } = await current.createChannel({ name: "launch", topic: "Ship", members: [{ projectId: site.id, harnessId: "claude" }, { projectId: api.id, harnessId: "codex" }] });
    const [claude, codex] = channel.members.map((member) => member.sessionId) as [string, string];
    const reopen = async () => {
      // Real channel members always run on the direct route; mark active mock runs direct before quit so restart continuation exercises the real direct path.
      for (const run of current.repos.listActiveRuns()) {
        const session = current.repos.getSession(run.sessionId);
        if (session) current.repos.updateSession({ ...session, harnessState: "running", openclawSessionKey: `direct:${session.harnessId ?? "claude"}:${session.id}` });
      }
      await current.stop();
      current = engineIn(dir);
      await current.start();
      return current;
    };

    await current.sendMessage({ sessionId: claude, content: "Own work [long]" });
    await vi.waitFor(() => expect(current.listRuns(claude)[0]?.status).toBe("running"), { timeout: 15_000 });
    await current.updateChannel(channel.id, { type: "post", text: "@claude [long] check auth" });
    const authPost = current.readChannel(channel.id).posts.at(-1)!;
    await current.updateChannel(channel.id, { type: "post", text: "@claude check billing" });
    const billingPost = current.readChannel(channel.id).posts.at(-1)!;
    await vi.waitFor(() => expect(current.listRuns(claude)).toHaveLength(2), { timeout: 20_000 });
    const batchRun = current.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    await vi.waitFor(() => expect(current.repos.getRun(batchRun.id)?.status).toBe("running"), { timeout: 15_000 });
    await current.callTeamTool(claude, "channel_post", { reply_to: authPost.seq, text: "Auth uses Ed25519." });

    // Restart 1 with continueAfterRestart on: auto-continues only billing and posts its answer in billing's thread.
    await reopen();
    await vi.waitFor(() => expect(current.readChannelThread(channel.id, billingPost.seq).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(current, [claude, codex]);
    expect(current.listRuns(claude)).toHaveLength(3);
    const continued = current.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[2]!;
    expect(continued.prompt.startsWith("New in the channel #launch:")).toBe(true);
    expect(continued.prompt).toContain("check billing");
    expect(continued.prompt).not.toContain("check auth");
    expect(current.readChannelThread(channel.id, authPost.seq)).toHaveLength(2);

    // Second restart during an auto-continued turn must not loop; manual Continue still recovers once.
    await current.updateChannel(channel.id, { type: "post", text: "@claude [long] double quit test" });
    const loopPost = current.readChannel(channel.id).posts.at(-1)!;
    await vi.waitFor(() => expect(current.listRuns(claude)).toHaveLength(4), { timeout: 15_000 });
    const firstLoopRun = current.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[3]!;
    await vi.waitFor(() => expect(current.repos.getRun(firstLoopRun.id)?.status).toBe("running"), { timeout: 15_000 });
    await reopen();
    await vi.waitFor(() => expect(current.listRuns(claude)).toHaveLength(5), { timeout: 15_000 });
    const secondLoopRun = current.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[4]!;
    await vi.waitFor(() => expect(current.repos.getRun(secondLoopRun.id)?.status).toBe("running"), { timeout: 15_000 });
    await reopen();
    await quiet(current, [claude, codex]);
    expect(current.listRuns(claude)).toHaveLength(5);
    expect(current.readChannelThread(channel.id, loopPost.seq).at(-1)).toMatchObject({ from: "capsule", text: expect.stringContaining("interrupted") });
    await current.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(current.readChannelThread(channel.id, loopPost.seq).at(-1)?.from).toBe("claude"), { timeout: 20_000 });
    await quiet(current, [claude, codex]);
    expect(current.listRuns(claude)).toHaveLength(6);

    // Respects the 20-turn limit: a paused channel at TEAM_WAKE_LIMIT does not auto-continue a real unanswered tag on restart, and manual Continue recovers it once.
    await current.updateChannel(channel.id, { type: "post", text: "@codex [long] paused at limit" });
    const pausedPost = current.readChannel(channel.id).posts.at(-1)!;
    await vi.waitFor(() => expect(current.listRuns(codex)).toHaveLength(1), { timeout: 15_000 });
    const pausedRun = current.listRuns(codex)[0]!;
    await vi.waitFor(() => expect(current.repos.getRun(pausedRun.id)?.status).toBe("running"), { timeout: 15_000 });
    const latestChannel = current.listChannels().find((view) => view.channel.id === channel.id)!.channel;
    current.repos.saveTeam({ ...latestChannel, wakes: TEAM_WAKE_LIMIT, paused: "The agents here started 20 turns on their own and now wait for the person." });
    await reopen();
    await quiet(current, [claude, codex]);
    expect(current.listRuns(codex)).toHaveLength(1);
    expect(current.readChannelThread(channel.id, pausedPost.seq).at(-1)).toMatchObject({ from: "capsule", text: expect.stringContaining("interrupted") });
    await current.updateChannel(channel.id, { type: "continue" });
    await vi.waitFor(() => expect(current.readChannelThread(channel.id, pausedPost.seq).at(-1)?.from).toBe("codex"), { timeout: 20_000 });
    await quiet(current, [claude, codex]);
    expect(current.listRuns(codex)).toHaveLength(2);
    await current.updateChannel(channel.id, { type: "continue" });
    await quiet(current, [claude, codex]);
    expect(current.listRuns(codex)).toHaveLength(2);
  });

  it("reminds an agent only of its own open tasks, lets owner or asker finish in one channel_post, and refuses invalid finishes", async () => {
    const { engine, site, channel, claude, codex, say, posts, thread, reopen } = await open();
    const added = await engine.updateChannel(channel.id, { type: "add", member: { projectId: site.id, harnessId: "grok" } });
    const grok = added.channel.members.find((m) => m.name === "grok")!.sessionId;

    // No open tasks -> no reminder line.
    await say("@codex quick check");
    await vi.waitFor(() => expect(engine.listRuns(codex)).toHaveLength(1), { timeout: 15_000 });
    expect(engine.listRuns(codex)[0]!.prompt).not.toContain("Your open task");
    await quiet(engine, [claude, codex, grok]);

    // Claude asks Codex for a task; Person asks Claude for a task.
    await engine.callTeamTool(claude, "channel_post", { text: "@codex add the endpoint", task: true });
    const codexTask = posts().at(-1)!;
    await vi.waitFor(() => expect(engine.listRuns(codex)).toHaveLength(2), { timeout: 15_000 });
    const codexTurn = engine.listRuns(codex).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    expect(codexTurn.prompt).toContain(`Your open task: #${codexTask.seq}.`);
    await quiet(engine, [claude, codex, grok]);

    // Never guess done from wording alone.
    await engine.callTeamTool(codex, "channel_post", { reply_to: codexTask.seq, text: "Done! Everything is finished and tests pass." });
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === codexTask.seq)?.task?.state).toBe("open");

    // Refusals: third agent, empty result, non-existent task, both task + finish_task, wrong thread, and removed channel_finish_task.
    const beforeThread = thread(codexTask.seq).length;
    expect(await engine.callTeamTool(grok, "channel_post", { text: "Done", finish_task: codexTask.seq })).toMatchObject({ ok: false, detail: expect.stringContaining("@codex's to finish") });
    expect(await engine.callTeamTool(codex, "channel_post", { text: "   ", finish_task: codexTask.seq })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Done", finish_task: 9999 })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Done", task: true, finish_task: codexTask.seq })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Done", reply_to: posts()[0]!.seq, finish_task: codexTask.seq })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(codex, "channel_finish_task", { task: codexTask.seq, result: "Done" })).toMatchObject({ ok: false, detail: expect.stringContaining("No such tool") });
    expect(thread(codexTask.seq)).toHaveLength(beforeThread);
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === codexTask.seq)?.task?.state).toBe("open");

    // Asker (claude) can finish the task it asked codex for in one channel_post, keeping codex as owner.
    expect(await engine.callTeamTool(claude, "channel_post", { text: "Verified endpoint and tests.", finish_task: codexTask.seq })).toMatchObject({ ok: true });
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === codexTask.seq)?.task).toEqual({ state: "done", owner: "codex", result: "Verified endpoint and tests." });
    expect(thread(codexTask.seq).at(-1)).toMatchObject({ from: "claude", text: "Verified endpoint and tests.", thread: codexTask.seq });
    // Already done -> refused, no extra post.
    const afterDone = thread(codexTask.seq).length;
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Again", finish_task: codexTask.seq })).toMatchObject({ ok: false, detail: expect.stringContaining("already done") });
    expect(thread(codexTask.seq)).toHaveLength(afterDone);

    // Person creates a task for claude -> codex (neither owner nor asker) is refused; claude finishes in one step; person can reopen and old tasks survive restart.
    await say("@claude write the guide", { task: true });
    const claudeTask = posts().at(-1)!;
    await quiet(engine, [claude, codex, grok]);
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Done", finish_task: claudeTask.seq })).toMatchObject({ ok: false, detail: expect.stringContaining("@claude's to finish") });
    expect(await engine.callTeamTool(claude, "channel_post", { text: "Guide updated.", finish_task: claudeTask.seq })).toMatchObject({ ok: true });
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === claudeTask.seq)?.task).toEqual({ state: "done", owner: "claude", result: "Guide updated." });
    // Person reopens the task, restarts Capsule, and the reopened task still opens and reminds claude on its next turn.
    await engine.updateChannel(channel.id, { type: "task", seq: claudeTask.seq, state: "open" });
    const next = await reopen();
    expect(next.readChannel(channel.id).tasks.find((item) => item.seq === claudeTask.seq)?.task?.state).toBe("open");
    const beforeReopenRuns = next.listRuns(claude).length;
    await next.updateChannel(channel.id, { type: "post", text: "@claude check typo" });
    await vi.waitFor(() => expect(next.listRuns(claude)).toHaveLength(beforeReopenRuns + 1), { timeout: 15_000 });
    await quiet(next, [claude, codex, grok]);
    const lastClaudeRun = next.listRuns(claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
    expect(lastClaudeRun.prompt).toContain(`Your open task: #${claudeTask.seq}.`);
    // Does not remind codex of claude's open task.
    const beforeCodexRuns = next.listRuns(codex).length;
    await next.updateChannel(channel.id, { type: "post", text: "@codex status?" });
    await vi.waitFor(() => expect(next.listRuns(codex)).toHaveLength(beforeCodexRuns + 1), { timeout: 15_000 });
    await quiet(next, [claude, codex, grok]);
    const lastCodexRun = next.listRuns(codex).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
    expect(lastCodexRun.prompt).not.toContain("Your open task");
  });

  it("refuses agents finishing an ownerless person task without changing the task or thread", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    await say("Clean up the docs");
    const ownerless = posts().at(-1)!;
    await engine.updateChannel(channel.id, { type: "task", seq: ownerless.seq, state: "open" });
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === ownerless.seq)?.task).toEqual({ state: "open" });
    expect(await engine.callTeamTool(claude, "channel_post", { text: "Done", finish_task: ownerless.seq })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(codex, "channel_post", { text: "Done", finish_task: ownerless.seq })).toMatchObject({ ok: false });
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === ownerless.seq)?.task).toEqual({ state: "open" });
    expect(thread(ownerless.seq)).toHaveLength(1);
    await engine.updateChannel(channel.id, { type: "task", seq: ownerless.seq, state: "done" });
    expect(engine.readChannel(channel.id).tasks.find((item) => item.seq === ownerless.seq)?.task?.state).toBe("done");
  });

  it("refreshes queued task reminders on person close/reopen and asker finish without dropping tags or starting extra turns", async () => {
    const { engine, channel, claude, codex, say, posts, thread } = await open();
    await engine.callTeamTool(claude, "channel_post", { text: "@codex task A", task: true });
    const taskA = posts().at(-1)!;
    await say("@codex task B", { task: true });
    const taskB = posts().at(-1)!;
    await quiet(engine, [claude, codex]);

    const busy = await engine.sendMessage({ sessionId: codex, content: "Busy [long]" });
    await vi.waitFor(() => expect(engine.repos.getRun(busy.run.id)?.status).toBe("running"), { timeout: 15_000 });
    const beforeWakeRuns = engine.listRuns(codex).length;
    await say("@codex check logs");
    const unrelated = posts().at(-1)!;
    expect(engine.getFollowUps(codex).queue).toHaveLength(1);
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain(`Your open tasks: #${taskA.seq}, #${taskB.seq}.`);

    // Person closes taskB -> queued reminder drops #taskB without dropping check logs.
    await engine.updateChannel(channel.id, { type: "task", seq: taskB.seq, state: "done" });
    expect(engine.getFollowUps(codex).queue).toHaveLength(1);
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain("check logs");
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain(`Your open task: #${taskA.seq}.`);
    expect(engine.getFollowUps(codex).queue[0]!.content).not.toContain(`#${taskB.seq}`);

    // Person reopens taskB -> queued reminder includes both again.
    await engine.updateChannel(channel.id, { type: "task", seq: taskB.seq, state: "open" });
    expect(engine.getFollowUps(codex).queue).toHaveLength(1);
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain(`Your open tasks: #${taskA.seq}, #${taskB.seq}.`);

    // Asking agent (claude) finishes taskA -> codex's queued reminder drops #taskA without dropping check logs or starting extra turns.
    expect(await engine.callTeamTool(claude, "channel_post", { text: "Verified A.", finish_task: taskA.seq })).toMatchObject({ ok: true });
    expect(engine.getFollowUps(codex).queue).toHaveLength(1);
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain("check logs");
    expect(engine.getFollowUps(codex).queue[0]!.content).toContain(`Your open task: #${taskB.seq}.`);
    expect(engine.getFollowUps(codex).queue[0]!.content).not.toContain(`#${taskA.seq}`);

    // Busy turn ends -> exactly one wake turn runs with the updated reminder and answers check logs.
    await vi.waitFor(() => expect(thread(unrelated.seq)).toHaveLength(2), { timeout: 20_000 });
    await quiet(engine, [claude, codex]);
    expect(engine.listRuns(codex)).toHaveLength(beforeWakeRuns + 1);
    const wakeRun = engine.listRuns(codex).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
    expect(wakeRun.prompt).toContain("check logs");
    expect(wakeRun.prompt).toContain(`Your open task: #${taskB.seq}.`);
    expect(wakeRun.prompt).not.toContain(`#${taskA.seq}`);
  });
});
