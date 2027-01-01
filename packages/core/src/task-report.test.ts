import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Run, RunEvent, Session, TeamMessage, TurnDiffResult } from "@capsule/shared";
import { checksIn, readTaskReport } from "./task-report.js";
import { engineIn, repositoryFixture } from "./test-fixture.js";

type Step = { kind?: string; title?: string; command?: string; path?: string; fails?: boolean; exitCode?: number; output?: string; refused?: true };
interface Work { by: string; project?: string; steps: Step[]; files?: string[]; changed?: () => Promise<TurnDiffResult>; run?: Partial<Run> }

/** The report on turns that came one after another, a second a step. */
function report(work: Work[], uncommitted: string[] = []) {
  let second = 0;
  const at = () => new Date(Date.UTC(2026, 0, 5) + ++second * 1_000).toISOString();
  const turns = new Map(work.map((turn, index) => {
    const id = `run-${index}`, createdAt = at();
    const events = turn.steps.flatMap(({ kind = "execute", title, command, path: file, fails, exitCode, output = "", refused }, step): RunEvent[] => {
      const call = { toolCallId: `call-${step}`, kind, title: title ?? command ?? file, ...(command ? { rawInput: { command } } : { locations: [{ path: file }] }) };
      const event = (type: string, data: Record<string, unknown>): RunEvent => ({ id: `${id}-${step}-${type}`, runId: id, type, message: call.title ?? "", timestamp: at(), data });
      return [
        event("tool", { ...call, status: "in_progress" }),
        ...(refused ? [event("approval.requested", { approval: { id: `ask-${step}`, details: { toolCallId: call.toolCallId } } }), event("approval.resolved", { approvalId: `ask-${step}`, decision: "denied" })] : []),
        event("tool", { ...call, status: fails || refused ? "failed" : "completed", rawOutput: output, ...(exitCode === undefined ? {} : { exitCode }) }),
      ];
    });
    return [id, { ...turn, events, run: { id, sessionId: `s-${turn.by}`, status: "completed", createdAt, ...turn.run } as Run }] as const;
  }));
  return readTaskReport({
    run: (id) => turns.get(id)?.run,
    events: (id) => turns.get(id)!.events,
    session: (id) => ({ id, projectId: work.find((turn) => `s-${turn.by}` === id)!.project ?? "site" }) as Session,
    changed: (id) => turns.get(id)!.changed?.() ?? Promise.resolve({ patch: "", available: true, files: (turns.get(id)!.files ?? []).map((file) => ({ path: file, added: 5, removed: 1 })) }),
    uncommitted: async () => uncommitted,
  }, [...turns].map(([runId, { by }], index) => ({ seq: index + 1, from: by, runId }) as TeamMessage));
}

const edit = (file: string): Step => ({ kind: "edit", title: `Edit ${file}`, path: `/work/site/${file}` });

