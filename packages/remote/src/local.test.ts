import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOCAL_PROTOCOL } from "@capsule/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startLocalAccess, type LocalAccessHandle } from "./local.js";

const undo: Array<() => unknown> = [];
afterEach(async () => { for (const step of undo.splice(0).reverse()) await step(); });
function place(): string {
  const folder = mkdtempSync(path.join(tmpdir(), "cap-")); undo.push(() => rmSync(folder, { recursive: true, force: true }));
  return path.join(folder, "t.sock");
}
async function listen(socketPath = place(), invoke = vi.fn(async (channel: string) => channel as unknown)) {
  let send: (event: string, payload: unknown) => void = () => {};
  const unsubscribe = vi.fn();
  const handle: LocalAccessHandle = await startLocalAccess({ socketPath, version: "9.9.9", invoke, subscribe: (next) => { send = next; return unsubscribe; } });
  undo.push(() => handle.stop());
  return { socketPath, invoke, handle, unsubscribe, emit: (event: string, payload: unknown) => send(event, payload) };
}
/** A raw connection: what a program that is not the command could send. */
async function raw(socketPath: string) {
  const frames: Array<Record<string, unknown>> = [];
  let rest = ""; let closed = false;
  const socket: Socket = connect(socketPath); undo.push(() => socket.destroy());
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => { rest += String(chunk); const lines = rest.split("\n"); rest = lines.pop()!; frames.push(...lines.map((line) => JSON.parse(line) as Record<string, unknown>)); });
  socket.on("close", () => { closed = true; }); socket.on("error", () => {});
  await new Promise((resolve) => socket.once("connect", resolve));
  return { frames, send: (value: unknown) => socket.write(typeof value === "string" ? value : `${JSON.stringify(value)}\n`), closed: () => closed, end: () => socket.destroy() };
}
const hello = { type: "hello", protocol: LOCAL_PROTOCOL };

describe("the terminal's private connection", () => {
  it("is a file only this account can open", async () => {
    const { socketPath } = await listen();
    expect(statSync(socketPath).mode & 0o777).toBe(0o600);
  });
  it("answers allowed calls and refuses every other one, by name", async () => {
    const { socketPath, invoke } = await listen();
    const client = await raw(socketPath);
    client.send(hello);
    client.send({ id: 1, channel: "listProjects", args: [] });
    client.send({ id: 2, channel: "addFolder", args: ["/work"] });
    for (const [index, channel] of ["runTerminal", "openPath", "updateSettings", "remotePair", "deleteProject", "constructor"].entries()) client.send({ id: 10 + index, channel, args: [] });
    await vi.waitFor(() => expect(client.frames).toHaveLength(9));
    expect(client.frames[0]).toEqual({ type: "ready", protocol: LOCAL_PROTOCOL, version: "9.9.9" });
    expect(invoke.mock.calls.map(([channel]) => channel)).toEqual(["listProjects", "addFolder"]);
    expect(client.frames.filter((frame) => typeof frame.error === "string").map((frame) => frame.id)).toEqual([10, 11, 12, 13, 14, 15]);
  });
  it("hears nothing before it is greeted, and drops what is not a request", async () => {
    const { socketPath, invoke, emit } = await listen();
    for (const line of [{ id: 1, channel: "listProjects", args: [] }, "not json\n", { type: "hello" }, "[]\n"]) {
      const client = await raw(socketPath);
      client.send(line);
      await vi.waitFor(() => expect(client.closed()).toBe(true));
      expect(client.frames).toEqual([]);
    }
    const client = await raw(socketPath);
    client.send(hello);
    client.send({ id: "1", channel: "listProjects", args: "x" });
    await vi.waitFor(() => expect(client.closed()).toBe(true));
    emit("run", {});
    expect(invoke).not.toHaveBeenCalled();
  });
  it("passes events on, and stops when the command leaves", async () => {
    const { socketPath, emit, unsubscribe, handle } = await listen();
    const client = await raw(socketPath);
    client.send(hello);
    await vi.waitFor(() => expect(client.frames).toHaveLength(1));
    emit("run", { id: "r" });
    await vi.waitFor(() => expect(client.frames[1]).toEqual({ type: "event", event: "run", payload: { id: "r" } }));
    client.end();
    await vi.waitFor(() => expect(handle.connections()).toBe(0));
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it("tells a command from another version so, and lets it go", async () => {
    const { socketPath, invoke } = await listen();
    const client = await raw(socketPath);
    client.send(`${JSON.stringify({ type: "hello", protocol: LOCAL_PROTOCOL + 1 })}\n${JSON.stringify({ id: 1, channel: "listProjects", args: [] })}\n`);
    await vi.waitFor(() => expect(client.closed()).toBe(true));
    expect(client.frames).toEqual([{ type: "ready", protocol: LOCAL_PROTOCOL, version: "9.9.9" }]);
    expect(invoke).not.toHaveBeenCalled();
  });
  it("reports a failed call without closing", async () => {
    const { socketPath } = await listen(undefined, vi.fn(async () => { throw new Error("No such project."); }));
    const client = await raw(socketPath);
    client.send(hello);
    client.send({ id: 1, channel: "listProjects", args: [] });
    await vi.waitFor(() => expect(client.frames[1]).toEqual({ type: "result", id: 1, error: "No such project." }));
    expect(client.closed()).toBe(false);
  });
  it("replaces what a crash left, but never a running Capsule's or a file that is not a socket", async () => {
    const running = await listen();
    await expect(startLocalAccess({ socketPath: running.socketPath, version: "1", invoke: async () => 1, subscribe: () => () => {} })).rejects.toThrow(/Another Capsule/u);
    const file = place();
    writeFileSync(file, "mine");
    await expect(startLocalAccess({ socketPath: file, version: "1", invoke: async () => 1, subscribe: () => () => {} })).rejects.toThrow(/not Capsule/u);
    expect(statSync(file).size).toBe(4);
  });
  it("starts again after a crash", async () => {
    const stale = place();
    const { spawnSync } = await import("node:child_process");
    // A process that dies without closing leaves its socket file.
    spawnSync(process.execPath, ["-e", `require("node:net").createServer().listen(${JSON.stringify(stale)}, () => process.kill(process.pid, "SIGKILL"))`]);
    expect(statSync(stale).isSocket()).toBe(true);
    await expect(listen(stale)).resolves.toBeDefined();
  });
});
