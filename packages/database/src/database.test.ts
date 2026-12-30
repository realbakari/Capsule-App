import { existsSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { CapsuleDatabase } from "./database.js";
import { CapsuleRepositories } from "./repositories.js";
import { hasColumn, MIGRATIONS } from "./schema.js";

describe("CapsuleDatabase", () => {
  it("migrates and persists a project", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-db-"));
    const db = new CapsuleDatabase(path.join(dir, "capsule.sqlite"));
    const repos = new CapsuleRepositories(db);
    repos.insertWorkspace({
      id: "ws_1",
      name: "Local",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    repos.insertProject({
      id: "proj_1",
      workspaceId: "ws_1",
      name: "Demo",
      defaultSkillIds: ["coding"],
      defaultMode: "code",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const projects = repos.listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe("Demo");
    expect(projects[0]?.defaultSkillIds).toEqual(["coding"]);
    repos.updateProject({
      ...projects[0]!,
      workingDirectory: "/tmp/app",
      extraFolders: ["/tmp/docs"],
      actions: [{ id: "dev", name: "Dev", command: "pnpm dev", previewUrl: "http://localhost:5173" }],
      iconPath: "/tmp/app/icon.png",
      updatedAt: "2026-01-01T00:00:01.000Z",
    });
    expect(repos.getProject("proj_1")?.workingDirectory).toBe("/tmp/app");
    expect(repos.getProject("proj_1")?.extraFolders).toEqual(["/tmp/docs"]);
    expect(repos.getProject("proj_1")?.actions?.[0]?.command).toBe("pnpm dev");
    expect(repos.getProject("proj_1")?.iconPath).toBe("/tmp/app/icon.png");
    repos.insertSession({
      id: "sess_1",
      workspaceId: "ws_1",
      projectId: "proj_1",
      agentId: "claude",
      title: "Claude session",
      mode: "code",
      state: "active",
      harnessId: "claude",
      harnessState: "running",
      acpMode: "persistent",
      pinned: true,
      pinOrder: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const session = repos.getSession("sess_1");
    expect(session?.harnessId).toBe("claude");
    expect(session?.harnessState).toBe("running");
    expect(session?.pinOrder).toBe(0);
    const identity = { sessionId: "native-session", harnessId: "grok", cwd: "/tmp/with space", launchSignature: "fixture" };
    repos.updateSession({ ...session!, directSession: identity });
    expect(repos.getSession("sess_1")?.directSession).toEqual(identity);
    repos.updateSession({ ...session!, directSession: undefined });
    expect(repos.getSession("sess_1")?.directSession).toBeUndefined();
    repos.insertSession({
      id: "sess_2",
      workspaceId: "ws_1",
      projectId: "proj_1",
      agentId: "general",
      title: "Inbox thread",
      mode: "chat",
      state: "active",
      workingDirectory: "/tmp/capsule-tasks/2026-08-26/inbox-thread",
      workspaceMode: "worktree",
      worktreeBranch: "capsule/inbox-thread",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(repos.getSession("sess_2")?.workingDirectory).toBe(
      "/tmp/capsule-tasks/2026-08-26/inbox-thread",
    );
    expect(repos.getSession("sess_2")?.workspaceMode).toBe("worktree");
    expect(repos.getSession("sess_2")?.worktreeBranch).toBe("capsule/inbox-thread");
    db.close();
  });
});

/** messages have a FK to sessions, so a page test needs a real parent row. */
function seedSession(repos: CapsuleRepositories, sessionId: string): void {
  const at = "2026-01-01T00:00:00.000Z";
  repos.insertWorkspace({ id: "ws_p", name: "Local", createdAt: at, updatedAt: at });
  repos.insertProject({
    id: "proj_p", workspaceId: "ws_p", name: "Demo", defaultSkillIds: [],
    defaultMode: "chat", createdAt: at, updatedAt: at,
  });
  repos.insertSession({
    id: sessionId, workspaceId: "ws_p", projectId: "proj_p", agentId: "general",
    title: "Thread", mode: "chat", state: "active", createdAt: at, updatedAt: at,
  });
}

describe("attention snapshots", () => {
  it("pages run summaries without pulling saved answer bodies into memory", () => {
    const db = new CapsuleDatabase(":memory:");
    const repos = new CapsuleRepositories(db);
    try {
      seedSession(repos, "s1");
      const at = "2026-01-01T00:00:00.000Z";
      db.sqlite.transaction(() => {
        for (let i = 0; i < 405; i++) repos.insertRun({
          id: String(i).padStart(4, "0"), sessionId: "s1", projectId: "proj_p", agentId: "general",
          prompt: "x".repeat(2000), result: "y".repeat(100_000), status: "completed", createdAt: at, updatedAt: at,
        });
      })();
      const first = repos.listRunPage({ sessionId: "s1", limit: 1000 });
      const second = repos.listRunPage({ sessionId: "s1", before: first.before, limit: 200 });
      const last = repos.listRunPage({ sessionId: "s1", before: second.before, limit: 200 });
      expect([first.runs.length, second.runs.length, last.runs.length]).toEqual([200, 200, 5]);
      expect(new Set([...first.runs, ...second.runs, ...last.runs].map((run) => run.id)).size).toBe(405);
      expect(last.hasMore).toBe(false);
      expect(first.runs[0]).toMatchObject({ hasResult: true, prompt: "x".repeat(512) });
      expect(first.runs[0]).not.toHaveProperty("result");
      const quoted = `${"> A long quoted line\n".repeat(60)}\nWhy not first?`;
      repos.insertRun({ id: "quoted", sessionId: "s1", projectId: "proj_p", agentId: "general", prompt: quoted, status: "completed", createdAt: "2026-01-02T00:00:00.000Z", updatedAt: at });
      expect([repos.listRunPage({ sessionId: "s1", limit: 1 }).runs[0]!.prompt, repos.listRunOutlines("s1")[0]!.prompt]).toEqual(["Why not first?", "Why not first?"]);
      expect(repos.listLatestRuns()).toHaveLength(1);
      expect(repos.listLatestRuns()[0]).not.toHaveProperty("result");
      repos.insertMessage({ id: "reply", sessionId: "s1", runId: "0001", role: "assistant", content: "Done", createdAt: at });
      expect(repos.hasRecordedReply("s1", "Done", "0001")).toBe(true);
      expect(repos.hasRecordedReply("s1", "Done", "0002")).toBe(false);
      expect(repos.readReplyText("s1", "0001")).toBe("Done");
      repos.insertMessage({ id: "alphabetically-before-reply", sessionId: "s1", runId: "0001", role: "assistant", content: "Next", createdAt: at });
      expect(repos.readReplyText("s1", "0001")).toBe("Done\n\nNext");
      expect(repos.readReplyText("s1", "0002")).toBe("");
      repos.insertMessage({ id: "oversized", sessionId: "s1", runId: "0002", role: "assistant", content: "x".repeat(2 * 1024 * 1024), createdAt: at });
      expect(() => repos.readReplyText("s1", "0002")).toThrow("reply limit");
      const excerpt = repos.listMessagesBefore("s1", 10).find((message) => message.id === "oversized");
      expect(excerpt?.content).toHaveLength(65536);
      expect(excerpt?.contentTruncated).toBe(true);
      expect(repos.listMessagesBefore("s1", 10).find((message) => message.id === "reply")?.contentTruncated).toBe(false);
      // Written last, so everything else from the same millisecond is on the page before it, whatever its id.
      repos.insertMessage({ id: "a-later-message", sessionId: "s1", role: "user", content: "And then", createdAt: at });
      const older = repos.listMessagesBefore("s1", 10, { createdAt: at, id: "a-later-message" });
      expect(older.find((message) => message.id === "oversized")?.contentTruncated).toBe(true);
      expect(older.find((message) => message.id === "alphabetically-before-reply")?.contentTruncated).toBe(false);
      expect(repos.listMessages("s1").find((message) => message.id === "oversized")?.content).toHaveLength(2 * 1024 * 1024);
    } finally { db.close(); }
  });
  it("reads only each visible thread's latest run state, with stable same-time ordering", () => {
    const db = new CapsuleDatabase(":memory:");
    const repos = new CapsuleRepositories(db);
    try {
      seedSession(repos, "s1");
      const at = "2026-01-01T00:00:00.000Z";
      db.sqlite.transaction(() => {
        for (let i = 0; i < 500; i++) repos.insertRun({ id: `history-${i}`, sessionId: "s1", projectId: "proj_p", agentId: "general", prompt: "Old prompt", result: "x".repeat(1000), status: "failed", createdAt: at, updatedAt: "2026-02-01T00:00:00.000Z" });
        repos.insertRun({ id: "latest", sessionId: "s1", projectId: "proj_p", agentId: "general", prompt: "Latest prompt", status: "completed", createdAt: at, updatedAt: at });
      })();
      // State reads must not deserialize unrelated historical/verification payloads.
      db.sqlite.prepare("UPDATE runs SET verification = 'not-json'").run();
      const states = repos.listLatestRunStates();
      expect(states).toHaveLength(1);
      expect(states[0]).toMatchObject({ id: "latest", sessionId: "s1", status: "completed" });
      expect(states[0]).not.toHaveProperty("prompt");
      expect(states[0]).not.toHaveProperty("result");
      const plan = db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT rowid FROM runs WHERE session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").all("s1");
      expect(JSON.stringify(plan)).toContain("idx_runs_session_created");
      expect(JSON.stringify(plan)).not.toContain("TEMP B-TREE");
      repos.updateSession({ ...repos.getSession("s1")!, state: "archived" });
      expect(repos.listLatestRunStates()).toEqual([]);
    } finally { db.close(); }
  });
});

describe("message pagination", () => {
  it("pages run events by timestamp and id without materializing oversized legacy payloads", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-eventpage-"));
    const db = new CapsuleDatabase(path.join(dir, "capsule.sqlite"));
    const repos = new CapsuleRepositories(db);
    try {
      seedSession(repos, "s1");
      const at = "2026-01-01T00:00:00.000Z";
      repos.insertRun({ id: "r", sessionId: "s1", projectId: "proj_p", agentId: "general", prompt: "Work", status: "completed", createdAt: at, updatedAt: at });
      for (let i = 0; i < 405; i++) repos.insertRunEvent({ id: String(i).padStart(4, "0"), runId: "r", timestamp: at, type: "tool", message: i === 404 ? "x".repeat(100_000) : "Event", data: i === 404 ? { output: "x".repeat(2_000_000) } : undefined });
      const first = repos.listRunEventPage("r", 10_000);
      const second = repos.listRunEventPage("r", 200, first.before);
      const last = repos.listRunEventPage("r", 200, second.before);
      expect([first.events.length, second.events.length, last.events.length]).toEqual([200, 200, 5]);
      expect(last.hasMore).toBe(false);
      expect(new Set([...first.events, ...second.events, ...last.events].map((event) => event.id)).size).toBe(405);
      expect(first.events.at(-1)?.message).toHaveLength(8192);
      expect(first.events.at(-1)?.data).toEqual({ payloadTruncated: true });
    } finally { db.close(); }
  });
  it("round-trips the message kind and attachments", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-msgkind-"));
    const db = new CapsuleDatabase(path.join(dir, "capsule.sqlite"));
    const repos = new CapsuleRepositories(db);
    seedSession(repos, "s1");
    repos.insertMessage({
      id: "m1", sessionId: "s1", role: "user", content: "how are you",
      kind: "steer",
      attachments: [{ name: "brief.md", path: "/tmp/brief.md", size: 42, mimeType: "text/markdown" }],
      createdAt: "2026-08-26T00:00:00.000Z",
    });
    repos.insertMessage({
      id: "m2", sessionId: "s1", role: "user", content: "plain",
      createdAt: "2026-08-26T00:00:01.000Z",
    });
    const rows = repos.listMessages("s1");
    expect(rows.find((m) => m.id === "m1")?.kind).toBe("steer");
    expect(rows.find((m) => m.id === "m1")?.attachments).toEqual([
      { name: "brief.md", path: "/tmp/brief.md", size: 42, mimeType: "text/markdown" },
    ]);
    expect(rows.find((m) => m.id === "m2")?.kind ?? null).toBeNull();
    db.close();
  });
});

describe("a run's checkpoint", () => {
  it("survives being read back", () => {
    // It used to be set on the object and never written to a column, so
    // "what changed in this turn" and "restore this turn" always found
    // nothing — the capture ran on every turn for an answer no one could read.
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-run-checkpoint-"));
    const db = new CapsuleDatabase(path.join(dir, "capsule.sqlite"));
    const repos = new CapsuleRepositories(db);
    const now = new Date().toISOString();
    seedSession(repos, "s1");
    const run = {
      id: "r1",
      sessionId: "s1",
      projectId: "proj_p",
      agentId: "general",
      status: "completed",
      prompt: "hi",
      createdAt: now,
      updatedAt: now,
    };
    repos.insertRun(run as never);
    expect(repos.getRun("r1")?.checkpointRef).toBeFalsy();

    repos.updateRun({ ...run, checkpointRef: "refs/capsule/checkpoints/s1/turn/1" } as never);
    expect(repos.getRun("r1")?.checkpointRef).toBe("refs/capsule/checkpoints/s1/turn/1");
    expect(repos.previousCheckpoint("r1")).toBeUndefined();
    // Equal timestamps use insertion order, and unrelated folders never become
    // a turn's base. Large result bodies are not part of the lookup projection.
    repos.insertRun({ ...run, id: "r2", result: "x".repeat(1_000_000) } as never);
    expect(repos.previousCheckpoint("r2")).toBe("refs/capsule/checkpoints/s1/turn/1");
    repos.insertRun({ ...run, id: "other-folder", workingDirectory: "/another", checkpointRef: "other" } as never);
    repos.insertRun({ ...run, id: "r3" } as never);
    expect(repos.previousCheckpoint("r3")).toBe("refs/capsule/checkpoints/s1/turn/1");
    repos.updateRun({ ...run, id: "r2", checkpointRef: "second" } as never);
    expect(repos.previousCheckpoint("r3")).toBe("second");
    db.close();
  });
});

describe("board cards on disk", () => {
  it("adds the board columns to a database from before them and keeps a draft across a restart", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-db-board-"));
    const file = path.join(dir, "capsule.sqlite");
    const first = new CapsuleDatabase(file);
    first.sqlite.exec("ALTER TABLE sessions DROP COLUMN pending_start; ALTER TABLE sessions DROP COLUMN done_at; DELETE FROM schema_migrations WHERE version = 20;");
    first.sqlite.exec(`INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('ws', 'Local', 'x', 'x');
      INSERT INTO projects (id, workspace_id, name, default_skill_ids, default_mode, created_at, updated_at) VALUES ('p', 'ws', 'Demo', '[]', 'code', 'x', 'x');
      INSERT INTO sessions (id, workspace_id, project_id, agent_id, title, mode, state, created_at, updated_at) VALUES ('old', 'ws', 'p', 'a', 'Older thread', 'code', 'active', 'x', 'x');`);
    first.close();

    const db = new CapsuleDatabase(file);
    const repos = new CapsuleRepositories(db);
    expect(repos.getSession("old")).toMatchObject({ title: "Older thread", pendingStart: undefined, doneAt: undefined });
    const pendingStart = { prompt: "Add the tests", dependsOn: ["old"], autoStart: true, createdAt: "2026-11-01T00:00:00.000Z" };
    repos.insertSession({ ...repos.getSession("old")!, id: "card", title: "Tests", pendingStart });
    repos.updateSessionBoard({ ...repos.getSession("old")!, doneAt: "2026-11-02T00:00:00.000Z" });
    repos.updateSession({ ...repos.getSession("old")!, doneAt: undefined, title: "Renamed" });
    db.close();

    const reopened = new CapsuleRepositories(new CapsuleDatabase(file));
    expect(reopened.getSession("card")?.pendingStart).toEqual(pendingStart);
    expect(reopened.getSession("old")).toMatchObject({ title: "Renamed", doneAt: "2026-11-02T00:00:00.000Z" });
    reopened.updateSessionBoard({ ...reopened.getSession("card")!, pendingStart: undefined });
    expect(reopened.getSession("card")?.pendingStart).toBeUndefined();
  });
});

describe("best-of-N groups on disk", () => {
  it("keeps a thread's group through turn updates, the kept candidate, and rows an earlier build rated, across a restart", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-db-groups-"));
    const file = path.join(dir, "capsule.sqlite");
    const first = new CapsuleDatabase(file);
    first.sqlite.exec(`INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('ws', 'Local', 'x', 'x');
      INSERT INTO projects (id, workspace_id, name, default_skill_ids, default_mode, created_at, updated_at) VALUES ('p', 'ws', 'Demo', '[]', 'code', 'x', 'x');
      INSERT INTO sessions (id, workspace_id, project_id, agent_id, title, mode, state, created_at, updated_at) VALUES ('a', 'ws', 'p', 'codex', 'Fix it · Codex', 'code', 'active', 'x', 'x');`);
    const repos = new CapsuleRepositories(first);
    expect(repos.getSession("a")?.groupId).toBeUndefined();
    first.sqlite.exec("UPDATE sessions SET group_id = 'grp1' WHERE id = 'a'");
    // A turn writes its thread from an object read before the group was set; the group must survive it.
    repos.updateSession({ ...repos.getSession("a")!, groupId: undefined, title: "Renamed" });
    repos.insertThreadGroup({ id: "grp1", projectId: "p", kind: "best-of-n", prompt: "Fix it", candidates: [{ sessionId: "a", harnessId: "codex", model: "" }], createdAt: "2026-11-01T00:00:00.000Z" });
    repos.setThreadGroupWinner("grp1", "a", "2026-11-01T01:00:00.000Z");
    // Replies could once be rated. Nothing reads that table now, and a store that has rows in it opens as before.
    first.sqlite.exec("INSERT INTO run_ratings (run_id, session_id, harness_id, model, value, created_at) VALUES ('r1', 'a', 'codex', '', -1, 'x')");
    first.close();

    const second = new CapsuleDatabase(file);
    const reopened = new CapsuleRepositories(second);
    expect(reopened.getSession("a")).toMatchObject({ groupId: "grp1", title: "Renamed" });
    expect(reopened.getThreadGroup("grp1")).toMatchObject({ winnerSessionId: "a", candidates: [{ sessionId: "a", harnessId: "codex", model: "" }] });
    expect(second.sqlite.prepare("SELECT run_id, value FROM run_ratings").all()).toEqual([{ run_id: "r1", value: -1 }]);
    reopened.setThreadGroupWinner("grp1", undefined, undefined);
    expect(reopened.getThreadGroup("grp1")?.winnerSessionId).toBeUndefined();
    reopened.deleteSession("a");
    expect(reopened.getSession("a")).toBeUndefined();
  });
});

describe("deleting a comparison's conversations", () => {
  it("deletes the comparison and its prompt with the last of them, or with the project", () => {
    const db = new CapsuleDatabase(":memory:");
    db.sqlite.exec(`INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('ws', 'Local', 'x', 'x');
      INSERT INTO projects (id, workspace_id, name, default_skill_ids, default_mode, created_at, updated_at) VALUES ('p', 'ws', 'Demo', '[]', 'code', 'x', 'x'), ('q', 'ws', 'Other', '[]', 'code', 'x', 'x');`);
    const repos = new CapsuleRepositories(db);
    const compare = (id: string, projectId: string, sessions: string[]) => {
      for (const session of sessions) {
        db.sqlite.prepare("INSERT INTO sessions (id, workspace_id, project_id, agent_id, title, mode, state, created_at, updated_at, group_id) VALUES (?, 'ws', ?, 'codex', 'Fix it', 'code', 'active', 'x', 'x', ?)").run(session, projectId, id);
      }
      repos.insertThreadGroup({ id, projectId, kind: "best-of-n", prompt: "Fix it", candidates: sessions.map((sessionId) => ({ sessionId, harnessId: "codex", model: "" })), createdAt: "2026-11-01T00:00:00.000Z" });
    };
    const groups = () => repos.listThreadGroups().map((group) => group.id).sort();
    compare("one", "p", ["a", "b"]); compare("two", "p", ["c", "d"]); compare("three", "q", ["e"]);
    repos.deleteSession("a");
    expect(groups()).toEqual(["one", "three", "two"]);
    repos.deleteSession("b");
    expect(groups()).toEqual(["three", "two"]);
    // One left behind by an earlier build, with no conversation of its own.
    compare("orphan", "p", []);
    repos.deleteProject("p");
    expect(groups()).toEqual(["three"]);
    db.close();
  });
});

describe("profiles from builds that numbered migrations differently", () => {
  const seed = (file: string, versions: (version: number) => boolean, extra = "") => {
    const db = new Database(file);
    db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);");
    for (const migration of MIGRATIONS.filter((item) => versions(item.version))) {
      db.exec(migration.sql);
      db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, 'x')").run(migration.version);
    }
    db.exec(extra);
    db.exec(`INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('ws', 'Local', 'x', 'x');
      INSERT INTO projects (id, workspace_id, name, default_skill_ids, default_mode, created_at, updated_at) VALUES ('p', 'ws', 'Demo', '[]', 'code', 'x', 'x');
      INSERT INTO sessions (id, workspace_id, project_id, agent_id, title, mode, state, created_at, updated_at) VALUES ('old', 'ws', 'p', 'a', 'Older thread', 'code', 'active', 'x', 'x');`);
    db.close();
  };
  const columns = ["pending_start", "done_at", "forked_from", "turn_mode", "last_viewed_at", "worktree_base_ref", "profile_id", "automation_id"];

  it("upgrades a profile that recorded 20 and 21 for profiles and automations", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-db-custom-")), "capsule.sqlite");
    seed(file, (version) => version < 20, `
      ALTER TABLE sessions ADD COLUMN profile_id TEXT;
      INSERT INTO schema_migrations (version, applied_at) VALUES (20, 'x');
      ALTER TABLE sessions ADD COLUMN automation_id TEXT;
      ALTER TABLE sessions ADD COLUMN unread INTEGER NOT NULL DEFAULT 0;
      INSERT INTO schema_migrations (version, applied_at) VALUES (21, 'x');`);
    const raw = new Database(file);
    raw.exec("UPDATE sessions SET profile_id = 'reviewer', automation_id = 'p:nightly', unread = 1 WHERE id = 'old'");
    raw.close();

    const db = new CapsuleDatabase(file);
    for (const column of columns) expect(hasColumn(db.sqlite, "sessions", column), column).toBe(true);
    const session = new CapsuleRepositories(db).getSession("old");
    expect(session).toMatchObject({ profileId: "reviewer", automationId: "p:nightly", lastViewedAt: undefined });
    db.close();
    expect(() => new CapsuleDatabase(file).close()).not.toThrow();
  });

  it("takes codes meant for an agent's own app out of replies already saved, and nothing else", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-db-codes-")), "capsule.sqlite");
    seed(file, (version) => version < 149);
    const code = "\ue200genui\ue202{\"list_automations\":{}}\ue201"; const at = "2026-12-28T00:00:00.000Z";
    const raw = new Database(file);
    raw.function("capsule_search_text", (text) => String(text));
    const message = raw.prepare("INSERT INTO messages (id, session_id, role, content, created_at) VALUES (?, 'old', ?, ?, ?)");
    message.run("coded", "assistant", `Enabled.\n\n${code}`, at); message.run("plain", "assistant", "Kept  as it is \n", at); message.run("asked", "user", `Why ${code}?`, at);
    raw.prepare("INSERT INTO runs (id, session_id, project_id, agent_id, status, prompt, result, created_at, updated_at) VALUES ('run', 'old', 'p', 'a', 'completed', 'x', ?, ?, ?)").run(`Enabled.\n\n${code}`, at, at);
    raw.close();
    const db = new CapsuleDatabase(file); const repos = new CapsuleRepositories(db);
    const [coded, plain, asked] = repos.listMessages("old").map((item) => item.content);
    expect(coded).toMatch(/^Enabled\.\n\n> \*\*Automations\*\*/u);
    expect([plain, asked]).toEqual(["Kept  as it is \n", `Why ${code}?`]);
    expect(repos.getRun("run")?.result).toBe(coded);
    db.close();
  });

  it("upgrades a profile that ran every workflow and parity migration", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-db-flow-")), "capsule.sqlite");
    seed(file, (version) => version < 140);
    const raw = new Database(file);
    raw.exec("UPDATE sessions SET last_viewed_at = '2026-11-01T00:00:00.000Z'");
    raw.close();
    const db = new CapsuleDatabase(file);
    for (const column of columns) expect(hasColumn(db.sqlite, "sessions", column), column).toBe(true);
    const repos = new CapsuleRepositories(db);
    expect(repos.getSession("old")?.lastViewedAt).toBe("2026-11-01T00:00:00.000Z");
    repos.updateSession({ ...repos.getSession("old")!, profileId: "reviewer" });
    expect(repos.getSession("old")?.profileId).toBe("reviewer");
    db.close();
  });
});

