import { describe, expect, it } from "vitest";
import { TEAM_WAKE_LIMIT, type Run, type Session, type Team, type TeamMessage } from "@capsule/shared";
import { Teams, type TeamHost } from "./teams.js";

/** A team of three with a board and queues in memory. `held` is a queue left behind by a turn that failed. */
function board(change: Partial<Team> = {}) {
  let clock = 0;
  const now = () => new Date(Date.UTC(2026, 0, 1) + (clock += 1_000)).toISOString();
  const member = (name: "claude" | "codex" | "grok") => ({ sessionId: name, name, harnessId: name, readTo: 0 });
  let team: Team = { id: "t", projectId: "p", goal: "Go", wakes: 0, createdAt: now(), members: [member("claude"), member("codex"), member("grok")], ...change };
  const messages: TeamMessage[] = [];
  const queues = new Map<string, string>(), held = new Set<string>(), full = new Set<string>(), sent: string[] = [], stopped: string[] = [];
  const host: TeamHost = {
    list: () => [team], save: (next) => { team = next; },
    append: (message) => { const added = { ...message, seq: messages.length + 1 }; messages.push(added); return added; },
    messages: (_team, after = 0) => messages.filter((message) => message.seq > after),
    assertWorkAllowed: () => undefined, requireProject: () => { throw new Error("unused"); }, refusal: () => undefined,
    message: () => undefined, projectName: () => undefined, stopTurn: async (id) => { stopped.push(id); },
    createConversation: () => { throw new Error("unused"); }, createMember: () => { throw new Error("unused"); }, deleteSession: async () => undefined,
    session: (id) => ({ id }) as Session, latestRun: () => undefined, replyOf: () => "Added the tests.", send: async () => undefined,
    queueWake: (id, content, _files, release) => {
      if (full.has(id)) throw new Error("The queue is full.");
      queues.set(id, content);
      if (release) held.delete(id);
      if (held.has(id)) return false;
      sent.push(id);
      return true;
    },
    dropWake: (id) => { queues.delete(id); }, wakeWaiting: (id) => queues.has(id), personWroteAt: () => undefined,
    stopped: () => false, emit: () => undefined, log: () => undefined, now,
  };
  const teams = new Teams(host);
  return { teams, messages, queues, held, full, sent, stopped, now, team: () => team, say: (from: string, text: string) => teams.call(from, "post_message", { text }).detail };
}
const run = (sessionId: string, createdAt: string, status: Run["status"] = "completed") => ({ id: `run-${sessionId}`, sessionId, projectId: "p", status, createdAt }) as Run;

