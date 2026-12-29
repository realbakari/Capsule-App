import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as harness from "@capsule/harness";
import { importContinuation, PRESET_HARNESSES, type Run } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";
import { claudeHistory, claudeProjectSlug, codexHistory, type HistorySource } from "./history-parsers.js";

vi.setConfig({ testTimeout: 60_000 });

function parse(source: HistorySource, lines: readonly string[], file: string) {
  const reader = source.reader(file);
  for (const line of lines) reader.line(line);
  return reader.result();
}

const CLAUDE_ID = "0f3c2a1e-5b7d-4c9e-8a21-6d4f0b9e1c22";
const CODEX_ID = "7a1d9e40-2c3b-4f56-9e8d-0b1c2d3e4f50";

function fixture(name: string, cwd: string): string {
  return readFileSync(fileURLToPath(new URL(`./fixtures/history/${name}`, import.meta.url)), "utf8").replaceAll("__CWD__", cwd);
}

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** A home folder holding one Claude Code session and one Codex rollout for `project`. */
function seedHome(home: string, project: string): void {
  const claudeDir = path.join(home, ".claude", "projects", claudeProjectSlug(project));
  mkdirSync(claudeDir, { recursive: true });
  writeFileSync(path.join(claudeDir, `${CLAUDE_ID}.jsonl`), fixture("claude-session.jsonl", project));
  const codexDir = path.join(home, ".codex", "sessions", "2026", "11", "03");
  mkdirSync(codexDir, { recursive: true });
  writeFileSync(path.join(codexDir, `rollout-2026-11-03T08-00-00-${CODEX_ID}.jsonl`), fixture("codex-rollout.jsonl", project));
  writeFileSync(path.join(codexDir, "rollout-2026-11-03T09-00-00-other.jsonl"), fixture("codex-rollout.jsonl", "/somewhere/else").replace(CODEX_ID, "other"));
}

async function setup(options: { mock: boolean }) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-import-")));
  const home = path.join(dir, "home");
  const project = path.join(dir, "project");
  mkdirSync(project, { recursive: true });
  seedHome(home, project);
  vi.stubEnv("HOME", home);
  vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(home, ".claude"));
  vi.stubEnv("CODEX_HOME", path.join(home, ".codex"));
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "state.sqlite"), userDataDir: dir, ...(options.mock ? { autoConnect: false } : {}) });
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanups.push(() => engine.stop());
  await engine.start();
  const created = engine.createProject({ name: "Fixture", workingDirectory: project });
  return { dir, home, project, engine, projectId: created.id };
}