describe("a database Capsule must not touch", () => {
  const files = (dir: string) => Object.fromEntries(readdirSync(dir).filter((name) => !name.endsWith("-shm")).map((name) => [name, readFileSync(path.join(dir, name)).toString("base64")]));

  it("refuses one written by a newer version", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-db-newer-"));
    const file = path.join(dir, "capsule.sqlite");
    const db = new CapsuleDatabase(file);
    db.sqlite.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (9999, '')").run();
    db.close();
    const before = files(dir);
    expect(() => new CapsuleDatabase(file)).toThrow(/newer version of Capsule/);
    expect(files(dir)).toEqual(before);
  });

  it.each([["random bytes", Buffer.from("not a database at all, ".repeat(400))], ["a damaged table", undefined]])("refuses %s and leaves the file as it was", (_name, bytes) => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-db-damaged-"));
    const file = path.join(dir, "capsule.sqlite");
    if (bytes) writeFileSync(file, bytes);
    else {
      new CapsuleDatabase(file).close();
      const content = readFileSync(file);
      content.fill(0xff, 100, 4096);
      writeFileSync(file, content);
    }
    const before = files(dir);
    expect(() => new CapsuleDatabase(file)).toThrow(/damaged/);
    expect(files(dir)).toEqual(before);
  });

  it("never starts an empty workspace beside unsaved changes whose database is gone", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-db-orphan-"));
    const file = path.join(dir, "capsule.sqlite");
    writeFileSync(`${file}-wal`, "changes that belong to the missing file");
    const before = files(dir);
    expect(() => new CapsuleDatabase(file)).toThrow(/capsule\.sqlite is missing/);
    expect(files(dir)).toEqual(before);
    // An empty log holds nothing to lose.
    writeFileSync(`${file}-wal`, "");
    new CapsuleDatabase(file).close();
  });
});

