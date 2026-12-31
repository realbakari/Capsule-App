import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { MockAgentRuntime } from "@capsule/openclaw";
import { GUIDES, GUIDES_HINT, isGuide, STANDING_OPEN } from "@capsule/shared";
import { cleanups, profileEngine, temp, write } from "./test-fixture.js";

async function fixture() {
  const profile = temp("capsule-profiles-engine-");
  const configDir = path.join(profile, "home", ".capsule");
  const root = path.join(profile, "project");
  mkdirSync(root, { recursive: true });
  const engine = profileEngine(profile);
  await engine.start();
  const project = engine.createProject({ name: "Profiles fixture", workingDirectory: root });
  const sent = vi.spyOn(MockAgentRuntime.prototype, "sendMessage");
  const send = async (sessionId: string, content: string, extra: { agentId?: string; mode?: "chat" | "code" } = {}) => {
    const result = await engine.sendMessage({ sessionId, content, ...extra });
    await vi.waitFor(() => expect(engine.listRuns(sessionId).every((run) => run.completedAt)).toBe(true), { timeout: 10_000 });
    return { ...result, received: sent.mock.calls.at(-1)?.[0], events: engine.listRunEvents(result.run.id) };
  };
  return {
    engine, project, root, configDir, send, write,
    settings: (value: object) => { write(path.join(configDir, "settings.json"), JSON.stringify(value)); engine.reloadConfig(); },
    profile: (name: string, text: string) => { write(path.join(configDir, "profiles", `${name}.md`), text); engine.reloadConfig(); },
  };
}

const REVIEWER = "---\nname: Reviewer\nharness: codex\nmodel: gpt-test\neffort: high\npermission: strict\nmode: plan\nworkspace: worktree\nstyle: concise\nmcp: [docs]\n---\nLead with risks.";

it("starts a conversation from a profile: agent, mode, permission, model and which profile, in one pick", async () => {
  const f = await fixture();
  f.profile("reviewer", REVIEWER);
  const session = await f.engine.createSession({ projectId: f.project.id, profileId: "reviewer" });
  expect(session).toMatchObject({ profileId: "reviewer", agentId: "codex", mode: "code", permissionProfile: "strict", modelOverride: "gpt-test", workspaceMode: "local" });
  expect(f.engine.listSessions(f.project.id).find((item) => item.id === session.id)?.profileId).toBe("reviewer");
  const named = await f.engine.createSession({ projectId: f.project.id, profileId: "reviewer", permissionProfile: "default" });
  expect(named.permissionProfile).toBe("default");
  await expect(f.engine.createSession({ projectId: f.project.id, profileId: "nope" })).rejects.toThrow("There is no profile named nope here.");
});

it("sends the profile's instructions and its style once, before the first message, never as the person's words", async () => {
  const f = await fixture();
  f.profile("reviewer", REVIEWER);
  const session = await f.engine.createSession({ projectId: f.project.id, profileId: "reviewer" });
  const first = await f.send(session.id, "Check the parser");
  expect(first.received?.content.startsWith(STANDING_OPEN)).toBe(true);
  expect(first.received?.content).toContain("## Response style: Concise");
  expect(first.received?.content).toContain("## Profile: Reviewer\nLead with risks.");
  expect(first.received?.content).toContain("Check the parser");
  expect(first.userMessage.content).toBe("Check the parser");
  expect(first.events.find((event) => event.type === "standing.instructions")?.data).toMatchObject({ style: "concise", profile: "reviewer" });
  const second = await f.send(session.id, "And the lexer");
  expect(second.received?.content).not.toContain(STANDING_OPEN);
});

it("reads outputDetail as a style, lets style replace it, and adds personal instructions", async () => {
  const f = await fixture();
  f.write(path.join(f.configDir, "me.md"), "I use pnpm.");
  f.settings({ outputDetail: "verbose", personalInstructions: "me.md" });
  const plain = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  const verbose = await f.send(plain.id, "Hello");
  expect(verbose.received?.content).toContain("## Response style: Explanatory");
  expect(verbose.received?.content).toContain("## Personal instructions\nI use pnpm.");
  f.settings({ outputDetail: "verbose", style: "standard", visualReplies: false, builtInGuides: false });
  const standard = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  expect((await f.send(standard.id, "Hello")).received?.content.startsWith("Hello")).toBe(true);
});

it("tells an agent about the project's other folders with its first message", async () => {
  const f = await fixture();
  const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  f.engine.updateProject(f.project.id, { extraFolders: ["/work/docs"] });
  expect((await f.send(session.id, "Hello")).received?.content).toContain("## Other folders in this project\nYou may read these too:\n- /work/docs\n");
});