describe("team hand-offs", () => {
  it("reports finished work to the lead when the member's posts named nobody", () => {
    const { teams, messages, now, say, sent } = board();
    const startedAt = now();
    expect(say("codex", "Changing a.ts")).toContain("Nobody was named");
    teams.runEnded(run("codex", startedAt));
    expect(messages.at(-1)).toMatchObject({ from: "codex", mentions: ["claude"], text: "@claude Added the tests." });
    expect(sent).toEqual(["claude"]);
  });

  it("says when two members change one file at the same time, once, and not when one follows the other", () => {
    const { teams, messages, now } = board();
    const turn = (sessionId: string, id = `run-${sessionId}`) => ({ ...run(sessionId, now()), id, workingDirectory: "/work" });
    const claude = turn("claude"), codex = turn("codex");
    teams.edited(claude, ["/work/src/a.ts", "/work/b.ts"]);
    teams.edited(codex, ["/work/c.ts"]);
    expect(messages).toEqual([]);
    teams.edited(codex, ["/work/src/a.ts"]);
    teams.edited(codex, ["/work/src/a.ts"]);
    teams.edited(claude, ["/work/src/a.ts"]);
    expect(messages.map(({ from, text }) => [from, text])).toEqual([["capsule", "@claude and @codex changed src/a.ts at the same time. Check that neither undid the other's work, there and in other files."]]);
    // Once for the two turns, however many files they share.
    teams.edited(codex, ["/work/b.ts"]);
    expect(messages).toHaveLength(1);
    // Codex began before Claude's edit and has read the file as it was, though Claude has since ended and gone on to another.
    teams.runEnded(codex);
    const late = turn("codex", "late"), short = turn("claude", "short"), next = turn("claude", "next");
    teams.runEnded(claude);
    teams.edited(short, ["/work/d.ts"]);
    teams.runEnded(short);
    teams.edited(next, ["/work/e.ts"]);
    const count = messages.length;
    teams.edited(late, ["/work/d.ts"]);
    expect(messages).toHaveLength(count + 1);
    // A turn that begins after all are over follows them.
    for (const over of [late, next]) teams.runEnded(over);
    const after = messages.length;
    teams.edited(turn("grok"), ["/work/src/a.ts", "/work/b.ts"]);
    expect(messages).toHaveLength(after);
  });

  it("does not repeat a report the member gave itself", () => {
    const { teams, messages, now, say } = board();
    const startedAt = now();
    say("codex", "@claude the tests pass");
    teams.runEnded(run("codex", startedAt));
    expect(messages).toHaveLength(1);
  });

  it("says who gets no turn, to the agent and on the board", () => {
    const { messages, held, full, say, sent } = board();
    held.add("codex");
    full.add("grok");
    const answer = say("claude", "@codex try again, @grok write the docs");
    expect(answer).not.toContain("will get a turn");
    expect(answer).toMatch(/@codex gets no turn.*@grok gets no turn/);
    expect(messages.at(-1)).toMatchObject({ from: "capsule", mentions: [] });
    expect(messages.at(-1)!.text).toContain("@codex gets no turn");
    expect(sent).toEqual([]);
    held.clear();
    expect(say("claude", "@codex now")).toContain("@codex will get a turn.");
  });

  it("stops everyone at once, and starts only who the person names after that", () => {
    const { teams, messages, queues, sent, stopped, now, team, say } = board();
    const startedAt = now();
    say("claude", "@codex write the tests");
    teams.apply("t", { type: "stop" });
    expect(stopped).toEqual(["claude", "codex", "grok"]);
    expect(queues.size).toBe(0);
    const posted = messages.length;
    teams.runEnded(run("claude", startedAt, "cancelled"));
    expect(messages).toHaveLength(posted);
    expect(say("claude", "@grok go on")).toContain("You stopped everyone");
    sent.length = 0;
    teams.apply("t", { type: "post", text: "@grok only you" });
    expect(sent).toEqual(["grok"]);
    expect(team()).toMatchObject({ paused: undefined, stopped: undefined });
  });

  it("starts again what Stop left waiting when the person presses Continue", () => {
    const { teams, sent, say } = board();
    say("claude", "@codex write the tests");
    teams.apply("t", { type: "stop" });
    sent.length = 0;
    teams.apply("t", { type: "continue" });
    expect(sent).toEqual(["codex"]);
  });

  it("says on the board when one member was stopped, and starts nobody for it", () => {
    const { teams, messages, sent, now } = board();
    teams.runEnded(run("codex", now(), "cancelled"));
    expect(messages.at(-1)).toMatchObject({ from: "capsule", text: "@codex was stopped before finishing.", mentions: [] });
    expect(sent).toEqual([]);
  });

  it("lets a held member go when the person presses Continue", () => {
    const { teams, held, say, sent } = board();
    held.add("codex");
    say("claude", "@codex try again");
    teams.apply("t", { type: "continue" });
    expect(sent).toEqual(["codex"]);
  });

  it("keeps a message unread until the turn it waits for begins", () => {
    const { teams, queues, say } = board();
    const read = () => (teams.call("codex", "read_messages", {}).data as Array<{ text: string }> | undefined)?.map((message) => message.text);
    say("claude", "@codex add tests");
    // The person removes the waiting turn: the message was never sent.
    queues.delete("codex");
    say("claude", "@codex and the docs");
    expect(queues.get("codex")).toMatch(/add tests[^]*and the docs/);
    queues.delete("codex");
    expect(read()).toEqual(["@codex add tests", "@codex and the docs"]);
    say("claude", "@codex now ship it");
    queues.delete("codex"); teams.received("codex");
    expect(read()).toBeUndefined();
  });

  it("gives everyone who was waiting a turn when the person writes to a paused team", () => {
    const { teams, team, say, sent } = board({ wakes: TEAM_WAKE_LIMIT });
    expect(say("claude", "@codex tests, @grok docs")).toContain("waits for the person");
    expect(sent).toEqual([]);
    teams.apply("t", { type: "post", text: "@codex carry on" });
    expect(sent).toEqual(["codex", "grok"]);
    expect(team().paused).toBeUndefined();
  });

  it("keeps a waiting tag across read_messages and unseen posts, and settles it once read and answered", () => {
    const { teams, queues, say } = board();
    say("claude", "@codex check auth\nHidden second line");
    expect(queues.get("codex")).toContain("Hidden second line");
    // Posting before reading the tag does not settle an unseen tag.
    say("codex", "@claude finished earlier task");
    expect(queues.has("codex")).toBe(true);
    // Reading advances readTo and shortens the waiting wake without dropping it.
    expect(teams.call("codex", "read_messages", {}).ok).toBe(true);
    expect(queues.get("codex")).toContain("(message 1, already read)");
    expect(queues.get("codex")).not.toContain("Hidden second line");
    // Answering after reading settles the tag and drops the wake.
    say("codex", "@claude auth looks good");
    expect(queues.has("codex")).toBe(false);
  });
});