it("finds the turns in progress through an index, without reading finished ones", () => {
  const db = new CapsuleDatabase(":memory:");
  const plan = db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT id FROM runs WHERE status IN ('queued', 'running', 'waiting', 'approval_required') ORDER BY created_at DESC").all() as Array<{ detail: string }>;
  expect(plan.map((row) => row.detail).join("\n")).toContain("idx_runs_active");
  expect(new CapsuleRepositories(db).listActiveRuns()).toEqual([]);
  db.close();
});

it("keeps messages written in the same millisecond in the order they were written, across pages", () => {
  const db = new CapsuleDatabase(":memory:");
  const repos = new CapsuleRepositories(db);
  db.sqlite.pragma("foreign_keys = OFF");
  const ids = ["z", "a", "m", "b"];
  for (const id of ids) repos.insertMessage({ id, sessionId: "s", role: "assistant", content: id, createdAt: "2026-01-01T00:00:00.000Z" });
  const last = repos.listMessagesBefore("s", 2);
  expect(last.map((message) => message.id)).toEqual(["m", "b"]);
  expect(repos.listMessagesBefore("s", 2, { createdAt: last[0]!.createdAt, id: last[0]!.id }).map((message) => message.id)).toEqual(["z", "a"]);
  db.close();
});

it("finds an agent session's conversation through an index", () => {
  const db = new CapsuleDatabase(":memory:");
  const plan = db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT id FROM sessions WHERE openclaw_session_key = ?").all("k") as Array<{ detail: string }>;
  expect(plan.map((row) => row.detail).join("\n")).toContain("idx_sessions_key");
  db.close();
});

