import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { Run } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

it.each(["direct:acp:grok:interrupted", "agent:claude:acp:interrupted"])("recovers interrupted approvals for %s and admits work after reopening", async (key) => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-startup-recovery-"));
  const options = { databasePath: path.join(directory, "state.sqlite"), userDataDir: directory, autoConnect: false };
  let engine = new CapsuleEngine(options);
  try {
    await engine.start();
    const project = engine.createProject({ name: "Recovery", workingDirectory: directory });
    const session = await engine.createSession({ projectId: project.id, mode: "chat" });
    engine.repos.updateSession({ ...session, harnessState: "running", openclawSessionKey: key });
    const at = new Date().toISOString();
    // Persisted requests have no callbacks after a process exits or crashes.
    const run: Run = { id: "interrupted", projectId: project.id, sessionId: session.id, agentId: "general", prompt: "Work", status: "approval_required", createdAt: at, updatedAt: at };
    engine.repos.insertRun(run);
    engine.repos.insertApproval({ id: "pending", runId: run.id, agentId: run.agentId, agentName: "Fixture", action: "write", target: "fixture.txt", reason: "Permission needed", status: "pending", createdAt: at });
    engine.repos.insertRun({ ...run, id: "finished", status: "completed", completedAt: at });
    engine.repos.insertApproval({ id: "orphan", runId: "finished", agentId: run.agentId, agentName: "Fixture", action: "write", target: "other.txt", reason: "Orphaned callback", status: "pending", createdAt: at });
    await engine.stop();
    engine = new CapsuleEngine(options);
    await engine.start();
    expect(engine.getRun(run.id)).toMatchObject({ status: "cancelled", completedAt: expect.any(String) });
    expect(engine.getRun("finished")?.status).toBe("completed");
    expect(engine.listApprovals("pending")).toEqual([]);
    expect(engine.listApprovals("cancelled")).toHaveLength(2);
    const recovered = engine.listSessions().find((item) => item.id === session.id)!;
    expect(recovered.harnessState).toBe("closed");
    expect(recovered.openclawSessionKey).toBeFalsy();
    // The Gateway session is gone for good, so the next one is handed the transcript; a direct thread resumes instead.
    expect(recovered.carryOver?.replayTranscript ?? false).toBe(!key.startsWith("direct:"));
    if (!key.startsWith("direct:")) expect(recovered.carryOver?.route).toBe("gateway");
    await expect(engine.resolveApproval("pending", "approved_once")).rejects.toThrow("no longer waiting");
    await expect(engine.prepareForUpdate()).resolves.toBeUndefined();
    const next = await engine.sendMessage({ sessionId: session.id, content: "Continue", mode: "chat" });
    await vi.waitFor(() => expect(engine.getRun(next.run.id)?.status).toBe("completed"), { timeout: 5000 });
    expect(engine.listSessions().find((item) => item.id === session.id)?.carryOver?.replayTranscript).toBeUndefined();
  } finally {
    await engine.stop();
    rmSync(directory, { recursive: true, force: true });
  }
});

it.each([["runs", "revision"], ["runs", "verification"], ["approvals", "details"]])("starts with a damaged value in %s.%s, and the turn it belongs to is over", async (table, column) => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-damaged-row-"));
  const options = { databasePath: path.join(directory, "state.sqlite"), userDataDir: directory, autoConnect: false };
  let engine = new CapsuleEngine(options);
  try {
    await engine.start();
    const project = engine.createProject({ name: "Recovery", workingDirectory: directory });
    const session = await engine.createSession({ projectId: project.id, mode: "chat" });
    const at = new Date().toISOString();
    const run: Run = { id: "interrupted", projectId: project.id, sessionId: session.id, agentId: "general", prompt: "Work", status: "approval_required", createdAt: at, updatedAt: at };
    engine.repos.insertRun(run);
    engine.repos.insertApproval({ id: "pending", runId: run.id, agentId: run.agentId, agentName: "Fixture", action: "write", target: "fixture.txt", reason: "Permission needed", status: "pending", createdAt: at });
    const { db } = engine.repos as unknown as { db: { sqlite: { prepare(sql: string): { run(...args: unknown[]): void } } } };
    db.sqlite.prepare(`UPDATE ${table} SET ${column} = ?`).run('{"passed":tr');
    await engine.stop();
    engine = new CapsuleEngine(options);
    await engine.start();
    expect(engine.getRun(run.id)).toMatchObject({ status: "cancelled" });
    expect(engine.getRun(run.id)?.verification).toBeUndefined();
    expect(engine.listRunPage({ sessionId: session.id }).runs).toHaveLength(1);
    expect(engine.listApprovals().map((item) => item.status)).toEqual(["cancelled"]);
  } finally {
    await engine.stop();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("never lets a request whose saved details are damaged be allowed, only denied", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-damaged-request-"));
  const engine = new CapsuleEngine({ databasePath: path.join(directory, "state.sqlite"), userDataDir: directory, autoConnect: false });
  try {
    await engine.start();
    const project = engine.createProject({ name: "Recovery", workingDirectory: directory });
    const session = await engine.createSession({ projectId: project.id, mode: "chat" });
    const at = new Date().toISOString();
    engine.repos.insertRun({ id: "asking", projectId: project.id, sessionId: session.id, agentId: "general", prompt: "Work", status: "approval_required", createdAt: at, updatedAt: at });
    engine.repos.insertApproval({ id: "pending", runId: "asking", agentId: "general", agentName: "Fixture", action: "write", target: "fixture.txt", reason: "Permission needed", status: "pending", createdAt: at });
    const { db } = engine.repos as unknown as { db: { sqlite: { prepare(sql: string): { run(...args: unknown[]): void } } } };
    for (const damaged of ['{"canApproveOnce":fal', "7", "null"]) {
      db.sqlite.prepare("UPDATE approvals SET details = ?").run(damaged);
      expect(engine.listApprovals("pending")[0]?.details).toMatchObject({ canApproveOnce: false, unreadable: true });
      for (const decision of ["approved_once", "approved_session"] as const) await expect(engine.resolveApproval("pending", decision)).rejects.toThrow(/Deny/u);
    }
    expect(engine.listApprovals("pending")).toHaveLength(1);
    await engine.resolveApproval("pending", "denied");
    expect(engine.listApprovals()[0]?.status).toBe("denied");
  } finally {
    await engine.stop();
    rmSync(directory, { recursive: true, force: true });
  }
});