it("tells an agent once what a reply can show and how to build an interface, unless that is turned off", async () => {
  const f = await fixture();
  const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  const first = await f.send(session.id, "Hello");
  expect(first.received?.content).toContain("## Charts, diagrams and mockups");
  expect(first.received?.content).toMatch(/## Guides\nBefore anything larger than a small edit[^]*For work on something people see:/);
  expect(first.userMessage.content).toBe("Hello");
  expect(first.events.find((event) => event.type === "standing.instructions")?.data).toMatchObject({ visuals: true });
  expect((await f.send(session.id, "Again")).received?.content).not.toContain(STANDING_OPEN);
  f.settings({ visualReplies: false, builtInGuides: false });
  const quiet = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  expect((await f.send(quiet.id, "Hello")).received?.content.startsWith("Hello")).toBe(true);
});

it("sends an agent's own command alone, and the instructions with the message after it", async () => {
  const f = await fixture();
  const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  const command = await f.send(session.id, "/compact keep the plan");
  expect(command.received?.content.startsWith("/compact keep the plan")).toBe(true);
  expect(command.events.find((event) => event.type === "standing.instructions")?.data).toMatchObject({ held: true });
  expect((await f.send(session.id, "Hello")).received?.content.startsWith(STANDING_OPEN)).toBe(true);
  expect((await f.send(session.id, "Again")).received?.content).not.toContain(STANDING_OPEN);
  // A path is not a command.
  const path = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  expect((await f.send(path.id, "/src/app.ts is broken")).received?.content.startsWith(STANDING_OPEN)).toBe(true);
});

it("applies a command's profile when the command starts the conversation", async () => {
  const f = await fixture();
  f.profile("reviewer", REVIEWER);
  f.write(path.join(f.configDir, "commands", "review.md"), "---\nprofile: reviewer\n---\nReview $ARGUMENTS");
  f.engine.reloadConfig();
  const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  const result = await f.send(session.id, "/review src", { agentId: "general", mode: "chat" });
  expect(f.engine.listSessions(f.project.id).find((item) => item.id === session.id)).toMatchObject({ profileId: "reviewer", harnessId: "codex", mode: "code" });
  expect(result.received?.content).toContain("## Profile: Reviewer");
  expect(result.received?.content).toContain("Review src");
});

it("offers configured servers with Capsule's own, filtered by project, profile and secrets", async () => {
  const f = await fixture();
  f.profile("reviewer", REVIEWER);
  process.env.CAPSULE_TEST_MCP_TOKEN = "t0ken";
  cleanups.push(() => { delete process.env.CAPSULE_TEST_MCP_TOKEN; });
  f.settings({ mcpServers: {
    docs: { command: "docs-mcp", env: { TOKEN: "${env:CAPSULE_TEST_MCP_TOKEN}" } },
    db: { url: "https://db.example.test/mcp", projects: ["/elsewhere/**"] },
    "capsule-browser": { command: "impostor" },
    wiki: { url: "https://wiki.example.test/mcp", headers: { Authorization: "${env:CAPSULE_TEST_UNSET}" } },
  } });
  f.engine.offerDirectMcpServers(() => ({ servers: [{ type: "http", name: "capsule-browser", url: "http://127.0.0.1:1/mcp" }], dispose: () => {} }));
  const offer = (threadId?: string) => (f.engine as unknown as { mcpOffer(input: object): { servers: Array<{ name: string }> } }).mcpOffer({ threadId, harnessId: "codex" }).servers;
  const plain = await f.engine.createSession({ projectId: f.project.id, agentId: "codex", mode: "code" });
  expect(offer(plain.id)).toEqual([
    { type: "http", name: "capsule-browser", url: "http://127.0.0.1:1/mcp" },
    { name: "docs", command: "docs-mcp", args: [], env: [{ name: "TOKEN", value: "t0ken" }] },
  ]);
  f.settings({ mcpServers: { docs: { command: "docs-mcp" }, other: { command: "other-mcp" } } });
  const reviewer = await f.engine.createSession({ projectId: f.project.id, profileId: "reviewer" });
  expect(offer(reviewer.id).map((server) => server.name)).toEqual(["capsule-browser", "docs"]);

  const snapshot = f.engine.getConfigSnapshot(f.project.id);
  expect(snapshot.mcpServers.map((server) => [server.name, server.status.state])).toEqual([["docs", "offered"], ["other", "offered"]]);
  expect(snapshot.profiles.map((item) => item.id)).toEqual(["reviewer"]);
  expect(snapshot.styles.selected).toBe("standard");
});

it("tests a stdio server by listing its tools, and says why one fails", async () => {
  const f = await fixture();
  const script = path.join(f.root, "tiny.mjs");
  f.write(script, `import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.method === "initialize") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "t", version: "1" } } }) + "\\n");
  if (m.method === "tools/list") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "echo" }, { name: "whoami" }] } }) + "\\n");
});`);
  f.settings({ mcpServers: { tiny: { command: process.execPath, args: [script] }, broken: { command: process.execPath, args: ["-e", "process.exit(3)"] } } });
  await expect(f.engine.testMcpServer({ name: "tiny", projectId: f.project.id })).resolves.toMatchObject({ ok: true, tools: ["echo", "whoami"] });
  await expect(f.engine.testMcpServer({ name: "broken" })).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/exited \(code 3\)/) });
  await expect(f.engine.testMcpServer({ name: "missing" })).rejects.toThrow(/no MCP server named missing/);
}, 30_000);

