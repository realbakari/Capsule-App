import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DirectAcpHost, DirectAcpSession } from "@capsule/acp";
import type { ChannelOp, Run, Session } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";
import { isGiven } from "./given.js";
import { agentDirectory, engineIn, repositoryFixture, useScriptedAgent } from "./test-fixture.js";

interface DirectFixture {
  dir: string;
  engine: CapsuleEngine;
  channelId: string;
  claude: string;
  codex: string;
  grok: string;
  say: (text: string, more?: Partial<Extract<ChannelOp, { type: "post" }>>) => ReturnType<CapsuleEngine["updateChannel"]>;
  posts: () => ReturnType<CapsuleEngine["readChannel"]>["posts"];
  thread: (root: number) => ReturnType<CapsuleEngine["readChannelThread"]>;
  attachBusy: (
    sessionId: string,
    prompt: string,
    options?: { canSteer?: boolean; emitSteers?: boolean; steerImpl?: (text: string) => Promise<void> },
  ) => {
    run: Run;
    key: string;
    taken: string[];
    unread: string[];
    markRead: (text?: string) => void;
    emitUnread: (texts: readonly string[]) => void;
    finish: (status?: Run["status"], reply?: string, error?: string) => Promise<void>;
  };
  reopen: (settings?: { continueAfterRestart?: boolean }) => Promise<CapsuleEngine>;
}