it("reads the page around a message, whichever end of the conversation it is at", () => {
  const db = new CapsuleDatabase(":memory:");
  const repos = new CapsuleRepositories(db);
  db.sqlite.pragma("foreign_keys = OFF");
  // Two of them share a moment, so the order they were written in decides.
  for (const [index, id] of ["a", "b", "c", "d", "e", "f"].entries()) repos.insertMessage({ id, sessionId: "s", role: "user", content: id, createdAt: `2026-01-01T00:00:0${index === 3 ? 2 : index}.000Z` });
  const around = (id: string, session = "s") => repos.listMessagesAround(session, id, 2, 1)?.map((message) => message.id);
  expect(around("c")).toEqual(["a", "b", "c", "d"]);
  expect(around("d")).toEqual(["b", "c", "d", "e"]);
  expect(around("a")).toEqual(["a", "b"]);
  expect(around("f")).toEqual(["d", "e", "f"]);
  expect(around("gone")).toBeUndefined();
  expect(around("c", "another")).toBeUndefined();
  db.close();
});

it("reads a page of messages through an index instead of sorting the conversation", () => {
  const db = new CapsuleDatabase(":memory:");
  const plan = (sql: string) => (db.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as Array<{ detail: string }>).map((row) => row.detail).join("\n");
  for (const where of ["session_id = 's'", "session_id = 's' AND (created_at, rowid) < ('2026', (SELECT rowid FROM messages WHERE id = 'm'))"]) {
    const detail = plan(`SELECT id FROM messages WHERE ${where} ORDER BY created_at DESC, rowid DESC LIMIT 50`);
    expect(detail).toContain("idx_messages_page");
    expect(detail).not.toContain("TEMP B-TREE");
  }
  // The index it replaces also served everything that looks up one conversation.
  expect(plan("SELECT count(*) FROM messages WHERE session_id = 's'")).toContain("idx_messages_page");
  // Deleting a conversation looks each of these up once for every turn it had.
  for (const table of ["artifacts", "approvals", "policy_decisions", "contracts"]) expect(plan(`DELETE FROM ${table} WHERE run_id = 'r'`)).toContain(`idx_${table}_run`);
  db.close();
});

