import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startPty, type PtySession } from "./index.js";

const shell = process.platform === "darwin" ? "/bin/zsh" : "/bin/bash";
const dirs: string[] = [];
const sessions: PtySession[] = [];
function folder(): string { const dir = mkdtempSync(path.join(tmpdir(), "capsule-pty-")); dirs.push(dir); return dir; }
afterEach(async () => { await Promise.all(sessions.splice(0).map((session) => session.kill())); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

async function until(check: () => unknown, what: string, ms = 8_000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((resolve) => setTimeout(resolve, 25)); }
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe.skipIf(process.platform === "win32" || !existsSync(shell))("a shell in a terminal", () => {
  function open(dir: string, profile = "") {
    writeFileSync(path.join(dir, shell.endsWith("zsh") ? ".zshrc" : ".bash_profile"), profile);
    const session = startPty({ cwd: dir, shell, env: { ZDOTDIR: dir, HOME: dir } }, { onData: () => undefined, onExit: () => undefined });
    sessions.push(session);
    return session;
  }

  it("says when it is at its prompt, so a long command arrives whole", async () => {
    const dir = folder();
    // The profile ends when it is told to, not after a time: on a busy computer one look can take longer than any pause.
    const session = open(dir, "until [ -e go ]; do sleep 0.05; done\n");
    const text = "x".repeat(1_500);
    expect(await session.ready(100)).toBe(false);
    writeFileSync(path.join(dir, "go"), "");
    expect(await session.ready(10_000)).toBe(true);
    session.write(`print -rn -- ${text} > out.txt 2>/dev/null || printf %s ${text} > out.txt; touch done\r`);
    await until(() => existsSync(path.join(dir, "done")), "the command never ran");
    expect(readFileSync(path.join(dir, "out.txt"), "utf8")).toBe(text);
  }, 20_000);

  it("is not ready while its profile asks something", async () => {
    expect(await open(folder(), "read answer\n").ready(1_500)).toBe(false);
  }, 10_000);

  it("ends a program that ignores being hung up on, and leaves one that was detached", async () => {
    const dir = folder();
    writeFileSync(path.join(dir, "stubborn.cjs"), `const fs = require("fs"); process.on("SIGHUP", () => {}); process.on("SIGTERM", () => {}); fs.writeFileSync(process.argv[2], String(process.pid)); setInterval(() => {}, 1000);`);
    const session = open(dir);
    expect(await session.ready(10_000)).toBe(true);
    const node = `ELECTRON_RUN_AS_NODE=1 '${process.execPath}' stubborn.cjs`;
    session.write(`ELECTRON_RUN_AS_NODE=1 nohup '${process.execPath}' stubborn.cjs kept >/dev/null 2>&1 & disown\r`);
    await until(() => existsSync(path.join(dir, "kept")), "the detached program never started");
    session.write(`${node} held\r`);
    await until(() => existsSync(path.join(dir, "held")) && readFileSync(path.join(dir, "held"), "utf8"), "the program never started");
    const held = Number(readFileSync(path.join(dir, "held"), "utf8")), kept = Number(readFileSync(path.join(dir, "kept"), "utf8"));
    try {
      await session.kill();
      // A dead program keeps its number until the system clears it, a moment after its group is gone.
      await until(() => !alive(held) && !alive(session.pid), "something was left running", 1_000);
      expect(alive(kept)).toBe(true);
    } finally { for (const pid of [held, kept]) if (alive(pid)) process.kill(pid, "SIGKILL"); }
  }, 20_000);
});
