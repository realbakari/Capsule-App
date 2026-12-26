import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { CapsuleEngine } from "./engine.js";

const folders: string[] = [];
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
const folder = () => { const made = mkdtempSync(path.join(tmpdir(), "capsule-start-")); folders.push(made); return made; };

it("opens without waiting for a Gateway that accepts the connection and says nothing", async () => {
  const sockets = new Set<Socket>();
  const silent = createServer((socket) => { sockets.add(socket); socket.on("error", () => undefined); });
  await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
  const { port } = silent.address() as { port: number };
  const dir = folder();
  const options = { databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir };
  const first = new CapsuleEngine({ ...options, autoConnect: false });
  await first.start();
  await first.updateSettings({ runtimeMode: "auto", gatewayUrl: `ws://127.0.0.1:${port}` });
  await first.stop();
  const engine = new CapsuleEngine({ ...options, gatewayWaitMs: 300 });
  try {
    const began = Date.now();
    await engine.start();
    expect(Date.now() - began).toBeLessThan(4_000);
    expect(sockets.size).toBeGreaterThan(0);
    expect(engine.createProject({ name: "Demo", defaultMode: "code" }).name).toBe("Demo");
  } finally {
    await engine.stop();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => silent.close(resolve));
  }
}, 30_000);

it("opens on a second try once what stopped the first is put right", async () => {
  const dir = folder();
  const databasePath = path.join(dir, "capsule.sqlite");
  writeFileSync(databasePath, "not a database at all, ".repeat(400));
  const start = async () => {
    const engine = new CapsuleEngine({ databasePath, userDataDir: dir, autoConnect: false });
    await engine.start();
    return engine;
  };
  await expect(start()).rejects.toThrow("damaged");
  rmSync(databasePath);
  const engine = await start();
  expect(engine.listProjects().length).toBeGreaterThan(0);
  await engine.stop();
});

it("archives conversations that went quiet while the app stayed open", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  try {
    const dir = folder();
    const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
    await engine.start();
    await engine.updateSettings({ archiveInactiveAfter: "7d" });
    const project = engine.createProject({ name: "Demo", defaultMode: "code" });
    const session = await engine.createSession({ projectId: project.id, title: "Quiet", mode: "code", agentId: "coding" });
    const state = () => engine.listSessions().find((item) => item.id === session.id)?.state;
    vi.advanceTimersByTime(2 * 60 * 60_000);
    expect(state()).toBe("active");
    vi.advanceTimersByTime(8 * 24 * 60 * 60_000);
    expect(state()).toBe("archived");
    await engine.stop();
  } finally { vi.useRealTimers(); }
});