describe("the copy kept before an update changes the file", () => {
  const older = () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-db-copy-")), "capsule.sqlite");
    const db = new CapsuleDatabase(file);
    expect(existsSync(`${file}.before-update`)).toBe(false);
    db.sqlite.exec("CREATE TABLE marker (word TEXT); INSERT INTO marker VALUES ('before')");
    db.sqlite.prepare("DELETE FROM schema_migrations WHERE version >= 144").run();
    db.close();
    return file;
  };

  it("holds the workspace as it was, is named when the file is later damaged, and leaves when it is old", () => {
    const file = older();
    const copy = `${file}.before-update`;
    const db = new CapsuleDatabase(file);
    db.sqlite.exec("UPDATE marker SET word = 'after'");
    db.close();
    const kept = new Database(copy, { readonly: true });
    expect(kept.prepare("SELECT word FROM marker").get()).toEqual({ word: "before" });
    expect(kept.prepare("SELECT max(version) AS version FROM schema_migrations").get()).toEqual({ version: 143 });
    kept.close();
    expect(existsSync(`${copy}.part`)).toBe(false);

    const good = readFileSync(file);
    writeFileSync(file, Buffer.from(good).fill(0xff, 100, 4096));
    expect(() => new CapsuleDatabase(file)).toThrow(/capsule\.sqlite\.before-update/);
    writeFileSync(file, good);

    new CapsuleDatabase(file).close();
    expect(existsSync(copy)).toBe(true);
    const old = new Date(Date.now() - 15 * 24 * 60 * 60_000);
    utimesSync(copy, old, old);
    new CapsuleDatabase(file).close();
    expect(existsSync(copy)).toBe(false);
  });
});

