import { describe, expect, it } from "vitest";
import { commandShell, interactiveShellArgs } from "./shell.js";
import { runInDirectory, startPty, terminalEnvironment } from "./index.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("platform shells", () => {
  it("selects Windows PowerShell without a Unix login flag", () => {
    const shell = commandShell('Write-Output "quoted & literal"', "win32");
    expect(shell.file).toMatch(/powershell\.exe$/u);
    expect(shell.args).toContain("-NonInteractive");
    expect(shell.args.at(-1)).toContain('Write-Output "quoted & literal"');
    expect(interactiveShellArgs(shell.file, "win32")).toEqual(["-NoLogo"]);
    expect(interactiveShellArgs("cmd.exe", "win32")).toEqual([]);
    expect(commandShell("pwd", "darwin")).toEqual({ file: "/bin/zsh", args: ["-lc", "pwd"] });
  });
  it("preserves command failures and cancellation", async () => {
    expect((await runInDirectory(tmpdir(), "exit 7")).code).toBe(7);
    const controller = new AbortController(); controller.abort();
    await expect(runInDirectory(tmpdir(), "echo never", 5000, controller.signal)).rejects.toThrow("cancelled");
  });
  it("runs an interactive native shell in a path containing spaces", { timeout: 10_000 }, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule pty "));
    let session: ReturnType<typeof startPty> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        let output = "";
        const timer = setTimeout(() => { session?.kill(); reject(new Error(`PTY did not finish: ${output}`)); }, 7000);
        session = startPty({ cwd: dir }, {
          onData: (text) => { output += text; },
          onExit: (code) => { clearTimeout(timer); if (code === 0 && output.includes("capsule-pty-ready")) resolve(); else reject(new Error(`PTY exited ${code}: ${output}`)); },
        });
        session.write("echo capsule-pty-ready\rexit\r");
      });
    } finally { session?.kill(); rmSync(dir, { recursive: true, force: true }); }
  });
  it.skipIf(process.platform === "win32")("reads a shell as idle at its prompt and busy while a command holds the terminal", { timeout: 15_000 }, async () => {
    let output = "";
    const session = startPty({ cwd: tmpdir() }, { onData: (text) => { output += text; }, onExit: () => {} });
    const waitFor = async (want: boolean) => {
      const deadline = Date.now() + 5_000;
      while (await session.idle() !== want) {
        if (Date.now() > deadline) throw new Error(`Shell never read as ${want ? "idle" : "busy"}: ${output}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    try {
      await waitFor(true);
      session.write("sleep 30\r");
      await waitFor(false);
      session.write("\x03");
      await waitFor(true);
    } finally { session.kill(); }
  });
  it.skipIf(process.platform === "win32")("runs argv directly, with no shell between, and adds the given env", { timeout: 10_000 }, async () => {
    const run = (argv: string[], env?: Record<string, string>) => new Promise<{ code: number; output: string }>((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error(`PTY did not finish: ${output}`)), 7000);
      startPty({ cwd: tmpdir(), argv, env }, {
        onData: (text) => { output += text; },
        onExit: (code) => { clearTimeout(timer); resolve({ code, output }); },
      });
    });
    const literal = await run(["/bin/echo", "$HOME;", "`id`"]);
    expect(literal).toMatchObject({ code: 0 });
    expect(literal.output).toContain("$HOME; `id`");
    const env = await run(["/usr/bin/printenv", "CAPSULE_PTY_PROBE"], { CAPSULE_PTY_PROBE: "signed-in" });
    expect(env.output).toContain("signed-in");
    expect((await run(["/usr/bin/false"])).code).not.toBe(0);
  });
});

describe("a terminal's environment", () => {
  it("says what the terminal can do", () => {
    expect(terminalEnvironment({ PATH: "/bin" }, undefined, "darwin")).toEqual({
      PATH: "/bin", TERM: "xterm-256color", TERM_PROGRAM: "Capsule", COLORTERM: "truecolor", LC_CTYPE: "en_US.UTF-8",
    });
  });
  it("replaces the program Capsule was started from, and that program's session", () => {
    expect(terminalEnvironment({ TERM_PROGRAM: "Apple_Terminal", TERM_PROGRAM_VERSION: "1", TERM_SESSION_ID: "x", LANG: "de_DE.UTF-8" }, undefined, "darwin"))
      .toEqual({ TERM: "xterm-256color", TERM_PROGRAM: "Capsule", COLORTERM: "truecolor", LANG: "de_DE.UTF-8" });
  });
  it("runs a program from the current folder as Windows does, though Capsule itself does not", () => {
    expect(terminalEnvironment({ NoDefaultCurrentDirectoryInExePath: "1", PATH: "x" }, {}, "win32")).not.toHaveProperty("NoDefaultCurrentDirectoryInExePath");
  });

  it("keeps any locale the person set, and adds none elsewhere", () => {
    for (const name of ["LANG", "LC_ALL", "LC_CTYPE"]) expect(terminalEnvironment({ [name]: "sv_SE.UTF-8" }, undefined, "darwin").LC_CTYPE).toBe(name === "LC_CTYPE" ? "sv_SE.UTF-8" : undefined);
    expect(terminalEnvironment({}, undefined, "linux").LC_CTYPE).toBeUndefined();
    expect(terminalEnvironment({}, { LC_ALL: "C" }, "darwin").LC_CTYPE).toBeUndefined();
  });
});