/** A channel on a non-mock engine with direct sessions wired through the real DirectAcpHost. */
async function openDirect(): Promise<DirectFixture> {
  const { dir, repository } = repositoryFixture("capsule-channel-steer-");
  const engine = engineIn(dir);
  await engine.start();
  const site = engine.createProject({ name: "Site", workingDirectory: repository });
  const { channel } = await engine.createChannel({
    name: "launch",
    topic: "Ship",
    members: [
      { projectId: site.id, harnessId: "claude" },
      { projectId: site.id, harnessId: "codex" },
      { projectId: site.id, harnessId: "grok" },
    ],
  });
  const [claude, codex, grok] = channel.members.map((member) => member.sessionId) as [string, string, string];
  const internal = engine as unknown as {
    usingMock: boolean;
    direct: DirectAcpHost;
    bindAcpReplies(): void;
  };
  internal.usingMock = false;
  internal.bindAcpReplies();

  const attachBusy: DirectFixture["attachBusy"] = (sessionId, prompt, options = {}) => {
    const canSteer = options.canSteer ?? true;
    const emitSteers = options.emitSteers ?? true;
    const current = engine.repos.getSession(sessionId)!;
    const key = `direct:${current.harnessId ?? "claude"}:${sessionId}`;
    engine.repos.updateSession({ ...current, openclawSessionKey: key, harnessState: "running" });

    const createdAt = new Date().toISOString();
    const run: Run = {
      id: `run-${Math.random().toString(36).slice(2, 10)}`,
      projectId: site.id,
      sessionId,
      agentId: current.harnessId ?? "claude",
      prompt,
      status: "running",
      createdAt,
      updatedAt: createdAt,
    };
    engine.repos.insertRun(run);
    engine.repos.insertMessage({
      id: `msg-${run.id}`,
      sessionId,
      role: "user",
      content: prompt,
      runId: run.id,
      createdAt,
    });

    const session = new DirectAcpSession({ command: "unused-fixture", args: [] });
    const protocol = session as unknown as { acpSessionId: string; emitter: { emit(name: string, payload: unknown): void } };
    protocol.acpSessionId = `acp-${run.id}`;
    const host = internal.direct as unknown as {
      sessions: Map<string, DirectAcpSession & { steer?: (text: string) => Promise<void> }>;
      wire(k: string, s: DirectAcpSession): void;
      emitter: { emit(name: string, payload: unknown): void };
    };
    host.wire(key, session);
    host.sessions.set(key, session);

    let resolvePrompt!: (result: { stopReason?: string }) => void;
    vi.spyOn(session as unknown as { request(): Promise<{ stopReason?: string }> }, "request").mockImplementation(
      () => new Promise((yes) => { resolvePrompt = yes; }),
    );
    const sending = internal.direct.send(key, prompt);
    vi.spyOn(session, "running", "get").mockReturnValue(true);

    const taken: string[] = [];
    const unread: string[] = [];
    const reportSteers = () => protocol.emitter.emit("steers", { unread: [...unread] });
    if (canSteer) {
      session.steer = options.steerImpl ?? (async (text: string) => {
        taken.push(text);
        if (emitSteers) {
          unread.push(text);
          reportSteers();
        }
      });
    }

    const markRead = (text?: string) => {
      if (text === undefined) unread.length = 0;
      else {
        const at = unread.indexOf(text);
        if (at >= 0) unread.splice(at, 1);
      }
      reportSteers();
    };
    const emitUnread = (texts: readonly string[]) => {
      for (const text of texts) {
        const at = unread.indexOf(text);
        if (at >= 0) unread.splice(at, 1);
      }
      host.emitter.emit("activity", { type: "unread", sessionKey: key, texts });
    };
    const finish = async (status: Run["status"] = "completed", reply?: string, error?: string) => {
      if (reply) {
        engine.repos.insertMessage({
          id: `reply-${run.id}`,
          sessionId,
          role: "assistant",
          content: reply,
          runId: run.id,
          createdAt: new Date().toISOString(),
        });
      }
      resolvePrompt({ stopReason: status === "cancelled" ? "cancelled" : "end_turn" });
      await sending;
      const done: Run = { ...engine.repos.getRun(run.id)!, status, ...(reply ? { result: reply } : {}), ...(error ? { error } : {}), completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      engine.repos.updateRun(done);
      engine.repos.updateSession({ ...engine.repos.getSession(sessionId)!, harnessState: "waiting" });
      engine.events.emit("run", done);
    };
    return { run, key, taken, unread, markRead, emitUnread, finish };
  };

  const reopen: DirectFixture["reopen"] = async (settings) => {
    await engine.updateSettings({ continueAfterRestart: settings?.continueAfterRestart ?? false });
    const copy = path.join(dir, `reopen-${Math.random().toString(36).slice(2, 8)}.sqlite`);
    (engine as unknown as { db: { sqlite: { exec(sql: string): void } } }).db.sqlite.exec(`VACUUM INTO '${copy}'`);
    const next = engineIn(path.join(dir, `profile-${Math.random().toString(36).slice(2, 8)}`), {
      databasePath: copy,
      configDir: path.join(dir, "capsule-home"),
    });
    await next.start();
    return next;
  };

  return {
    dir, engine, channelId: channel.id, claude, codex, grok,
    say: (text, more = {}) => engine.updateChannel(channel.id, { type: "post", text, ...more }),
    posts: () => engine.readChannel(channel.id).posts,
    thread: (root) => engine.readChannelThread(channel.id, root),
    attachBusy,
    reopen,
  };
}

describe("channels mid-turn steer", { timeout: 60_000 }, () => {
  it("joins a busy steerable agent under followUpBehavior steer, and queues under queue", async () => {
    const f = await openDirect();
    await f.say("@claude check API");
    const first = f.posts().at(-1)!;
    // Simulate active wake turn for first tag.
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });
    const wakeA = `New in the channel #launch:\n\n**The person** (message ${first.seq}):\n> @claude check API`;
    const active = f.attachBusy(f.claude, wakeA);
    (f.engine as unknown as { teams: { received(id: string, content: string): void } }).teams.received(f.claude, wakeA);

    // Person tags busy claude under default followUpBehavior "steer" -> joins active turn.
    await f.say("@claude also check billing");
    const joined = f.posts().at(-1)!;
    expect(active.taken).toHaveLength(1);
    expect(active.taken[0]).toContain(`message ${joined.seq}`);
    expect(active.taken[0]).toContain("also check billing");
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(0);
    // Persisted on the steer message with exact active runId.
    const steerMsg = f.engine.listMessages(f.claude).find((m) => m.kind === "steer" && m.content.includes("also check billing"));
    expect(steerMsg?.runId).toBe(active.run.id);
    active.markRead();

    // Agent answers first thread via channel_post, then finishes -> final reply answers joined thread.
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: first.seq, text: "API is healthy." });
    await active.finish("completed", "Billing looks good.");
    expect(f.thread(first.seq).at(-1)).toMatchObject({ from: "claude", text: "API is healthy." });
    expect(f.thread(joined.seq).at(-1)).toMatchObject({ from: "claude", text: "Billing looks good." });

    // Under followUpBehavior "queue" -> does not steer; queues instead.
    await f.engine.updateSettings({ followUpBehavior: "queue" });
    const secondRun = f.attachBusy(f.claude, "Own work");
    await f.say("@claude wait until next turn");
    expect(secondRun.taken).toHaveLength(0);
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain("wait until next turn");
    await secondRun.finish("completed", "Done");

    // The channel's own choice comes before the app's.
    const { channel } = f.engine.listChannels()[0]!;
    await f.engine.updateChannel(channel.id, { type: "edit", name: channel.name, topic: channel.goal, followUps: "steer" });
    const thirdRun = f.attachBusy(f.claude, "Own work");
    await f.say("@claude and join this one");
    expect(thirdRun.taken).toHaveLength(1);
    await thirdRun.finish("completed", "Done");
  });

  it("falls back to the queue when the agent cannot steer or rejects mid-turn", async () => {
    const f = await openDirect();
    // 1) Agent without mid-turn steer support -> waits in queue.
    const noSteer = f.attachBusy(f.grok, "Busy", { canSteer: false });
    await f.say("@grok check metrics");
    expect(noSteer.taken).toHaveLength(0);
    expect(f.engine.getFollowUps(f.grok).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.grok).queue[0]!.content).toContain("check metrics");
    await noSteer.finish("completed", "Done");

    // 2) Agent advertises steer, but rejects mid-race -> falls back cleanly to queue without saving a steer message.
    let attempted = 0;
    const rejects = f.attachBusy(f.claude, "Busy", {
      canSteer: true,
      steerImpl: async () => { attempted += 1; throw new Error("Claude cannot take this message during its turn."); },
    });
    await f.say("@claude check logs");
    expect(attempted).toBe(1);
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain("check logs");
    expect(f.engine.listMessages(f.claude).some((m) => m.kind === "steer" && m.content.includes("check logs"))).toBe(false);
    await rejects.finish("completed", "Done");
  });

  it("never interrupts for another agent's tag, and leaves queued agent tags untouched when the person joins", async () => {
    const f = await openDirect();
    const active = f.attachBusy(f.claude, "New in the channel #launch:\n\n**The person** (message 99):\n> @claude base");

    // Tag from @codex NEVER interrupts, even under followUpBehavior "steer".
    await f.engine.callTeamTool(f.codex, "channel_post", { text: "@claude review the diff" });
    const agentTag = f.posts().at(-1)!;
    expect(active.taken).toHaveLength(0);
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain("review the diff");

    // Now the person tags @claude -> ONLY the person's tag joins; @codex's queued tag stays untouched and out of the steer.
    await f.say("@claude also check staging");
    const personTag = f.posts().at(-1)!;
    expect(active.taken).toHaveLength(1);
    expect(active.taken[0]).toContain(`message ${personTag.seq}`);
    expect(active.taken[0]).toContain("also check staging");
    expect(active.taken[0]).not.toContain("review the diff");
    expect(active.taken[0]).not.toContain("**@codex**");
    // Queued agent tag still sits cleanly in followUps.
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${agentTag.seq}`);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).not.toContain("also check staging");
    await active.finish("completed", "Done");
  });

  it("separates acceptance from reading, and return on Stop never erases an independent channel_read", async () => {
    const f = await openDirect();
    // Case A: Steer accepted (unread), no channel_read, then Stop -> returns to held queue in full (NOT "already read").
    const firstRun = f.attachBusy(f.claude, "Own work");
    await f.say("@claude inspect cache\nFull second line detail");
    const tag1 = f.posts().at(-1)!;
    expect(firstRun.taken).toHaveLength(1);
    expect(firstRun.unread).toHaveLength(1);
    // Stop before agent reads steer.
    firstRun.emitUnread([firstRun.taken[0]!]);
    await firstRun.finish("cancelled");
    expect(f.engine.listMessages(f.claude).some((m) => m.kind === "steer" && m.content.includes("inspect cache"))).toBe(false);
    expect(f.engine.getFollowUps(f.claude)).toMatchObject({
      queue: [{ content: expect.stringContaining("Full second line detail") }],
      held: expect.stringContaining("stopped"),
    });
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).not.toContain("already read");
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });

    // Case B: Steer accepted (unread), agent independently calls channel_read, then Stop -> channel_read is preserved ("already read").
    const secondRun = f.attachBusy(f.claude, "Own work 2");
    await f.say("@claude inspect queue\nHidden detail after read");
    const tag2 = f.posts().at(-1)!;
    expect(secondRun.taken).toHaveLength(1);
    expect(secondRun.unread).toHaveLength(1);
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: tag2.seq });
    secondRun.emitUnread([secondRun.taken[0]!]);
    await secondRun.finish("cancelled");
    const queued = f.engine.getFollowUps(f.claude).queue;
    expect(queued).toHaveLength(1);
    expect(queued[0]!.content).toContain(`message ${tag2.seq}, already read`);
    expect(queued[0]!.content).not.toContain("Hidden detail after read");
    expect(tag1.seq).toBeLessThan(tag2.seq);
    f.engine.updateFollowUps(f.claude, { type: "remove", id: queued[0]!.id });

    // Case C: Agent actually reads steer mid-turn (unread drains) -> confirmed read is recorded in given.
    const thirdRun = f.attachBusy(f.claude, "Own work 3");
    await f.say("@claude confirm read tracking");
    const tag3 = f.posts().at(-1)!;
    const beforeRead = f.engine.listChannels()[0]!.channel.members.find((m) => m.sessionId === f.claude)!;
    expect(isGiven(beforeRead, tag3.seq)).toBe(false);
    thirdRun.markRead();
    const afterRead = f.engine.listChannels()[0]!.channel.members.find((m) => m.sessionId === f.claude)!;
    expect(isGiven(afterRead, tag3.seq)).toBe(true);
    await thirdRun.finish("completed", "Done");
  });

  it("tells of a pin again when the turn was stopped before the agent read of it, and not once it has", async () => {
    const f = await openDirect(), pin = "The person pinned #";
    await f.say("The rules");
    await f.engine.updateChannel(f.engine.listChannels()[0]!.channel.id, { type: "pin", seq: f.posts().at(-1)!.seq, pinned: true });
    const stopped = f.attachBusy(f.claude, "Own work");
    await f.say("@claude inspect cache");
    expect(stopped.taken[0]).toContain(pin);
    stopped.emitUnread([stopped.taken[0]!]);
    await stopped.finish("cancelled");
    const [queued] = f.engine.getFollowUps(f.claude).queue;
    expect(queued!.content).toContain(pin);
    f.engine.updateFollowUps(f.claude, { type: "remove", id: queued!.id });

    const reading = f.attachBusy(f.claude, "Own work 2");
    await f.say("@claude inspect queue");
    expect(reading.taken[0]).toContain(pin);
    reading.markRead();
    await f.say("@claude and the rest");
    expect(reading.taken[1]).not.toContain(pin);
    reading.markRead();
    await reading.finish("completed", "Done");
  });

  it("counts a joined message as given once it is read, and not one from another thread", async () => {
    const { engine, claude, channelId, say, attachBusy } = await openDirect();
    engine.updateSettings({ followUpBehavior: "steer" });
    // An agent that has read once has its own record of what it was given.
    await engine.callTeamTool(claude, "channel_read", {});
    const other = engine.repos.appendTeamMessage({ teamId: channelId, from: "codex", text: "The address changed", mentions: [], createdAt: new Date().toISOString() }).seq;
    const busy = attachBusy(claude, "Own work");
    await say("@claude also check the form");
    const joined = engine.readChannel(channelId).posts.at(-1)!.seq;
    expect(busy.taken).toHaveLength(1);
    const member = engine.repos.listTeams().find((team) => team.id === channelId)!.members.find((item) => item.sessionId === claude)!;
    // Taken by the agent's program, and not yet read by the agent.
    expect(isGiven(member, joined)).toBe(false);
    busy.markRead();
    const { data } = await engine.callTeamTool(claude, "channel_read", {});
    expect((data as Array<{ number: number }>).map((row) => row.number)).toEqual([other]);
    await busy.finish("completed", "Done");
  });

  it("keeps ordinary wake-like steers separate from channel steers, and handles run ending during steer delivery", async () => {
    const f = await openDirect();
    // 1) Ordinary person steer whose text mimics a channel wake has no runId -> returned as plain follow-up, not channel waiting.
    const ordinary = f.attachBusy(f.claude, "Own work");
    const fakeWake = "New in the channel #launch:\n\n**The person** (message 777):\n> fake";
    await f.engine.steerHarness(f.claude, fakeWake);
    ordinary.emitUnread([fakeWake]);
    await ordinary.finish("cancelled");
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toBe(fakeWake);
    const memberAfterOrdinary = f.engine.listChannels()[0]!.channel.members.find((m) => m.sessionId === f.claude)!;
    expect(memberAfterOrdinary.waiting).toBeUndefined();
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });

    // 2) Accepted late delivery when run ends during steer without answering in thread -> falls back to queue, never lost.
    let releaseLate!: () => void;
    const late = f.attachBusy(f.claude, "Own work", {
      steerImpl: async () => new Promise<void>((yes) => { releaseLate = yes; }),
    });
    const posting = f.say("@claude late unanswered tag");
    await vi.waitFor(() => expect(releaseLate).toBeTruthy());
    await late.finish("completed", "Private reply");
    releaseLate();
    await posting;
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain("late unanswered tag");
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });

    // 3) Accepted late delivery when agent DID answer the thread before ending -> settled, no duplicate queue item.
    let releaseAnswered!: () => void;
    const lateAnswered = f.attachBusy(f.claude, "Own work", {
      steerImpl: async () => new Promise<void>((yes) => { releaseAnswered = yes; }),
    });
    const posting2 = f.say("@claude late answered tag");
    await vi.waitFor(() => expect(releaseAnswered).toBeTruthy());
    const lateTag = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: lateTag.seq, text: "Answered right before end." });
    await lateAnswered.finish("completed", "Private reply");
    releaseAnswered();
    await posting2;
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(0);
    expect(f.thread(lateTag.seq).at(-1)).toMatchObject({ from: "claude", text: "Answered right before end." });
  });

  it("keeps a private turn's final reply out of the channel when a tag joins ordinary work", async () => {
    const f = await openDirect();
    // Case A: Agent finishes private work without calling channel_post -> never leaks private reply; shows unanswered note.
    const privateRun = f.attachBusy(f.claude, "Fix private billing secret");
    await f.say("@claude check launch copy");
    const tag1 = f.posts().at(-1)!;
    expect(privateRun.taken).toHaveLength(1);
    privateRun.markRead();
    await privateRun.finish("completed", "Private API key rotation details");
    expect(f.thread(tag1.seq)).toHaveLength(2);
    expect(f.thread(tag1.seq)[1]).toMatchObject({ from: "capsule", text: expect.stringContaining("without answering") });
    expect(f.thread(tag1.seq)[1]!.text).not.toContain("Private API key");

    // Case B: Agent explicitly posts in the thread via channel_post -> keeps explicit answer, no capsule note.
    const privateRun2 = f.attachBusy(f.claude, "More private work");
    await f.say("@claude confirm release notes");
    const tag2 = f.posts().at(-1)!;
    privateRun2.markRead();
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: tag2.seq, text: "Release notes are ready." });
    await privateRun2.finish("completed", "More private details");
    expect(f.thread(tag2.seq)).toHaveLength(2);
    expect(f.thread(tag2.seq)[1]).toMatchObject({ from: "claude", text: "Release notes are ready." });
  });

  it.each(["stop", "archive"] as const)("ends a private turn that a channel message joined on %s, and leaves one that none joined", async (type) => {
    const f = await openDirect();
    const joined = f.attachBusy(f.claude, "Tidy my notes");
    const alone = f.attachBusy(f.codex, "Tidy my notes");
    await f.say("@claude check launch copy");
    expect(joined.taken).toHaveLength(1);
    joined.markRead();
    const stopped = vi.spyOn(f.engine, "stopRun").mockImplementation(async (id) => f.engine.getRun(id)!);
    await f.engine.updateChannel(f.channelId, { type });
    expect(stopped.mock.calls.flat()).toEqual([joined.run.id]);
    await joined.finish("cancelled");
    await alone.finish();
  });

  it.each(["stop", "remove"] as const)("ends a private turn while a channel message is still being delivered to it on %s", async (type) => {
    const f = await openDirect();
    let release!: () => void;
    const joining = f.attachBusy(f.claude, "Tidy my notes", {
      steerImpl: async () => new Promise<void>((yes) => { release = yes; }),
    });
    const alone = f.attachBusy(f.codex, "Tidy my notes");
    const posting = f.say("@claude check launch copy");
    await vi.waitFor(() => expect(release).toBeTruthy());
    const stopped = vi.spyOn(f.engine, "stopRun").mockImplementation(async (id) => f.engine.getRun(id)!);
    const root = f.posts()[0]!.seq;
    const stopping = f.engine.updateChannel(f.channelId, type === "stop" ? { type } : { type, name: "claude" });
    await vi.waitFor(() => expect(stopped.mock.calls.flat()).toEqual([joining.run.id]));
    release();
    await Promise.all([posting, stopping]);
    await joining.finish("cancelled");
    await alone.finish();
    if (type === "remove") {
      expect(f.thread(root)).toHaveLength(2);
      expect(f.thread(root)[1]).toMatchObject({ from: "capsule", text: "@claude was removed before answering." });
    }
  });

  it("survives restart with A running, B queued by an agent, and C joined by the person (both unread and read, auto-continue off and on)", async () => {
    // Part 1: C is READ before quit (not in UNREAD_STEERS), still unanswered.
    const f1 = await openDirect();
    await f1.say("@claude task A");
    const tagA = f1.posts().at(-1)!;
    f1.engine.updateFollowUps(f1.claude, { type: "remove", id: f1.engine.getFollowUps(f1.claude).queue[0]!.id });
    const wakeA = `New in the channel #launch:\n\n**The person** (message ${tagA.seq}):\n> @claude task A`;
    const runA = f1.attachBusy(f1.claude, wakeA);
    (f1.engine as unknown as { teams: { received(id: string, content: string): void } }).teams.received(f1.claude, wakeA);
    await f1.engine.callTeamTool(f1.codex, "channel_post", { text: "@claude task B from codex" });
    const tagB = f1.posts().at(-1)!;
    await f1.say("@claude task C joined");
    const tagC = f1.posts().at(-1)!;
    runA.markRead();

    // Reopen with continueAfterRestart OFF: A, B, C all survive in one held wake without duplicates.
    const offRead = await f1.reopen({ continueAfterRestart: false });
    expect(offRead.getFollowUps(f1.claude).queue).toHaveLength(1);
    const heldPrompt = offRead.getFollowUps(f1.claude).queue[0]!.content;
    expect(heldPrompt).toContain(`message ${tagA.seq}`);
    expect(heldPrompt).toContain(`message ${tagB.seq}`);
    expect(heldPrompt).toContain(`message ${tagC.seq}`);
    expect(offRead.readChannelThread(f1.channelId, tagA.seq).at(-1)).toMatchObject({ from: "capsule", text: expect.stringContaining("interrupted") });
    expect(offRead.readChannelThread(f1.channelId, tagC.seq).at(-1)).toMatchObject({ from: "capsule", text: expect.stringContaining("interrupted") });

    // Reopen with continueAfterRestart ON: A & C auto-continue together while B stays queued once (held) without duplication.
    const onRead = await f1.reopen({ continueAfterRestart: true });
    await vi.waitFor(() => expect(onRead.listRuns(f1.claude)).toHaveLength(2), { timeout: 15_000 });
    const resumed = onRead.listRuns(f1.claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    expect(resumed.prompt).toContain(`message ${tagA.seq}`);
    expect(resumed.prompt).toContain(`message ${tagC.seq}`);
    expect(resumed.prompt).not.toContain(`message ${tagB.seq}`);
    await vi.waitFor(() => expect(onRead.repos.getRun(resumed.id)?.status).toBe("completed"), { timeout: 15_000 });
    // B still waits once in the held queue until Continue.
    expect(onRead.getFollowUps(f1.claude).queue).toHaveLength(1);
    expect(onRead.getFollowUps(f1.claude).queue[0]!.content).toContain(`message ${tagB.seq}`);
    await onRead.updateChannel(f1.channelId, { type: "continue" });
    await vi.waitFor(() => expect(onRead.readChannelThread(f1.channelId, tagB.seq).some((m) => m.from === "claude")).toBe(true), { timeout: 15_000 });
    expect(onRead.listRuns(f1.claude)).toHaveLength(3);
    await runA.finish("cancelled");

    // Part 2: C is UNREAD before quit (still in UNREAD_STEERS).
    const f2 = await openDirect();
    await f2.say("@claude task A2");
    const tagA2 = f2.posts().at(-1)!;
    f2.engine.updateFollowUps(f2.claude, { type: "remove", id: f2.engine.getFollowUps(f2.claude).queue[0]!.id });
    const wakeA2 = `New in the channel #launch:\n\n**The person** (message ${tagA2.seq}):\n> @claude task A2`;
    const runA2 = f2.attachBusy(f2.claude, wakeA2);
    (f2.engine as unknown as { teams: { received(id: string, content: string): void } }).teams.received(f2.claude, wakeA2);
    await f2.engine.callTeamTool(f2.codex, "channel_post", { text: "@claude task B2 from codex" });
    const tagB2 = f2.posts().at(-1)!;
    await f2.say("@claude task C2 unread\nKeep full body on crash");
    const tagC2 = f2.posts().at(-1)!;

    // Reopen with continueAfterRestart OFF: C2 steer message deleted, merged into ONE held wake with A2 and B2, C2 in full.
    const offUnread = await f2.reopen({ continueAfterRestart: false });
    expect(offUnread.listMessages(f2.claude).some((m) => m.kind === "steer" && m.content.includes("task C2 unread"))).toBe(false);
    expect(offUnread.getFollowUps(f2.claude).queue).toHaveLength(1);
    const merged = offUnread.getFollowUps(f2.claude).queue[0]!.content;
    expect(merged).toContain(`message ${tagA2.seq}):\n> @claude task A2`);
    expect(merged).toContain(`message ${tagB2.seq}):`);
    expect(merged).toContain(`message ${tagC2.seq}):`);
    expect(merged).toContain("Keep full body on crash");
    expect(merged).not.toContain(`message ${tagC2.seq}, already read`);

    // Reopen with continueAfterRestart ON: A2 auto-continues alone while B2 + C2 wait together once in the held queue.
    const onUnread = await f2.reopen({ continueAfterRestart: true });
    await vi.waitFor(() => expect(onUnread.listRuns(f2.claude)).toHaveLength(2), { timeout: 15_000 });
    const resumed2 = onUnread.listRuns(f2.claude).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1]!;
    expect(resumed2.prompt).toContain(`message ${tagA2.seq}`);
    expect(resumed2.prompt).not.toContain(`message ${tagB2.seq}`);
    expect(resumed2.prompt).not.toContain(`message ${tagC2.seq}`);
    await vi.waitFor(() => expect(onUnread.repos.getRun(resumed2.id)?.status).toBe("completed"), { timeout: 15_000 });
    expect(onUnread.getFollowUps(f2.claude).queue).toHaveLength(1);
    expect(onUnread.getFollowUps(f2.claude).queue[0]!.content).toContain(`message ${tagB2.seq}`);
    expect(onUnread.getFollowUps(f2.claude).queue[0]!.content).toContain(`message ${tagC2.seq}`);
    await runA2.finish("cancelled");

    // Part 3: Ordinary private work running + C joined and read before quit, continueAfterRestart ON -> C still survives.
    const f3 = await openDirect();
    const priv = f3.attachBusy(f3.claude, "Ordinary private work");
    await f3.say("@claude tag C on private work");
    const tagPriv = f3.posts().at(-1)!;
    priv.markRead();
    const onPriv = await f3.reopen({ continueAfterRestart: true });
    await vi.waitFor(() => expect(onPriv.listRuns(f3.claude)).toHaveLength(2), { timeout: 15_000 });
    expect(onPriv.getFollowUps(f3.claude).queue.some((item) => item.content.includes(`message ${tagPriv.seq}`))).toBe(true);
    await priv.finish("cancelled");
  });

  it("joins a real scripted Claude session with transcript-based unread recovery and grants no new permission", async () => {
    const dir = agentDirectory("capsule-channel-claude-steer-");
    useScriptedAgent("claude", "steer-saved");
    const open = (databasePath?: string) => engineIn(dir, { autoConnect: true, ...(databasePath ? { databasePath } : {}) });
    const engine = open();
    await engine.start();
    const project = engine.createProject({ name: "App", workingDirectory: dir });
    const { channel } = await engine.createChannel({ name: "launch", topic: "Ship", members: [{ projectId: project.id, harnessId: "claude" }] });
    const claude = channel.members[0]!.sessionId;
    await engine.setPermissionProfile(claude, "strict");

    // Start a real DirectClaudeSession turn.
    const { run } = await engine.sendMessage({ sessionId: claude, content: "Work", agentId: "claude", mode: "chat" });
    await vi.waitFor(() => expect(engine.repos.getSession(claude)?.openclawSessionKey).toMatch(/^direct:claude:/), { timeout: 15_000 });

    // Record a pending approval on this strict session to verify steering never resolves or weakens permissions.
    const approval = {
      id: "apr-strict-steer",
      runId: run.id,
      agentId: "claude",
      agentName: "Claude",
      action: "Allow bash?",
      target: "rm -rf /tmp/test",
      reason: "Ask profile requires approval",
      status: "pending" as const,
      createdAt: new Date().toISOString(),
    };
    engine.repos.insertApproval(approval);

    // Tag 1 (marked "(read)" by scripted agent) + Tag 2 (left unread in transcript).
    await engine.updateChannel(channel.id, { type: "post", text: "@claude check tests (read)" });
    const readTag = engine.readChannel(channel.id).posts.at(-1)!;
    await engine.updateChannel(channel.id, { type: "post", text: "@claude leave migrations alone" });
    const unreadTag = engine.readChannel(channel.id).posts.at(-1)!;

    // Permission profile, turnMode, and pending approval are completely unchanged by joining.
    const sessionAfter = engine.repos.getSession(claude)! as Session;
    expect(sessionAfter.permissionProfile).toBe("strict");
    expect(engine.listApprovals("pending").map((a) => a.id)).toEqual(["apr-strict-steer"]);
    expect(engine.getFollowUps(claude).queue).toHaveLength(0);

    const transcript = () => readdirSync(path.join(dir, "cli-state", "projects"), { recursive: true }).map(String).filter((name) => name.endsWith(".jsonl"))
      .map((name) => readFileSync(path.join(dir, "cli-state", "projects", name), "utf8")).join("");
    await vi.waitFor(() => expect(transcript()).toContain("leave migrations alone"), { timeout: 15_000 });

    // Crash snapshot while turn is open: only the unread steer returns to queue; read steer stays on the run.
    const copy = path.join(dir, "crashed.sqlite");
    (engine as unknown as { db: { sqlite: { exec(sql: string): void } } }).db.sqlite.exec(`VACUUM INTO '${copy}'`);
    const reopened = engineIn(path.join(dir, "crashed"), { databasePath: copy });
    await reopened.start();
    expect(reopened.listMessages(claude).some((m) => m.kind === "steer" && m.content.includes(`message ${readTag.seq}`))).toBe(true);
    expect(reopened.listMessages(claude).some((m) => m.kind === "steer" && m.content.includes(`message ${unreadTag.seq}`))).toBe(false);
    expect(reopened.getFollowUps(claude)).toMatchObject({
      queue: [{ content: expect.stringContaining(`message ${unreadTag.seq}`) }],
      held: expect.stringContaining("quit"),
    });
  });

  it("ignores unnumbered channel wakes in unansweredTags, with or without stale turnTags, without claiming old tags", async () => {
    const f = await openDirect();
    await f.say("@claude old question");
    const oldTag = f.posts().at(-1)!;
    // Mark old tag already read (at readTo) and drop its queued wake.
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });
    const unnumbered = "New in the channel #launch:\n\n**The person**:\n> older note";

    // Case 1: with stale turnTags pointing at oldTag.
    const ch1 = f.engine.listChannels()[0]!.channel;
    f.engine.repos.saveTeam({
      ...ch1,
      members: ch1.members.map((m) => (m.sessionId === f.claude ? { ...m, readTo: oldTag.seq, turnTags: [oldTag.seq], waiting: undefined } : m)),
    });
    const runWithTurnTags = f.attachBusy(f.claude, unnumbered);
    await runWithTurnTags.finish("completed", "Should not post to old tag");
    expect(f.thread(oldTag.seq)).toHaveLength(1);

    // Case 2: without turnTags, oldTag at readTo.
    const ch2 = f.engine.listChannels()[0]!.channel;
    f.engine.repos.saveTeam({
      ...ch2,
      members: ch2.members.map((m) => (m.sessionId === f.claude ? { ...m, readTo: oldTag.seq, turnTags: undefined, waiting: undefined } : m)),
    });
    const runWithoutTurnTags = f.attachBusy(f.claude, unnumbered);
    await runWithoutTurnTags.finish("completed", "Still should not post to old tag");
    expect(f.thread(oldTag.seq)).toHaveLength(1);
  });

  it("keeps private failure and blocked errors out of the channel when a tag joins ordinary work", async () => {
    const f = await openDirect();
    // 1) Failed private turn with sensitive error detail.
    const failedPriv = f.attachBusy(f.claude, "Own work");
    await f.say("@claude check status");
    const tag1 = f.posts().at(-1)!;
    failedPriv.markRead();
    await failedPriv.finish("failed", undefined, "PRIVATE_FAILURE_DETAIL");
    expect(f.thread(tag1.seq).at(-1)).toMatchObject({ from: "capsule", text: "@claude stopped before finishing." });
    expect(f.thread(tag1.seq).at(-1)!.text).not.toContain("PRIVATE_FAILURE_DETAIL");

    // 2) Blocked private turn with sensitive error detail.
    const blockedPriv = f.attachBusy(f.claude, "Own work 2");
    await f.say("@claude check blocked status");
    const tag2 = f.posts().at(-1)!;
    blockedPriv.markRead();
    await blockedPriv.finish("blocked", undefined, "PRIVATE_BLOCKED_DETAIL");
    expect(f.thread(tag2.seq).at(-1)).toMatchObject({ from: "capsule", text: "@claude stopped before finishing." });
    expect(f.thread(tag2.seq).at(-1)!.text).not.toContain("PRIVATE_BLOCKED_DETAIL");
  });

  it("does not requeue unread steers that were already answered or finished as a task before Stop or Quit, while preserving unanswered tags", async () => {
    const f = await openDirect();
    // 1) Stop: answered tag via channel_post is not requeued; unanswered tag in another thread is preserved.
    const run1 = f.attachBusy(f.claude, "Own work");
    await f.say("@claude question one");
    const answeredTag = f.posts().at(-1)!;
    await f.say("@claude question two");
    const unansweredTag = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: answeredTag.seq });
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: answeredTag.seq, text: "Explicit answer one." });
    run1.emitUnread([...run1.taken]);
    await run1.finish("cancelled");
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${unansweredTag.seq}`);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).not.toContain(`message ${answeredTag.seq}`);
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });

    // 2) Stop with ONLY an answered tag -> queue stays completely empty (0, not 1).
    const run2 = f.attachBusy(f.claude, "Own work 2");
    await f.say("@claude single answered question");
    const singleAnswered = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: singleAnswered.seq });
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: singleAnswered.seq, text: "Handled it." });
    run2.emitUnread([...run2.taken]);
    await run2.finish("cancelled");
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(0);

    // 3) Stop with finish_task -> finished task is not requeued; unanswered tag is preserved.
    const run3 = f.attachBusy(f.claude, "Own work 3");
    await f.say("@claude ship widget", { task: true });
    const doneTask = f.posts().at(-1)!;
    await f.say("@claude still pending");
    const stillPending = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_post", { text: "Shipped widget.", finish_task: doneTask.seq });
    run3.emitUnread([...run3.taken]);
    await run3.finish("cancelled");
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${stillPending.seq}`);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).not.toContain(`task ${doneTask.seq}`);
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });

    // 4) Quit (recoverUnread): answered tag & finished task are not requeued; unanswered tag survives.
    const run4 = f.attachBusy(f.claude, "Own work 4");
    await f.say("@claude quit answered");
    const quitAnswered = f.posts().at(-1)!;
    await f.say("@claude quit task", { task: true });
    const quitTask = f.posts().at(-1)!;
    await f.say("@claude quit unanswered");
    const quitUnanswered = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: quitAnswered.seq, text: "Answered before quit." });
    await f.engine.callTeamTool(f.claude, "channel_post", { text: "Finished before quit.", finish_task: quitTask.seq });
    const reopened = await f.reopen({ continueAfterRestart: false });
    expect(reopened.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(reopened.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${quitUnanswered.seq}`);
    expect(reopened.getFollowUps(f.claude).queue[0]!.content).not.toContain(`message ${quitAnswered.seq}`);
    expect(reopened.getFollowUps(f.claude).queue[0]!.content).not.toContain(`task ${quitTask.seq}`);
    await run4.finish("cancelled");
  });

  it("persists pending steer delivery before awaiting transport so a crash mid-delivery recovers once on Continue", async () => {
    const f = await openDirect();
    let release!: () => void;
    const busy = f.attachBusy(f.claude, "Own work", {
      steerImpl: () => new Promise<void>((yes) => { release = yes; }),
    });
    const posting = f.say("@claude survive crash while steer is pending\nSecond detail line");
    await vi.waitFor(() => expect(release).toBeTruthy());
    const pendingTag = f.posts().at(-1)!;
    // Agent reads the channel while delivery is still awaiting transport (moves readTo = 1).
    await f.engine.callTeamTool(f.claude, "channel_read", {});

    // Crash snapshot while steerImpl is still unresolved, auto-continue off.
    const reopened = await f.reopen({ continueAfterRestart: false });
    const member = reopened.listChannels()[0]!.channel.members.find((m) => m.sessionId === f.claude)!;
    expect(member.readTo).toBe(pendingTag.seq);
    expect(member.waiting).toEqual([pendingTag.seq]);
    expect(reopened.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(reopened.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${pendingTag.seq}, already read`);
    expect(reopened.listRuns(f.claude)).toHaveLength(1);

    // Continue recovers the tag once and answers it.
    await reopened.updateChannel(f.channelId, { type: "continue" });
    await vi.waitFor(() => expect(reopened.readChannelThread(f.channelId, pendingTag.seq).some((m) => m.from === "claude")).toBe(true), { timeout: 15_000 });
    expect(reopened.listRuns(f.claude)).toHaveLength(2);
    // Second Continue does not repeat it.
    await reopened.updateChannel(f.channelId, { type: "continue" });
    expect(reopened.listRuns(f.claude)).toHaveLength(2);

    // Clean up original fixture promise.
    release();
    await posting;
    await busy.finish("cancelled");
  });

  it("keeps an unseen steered reply in a thread when the agent answers only an earlier message before Stop or Quit (#155.1)", async () => {
    const f = await openDirect();
    await f.say("Root topic #1");
    const root = f.posts().at(-1)!;
    // Start private work and read thread 1 (only #1 exists).
    const run1 = f.attachBusy(f.claude, "Own private work");
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: root.seq });
    // Person adds #2 naming claude via replyTo: 1; #2 is accepted into transport as unread.
    await f.say("@claude follow-up question #2", { replyTo: root.seq });
    const unseenTag = f.thread(root.seq).at(-1)!;
    expect(run1.unread).toHaveLength(1);
    // Agent posts reply_to: 1 answering only #1 (never saw #2, did not target #2).
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: root.seq, text: "Answer to root #1 only." });
    // Stop: #2 was unseen and untargeted when the reply was posted, so it must still be queued.
    run1.emitUnread([...run1.taken]);
    await run1.finish("cancelled");
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${unseenTag.seq}`);
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });

    // Same across Quit (recoverUnread), and also when finishing an earlier task #rootTask in the same thread.
    await f.say("@claude root task", { task: true });
    const rootTask = f.posts().at(-1)!;
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });
    const run2 = f.attachBusy(f.claude, "Own private work 2");
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: rootTask.seq });
    await f.say("@claude unseen extra ask in task thread", { replyTo: rootTask.seq });
    const unseenInTask = f.thread(rootTask.seq).at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_post", { text: "Finished root task.", finish_task: rootTask.seq });
    const reopened = await f.reopen({ continueAfterRestart: false });
    expect(reopened.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(reopened.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${unseenInTask.seq}`);
    await run2.finish("cancelled");
  });

  it("does not duplicate a tag on steer rejection or Quit when the agent already read and answered or finished it while delivery was pending (#155.2)", async () => {
    const f = await openDirect();
    // 1) Steer pending, agent reads thread & explicitly answers via channel_post, then steer rejects -> 0 queued.
    let rejectSteer!: (err: Error) => void;
    const run1 = f.attachBusy(f.claude, "Own work", {
      steerImpl: () => new Promise<void>((_, no) => { rejectSteer = no; }),
    });
    const posting1 = f.say("@claude pending question");
    await vi.waitFor(() => expect(rejectSteer).toBeTruthy());
    const tag1 = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: tag1.seq });
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: tag1.seq, text: "Explicit answer while pending." });
    rejectSteer(new Error("Turn cannot take steer"));
    await posting1;
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(0);
    await run1.finish("completed", "Done");

    // 2) Steer pending on a task, agent finishes it via finish_task while pending, then steer rejects -> 0 queued.
    let rejectTaskSteer!: (err: Error) => void;
    const run2 = f.attachBusy(f.claude, "Own work 2", {
      steerImpl: () => new Promise<void>((_, no) => { rejectTaskSteer = no; }),
    });
    const posting2 = f.say("@claude pending task", { task: true });
    await vi.waitFor(() => expect(rejectTaskSteer).toBeTruthy());
    const task2 = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_post", { text: "Finished pending task.", finish_task: task2.seq });
    rejectTaskSteer(new Error("Turn cannot take steer"));
    await posting2;
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(0);
    await run2.finish("completed", "Done");

    // 3) Steer pending on unseen reply #2 in thread 1; agent only answered #1 (unseen #2), then steer rejects -> 1 queued for #2.
    await f.say("Thread root for rejection");
    const root3 = f.posts().at(-1)!;
    let rejectUnseen!: (err: Error) => void;
    const run3 = f.attachBusy(f.claude, "Own work 3", {
      steerImpl: () => new Promise<void>((_, no) => { rejectUnseen = no; }),
    });
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: root3.seq });
    const posting3 = f.say("@claude unseen pending reply", { replyTo: root3.seq });
    await vi.waitFor(() => expect(rejectUnseen).toBeTruthy());
    const unseen3 = f.thread(root3.seq).at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: root3.seq, text: "Answering root only." });
    rejectUnseen(new Error("Turn cannot take steer"));
    await posting3;
    expect(f.engine.getFollowUps(f.claude).queue).toHaveLength(1);
    expect(f.engine.getFollowUps(f.claude).queue[0]!.content).toContain(`message ${unseen3.seq}`);
    f.engine.updateFollowUps(f.claude, { type: "remove", id: f.engine.getFollowUps(f.claude).queue[0]!.id });
    await run3.finish("completed", "Done");

    // 4) Steer pending, agent reads & answers, then Quit (crash mid-delivery) -> 0 queued on reopen.
    let releaseQuit!: () => void;
    const run4 = f.attachBusy(f.claude, "Own work 4", {
      steerImpl: () => new Promise<void>((yes) => { releaseQuit = yes; }),
    });
    const posting4 = f.say("@claude answered before pending crash");
    await vi.waitFor(() => expect(releaseQuit).toBeTruthy());
    const tag4 = f.posts().at(-1)!;
    await f.engine.callTeamTool(f.claude, "channel_read", { thread: tag4.seq });
    await f.engine.callTeamTool(f.claude, "channel_post", { reply_to: tag4.seq, text: "Answered before crash." });
    const reopened = await f.reopen({ continueAfterRestart: false });
    expect(reopened.getFollowUps(f.claude).queue).toHaveLength(0);
    releaseQuit();
    await posting4;
    await run4.finish("cancelled");
  });

  it("says in the channel when two agents change one file at the same time", async () => {
    const { engine, claude, codex, posts, attachBusy } = await openDirect();
    const one = attachBusy(claude, "Tidy"), two = attachBusy(codex, "Rename");
    const { direct } = engine as unknown as { direct: { sessions: Map<string, { emitter: { emit(name: string, payload: unknown): void } }> } };
    const edit = (key: string, status: string) => direct.sessions.get(key)!.emitter.emit("tool", { title: "Edit cart.ts", status, kind: "edit", toolCallId: `${key}-edit`, details: { locations: ["src/cart.ts"], truncated: false } });
    edit(one.key, "completed");
    edit(two.key, "failed");
    expect(posts()).toEqual([]);
    edit(two.key, "completed");
    expect(posts().map(({ from, text }) => `${from}: ${text}`)).toEqual([expect.stringMatching(/^capsule: @claude and @codex changed .*src\/cart\.ts at the same time\./u)]);
    await one.finish(); await two.finish();
  });

});