it("deletes a conversation whole or not at all", () => {
  const db = new CapsuleDatabase(":memory:");
  const repos = new CapsuleRepositories(db);
  const at = "2026-01-01T00:00:00.000Z";
  seedSession(repos, "s");
  repos.insertMessage({ id: "m", sessionId: "s", role: "user", content: "hello", createdAt: at });
  db.sqlite.exec("CREATE TRIGGER stop BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'stopped'); END");
  expect(() => repos.deleteSession("s")).toThrow("stopped");
  expect(repos.listMessages("s")).toHaveLength(1);
  db.sqlite.exec("DROP TRIGGER stop");
  repos.deleteSession("s");
  expect(repos.listMessages("s")).toEqual([]);
  db.close();
});

it("gives back the space deleted conversations left, and keeps what remains", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-db-size-")), "capsule.sqlite");
  const db = new CapsuleDatabase(file);
  db.sqlite.exec("CREATE TABLE filler (body TEXT); INSERT INTO filler VALUES ('kept')");
  const add = db.sqlite.prepare("INSERT INTO filler VALUES (?)");
  for (let i = 0; i < 200; i++) add.run("x".repeat(10_000));
  db.sqlite.exec("DELETE FROM filler WHERE length(body) > 10");
  const before = db.storageUse();
  expect(before.reclaimable).toBeGreaterThan(1_500_000);
  db.compact();
  const after = db.storageUse();
  expect(after.reclaimable).toBe(0);
  expect(before.database - after.database).toBeGreaterThan(1_500_000);
  expect(db.sqlite.prepare("SELECT body FROM filler").all()).toEqual([{ body: "kept" }]);
  db.close();
});

