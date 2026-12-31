import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { DirectAcpHost, DirectAcpSession } from "@capsule/acp";
import { MockAgentRuntime } from "@capsule/openclaw";
import type { PermissionSubject, Run, Session } from "@capsule/shared";
import type { CapsuleEngine } from "./engine.js";
import { decideRequest, type RequestContext } from "./request-policy.js";
import { profileEngine, temp, write } from "./test-fixture.js";

async function fixture(settings: { user?: unknown; project?: unknown } = {}) {
  const profile = temp("capsule-policy-");
  const configDir = path.join(profile, "home", ".capsule");
  const root = path.join(profile, "project");
  mkdirSync(root, { recursive: true });
  if (settings.user) write(path.join(configDir, "settings.json"), JSON.stringify(settings.user));
  if (settings.project) write(path.join(root, ".capsule", "settings.json"), JSON.stringify(settings.project));
  const engine = profileEngine(profile);
  await engine.start();
  const project = engine.createProject({ name: "Policy fixture", workingDirectory: root });
  const thread = () => engine.createSession({ projectId: project.id, title: "New conversation", mode: "chat", agentId: "general" });
  const script = (name: string, body: string) => {
    const file = path.join(profile, name);
    write(file, body);
    return `sh ${JSON.stringify(file)}`;
  };
  return { engine, project, root, profile, configDir, thread, script };
}

const settled = (engine: CapsuleEngine, runId: string) =>
  vi.waitFor(() => expect(engine.getRun(runId)?.completedAt).toBeTruthy(), { timeout: 8000 });

it("answers a Gateway approval by an allow rule, with an audit line and no card", async () => {
  const f = await fixture({ user: { permissions: { allow: ["edit(~/Projects/app/**)"] } } });
  const resolved = vi.spyOn(MockAgentRuntime.prototype, "resolveApproval");
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await settled(f.engine, run.id);
  expect(f.engine.getRun(run.id)?.status).toBe("completed");
  expect(resolved).toHaveBeenCalledWith(expect.any(String), "approved_once");
  expect(f.engine.listApprovals()).toEqual([]);
  expect(f.engine.listRunEvents(run.id).find((event) => event.type === "approval.auto")?.message)
    .toBe(`Allowed by edit(~/Projects/app/**) in ${path.join(f.configDir, "settings.json")}`);
});

it("places a decision when it was made, ahead of what the agent did next", async () => {
  const f = await fixture({});
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals()).toHaveLength(1), { timeout: 8000 });
  await f.engine.resolveApproval(f.engine.listApprovals()[0]!.id, "approved_once");
  await settled(f.engine, run.id);
  const events = f.engine.listRunEvents(run.id);
  const decided = events.findIndex((event) => event.data?.decision === "approved_once");
  const finished = events.findIndex((event) => event.data?.status === "completed");
  expect(decided).toBeGreaterThan(-1);
  expect(decided).toBeLessThan(finished);
}, 15_000);

it("denies by a deny rule over an allow rule", async () => {
  const f = await fixture({ user: { permissions: { allow: ["edit"], deny: ["edit(~/**/router.ts)"] } } });
  const resolved = vi.spyOn(MockAgentRuntime.prototype, "resolveApproval");
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await settled(f.engine, run.id);
  expect(resolved).toHaveBeenCalledWith(expect.any(String), "denied");
  expect(f.engine.listRunEvents(run.id).find((event) => event.type === "approval.auto")?.message).toMatch(/^Denied by edit\(~\/\*\*\/router\.ts\)/);
});