describe("what came of a task", () => {
  it("counts what each agent changed, and what no commit has yet", async () => {
    const { changes } = await report([
      { by: "claude", steps: [edit("src/page.ts")], files: ["src/page.ts", "src/page.css"] },
      { by: "codex", project: "api", steps: [edit("src/alerts.ts")], files: ["src/alerts.ts"] },
      { by: "claude", steps: [edit("src/page.ts")], files: ["src/page.ts"] },
    ], ["src/page.ts", "notes.md"]);
    expect(changes).toEqual([
      // Two turns on one file: its lines cannot be added up, so none are given.
      { member: "claude", sessionId: "s-claude", projectId: "site", runId: "run-2", turns: 2, files: 2, uncommitted: 1 },
      { member: "codex", sessionId: "s-codex", projectId: "api", runId: "run-1", turns: 1, files: 1, added: 5, removed: 1, uncommitted: 0 },
    ]);
  });

  it("keeps the latest run of each check, and says when files changed after it", async () => {
    const { checks } = await report([
      { by: "claude", steps: [edit("src/page.ts"), { command: "pnpm lint" }, { command: "pnpm test", fails: true }, edit("src/page.ts"), { command: "cd /work/site && pnpm test" }, { command: "git status" }], files: ["src/page.ts"] },
      // The other project changed later, which says nothing about this one.
      { by: "codex", project: "api", steps: [edit("src/alerts.ts"), { command: "go vet ./...", exitCode: 1 }], files: ["src/alerts.ts"] },
    ]);
    expect(checks).toEqual([
      { command: "pnpm lint", by: "claude", result: "passed", stale: true },
      { command: "pnpm test", by: "claude", result: "passed" },
      { command: "go vet ./...", by: "codex", result: "failed" },
    ]);
  });

  it("does not call a check passed when nothing says so", async () => {
    const { checks } = await report([{ by: "claude", steps: [
      { command: "pnpm test | tail -5" }, { command: "pnpm lint || true" }, { command: "pnpm build; echo done" },
      { command: "set -o pipefail; pnpm typecheck | tail -5" },
      { command: "npx vitest run --passWithNoTests", output: "No test files found, exiting with code 0" },
      { command: "make check", output: "Command running in background with ID: b1" },
      { command: "pnpm verify", refused: true },
    ] }]);
    expect(checks.map(({ command, result }) => [command, result])).toEqual([
      ["pnpm test", "unknown"], ["pnpm lint", "unknown"], ["pnpm build", "unknown"], ["pnpm typecheck", "passed"], ["npx vitest run --passWithNoTests", "none"], ["make check", "unknown"],
    ]);
  });

  it("reads a command for the checks it runs, and not for words that look like one", () => {
    const found = ["pnpm --filter site test", "CI=1 npx tsc --noEmit 2>&1", "./gradlew test", "cargo clippy --all", "python3 -m pytest -q", "pnpm run test:unit", "npm run build && npm test", "xcodebuild -scheme App test"];
    expect(found.map(checksIn)).toEqual(["pnpm --filter site test", "CI=1 npx tsc --noEmit", "./gradlew test", "cargo clippy --all", "python3 -m pytest -q", "pnpm run test:unit", "npm run build && npm test", "xcodebuild -scheme App test"]);
    expect(["git commit -m 'add tests'", "cat test.md", "npm install vitest", "pnpm add -D eslint", "mkdir test", "node scripts/test.mjs", "grep -rn test src", "git checkout main"].filter(checksIn)).toEqual([]);
  });

  it("names who opened the changes after the last of them, and nobody who looked before", async () => {
    const written: Work = { by: "claude", steps: [edit("src/page.ts"), { kind: "read", title: "Read", path: "/work/site/src/page.ts" }], files: ["src/page.ts"] };
    const look = (by: string, step: Step, project?: string): Work => ({ by, project, steps: [step] });
    expect((await report([look("grok", { command: "git diff" }), written, look("codex", { command: "git diff" }), look("cursor", { kind: "read", title: "Read", path: "/work/site/src/page.ts" }, "api"), look("gemini", { command: "git diff" }, "api")])).readers).toEqual(["codex", "cursor"]);
    expect((await report([look("codex", { command: "git diff" }), written])).readers).toEqual([]);
  });

  it("says when what a turn changed was not recorded, and leaves out a turn that goes on", async () => {
    const { changes } = await report([
      { by: "claude", steps: [edit("src/page.ts")], changed: async () => { throw new Error("The snapshot failed."); } },
      { by: "codex", steps: [edit("src/alerts.ts")], changed: async () => ({ patch: "", files: [], available: false }) },
      { by: "cursor", steps: [{ command: "ls" }], changed: async () => ({ patch: "", files: [], available: false }) },
      { by: "grok", steps: [edit("src/map.ts")], files: ["src/map.ts"], run: { status: "running" } },
    ]);
    expect(changes.map(({ member, files, lost }) => [member, files, lost])).toEqual([["claude", 0, true], ["codex", 0, true]]);
  });

  it("is read from a channel's own turns, with what the agent left unchecked", { timeout: 60_000 }, async () => {
    const { dir, repository, git } = repositoryFixture("capsule-task-report-");
    const engine = engineIn(dir);
    await engine.start();
    const site = engine.createProject({ name: "Site", workingDirectory: repository });
    const { channel } = await engine.createChannel({ name: "launch", topic: "", members: [{ projectId: site.id, harnessId: "claude" }] });
    const { sessionId } = channel.members[0]!;
    await engine.updateChannel(channel.id, { type: "post", text: "@claude [work] write the page", task: true });
    // By its first step the folder as the turn found it has been saved.
    await vi.waitFor(() => expect(engine.repos.listRunEvents(engine.listRuns(sessionId)[0]!.id).some((event) => event.type === "tool")).toBe(true), { timeout: 15_000 });
    writeFileSync(path.join(repository, "page.md"), "The page\n");
    const { seq } = engine.readChannel(channel.id).posts[0]!;
    expect(await engine.callTeamTool(sessionId, "channel_post", { text: "Hello", not_checked: "How it prints" })).toMatchObject({ ok: false });
    expect(await engine.callTeamTool(sessionId, "channel_post", { text: "It is written.", finish_task: seq, not_checked: "How it prints." })).toMatchObject({ ok: true });
    expect(engine.readChannel(channel.id).tasks[0]!.task).toMatchObject({ state: "done", result: "It is written.", notChecked: "How it prints." });
    // Its turn goes on for a moment after it finished the task.
    await vi.waitFor(() => expect(engine.listRuns(sessionId)[0]?.status).toBe("completed"), { timeout: 20_000 });
    expect(await engine.readTaskReport(channel.id, seq)).toMatchObject({ changes: [{ member: "claude", projectId: site.id, files: 1, uncommitted: 1 }], checks: [{ command: "npm test", by: "claude", result: "failed", stale: true }] });
    git("add", "-A");
    git("commit", "-qm", "page");
    expect((await engine.readTaskReport(channel.id, seq)).changes).toMatchObject([{ files: 1, uncommitted: 0 }]);
    expect(await engine.readTaskReport(channel.id, 999)).toEqual({ changes: [], checks: [], readers: [] });
  });
});