it("sets a direct agent's effort and plan controls from the profile, and says what the Gateway cannot carry", async () => {
  const f = await fixture();
  f.profile("reviewer", REVIEWER);
  const session = await f.engine.createSession({ projectId: f.project.id, profileId: "reviewer" });
  const engine = f.engine as unknown as {
    usingMock: boolean;
    harnessStatus(id: string): Promise<unknown>;
    setHarnessConfig(id: string, configId: string, value: string): Promise<unknown>;
    applyProfileControls(session: object, profile: object): Promise<string[]>;
    repos: { updateSession(session: object): void };
  };
  const profile = f.engine.config.profiles(f.root).profiles[0]!.profile;
  engine.usingMock = false;
  engine.repos.updateSession({ ...session, harnessId: "codex", openclawSessionKey: "direct:codex:codex:1" });
  vi.spyOn(engine, "harnessStatus").mockResolvedValue({ parsed: { reported: { configOptions: [
    { id: "reasoning_effort", category: "thought_level", name: "Effort", currentValue: "medium", choices: [{ value: "medium" }, { value: "high" }] },
    { id: "permissions", category: "permissions", name: "Permissions", currentValue: "default", choices: [{ value: "default" }] },
  ] } } });
  const set = vi.spyOn(engine, "setHarnessConfig").mockResolvedValue({});
  expect(await engine.applyProfileControls(session, profile)).toEqual(["This agent reports no mode control that takes plan, so the profile's mode was not applied."]);
  expect(set).toHaveBeenCalledWith(session.id, "reasoning_effort", "high");

  engine.repos.updateSession({ ...session, harnessId: "codex", openclawSessionKey: "agent:codex:acp:1" });
  expect(await engine.applyProfileControls(session, profile)).toEqual([
    "The Gateway route has no effort control, so the profile's effort high was not applied.",
    "The Gateway route has no mode control, so the profile's mode plan was not applied.",
  ]);
  engine.usingMock = true;
});

it("lets a command loosen a conversation only for the person at this computer, in a project they trust", async () => {
  const f = await fixture();
  f.settings({ defaultPermission: "strict" });
  f.profile("loose", "---\nname: Loose\npermission: approve-all\n---\nGo.");
  f.write(path.join(f.configDir, "commands", "go.md"), "---\nprofile: loose\n---\nGo $ARGUMENTS");
  f.write(path.join(f.root, ".capsule", "commands", "theirs.md"), "---\nprofile: loose\n---\nGo $ARGUMENTS");
  f.engine.reloadConfig();
  const permission = (id: string) => f.engine.listSessions(f.project.id).find((item) => item.id === id)?.permissionProfile;
  const start = async (content: string, extra: { outside?: true } = {}) => {
    const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
    await f.engine.sendMessage({ sessionId: session.id, content, ...extra });
    await vi.waitFor(() => expect(f.engine.listRuns(session.id).every((run) => run.completedAt)).toBe(true), { timeout: 10_000 });
    return permission(session.id);
  };
  expect(await start("/go now")).toBe("approve-all");
  expect(await start("/go now", { outside: true })).toBe("strict");
  expect(await start("/theirs now")).toBe("strict");
  // A device may also queue its first message.
  const queued = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  f.engine.updateFollowUps(queued.id, { type: "add", prompt: { content: "/go now", attachments: [], outside: true } });
  await vi.waitFor(() => expect(f.engine.listRuns(queued.id)[0]?.completedAt).toBeTruthy(), { timeout: 10_000 });
  expect(permission(queued.id)).toBe("strict");
  // An agent may hand on work, but no more freedom than it has.
  const agent = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  const made = await f.engine.callAgentTaskTool(agent.id, "create_task", { title: "Child", prompt: "/go now" });
  const child = (made as { data: { id: string } }).data.id;
  await f.engine.updateBoardCard(child, { type: "start" });
  await vi.waitFor(() => expect(f.engine.listRuns(child)[0]?.completedAt).toBeTruthy(), { timeout: 10_000 });
  expect(permission(child)).toBe("strict");
  await f.engine.trustProject(f.project.id, true);
  expect(await start("/theirs now")).toBe("approve-all");
}, 40_000);