it("clears what tools printed in idle conversations, and keeps the steps, failures and changed files", () => {
  const db = new CapsuleDatabase(":memory:");
  const repos = new CapsuleRepositories(db);
  const at = "2026-01-01T00:00:00.000Z";
  seedSession(repos, "s");
  repos.insertRun({ id: "r", sessionId: "s", projectId: "p", agentId: "general", status: "completed", prompt: "Go", createdAt: at, updatedAt: at } as Parameters<CapsuleRepositories["insertRun"]>[0]);
  const long = "x".repeat(4_000);
  const add = (id: string, data: Record<string, unknown>) => repos.insertRunEvent({ id, runId: "r", timestamp: at, type: "tool", message: "Bash", data });
  add("long", { toolCallId: "1", status: "completed", title: "Bash", details: { input: "pnpm test", output: long, outputTail: long, omittedLines: 9, exitCode: 0, changes: [{ path: "a.ts", added: 1, removed: 0 }] } });
  add("short", { toolCallId: "2", status: "completed", title: "Bash", details: { output: "ok" } });
  add("began", { toolCallId: "3", status: "in_progress", title: "Bash", details: { output: long } });
  add("failed", { toolCallId: "3", status: "failed", title: "Bash" });
  // Pictures go with the output, except those the turn was asked to make.
  const picture = (letter: string) => `${letter.repeat(64)}.png`;
  const made = [{ id: picture("b"), width: 1, height: 1 }];
  repos.setRunPictures("r", made);
  add("seen", { toolCallId: "5", status: "completed", title: "Read", details: { pictures: [{ id: picture("a"), width: 1, height: 1 }, ...made] } });
  repos.insertRunEvent({ id: "note", runId: "r", timestamp: at, type: "thinking", message: long, data: { text: long } });
  const others = () => repos.listRunEvents("r").filter((event) => !["long", "seen"].includes(event.id));
  const kept = others();
  expect(repos.clearToolOutput("r")).toEqual({ steps: 2, pictures: [picture("a")] });
  expect(others()).toEqual(kept);
  expect(repos.listRunEvents("r").find((event) => event.id === "long")?.data).toEqual({ toolCallId: "1", status: "completed", title: "Bash",
    details: { input: "pnpm test", output: "Output removed to free up space.", exitCode: 0, changes: [{ path: "a.ts", added: 1, removed: 0 }] } });
  expect(repos.clearToolOutput("r")).toEqual({ steps: 0, pictures: [] });
  const { updatedAt } = repos.getSession("s")!;
  expect(repos.listIdleRuns(updatedAt)).toEqual([]);
  expect(repos.listIdleRuns("2999-01-01T00:00:00.000Z")).toEqual([{ id: "r", sessionId: "s" }]);
  expect(repos.getRun("r")?.pictures).toEqual(made);
  db.close();
});