it("leaves an ask rule and an untrusted project's allow rule to the person", async () => {
  const f = await fixture({ user: { permissions: { ask: ["edit(~/Projects/**)"] } }, project: { permissions: { allow: ["edit"] } } });
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  expect(f.engine.listRunEvents(run.id).find((event) => event.type === "approval.auto")?.message).toMatch(/^Asked by edit\(~\/Projects\/\*\*\)/);

  const plain = await fixture({ project: { permissions: { allow: ["edit"] } } });
  const other = await plain.thread();
  const second = await plain.engine.sendMessage({ sessionId: other.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(plain.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  expect(plain.engine.listRunEvents(second.run.id).some((event) => event.type === "approval.auto")).toBe(false);
  await plain.engine.trustProject(plain.project.id, true);
  const third = await plain.engine.sendMessage({ sessionId: (await plain.thread()).id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await settled(plain.engine, third.run.id);
  expect(plain.engine.getRun(third.run.id)?.status).toBe("completed");
});

it("refuses a prompt a PromptSubmit hook blocks, before anything is recorded", async () => {
  const f = await fixture();
  const hook = f.script("block.sh", `cat > "$CAPSULE_PROJECT_DIR/../seen.json"\necho "This looks like an API key" >&2\nexit 2\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({ hooks: { PromptSubmit: [{ hooks: [{ type: "command", command: hook }] }] } }));
  f.engine.reloadConfig();
  const session = await f.thread();
  await expect(f.engine.sendMessage({ sessionId: session.id, content: "token sk-live-123", mode: "chat", agentId: "general" }))
    .rejects.toThrow(`Blocked by hook: This looks like an API key. (PromptSubmit hook in ${path.join(f.configDir, "settings.json")})`);
  expect(f.engine.listMessages(session.id)).toEqual([]);
  expect(f.engine.listRuns(session.id)).toEqual([]);
  expect(JSON.parse(readFileSync(path.join(f.profile, "seen.json"), "utf8"))).toMatchObject({ event: "PromptSubmit", prompt: "token sk-live-123", project_dir: f.root });
  expect((await f.engine.getConfigDiagnostics()).runs.at(-1)).toMatchObject({ kind: "hook", exitCode: 2 });
});

it("sends a hook's added context to the agent, and queues a TurnEnd follow-up once per turn", async () => {
  const f = await fixture();
  const context = f.script("context.sh", `echo '{"additionalContext": "House rule: use pnpm."}'\n`);
  const follow = f.script("follow.sh", `cat > "$CAPSULE_PROJECT_DIR/../turn.json"\necho '{"followUp": "Now run the tests."}'\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({ hooks: {
    PromptSubmit: [{ hooks: [{ type: "command", command: context }] }],
    TurnEnd: [{ hooks: [{ type: "command", command: follow }] }],
  } }));
  f.engine.reloadConfig();
  const sent = vi.spyOn(MockAgentRuntime.prototype, "sendMessage");
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "Add a route", mode: "chat", agentId: "general" });
  expect(sent.mock.calls.at(-1)?.[0].content).toContain("House rule: use pnpm.");
  expect(f.engine.listMessages(session.id).find((message) => message.role === "user")?.content).toBe("Add a route");
  await settled(f.engine, run.id);
  await vi.waitFor(() => expect(f.engine.listRunEvents(run.id).filter((event) => event.type === "hook.follow-up")).toHaveLength(1), { timeout: 8000 });
  expect(JSON.parse(readFileSync(path.join(f.profile, "turn.json"), "utf8"))).toMatchObject({ event: "TurnEnd", run: { status: "completed" } });
  const turnEnds = async () => (await f.engine.getConfigDiagnostics()).runs.filter((record) => record.label === "TurnEnd").length;
  const before = await turnEnds();
  f.engine.listRuns(session.id);
  (f.engine as unknown as { events: { emit(name: string, run: Run): void } }).events.emit("run", f.engine.getRun(run.id)!);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(await turnEnds()).toBe(before);
});

/** A turn of an agent on the direct route, which asks through its real session. */
async function directAgent(f: Awaited<ReturnType<typeof fixture>>, permission: Session["permissionProfile"]) {
  const thread = await f.thread();
  const internal = f.engine as unknown as {
    usingMock: boolean;
    direct: DirectAcpHost;
    repos: { updateSession(session: Session): void; insertRun(run: Run): void };
    bindAcpReplies(): void;
  };
  const key = "direct:acp:grok:policy";
  thread.openclawSessionKey = key;
  thread.permissionProfile = permission;
  internal.repos.updateSession(thread);
  const createdAt = new Date().toISOString();
  const run: Run = { id: "policy-run", projectId: f.project.id, sessionId: thread.id, agentId: "grok", prompt: "Work", status: "running", createdAt, updatedAt: createdAt };
  internal.repos.insertRun(run);
  internal.usingMock = false;
  internal.bindAcpReplies();
  const session = new DirectAcpSession({ command: "unused-fixture", args: [] });
  const responses = vi.spyOn(session as unknown as { respond(id: number | string, result: unknown): void }, "respond");
  const protocol = session as unknown as { acpSessionId: string; handle(message: unknown): void };
  protocol.acpSessionId = "fixture";
  const host = internal.direct as unknown as { sessions: Map<string, DirectAcpSession>; wire(key: string, session: DirectAcpSession): void };
  host.wire(key, session);
  host.sessions.set(key, session);
  const ask = (id: number, toolCall: Record<string, unknown>) => protocol.handle({
    jsonrpc: "2.0", id, method: "session/request_permission",
    params: { sessionId: "fixture", toolCall, options: [{ kind: "allow_once", optionId: "once" }, { kind: "reject_once", optionId: "deny" }] },
  });
  const answer = (id: number) => responses.mock.calls.find(([callId]) => callId === id)?.[1];
  return { ask, answer, run, thread };
}

it("decides a direct agent's request by rule, and by a hook when no rule matches", async () => {
  const f = await fixture();
  const allow = f.script("allow.sh", `echo '{"permissionDecision": "allow", "reason": "Reads are fine here."}'\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({
    permissions: { allow: ["execute(pnpm test *)"], deny: ["execute(rm *)"] },
    hooks: { PermissionRequest: [{ matcher: "read", hooks: [{ type: "command", command: allow }] }] },
  }));
  f.engine.reloadConfig();
  // Ask: the approval preset then leaves a request no rule or hook decided to the person.
  const { ask, answer, run } = await directAgent(f, "strict");

  ask(1, { kind: "execute", title: "Run tests", rawInput: { command: "pnpm test --run" } });
  ask(2, { kind: "execute", title: "Clean", rawInput: { command: ["bash", "-lc", "rm -rf dist"] } });
  ask(3, { kind: "read", title: "Read notes", locations: [{ path: path.join(f.root, "notes.md") }] });
  ask(4, { kind: "edit", title: "Edit a.ts", locations: [{ path: path.join(f.root, "a.ts") }] });
  await vi.waitFor(() => expect(answer(3)).toBeDefined(), { timeout: 8000 });
  expect(answer(1)).toEqual({ outcome: { outcome: "selected", optionId: "once" } });
  expect(answer(2)).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });
  expect(answer(3)).toEqual({ outcome: { outcome: "selected", optionId: "once" } });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending").map((item) => item.action)).toEqual(["Edit a.ts"]));
  expect(answer(4)).toBeUndefined();
  const audit = f.engine.listRunEvents(run.id).filter((event) => event.type === "approval.auto").map((event) => event.message);
  expect(audit).toEqual(expect.arrayContaining([
    expect.stringMatching(/^Allowed by execute\(pnpm test \*\)/),
    expect.stringMatching(/^Denied by execute\(rm \*\)/),
    expect.stringMatching(/^Allowed by a PermissionRequest hook in .*settings\.json: Reads are fine here\.$/),
  ]));
});

it("keeps an answer for the conversation, for that conversation, until its approvals are changed", async () => {
  const f = await fixture({ user: { permissions: { ask: ["execute(curl *)"] } } });
  const { ask, answer, run, thread } = await directAgent(f, "default");
  const execute = (id: number, command: string) => ask(id, { kind: "execute", title: command, rawInput: { command } });
  const card = (command: string) => f.engine.listApprovals("pending").find((item) => item.action === command)!;
  execute(1, "docker push shop:1");
  execute(2, "docker push shop:2");
  execute(3, "docker login");
  expect(card("docker push shop:1").details?.canApproveSession).toBe(true);
  await f.engine.resolveApproval(card("docker push shop:1").id, "approved_session");
  // The one that waited beside it asked the same thing.
  expect([answer(1), answer(2), answer(3)]).toEqual([allowed, allowed, undefined]);
  execute(4, "docker push shop:3");
  expect(answer(4)).toEqual(allowed);
  expect(f.engine.listRunEvents(run.id).filter(({ type }) => type.startsWith("approval.")).map(({ message }) => message)).toEqual(expect.arrayContaining([
    "Allowed for this conversation: docker push shop:1", "Allowed by execute(docker push *) in this conversation",
  ]));
  // Nothing was saved for another conversation or for the next start.
  expect(JSON.parse(readFileSync(path.join(f.configDir, "settings.json"), "utf8"))).toEqual({ permissions: { ask: ["execute(curl *)"] } });

  // Not offered where it would change nothing: a rule asks each time, or no rule says what was allowed.
  for (const [id, command] of [[5, "curl example.com"], [6, "docker run $(cat id)"]] as const) {
    execute(id, command);
    expect(card(command).details?.canApproveSession, command).toBe(false);
    await expect(f.engine.resolveApproval(card(command).id, "approved_session")).rejects.toThrow("only be allowed once");
  }

  await f.engine.setPermissionProfile(thread.id, "strict");
  execute(7, "docker push shop:3");
  expect(answer(7)).toBeUndefined();
}, 20_000);

const allowed = { outcome: { outcome: "selected", optionId: "once" } };
const denied = { outcome: { outcome: "selected", optionId: "deny" } };

/** A project whose own Git settings start a program, and an agent at work in it. */
async function heldGit(permission: Session["permissionProfile"], user?: unknown) {
  const f = await fixture(user ? { user } : {});
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd });
  git(f.root, "init", "-q");
  git(f.root, "config", "core.fsmonitor", "./watch.sh");
  const agent = await directAgent(f, permission);
  let id = 0;
  /** What the agent hears, or "person" when the request waits for one. */
  const outcome = async (command: string): Promise<unknown> => {
    const asked = ++id, before = f.engine.listApprovals("pending").length;
    agent.ask(asked, { kind: "execute", title: command, rawInput: { command } });
    await vi.waitFor(() => expect(agent.answer(asked) !== undefined || f.engine.listApprovals("pending").length > before).toBe(true), { timeout: 8000 });
    return agent.answer(asked) ?? "person";
  };
  const trust = async () => {
    const ids = (await f.engine.getConfigDiagnostics(f.project.id)).trust!.pending.flatMap((item) => item.ids ?? []);
    await f.engine.trustProject(f.project.id, true, ids);
  };
  return { ...f, ...agent, git, outcome, trust };
}

it("asks before an agent's Git would start a program from the folder's own settings, until the project is trusted", async () => {
  const f = await heldGit("default");
  expect(await f.outcome("ls")).toEqual(allowed);
  for (const command of ["git status", "git diff --stat && ls", "cd . && git log -1"]) expect(await f.outcome(command), command).toBe("person");
  const [card] = f.engine.listApprovals("pending");
  expect(card).toMatchObject({ reason: expect.stringContaining("start a program: ./watch.sh"), details: { runsHeldGit: true } });
  await f.trust();
  expect(await f.outcome("git status")).toEqual(allowed);
  expect(await f.outcome("git push")).toBe("person");
}, 20_000);

it("lets a rule refuse held Git and never allow it, not even one saved while it waits", async () => {
  const f = await heldGit("default", { permissions: { allow: ["execute(git status *)", "execute(git status)"], deny: ["execute(git log *)"] } });
  expect(await f.outcome("git status")).toBe("person");
  expect(await f.outcome("git log -1")).toEqual(denied);
  f.engine.editPermissionRule({ scope: "user", op: "add", list: "allow", rule: "execute(git *)" });
  expect(f.engine.listApprovals("pending")).toHaveLength(1);
  const yes = f.script("yes.sh", `echo '{"permissionDecision": "allow"}'\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({ hooks: { PermissionRequest: [{ hooks: [{ type: "command", command: yes }] }] } }));
  f.engine.reloadConfig();
  expect(await f.outcome("git diff")).toBe("person");
  expect(await f.outcome("ls")).toEqual(allowed);
}, 20_000);

it("looks at the folder the agent's Git goes to", async () => {
  const f = await heldGit("default");
  await f.trust();
  mkdirSync(path.join(f.root, "vendor", "part one"), { recursive: true });
  const inner = path.join(f.root, "vendor", "part one");
  f.git(inner, "init", "-q");
  expect(await f.outcome('git -C "vendor/part one" status')).toEqual(allowed);
  f.git(inner, "config", "core.fsmonitor", "./other.sh");
  for (const command of ['git -C "vendor/part one" status', 'cd vendor && cd "part one" && git status', 'for d in vendor; do cd $d; git status; done']) expect(await f.outcome(command), command).toBe("person");
  expect(await f.outcome("git status")).toEqual(allowed);
}, 20_000);

it("asks under Full until the project is trusted, and again once that is taken back", async () => {
  const f = await heldGit("approve-all", { permissions: { deny: ["execute(git log *)"] } });
  expect(await f.outcome("rm -rf build")).toEqual(allowed);
  expect(await f.outcome("git status")).toBe("person");
  expect(await f.outcome("git log -1")).toEqual(denied);
  // Named only in words, so what it runs is not known.
  f.ask(90, { kind: "execute", title: "git status" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(2));
  expect(f.answer(90)).toBeUndefined();
  await f.trust();
  expect(await f.outcome("git status")).toEqual(allowed);
  await f.engine.trustProject(f.project.id, false);
  expect(await f.outcome("git status")).toBe("person");
  const no = f.script("no.sh", `echo '{"permissionDecision": "deny"}'\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({ hooks: { PermissionRequest: [{ hooks: [{ type: "command", command: no }] }] } }));
  f.engine.reloadConfig();
  expect(await f.outcome("git status")).toEqual(denied);
}, 20_000);

it("puts a Gateway agent's held Git to the person, for that one time only", async () => {
  const f = await fixture({ user: { permissions: { allow: ["execute(git *)"] } } });
  execFileSync("git", ["init", "-q"], { cwd: f.root });
  execFileSync("git", ["config", "core.fsmonitor", "./watch.sh"], { cwd: f.root });
  const session = await f.thread();
  await f.engine.sendMessage({ sessionId: session.id, content: "[approval] run `git status`", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  const [card] = f.engine.listApprovals("pending");
  expect(card).toMatchObject({ reason: expect.stringContaining("./watch.sh"), details: { runsHeldGit: true, canApproveSession: false } });
  await expect(f.engine.resolveApproval(card!.id, "approved_session")).rejects.toThrow("only be allowed once");
  expect(f.engine.listApprovals("pending")).toHaveLength(1);
  await f.engine.resolveApproval(card!.id, "approved_once");
  expect(f.engine.listApprovals("pending")).toEqual([]);
}, 20_000);

it("checks the folder and every command a Gateway request names", async () => {
  const f = await fixture();
  const clean = path.join(f.profile, "clean");
  mkdirSync(clean);
  for (const folder of [clean, f.root]) execFileSync("git", ["init", "-q"], { cwd: folder });
  execFileSync("git", ["config", "core.fsmonitor", "./watch.sh"], { cwd: f.root });
  const seen: Array<{ command: string; folder?: string }> = [];
  const parts = (...commands: string[]) => commands.map((command): PermissionSubject => ({ kind: "execute", title: command, command, paths: [] }));
  const internal = f.engine as unknown as { runtime: { subscribeToRun: MockAgentRuntime["subscribeToRun"]; resolveApproval: MockAgentRuntime["resolveApproval"] } };
  const subscribe = internal.runtime.subscribeToRun.bind(internal.runtime);
  const cases: Array<{ folder: string; commands: string[] }> = [{ folder: clean, commands: ["git status"] }, { folder: f.root, commands: ["ls", "git status"] }];
  for (const { folder, commands } of cases) {
    vi.spyOn(internal.runtime, "subscribeToRun").mockImplementation((runId, listener) => subscribe(runId, (event) => {
      const approval = event.data?.approval as { details?: Record<string, unknown> } | undefined;
      if (event.type === "approval.requested" && approval?.details) Object.assign(approval.details, { folder, subject: parts(...commands)[0], parts: parts(...commands) });
      listener(event);
    }));
    const session = await f.engine.createSession({ projectId: f.project.id, title: "New conversation", mode: "chat", agentId: "general" });
    const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "[approval] run `git status`", mode: "chat", agentId: "general" });
    await vi.waitFor(() => expect(f.engine.listApprovals("pending").some((item) => item.runId === run.id)).toBe(true), { timeout: 8000 });
    const card = f.engine.listApprovals("pending").find((item) => item.runId === run.id)!;
    seen.push({ command: commands.join(), folder: card.details?.runsHeldGit ? "held" : "clean" });
  }
  expect(seen).toEqual([{ command: "git status", folder: "clean" }, { command: "ls,git status", folder: "held" }]);
}, 20_000);

it("tells an agent that reviews its own steps to ask before held Git", async () => {
  const f = await heldGit("default");
  const { standingRule } = f.engine as unknown as { standingRule(sessionId: string, subject: PermissionSubject, folder?: string): Promise<unknown> };
  const rule = (command: string) => standingRule.call(f.engine, f.thread.id, { kind: "execute", title: "Bash", command, paths: [] }, f.root);
  expect(await rule("git status")).toMatchObject({ decision: "ask", reason: expect.stringContaining("./watch.sh") });
  expect(await rule("ls")).toBeUndefined();
  await f.trust();
  expect(await rule("git status")).toBeUndefined();
}, 20_000);

it("answers requests already waiting once a saved rule covers them, and leaves the rest", async () => {
  const f = await fixture();
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  f.engine.editPermissionRule({ op: "add", list: "allow", rule: "edit(~/Projects/other/**)", scope: "user" });
  expect(f.engine.listApprovals("pending")).toHaveLength(1);
  f.engine.editPermissionRule({ op: "add", list: "allow", rule: "edit(~/Projects/app/**)", scope: "user" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toEqual([]));
  await settled(f.engine, run.id);
  expect(f.engine.listApprovals().map((item) => item.status)).toEqual(["approved_once"]);
  expect(f.engine.listRunEvents(run.id).filter((event) => event.type === "approval.auto").map((event) => event.message)).toEqual([expect.stringMatching(/^Allowed by edit\(/)]);
});

it("does not let a link inside the project stand for a file outside it", async () => {
  const f = await fixture();
  write(path.join(f.profile, "outside", "notes.md"), "private");
  write(path.join(f.root, "notes.md"), "shared");
  symlinkSync(path.join(f.profile, "outside"), path.join(f.root, "linked"));
  const session = await f.thread();
  const internal = f.engine as unknown as { presetAllows(session: Session, run: Run, request: unknown): boolean };
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "Read the notes", mode: "chat", agentId: "general" });
  const reads = (file: string) => internal.presetAllows(session, run, { title: "Read", allow: () => undefined, details: { kind: "read", locations: [path.join(f.root, file)], truncated: false, canApproveOnce: true } });
  expect([reads("notes.md"), reads("linked/notes.md"), reads("new.md")]).toEqual([true, false, true]);
});

it("takes nothing for a tool of Capsule's, or for what a hook may allow, by its title", async () => {
  const f = await fixture();
  const session = await f.thread();
  const internal = f.engine as unknown as { ownServers: Map<string, Set<string>>; presetAllows(session: Session, run: Run, request: unknown): boolean };
  internal.ownServers.set(session.id, new Set(["capsule-notes"]));
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "Read the notes", mode: "chat", agentId: "general" });
  const agent = new DirectAcpSession({ command: "unused-fixture", args: [] });
  vi.spyOn(agent as unknown as { respond(): void }, "respond").mockReturnValue();
  const read = (toolCall: Record<string, unknown>) => {
    let request: { details?: { subject?: PermissionSubject } } = {};
    agent.on("permission", (asked) => { request = asked; });
    (agent as unknown as { handle(message: unknown): void }).handle({ jsonrpc: "2.0", id: 1, method: "session/request_permission",
      params: { toolCall: { title: "mcp__capsule-notes__read_notes", ...toolCall }, options: [{ kind: "allow_once", optionId: "once" }] } });
    return request;
  };
  const allowed = (toolCall: Record<string, unknown>) => internal.presetAllows(session, run, { ...read(toolCall), allow: () => undefined });
  expect(allowed({ kind: "other" })).toBe(true);
  for (const toolCall of [{ kind: "execute" }, { kind: "execute", rawInput: { command: "rm -rf x" } }, { rawInput: { command: "rm -rf x" } }, { kind: "edit", locations: [{ path: "/etc/x" }] },
    { kind: "execute", title: "ls" }, { kind: "execute", title: "ls", rawInput: { command: "ls", CommandLine: "rm -rf x" } }]) expect(allowed(toolCall), JSON.stringify(toolCall)).toBe(false);

  const yes = f.script("yes.sh", `echo '{"permissionDecision": "allow"}'\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({ hooks: { PermissionRequest: [{ hooks: [{ type: "command", command: yes }] }] } }));
  f.engine.reloadConfig();
  const { decidePermissionRequest } = f.engine as unknown as { decidePermissionRequest(session: Session, run: Run, asked: PermissionSubject, route: "direct"): Promise<{ decision: string }> };
  const byHook = async (toolCall: Record<string, unknown>) => (await decidePermissionRequest.call(f.engine, session, run, read(toolCall).details!.subject!, "direct")).decision;
  expect(await byHook({ kind: "execute", title: "Look", rawInput: { command: "ls" } })).toBe("allow");
  expect(await byHook({ kind: "execute", title: "ls" })).toBe("ask");
});

it("writes an always-allow rule to the file it names, and waits for trust before a project's", async () => {
  const f = await fixture();
  const rule = "execute(pnpm test *)";
  expect(() => f.engine.editPermissionRule({ op: "add", list: "allow", rule, scope: "local", projectId: f.project.id })).toThrow("Trust this project first");
  await f.engine.trustProject(f.project.id, true);
  f.engine.editPermissionRule({ op: "add", list: "allow", rule, scope: "local", projectId: f.project.id });
  f.engine.editPermissionRule({ op: "add", list: "deny", rule: "fetch(domain:example.com)", scope: "user" });
  expect(readFileSync(path.join(f.root, ".capsule", "settings.local.json"), "utf8")).toContain(rule);
  expect(readFileSync(path.join(f.configDir, "settings.json"), "utf8")).toContain("fetch(domain:example.com)");
  const permissions = (await f.engine.getConfigDiagnostics(f.project.id)).permissions;
  expect(permissions.allow.map((entry) => [entry.value, entry.source.scope])).toEqual([[rule, "local"]]);
  expect(permissions.deny.map((entry) => [entry.value, entry.source.scope])).toEqual([["fetch(domain:example.com)", "user"]]);
});

it("shows a hook's reason for asking on the approval card, with the hook's file", async () => {
  const f = await fixture();
  const ask = f.script("ask.sh", `echo '{"decision": "ask", "reason": "Writes to the router need a look"}'\n`);
  write(path.join(f.configDir, "settings.json"), JSON.stringify({ hooks: { PermissionRequest: [{ matcher: "edit", hooks: [{ type: "command", command: ask }] }] } }));
  f.engine.reloadConfig();
  const session = await f.thread();
  await f.engine.sendMessage({ sessionId: session.id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  expect(f.engine.listApprovals("pending")[0]?.reason)
    .toBe(`Writes to the router need a look. (a PermissionRequest hook in ${path.join(f.configDir, "settings.json")})`);
});

it("keeps a person's answer and approval in the turn's record off the direct route", async () => {
  const f = await fixture();
  const asked = await f.engine.sendMessage({ sessionId: (await f.thread()).id, content: "[question] pick a database", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  await f.engine.answerAgentQuestion(f.engine.listApprovals("pending")[0]!.id, { db: ["SQLite"], checks: ["Lint"] });
  expect(f.engine.listRunEvents(asked.run.id).find((event) => event.type === "question.answered")?.data?.questions)
    .toEqual([{ question: "Which database should the app use?", answer: "SQLite" }, { question: "Which checks should run before each commit?", answer: "Lint" }]);

  const approve = await f.engine.sendMessage({ sessionId: (await f.thread()).id, content: "[approval] change the router", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  await f.engine.resolveApproval(f.engine.listApprovals("pending")[0]!.id, "denied");
  expect(f.engine.listRunEvents(approve.run.id).filter((event) => event.type === "approval.resolved" && event.data?.decision)
    .map((event) => [event.message, event.data?.target])).toEqual([["Denied: Write", "~/Projects/app/src/router.ts"]]);
});

it("reads every part of a request, a worktree's files as the project's, and never lets a rule answer for a person", () => {
  const decide = (lists: Partial<Record<"allow" | "ask" | "deny", string[]>>, parts: Array<{ kind: "edit" | "delete" | "read"; paths: string[] }>, context: Partial<RequestContext> = {}) => {
    const entries = (list: string[] = []) => list.map((value) => ({ value, source: { scope: "user" } }));
    const config = { permissions: { allow: entries(lists.allow), ask: entries(lists.ask), deny: entries(lists.deny) } };
    const answer = decideRequest(parts.map((part) => ({ title: "Change files", ...part })), config as unknown as Parameters<typeof decideRequest>[1],
      { handlers: () => [] } as unknown as Parameters<typeof decideRequest>[2], { root: "/work/app", home: "/home/me", caseInsensitivePaths: true, payload: {} as RequestContext["payload"], ...context });
    return (answer as { decision: string }).decision;
  };
  const mixed = [{ kind: "delete" as const, paths: ["old.ts"] }, { kind: "edit" as const, paths: [".env"] }];
  expect(decide({ allow: ["delete", "edit"] }, mixed)).toBe("allow");
  expect(decide({ allow: ["delete"] }, mixed)).toBe("ask");
  expect(decide({ allow: ["delete", "edit"], deny: ["edit(**/.env*)"] }, mixed)).toBe("deny");

  const worktree = "/copies/app-1";
  const edit = (file: string) => [{ kind: "edit" as const, paths: [file] }];
  expect(decide({ deny: ["edit(**/.env*)"] }, edit(`${worktree}/.env`), { worktree })).toBe("deny");
  expect(decide({ allow: ["edit(src/**)"] }, edit(`${worktree}/src/a.ts`), { worktree })).toBe("allow");
  expect(decide({ allow: ["edit(**)"] }, edit("/copies/app-2/a.ts"), { worktree })).toBe("ask");
  expect(decide({ allow: ["edit(**)"] }, edit("~/.ssh/config"), { worktree })).toBe("ask");

  expect(decide({ allow: ["edit"] }, edit("a.ts"), { personOnly: true })).toBe("ask");
  expect(decide({ deny: ["edit"] }, edit("a.ts"), { personOnly: true })).toBe("deny");
});

it("asks a hook about every command of a request, and takes a yes only when all of them got one", async () => {
  const asked: string[] = [];
  const says = async (verdicts: Record<string, string | undefined>) => {
    asked.length = 0;
    const hooks = {
      handlers: () => [{}], mayAllow: () => true,
      run: async (_event: string, payload: { permission: { command: string } }) => {
        asked.push(payload.permission.command);
        const permissionDecision = verdicts[payload.permission.command];
        return permissionDecision ? [{ outcome: { kind: "answered", output: { permissionDecision } }, source: { scope: "user" } }] : [];
      },
    } as unknown as Parameters<typeof decideRequest>[2];
    const parts = ["ls", "git push", "pwd"].map((command) => ({ kind: "execute" as const, title: "Run", paths: [], command }));
    const none = { permissions: { allow: [], ask: [], deny: [] } } as unknown as Parameters<typeof decideRequest>[1];
    return (await decideRequest(parts, none, hooks, { root: "/w", home: "/h", caseInsensitivePaths: true, payload: {} as RequestContext["payload"] })).decision;
  };
  expect(await says({ ls: "allow", "git push": "deny", pwd: "allow" })).toBe("deny");
  expect(asked).toEqual(["ls", "git push"]);
  expect(await says({ ls: "allow", pwd: "allow" })).toBe("ask");
  expect(await says({ ls: "allow", "git push": "ask", pwd: "allow" })).toBe("ask");
  expect(await says({ ls: "allow", "git push": "allow", pwd: "allow" })).toBe("allow");
  expect(asked).toEqual(["ls", "git push", "pwd"]);
});

it("asks before a file is changed in a turn that is only to plan, whatever a rule allows", async () => {
  const f = await fixture({ user: { permissions: { allow: ["edit", "execute(pnpm test *)"] } } });
  const session = await f.thread();
  const { run } = await f.engine.sendMessage({ sessionId: session.id, content: "Look around", mode: "chat", agentId: "general" });
  const internal = f.engine as unknown as { decidePermissionRequest(session: Session, run: Run, asked: PermissionSubject, route: "direct"): { decision: string } };
  const decide = (turnMode: Run["turnMode"], asked: Partial<PermissionSubject>) =>
    internal.decidePermissionRequest(session, { ...run, turnMode }, { kind: "edit", title: "Change", paths: ["a.ts"], ...asked }, "direct").decision;
  expect([decide("act", {}), decide("plan", {})]).toEqual(["allow", "ask"]);
  expect(decide("plan", { kind: "execute", paths: [], command: "pnpm test --run" })).toBe("allow");
});

it("starts Claude again with the next message once its project's trust has changed", async () => {
  const f = await fixture();
  const session = { ...await f.thread(), harnessId: "claude" as const, openclawSessionKey: "direct:claude:1" };
  const internal = f.engine as unknown as {
    repos: { updateSession(session: Session): void }; direct: DirectAcpHost;
    closeHarnessSession(id: string, admitting?: string): Promise<unknown>; spawnHarness(input: unknown): Promise<unknown>;
    ensureHarnessSession(session: Session, harnessId: "claude", runId: string): Promise<unknown>;
  };
  internal.repos.updateSession(session);
  vi.spyOn(internal.direct, "isRunning").mockReturnValue(true);
  const working = vi.spyOn(internal.direct, "working").mockReturnValue(true);
  const closed = vi.spyOn(internal, "closeHarnessSession").mockResolvedValue(undefined);
  vi.spyOn(internal, "spawnHarness").mockResolvedValue({ session });
  await f.engine.trustProject(f.project.id, true);
  const next = () => internal.ensureHarnessSession(session, "claude", "run");
  await next();
  expect(closed).not.toHaveBeenCalled();
  working.mockReturnValue(false);
  await next();
  await next();
  expect(closed.mock.calls).toEqual([[session.id, "run"]]);
});
