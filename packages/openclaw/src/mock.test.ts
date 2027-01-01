import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesystemAdapter } from "@capsule/filesystem";
import { MockAgentRuntime } from "./mock.js";

function waitFor(
  runtime: MockAgentRuntime,
  runId: string,
  type: string,
): Promise<{ type: string; message: string; data?: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), 4000);
    const stop = runtime.subscribeToRun(runId, (event) => {
      if (event.type === type || event.data?.status === type) {
        if (type === "lifecycle" && event.data?.status !== "completed" && event.data?.status !== "failed") {
          return;
        }
        clearTimeout(timeout);
        stop();
        resolve(event);
      }
    });
  });
}

afterEach(() => { vi.restoreAllMocks(); });

describe("MockAgentRuntime", () => {
  it("reports cancellation through the lifecycle channel", async () => {
    const runtime = new MockAgentRuntime();
    const result = waitFor(runtime, "cancel-test", "cancelled");
    await runtime.cancelRun("cancel-test");
    expect(await result).toMatchObject({ type: "lifecycle", data: { status: "cancelled" } });
  });
  it("streams a successful run to completion", async () => {
    const runtime = new MockAgentRuntime();
    await runtime.connect();
    const session = await runtime.createSession({ projectId: "proj_1" });
    const run = await runtime.sendMessage({
      sessionId: session.id,
      content: "Build a REST API for this project.",
      agentId: "coding",
    });
    const completed = await waitFor(runtime, run.id, "lifecycle");
    expect(run.status).toBe("running");
    expect(String(completed.data?.output ?? completed.message)).toContain("Mock runtime");
    expect(String(completed.data?.output ?? "")).not.toContain("src/index.ts");
  });

  it("lists real files from the project folder instead of inventing them", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-mock-ws-"));
    mkdirSync(path.join(dir, "lib"));
    writeFileSync(path.join(dir, "README.md"), "# hello\n");
    writeFileSync(path.join(dir, "lib", "main.ts"), "export {}\n");
    const runtime = new MockAgentRuntime();
    runtime.setWorkspace(dir);
    await runtime.connect();
    const session = await runtime.createSession({ projectId: "proj_1" });
    const run = await runtime.sendMessage({
      sessionId: session.id,
      content: "Review this repo.",
    });
    const completed = await waitFor(runtime, run.id, "lifecycle");
    const output = String(completed.data?.output ?? "");
    expect(output).toContain(dir);
    expect(output).toContain("README.md");
    expect(output).not.toContain("src/index.ts");
  });

  it("still answers when the project folder went away during the turn", async () => {
    const runtime = new MockAgentRuntime();
    runtime.setWorkspace(path.join(tmpdir(), "capsule-mock-gone"));
    await runtime.connect();
    const session = await runtime.createSession({ projectId: "proj_1" });
    const run = await runtime.sendMessage({ sessionId: session.id, content: "Review this repo." });
    const completed = await waitFor(runtime, run.id, "lifecycle");
    expect(String(completed.data?.output)).toContain("empty or unreadable");
  });

  // Reading the folder runs Git in it, and Windows cannot delete a folder that a program still runs in.
  it("leaves the project folder alone once disconnected", async () => {
    const search = FilesystemAdapter.prototype.search;
    let reading = 0;
    const read = vi.spyOn(FilesystemAdapter.prototype, "search").mockImplementation(async function (this: FilesystemAdapter, ...args) {
      reading++;
      try { return await search.apply(this, args); } finally { reading--; }
    });
    const runtime = new MockAgentRuntime();
    runtime.setWorkspace(mkdtempSync(path.join(tmpdir(), "capsule-mock-stop-")));
    await runtime.connect();
    const session = await runtime.createSession({ projectId: "proj_1" });
    await runtime.sendMessage({ sessionId: session.id, content: "Review this repo." });
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce(), { interval: 1 });
    const late = await runtime.sendMessage({ sessionId: session.id, content: "And this." });
    const ended = waitFor(runtime, late.id, "lifecycle");
    expect(reading).toBe(1);
    await runtime.disconnect();
    expect(reading).toBe(0);
    await ended;
    expect(read).toHaveBeenCalledOnce();
  });

  it("keeps a task list during [work], and finishes it", async () => {
    vi.useFakeTimers();
    try {
      const runtime = new MockAgentRuntime();
      await runtime.connect();
      const plans: string[][] = [];
      const session = await runtime.createSession({ projectId: "proj_1" });
      const run = await runtime.sendMessage({ sessionId: session.id, content: "Add a limit [work]" });
      runtime.subscribeToRun(run.id, (event) => { if (event.type === "plan") plans.push((event.data!.entries as Array<{ status: string }>).map((entry) => entry.status)); });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(plans).toEqual([["in_progress", "pending", "pending"], ["completed", "in_progress", "pending"], ["completed", "completed", "in_progress"], ["completed", "completed", "completed"]]);
    } finally { vi.useRealTimers(); }
  });

  it("emits an approval request for [approval] prompts", async () => {
    const runtime = new MockAgentRuntime();
    await runtime.connect();
    const session = await runtime.createSession({ projectId: "proj_1" });
    const run = await runtime.sendMessage({
      sessionId: session.id,
      content: "Write a file [approval]",
    });
    const event = await waitFor(runtime, run.id, "approval.requested");
    expect(event.data?.approval).toBeTruthy();
    const other = await runtime.sendMessage({ sessionId: session.id, content: "[approval] `pnpm test`" });
    const asked = await waitFor(runtime, other.id, "approval.requested");
    expect(asked.data?.approval).toMatchObject({ target: "pnpm test", details: { kind: "execute", subject: { command: "pnpm test" } } });
  });
});
