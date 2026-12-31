import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { MockAgentRuntime } from "@capsule/openclaw";
import { isThreadUnread, type StatusLineRender } from "@capsule/shared";
import { isInboxProject } from "./projectless.js";
import { profileEngine, temp, write } from "./test-fixture.js";

async function fixture(settings: object) {
  const profile = temp("capsule-automation-engine-");
  const configDir = path.join(profile, "home", ".capsule");
  write(path.join(configDir, "settings.json"), JSON.stringify(settings));
  const engine = profileEngine(profile);
  await engine.start();
  const sent = vi.spyOn(MockAgentRuntime.prototype, "sendMessage");
  return { engine, configDir, write, sent, profile };
}

it("runs an automation into a new unread Inbox thread, sending its command through the normal send path", async () => {
  const f = await fixture({ automations: [{ id: "hello", name: "Say hello", schedule: "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0", command: "hello" }] });
  f.write(path.join(f.configDir, "commands", "hello.md"), "Say hello to the team.");
  f.engine.reloadConfig();
  const [view] = f.engine.getConfigSnapshot().automations;
  expect(view).toMatchObject({ key: "user:hello", name: "Say hello", scheduleText: "Every day at 9:00", enabled: true });
  await f.engine.runAutomationNow({ key: "user:hello" });
  const inbox = f.engine.listProjects().find((project) => isInboxProject(project))!;
  const thread = f.engine.listSessions(inbox.id).find((session) => session.automationId === "user:hello")!;
  expect(thread.title.startsWith("Say hello · ")).toBe(true);
  expect(thread.lastViewedAt).toBeUndefined();
  await vi.waitFor(() => expect(f.sent.mock.calls.at(-1)?.[0].content).toContain("Say hello to the team."));
  await vi.waitFor(() => expect(f.engine.getConfigSnapshot().automations[0]!.lastRun?.status).toBe("completed"), { timeout: 10_000 });
  expect(f.engine.getConfigSnapshot().automations[0]!.lastRun?.sessionId).toBe(thread.id);
  expect((await f.engine.getConfigDiagnostics()).runs.at(-1)).toMatchObject({ kind: "automation", label: "Say hello", outcome: "completed" });
  const unread = () => isThreadUnread(f.engine.listSessions(inbox.id).find((session) => session.id === thread.id)!, f.engine.listRuns(thread.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0]);
  expect(unread()).toBe(true);
  f.engine.triageSession(thread.id, { kind: "viewed" });
  expect(unread()).toBe(false);
});

it("continues the last run's conversation when asked to, unless that is archived, paused, waiting or set up another way", async () => {
  const f = await fixture({ automations: [{ id: "watch", name: "Watch", schedule: "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0", prompt: "Look again", continues: true }] });
  expect(f.engine.getConfigSnapshot().automations[0]).toMatchObject({ continues: true });
  const run = async (times: number) => {
    await f.engine.runAutomationNow({ key: "user:watch" });
    await vi.waitFor(async () => expect((await f.engine.getConfigDiagnostics()).runs.filter((item) => item.outcome === "completed")).toHaveLength(times), { timeout: 10_000 });
    return f.engine.getConfigSnapshot().automations[0]!.lastRun!.sessionId!;
  };
  const first = await run(1);
  expect(await run(2)).toBe(first);
  expect(f.engine.listRuns(first)).toHaveLength(2);
  f.engine.archiveSession(first);
  const second = await run(3);
  expect(second).not.toBe(first);
  f.engine.repos.setSessionPaused(second, { pausedAt: new Date().toISOString() } as never);
  const third = await run(4);
  expect(third).not.toBe(second);
  const pending = vi.spyOn(f.engine["followUps"], "pending").mockImplementation((id) => id === third);
  const fourth = await run(5);
  expect(fourth).not.toBe(third);
  pending.mockRestore();
  expect(await run(6)).toBe(fourth);
  const settings = path.join(f.configDir, "settings.json"), saved = JSON.parse(readFileSync(settings, "utf8"));
  write(settings, JSON.stringify({ automations: [{ ...saved.automations[0], workspace: "local" }] }));
  f.engine.reloadConfig();
  const fifth = await run(7);
  expect(fifth).not.toBe(fourth);
  // One added later under the same name starts with no history.
  f.engine.removeAutomation({ key: "user:watch" });
  write(settings, JSON.stringify(saved));
  f.engine.reloadConfig();
  expect(await run(8)).not.toBe(fifth);
});