it("makes Settled and Done one state on update, without releasing a card that waits", () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "capsule-db-done-")), "capsule.sqlite");
  const db = new CapsuleDatabase(file);
  const repos = new CapsuleRepositories(db);
  repos.insertWorkspace({ id: "w", name: "Local", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" });
  const at = "2026-10-01T00:00:00.000Z";
  repos.insertProject({ id: "p", workspaceId: "w", name: "P", defaultMode: "chat", defaultAgentId: "general", defaultSkillIds: [], createdAt: at, updatedAt: at } as Parameters<CapsuleRepositories["insertProject"]>[0]);
  const thread = (id: string, patch: object = {}) => {
    const session = { id, workspaceId: "w", projectId: "p", title: id, agentId: "general", mode: "chat", state: "active", createdAt: at, updatedAt: at, ...patch } as Parameters<CapsuleRepositories["insertSession"]>[0];
    repos.insertSession(session);
    return session;
  };
  for (const id of ["done", "settled", "awaited"]) thread(id);
  thread("next", { pendingStart: { prompt: "Go", dependsOn: ["awaited"], autoStart: true, createdAt: at } });
  db.sqlite.prepare("UPDATE sessions SET done_at = ? WHERE id = 'done'").run(at);
  db.sqlite.prepare("UPDATE sessions SET settled_at = ? WHERE id IN ('settled', 'awaited')").run(at);
  db.sqlite.prepare("DELETE FROM schema_migrations WHERE version >= 144").run();
  db.close();
  const after = new CapsuleDatabase(file);
  const rows = after.sqlite.prepare("SELECT id, settled_at IS NOT NULL AS settled, done_at IS NOT NULL AS done FROM sessions ORDER BY id").all();
  expect(rows).toEqual([
    { id: "awaited", settled: 1, done: 0 }, { id: "done", settled: 1, done: 1 }, { id: "next", settled: 0, done: 0 }, { id: "settled", settled: 1, done: 1 },
  ]);
  after.close();
});