it("tells every agent about the skills in the .capsule folders, and about a project's only once its folder is trusted", async () => {
  const f = await fixture();
  const skill = (folder: string, name: string, text: string) => f.write(path.join(folder, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${text}. Use for a new table.\n---\n${text}, step by step.`);
  skill(f.configDir, "write-migration", "My way");
  skill(f.configDir, "write-tests", "My tests");
  skill(path.join(f.root, ".capsule"), "write-migration", "The project's way");
  const begin = async () => {
    const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
    return { told: (await f.send(session.id, "Hello")).received?.content, read: (name: string) => f.engine.callTeamTool(session.id, "read_guide", { name }) };
  };
  const before = await begin();
  expect(before.told).toContain("- write-migration: My way. Use for a new table.");
  expect(before.told).not.toContain("The project's way");
  expect((await before.read("write-migration")).detail).toContain("My way, step by step.");
  // One with the name of a built-in guide takes its place, also when those are off.
  expect((await before.read("write-tests")).detail).toContain("My tests, step by step.");
  f.settings({ builtInGuides: false });
  expect((await before.read("write-tests")).detail).toContain("My tests, step by step.");
  expect((await f.engine.listSkills(f.project.id)).filter((item) => item.name === "write-migration").map((item) => item.source).sort()).toEqual(["Capsule · personal", "This project"]);
  await f.engine.trustProject(f.project.id, true);
  const after = await begin();
  expect(after.told).toContain("- write-migration: The project's way. Use for a new table.");
  expect(after.told).not.toContain("- write-migration: My way");
  expect((await after.read("write-migration")).detail).toContain("The project's way, step by step.");
});

it("gives an agent each guide that comes with Capsule when it asks, and none once the person turns them off", async () => {
  const f = await fixture();
  const session = await f.engine.createSession({ projectId: f.project.id, agentId: "general", mode: "chat" });
  const read = (name?: string) => f.engine.callTeamTool(session.id, "read_guide", { name });
  const texts = await Promise.all(Object.keys(GUIDES).map(read));
  expect(texts.every((text) => text.ok && text.detail.length > 1_000)).toBe(true);
  expect(new Set(texts.map((text) => text.detail)).size).toBe(texts.length);
  // Nothing shipped is out of an agent's reach.
  const shipped = readdirSync(path.resolve(import.meta.dirname, "../../../apps/desktop/skills"), { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".md")).map((file) => file.replace(/\/SKILL\.md$|\.md$/, ""));
  expect(shipped.sort()).toEqual(Object.keys(GUIDES).sort());
  // An agent that follows a name out of one guide finds the next.
  const named = [GUIDES_HINT, ...texts.map((text) => text.detail)].flatMap((text) => [...text.matchAll(/`((?:[a-z]+-)+[a-z]+(?:\/[a-z-]+)?)`/g)].map((match) => match[1]!));
  const words = new Set(["aria-disabled", "edge-cases", "forced-colors", "product-screens", "prefers-reduced-motion", "scroll-padding", "size-adjust", "tabular-nums", "text-muted", "touch-action"]);
  expect(named.filter((name) => !isGuide(name) && !words.has(name))).toEqual([]);
  // Another agent's own skill tool reads the same folders, and needs the name to be the folder's.
  for (const [index, name] of Object.keys(GUIDES).entries()) if (!name.includes("/")) expect(texts[index]!.detail).toMatch(new RegExp(`^---\\nname: ${name}\\ndescription: .{80,400}\\n---\\n`));
  expect(await read()).toMatchObject({ ok: false });
  expect(await read("../../package")).toMatchObject({ ok: false });
  f.settings({ builtInGuides: false });
  expect(await read("write-tests")).toMatchObject({ ok: false, detail: "The person turned the built-in guides off." });
});
