import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DirectAcpHost } from "./host.js";
import { DirectAcpSession, type DirectAcpOptions } from "./session.js";

describe("a direct agent's launch", () => {
  let launched: DirectAcpOptions | undefined;
  beforeEach(() => {
    launched = undefined;
    vi.spyOn(DirectAcpSession.prototype, "start").mockImplementation(function (this: DirectAcpSession) {
      launched = (this as unknown as { options: DirectAcpOptions }).options;
      return Promise.reject(new Error("launch captured"));
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("runs the user's binary with their extra arguments and environment, keeping the preset's launch identity", async () => {
    const host = new DirectAcpHost(
      undefined,
      (command, harnessId) => (harnessId === "grok" ? `/custom/${command}` : command),
      (harnessId) => (harnessId === "grok" ? { args: ["--profile", "work"], env: { GROK_HOME: "/custom/home" } } : { args: [] }),
    );
    await expect(host.spawnAcpSession({ harnessId: "grok", cwd: path.resolve(".") })).rejects.toThrow("launch captured");
    expect(launched?.command).toMatch(/^\/custom\//);
    expect(launched?.args.slice(-2)).toEqual(["--profile", "work"]);
    expect(launched?.env?.GROK_HOME).toBe("/custom/home");
    expect(launched?.env?.PATH).toBe(process.env.PATH);
  });

  it("leaves the environment alone when the user set none", async () => {
    await expect(new DirectAcpHost().spawnAcpSession({ harnessId: "grok", cwd: path.resolve(".") })).rejects.toThrow("launch captured");
    expect(launched?.env).toBeUndefined();
  });
});