describe("history parsers", () => {
  it("reads Claude Code prompts and final replies, skipping meta, commands, tool results, sidechains and bad lines", () => {
    const parsed = parse(claudeHistory, fixture("claude-session.jsonl", "/repo").split("\n"), `${CLAUDE_ID}.jsonl`)!;
    expect(parsed).toMatchObject({ nativeSessionId: CLAUDE_ID, cwd: "/repo", title: "Verbose flag", skipped: 1, lastActivity: "2026-11-02T10:00:30.000Z" });
    expect(parsed.turns).toEqual([
      { prompt: "Add a --verbose flag to the CLI", reply: "Added --verbose. It sets the log level to debug.", at: "2026-11-01T09:01:00.000Z" },
      { prompt: "Now write a test for it", reply: "Wrote cli.test.ts. It passes.", at: "2026-11-02T10:00:00.000Z" },
    ]);
  });

  it("reads Codex rollouts from their event messages, not the injected environment context", () => {
    const parsed = parse(codexHistory, fixture("codex-rollout.jsonl", "/repo").split("\n"), "rollout.jsonl")!;
    expect(parsed).toMatchObject({ nativeSessionId: CODEX_ID, cwd: "/repo", skipped: 1 });
    expect(parsed.turns.map(({ prompt, reply }) => ({ prompt, reply }))).toEqual([
      { prompt: "Rename the config loader", reply: "Renamed loadConfig to readConfig in three files." },
      { prompt: "Thanks, now update the docs", reply: "Updated the README." },
    ]);
  });

  it("falls back to response items for a rollout without event messages", () => {
    const lines = fixture("codex-rollout.jsonl", "/repo").split("\n").filter((line) => !line.includes("\"event_msg\""));
    expect(parse(codexHistory, lines, "rollout.jsonl")?.turns).toEqual([
      expect.objectContaining({ prompt: "Rename the config loader", reply: "Renamed loadConfig to readConfig in three files." }),
    ]);
  });

  it("reads a newer Codex rollout from its finished items, without what Codex added itself or its own app's codes", () => {
    const item = (value: Record<string, unknown>, thread = "a") => JSON.stringify({ timestamp: "2026-12-01T08:00:00.000Z", type: "event_msg", payload: { type: "item_completed", thread_id: thread, item: value } });
    const user = (text: string) => item({ type: "UserMessage", content: [{ type: "text", text }] });
    const agent = (text: string, thread?: string) => item({ type: "AgentMessage", content: [{ type: "Text", text }] }, thread);
    const injected = (text: string) => JSON.stringify({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
    const lines = [
      JSON.stringify({ type: "session_meta", payload: { id: "a", cwd: "/repo", source: "vscode" } }),
      injected("# AGENTS.md instructions for /repo\n\nBe brief."), injected("Watch the scores"), user("Watch the scores"),
      item({ type: "McpToolCall", tool: "automations.create", result: { structuredContent: { structuredContent: { automation: { id: "Automation_1", title: "Score watch", is_enabled: true, schedule: "RRULE:FREQ=DAILY" } } } } }),
      agent("Set up.\n\n\ue200genui\ue202{\"display_automation\":{\"automation_id\":\"Automation_1\"}}\ue201"), agent("From a subagent", "b"),
      user("Open the page"), agent("The page works."), agent("::browser-complete{title=\"Opened the page\"}"),
      user("Again"), agent("::browser-complete{title=\"Opened it again\"}"),
    ];
    const turns = parse(codexHistory, lines, "rollout.jsonl")!.turns;
    expect(turns.map((turn) => turn.prompt)).toEqual(["Watch the scores", "Open the page", "Again"]);
    expect(turns[0]!.reply).toMatch(/^Set up\.\n\n> \*\*Score watch\*\*\n>\n> Runs every day\./u);
    expect(turns.slice(1).map((turn) => turn.reply)).toEqual(["The page works.", "Opened it again"]);
    // Without finished items, what Codex added is still not the person's.
    expect(parse(codexHistory, lines.filter((line) => !line.includes("item_completed")), "rollout.jsonl")!.turns.map((turn) => turn.prompt)).toEqual(["Watch the scores"]);
    // A session Codex opened for itself is not a conversation.
    expect(parse(codexHistory, [lines[0]!.replace("\"vscode\"", "{\"subagent\":{\"other\":\"guardian\"}}"), ...lines.slice(1)], "rollout.jsonl")).toBeUndefined();
  });

  it("returns nothing for a file with no prompts or no folder", () => {
    expect(parse(claudeHistory, ["not json", "{}"], "x.jsonl")).toBeUndefined();
    expect(parse(codexHistory, ['{"type":"session_meta","payload":{"id":"a"}}'], "x.jsonl")).toBeUndefined();
  });
});

describe("how full an imported session's context is", () => {
  const claude = (...lines: object[]) => parse(claudeHistory, [
    { type: "user", sessionId: CLAUDE_ID, cwd: "/repo", message: { role: "user", content: "Start" } }, ...lines,
  ].map((line) => JSON.stringify(line)), `${CLAUDE_ID}.jsonl`)!.context;
  const reply = (input: number, over: object = {}, message: object = {}) => ({ type: "assistant", sessionId: CLAUDE_ID, cwd: "/repo", ...over,
    message: { role: "assistant", model: "claude-one", content: [{ type: "text", text: "Done" }], usage: { input_tokens: input, cache_read_input_tokens: 200, cache_creation_input_tokens: 30, output_tokens: 5 }, ...message } });
  const compacted = (compactMetadata: object) => ({ type: "system", subtype: "compact_boundary", sessionId: CLAUDE_ID, cwd: "/repo", compactMetadata });

  it("is what Claude's last reply was given and wrote", () => {
    expect(claude(reply(1000), reply(5000))).toEqual({ used: 5235, model: "claude-one" });
    // A reply made of several requests holds what its last one did.
    expect(claude(reply(9000, {}, { usage: { input_tokens: 9000, output_tokens: 90, iterations: [
      { type: "message", input_tokens: 4000, output_tokens: 40 }, { type: "message", input_tokens: 5000, output_tokens: 50 }, { type: "advisor_message", input_tokens: 1, output_tokens: 1 },
    ] } }))).toEqual({ used: 5050, model: "claude-one" });
  });

  it("passes over Claude Code's own error replies and its subagents", () => {
    const zero = { input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 0 };
    expect(claude(reply(1000), reply(0, { isApiErrorMessage: true }, { model: "<synthetic>", usage: zero }))).toEqual({ used: 1235, model: "claude-one" });
    expect(claude(reply(1000), reply(0, {}, { usage: zero }), reply(80_000, { isSidechain: true }))).toEqual({ used: 1235, model: "claude-one" });
    expect(claude(reply(0, { isApiErrorMessage: true }, { model: "<synthetic>", usage: zero }))).toBeUndefined();
  });

  it("is what a compaction left when nothing was said after it", () => {
    expect(claude(reply(150_000), compacted({ trigger: "auto", preTokens: 150_235, postTokens: 12_000 }))).toEqual({ used: 12_000, model: "claude-one" });
    expect(claude(reply(150_000), compacted({ trigger: "manual", preTokens: 150_235 }))).toBeUndefined();
    expect(claude(reply(150_000), compacted({ trigger: "auto", preTokens: 1, postTokens: 12_000 }), reply(14_000))).toEqual({ used: 14_235, model: "claude-one" });
  });

  const count = (total: number, window: number | null = 258_400) => ({ type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: 900_000 }, last_token_usage: { total_tokens: total }, model_context_window: window } } });
  const codex = (...lines: object[]) => parse(codexHistory, [...fixture("codex-rollout.jsonl", "/repo").split("\n"), ...lines.map((line) => JSON.stringify(line))], "rollout.jsonl")!.context;

  it("is Codex's last count, with the limit beside it", () => {
    expect(codex()).toBeUndefined();
    expect(codex(count(40_000), count(61_000), { type: "event_msg", payload: { type: "token_count", info: null } })).toEqual({ used: 61_000, size: 258_400 });
    expect(codex(count(61_000, null))).toEqual({ used: 61_000 });
  });

  it("is unknown after a Codex compaction until the next count", () => {
    expect(codex(count(200_000), { type: "compacted", payload: { message: "Summary" } })).toBeUndefined();
    expect(codex(count(200_000), { type: "compacted", payload: { message: "Summary" } }, count(9_000), { type: "event_msg", payload: { type: "context_compacted" } })).toEqual({ used: 9_000, size: 258_400 });
  });
});