it("pauses by writing enabled to the file that defines it, and adds one written in Settings, on", async () => {
  const f = await fixture({ automations: [{ id: "beat", name: "Beat", schedule: "RRULE:FREQ=MINUTELY;INTERVAL=5", prompt: "Tick" }] });
  f.engine.setAutomationEnabled({ key: "user:beat", enabled: false });
  const file = path.join(f.configDir, "settings.json");
  expect(JSON.parse(readFileSync(file, "utf8")).automations[0]).toMatchObject({ id: "beat", enabled: false });
  expect(f.engine.getConfigSnapshot().automations[0]).toMatchObject({ enabled: false });
  const draft = { name: "Triage issues", schedule: "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0", prompt: "Triage them.", workspace: "worktree" as const };
  expect(f.engine.createAutomation({ draft, scope: "user" })).toBe(file);
  const written = JSON.parse(readFileSync(file, "utf8")).automations;
  expect(written.map((entry: { id: string; enabled?: boolean; workspace?: string }) => [entry.id, entry.enabled, entry.workspace])).toEqual([["beat", false, undefined], ["triage-issues", true, undefined]]);
  expect(f.engine.getConfigSnapshot().automations.find((view) => view.key === "user:triage-issues")).toMatchObject({ enabled: true, scheduleText: "Weekdays at 9:00" });
  f.engine.createAutomation({ draft, scope: "user" });
  expect(JSON.parse(readFileSync(file, "utf8")).automations.at(-1).id).toBe("triage-issues-2");
  expect(() => f.engine.createAutomation({ draft: { ...draft, schedule: "RRULE:FREQ=MINUTELY;INTERVAL=1" }, scope: "user" })).toThrow();
  expect(JSON.parse(readFileSync(file, "utf8")).automations).toHaveLength(3);
});

it("changes only what an edit names, so a change made to the file meanwhile stays", async () => {
  const f = await fixture({ automations: [{ id: "beat", name: "Beat", schedule: "RRULE:FREQ=HOURLY;BYMINUTE=0", command: "tick" }] });
  const file = path.join(f.configDir, "settings.json");
  const saved = (at = file) => JSON.parse(readFileSync(at, "utf8")).automations[0];
  f.write(file, JSON.stringify({ automations: [{ ...saved(), schedule: "RRULE:FREQ=MINUTELY;INTERVAL=30" }] }));
  f.engine.reloadConfig();
  f.engine.updateAutomation({ key: "user:beat", change: { name: "Pulse" } });
  expect(saved()).toEqual({ id: "beat", name: "Pulse", schedule: "RRULE:FREQ=MINUTELY;INTERVAL=30", command: "tick" });
  f.engine.updateAutomation({ key: "user:beat", change: { prompt: "Say hello" } });
  expect(saved()).toEqual({ id: "beat", name: "Pulse", schedule: "RRULE:FREQ=MINUTELY;INTERVAL=30", prompt: "Say hello" });
  expect(() => f.engine.updateAutomation({ key: "user:beat", change: { name: " " } })).toThrow("Give it a name.");

  const project = f.engine.createProject({ name: "Shop", workingDirectory: temp("capsule-automation-edit-") });
  await f.engine.trustProject(project.id, true);
  const local = f.engine.createAutomation({ scope: "local", projectId: project.id, draft: { name: "Nightly", schedule: "RRULE:FREQ=HOURLY;BYMINUTE=0", prompt: "Go", workspace: "worktree" } });
  const key = `${project.id}:nightly`;
  f.engine.updateAutomation({ key, projectId: project.id, change: { name: "Late" } });
  expect(saved(local)).toMatchObject({ name: "Late", workspace: "worktree" });
  f.engine.updateAutomation({ key, projectId: project.id, change: { worktree: false } });
  expect(saved(local)).not.toHaveProperty("workspace");
});

it("runs the person's status line command with the thread on stdin and publishes what it printed", async () => {
  const f = await fixture({});
  const script = path.join(f.profile, "line.sh");
  writeFileSync(script, `cat > ${JSON.stringify(path.join(f.profile, "stdin.json"))}\nprintf '\\033[1mready\\033[0m\\n'\n`);
  f.write(path.join(f.configDir, "settings.json"), JSON.stringify({ statusLine: { items: ["branch"], command: `sh ${JSON.stringify(script)}` } }));
  f.engine.reloadConfig();
  const root = path.join(f.profile, "project");
  mkdirSync(root, { recursive: true });
  const project = f.engine.createProject({ name: "Status fixture", workingDirectory: root });
  const session = await f.engine.createSession({ projectId: project.id });
  const renders: StatusLineRender[] = [];
  f.engine.events.on("state", (payload: { command?: string; render?: StatusLineRender }) => { if (payload.command === "status-line-updated" && payload.render) renders.push(payload.render); });
  f.engine.runStatusLine({ projectId: project.id, sessionId: session.id, facts: { branch: "main", context: { used: 50, size: 200 }, cwd: "/etc", bogus: true } });
  await vi.waitFor(() => expect(renders).toHaveLength(1), { timeout: 10_000 });
  expect(renders[0]).toMatchObject({ key: session.id, lines: [[{ bold: true, text: "ready" }]] });
  const stdin = JSON.parse(readFileSync(path.join(f.profile, "stdin.json"), "utf8"));
  expect(stdin).toMatchObject({ thread_id: session.id, project_dir: root, cwd: root, branch: "main", context_percent: 25 });
  expect(stdin).not.toHaveProperty("bogus");
  const snapshot = f.engine.getConfigSnapshot(project.id);
  expect(snapshot.statusLine).toMatchObject({ items: ["branch"], command: `sh ${JSON.stringify(script)}`, renders: [{ key: session.id }] });
});