describe("resume decision", () => {
  it("resumes only on the direct route", () => {
    expect(importContinuation("direct")).toEqual({ continuation: "resume" });
    expect(importContinuation("gateway")).toMatchObject({ continuation: "replay", reason: expect.stringContaining("Gateway") });
    expect(importContinuation("mock").continuation).toBe("replay");
  });
});

describe("importing a session", () => {
  it("lists the folder's sessions, imports one as history that replays, and opens the same thread on a second import", async () => {
    const { engine, projectId, project } = await setup({ mock: true });
    const listing = await engine.listImportableSessions(projectId);
    expect(listing.sources).toEqual([{ agent: "claude", found: true }, { agent: "codex", found: true }]);
    expect(listing.sessions.map((item) => [item.agent, item.nativeSessionId, item.turnCount, item.continuation])).toEqual([
      ["codex", CODEX_ID, 2, "replay"],
      ["claude", CLAUDE_ID, 2, "replay"],
    ]);
    expect(listing.sessions[1]).toMatchObject({ title: "Verbose flag", cwd: project, firstPrompt: "Add a --verbose flag to the CLI" });

    const thread = await engine.importSession({ projectId, agent: "claude", nativeSessionId: CLAUDE_ID });
    expect(thread).toMatchObject({ title: "Verbose flag", harnessId: "claude", workspaceMode: "local", carryOver: { replayTranscript: true } });
    expect(thread.origin).toMatchObject({ kind: "import", agent: "claude", nativeSessionId: CLAUDE_ID, continuation: "replay" });
    expect(thread.directSession).toBeUndefined();
    expect(engine.listMessages(thread.id).map((message) => [message.role, message.content])).toEqual([
      ["user", "Add a --verbose flag to the CLI"],
      ["assistant", "Added --verbose. It sets the log level to debug."],
      ["user", "Now write a test for it"],
      ["assistant", "Wrote cli.test.ts. It passes."],
    ]);
    expect((await engine.importSession({ projectId, agent: "claude", nativeSessionId: CLAUDE_ID })).id).toBe(thread.id);
    expect((await engine.listImportableSessions(projectId)).sessions.find((item) => item.agent === "claude")?.importedAs).toBe(thread.id);
    await expect(engine.importSession({ projectId, agent: "codex", nativeSessionId: "missing" })).rejects.toThrow("no longer in the agent's history");
  });

  it("starts with the project's own permission when it is stricter", async () => {
    const { engine, projectId, project } = await setup({ mock: true });
    await engine.updateSettings({ defaultPermission: "approve-all" });
    mkdirSync(path.join(project, ".capsule"));
    writeFileSync(path.join(project, ".capsule", "settings.json"), JSON.stringify({ defaultPermission: "strict" }));
    expect((await engine.importSession({ projectId, agent: "claude", nativeSessionId: CLAUDE_ID })).permissionProfile).toBe("strict");
  });

  it.skipIf(!zlib.zstdCompressSync)("lists compressed and archived Codex sessions, reads a line of any length past, and counts what it cannot read", async () => {
    const { engine, projectId, project, home } = await setup({ mock: true });
    const rollout = (id: string) => fixture("codex-rollout.jsonl", project).replaceAll(CODEX_ID, id);
    const live = path.join(home, ".codex", "sessions", "2026", "11", "03");
    const archived = path.join(home, ".codex", "archived_sessions");
    mkdirSync(archived, { recursive: true });
    writeFileSync(path.join(live, "rollout-2026-11-03T10-00-00-packed.jsonl.zst"), zlib.zstdCompressSync(Buffer.from(rollout("packed"))));
    writeFileSync(path.join(archived, "rollout-2026-11-01T10-00-00-away.jsonl"), rollout("away"));
    const [first, ...rest] = rollout("huge").split("\n");
    writeFileSync(path.join(live, "rollout-2026-11-03T11-00-00-huge.jsonl"), [first, JSON.stringify({ type: "response_item", payload: { output: "x".repeat(9 * 1024 * 1024) } }), ...rest].join("\n"));
    const claudeDir = path.join(home, ".claude", "projects", claudeProjectSlug(project));
    writeFileSync(path.join(claudeDir, "locked.jsonl"), fixture("claude-session.jsonl", project));
    chmodSync(path.join(claudeDir, "locked.jsonl"), 0o000);

    const listing = await engine.listImportableSessions(projectId);
    expect(listing.sources).toEqual([{ agent: "claude", found: true, ...(process.getuid?.() === 0 ? {} : { unreadable: 1 }) }, { agent: "codex", found: true }]);
    const codex = Object.fromEntries(listing.sessions.filter((item) => item.agent === "codex").map((item) => [item.nativeSessionId, item]));
    expect(Object.keys(codex).sort()).toEqual([CODEX_ID, "away", "huge", "packed"].sort());
    expect(codex.away).toMatchObject({ archived: true, continuation: "replay", turnCount: 2 });
    expect(codex.huge).toMatchObject({ turnCount: 2, firstPrompt: "Rename the config loader" });
    const thread = await engine.importSession({ projectId, agent: "codex", nativeSessionId: "packed" });
    expect(engine.listMessages(thread.id)).toHaveLength(4);
  });

  it("finds nothing for a project whose folder no agent ran in", async () => {
    const { engine, dir } = await setup({ mock: true });
    const elsewhere = path.join(dir, "elsewhere");
    mkdirSync(elsewhere);
    const other = engine.createProject({ name: "Other", workingDirectory: elsewhere });
    expect((await engine.listImportableSessions(other.id)).sessions).toEqual([]);
  });

  it("resumes an imported Claude Code session by its id on the direct route", async () => {
    const { engine, projectId, dir } = await setup({ mock: false });
    const agent = fileURLToPath(new URL("../../claude/src/fixtures/agent.mjs", import.meta.url));
    const preset = PRESET_HARNESSES.find((item) => item.id === "claude")!;
    const original = preset.nativeCommand;
    preset.nativeCommand = { protocol: "claude", command: process.execPath, args: [agent, "normal"] };
    cleanups.push(() => { preset.nativeCommand = original; });
    const log = path.join(dir, "agent.log");
    vi.stubEnv("ELECTRON_RUN_AS_NODE", "1");
    vi.stubEnv("CAPSULE_CLAUDE_TEST_LOG", log);
    vi.spyOn(harness, "probeLoginStateNow").mockReturnValue("unknown");
    vi.spyOn(harness, "whichBinary").mockReturnValue(process.execPath);

    const thread = await engine.importSession({ projectId, agent: "claude", nativeSessionId: CLAUDE_ID });
    expect(thread.origin).toMatchObject({ continuation: "resume" });
    expect(thread.directSession).toMatchObject({ sessionId: CLAUDE_ID, harnessId: "claude" });
    const { run } = await engine.sendMessage({ sessionId: thread.id, content: "Keep going", agentId: "claude", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(run.id)?.status).toBe("completed"), { timeout: 20_000 });
    const args = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { args?: string[] }).find((line) => line.args)?.args ?? [];
    expect(args.join(" ")).toMatch(new RegExp(`--resume[= ]${CLAUDE_ID}`));
    expect(engine.listSessions().find((item) => item.id === thread.id)?.directSession?.sessionId).toBe(CLAUDE_ID);
  });

  /** Adds lines to the seeded transcripts, as if the agent had said more in a terminal. */
  function more(home: string, project: string, claudeTokens: number, codexTokens: number): void {
    appendFileSync(path.join(home, ".claude", "projects", claudeProjectSlug(project), `${CLAUDE_ID}.jsonl`), `\n${JSON.stringify({ type: "assistant", sessionId: CLAUDE_ID, cwd: project,
      message: { role: "assistant", model: "claude-one", content: [{ type: "text", text: "More" }], usage: { input_tokens: claudeTokens, output_tokens: 0 } } })}\n`);
    appendFileSync(path.join(home, ".codex", "sessions", "2026", "11", "03", `rollout-2026-11-03T08-00-00-${CODEX_ID}.jsonl`), `\n${JSON.stringify({ type: "event_msg",
      payload: { type: "token_count", info: { last_token_usage: { total_tokens: codexTokens }, model_context_window: 258_400 } } })}\n`);
  }
  /** A turn in another conversation in which Claude said how much `model` holds. */
  async function reported(engine: CapsuleEngine, projectId: string, model: string, size: number): Promise<void> {
    const other = await engine.createSession({ projectId, title: "Other" });
    const at = new Date().toISOString();
    const run = { id: `run_${model}_${size}`, projectId, sessionId: other.id, agentId: "claude", prompt: "Hello", status: "completed", createdAt: at, updatedAt: at } as Run;
    engine.repos.insertRun(run);
    engine.repos.insertRunEvent({ id: `evt_${model}_${size}`, runId: run.id, timestamp: at, type: "usage.context", message: "Agent-reported context usage", data: { context: { source: "agent", used: 1, size }, harnessId: "claude", model } });
  }

  it("keeps how full a resumed session is with the conversation", async () => {
    const { engine, projectId, home, project } = await setup({ mock: false });
    more(home, project, 150_000, 61_000);
    await reported(engine, projectId, "claude-two", 1_000_000);
    await reported(engine, projectId, "claude-one", 200_000);
    const claude = await engine.importSession({ projectId, agent: "claude", nativeSessionId: CLAUDE_ID });
    expect(claude.origin).toMatchObject({ context: { source: "agent", used: 150_000, size: 200_000 } });
    const codex = await engine.importSession({ projectId, agent: "codex", nativeSessionId: CODEX_ID });
    expect(engine.listSessions().find((item) => item.id === codex.id)?.origin).toMatchObject({ context: { used: 61_000, size: 258_400 } });
  });

  it("does not guess a limit Claude has not reported, or one the session is already past", async () => {
    const { engine, projectId, home, project } = await setup({ mock: false });
    more(home, project, 300_000, 61_000);
    await reported(engine, projectId, "claude-two", 1_000_000);
    await reported(engine, projectId, "claude-one", 200_000);
    const thread = await engine.importSession({ projectId, agent: "claude", nativeSessionId: CLAUDE_ID });
    expect(thread.origin).toMatchObject({ continuation: "resume" });
    expect(thread.origin).not.toHaveProperty("context");
  });

  it("keeps no reading for a session that starts afresh", async () => {
    const { engine, projectId, home, project } = await setup({ mock: true });
    more(home, project, 150_000, 61_000);
    const thread = await engine.importSession({ projectId, agent: "codex", nativeSessionId: CODEX_ID });
    expect(thread.origin).toMatchObject({ continuation: "replay" });
    expect(thread.origin).not.toHaveProperty("context");
  });
});
