import { describe, expect, it } from "vitest";
import { outputTail, runCapped, runInDirectory, runProgram, startInDirectory, terminalAppleScript } from "./index.js";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

describe("terminal helpers", () => {
  it("builds AppleScript that cds via argv", () => {
    const terminal = terminalAppleScript("Terminal");
    expect(terminal).toContain('tell application "Terminal"');
    expect(terminal).toContain("quoted form of thePath");
    expect(terminal).toContain("do script");
    const iterm = terminalAppleScript("iTerm");
    expect(iterm).toContain('tell application "iTerm"');
    expect(iterm).toContain("write text");
  });

  it("runs a command in a directory", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-term-"));
    try {
      const result = await runInDirectory(dir, process.platform === "win32" ? "(Get-Location).Path" : "pwd");
      expect(result.code).toBe(0);
      // PowerShell expands 8.3 aliases such as RUNNER~1. Compare native paths,
      // not two spellings of the same directory.
      expect(realpathSync.native(result.stdout.trim())).toBe(realpathSync.native(dir));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("outputTail", () => {
  /** What the old implementation did, kept as the definition of correct. */
  const naive = (chunks: string[], cap: number) =>
    chunks.reduce((text, chunk) => (text + chunk).slice(-cap), "");

  it("keeps exactly the tail the recopying version kept", () => {
    const cases: Array<{ chunks: string[]; cap: number }> = [
      { chunks: ["abc", "def", "ghi"], cap: 5 },
      { chunks: ["a", "b", "c"], cap: 100 },
      { chunks: [], cap: 10 },
      { chunks: [""], cap: 10 },
      { chunks: ["0123456789ABCDEF"], cap: 4 },
      { chunks: ["x".repeat(50), "y".repeat(3)], cap: 10 },
      { chunks: Array.from({ length: 200 }, (_, i) => String(i % 10)), cap: 37 },
    ];
    for (const { chunks, cap } of cases) {
      const tail = outputTail(cap);
      for (const chunk of chunks) tail.push(chunk);
      expect(tail.read()).toBe(naive(chunks, cap));
    }
  });

  it("matches the old behaviour on random chunkings", () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let run = 0; run < 40; run += 1) {
      const cap = 1 + Math.floor(next() * 40);
      const chunks = Array.from({ length: Math.floor(next() * 30) }, () =>
        "abcdefghij".slice(0, 1 + Math.floor(next() * 9)),
      );
      const tail = outputTail(cap);
      for (const chunk of chunks) tail.push(chunk);
      expect(tail.read()).toBe(naive(chunks, cap));
    }
  });
});

describe("runCapped", () => {
  it.skipIf(process.platform === "win32")("keeps the first bytes of both streams, in order, and the exit code", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-capped-"));
    try {
      const failed = await runCapped(dir, "echo out; sleep 0.2; echo err >&2; exit 3", { timeoutMs: 10_000, maxBytes: 1024 });
      expect(failed).toMatchObject({ output: "out\nerr\n", code: 3, timedOut: false, truncated: false });
      const long = await runCapped(dir, "head -c 40000 /dev/zero | tr '\\0' x", { timeoutMs: 10_000, maxBytes: 16 * 1024 });
      expect(long).toMatchObject({ code: 0, truncated: true });
      expect(long.output).toBe("x".repeat(16 * 1024));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("stops a command at its time limit and keeps what it printed", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-capped-"));
    try {
      const result = await runCapped(dir, "echo started; sleep 30", { timeoutMs: 500, maxBytes: 1024 });
      expect(result).toMatchObject({ output: "started\n", code: null, timedOut: true });
      expect(result.durationMs).toBeLessThan(10_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")("does not count what a command left running as the command going on", async () => {
    const result = await runCapped(tmpdir(), "sleep 3 & echo done", { timeoutMs: 700, maxBytes: 1024 });
    expect(result).toMatchObject({ output: "done\n", code: 0, timedOut: false });
    await expect(runInDirectory(tmpdir(), "sleep 3 & echo done", 700)).resolves.toMatchObject({ code: 0 });
  });
});

describe("a character that arrives in two pieces", () => {
  // Writes the bytes of a box-drawing character and an emoji one at a time.
  const script = `const bytes = Buffer.from("\u2500\u{1F680}"); let at = 0;
    const next = () => { if (at === bytes.length) return; const byte = bytes.subarray(at, ++at); process.stdout.write(byte); process.stderr.write(byte); setTimeout(next, 15); }; next();`;
  const env = { ELECTRON_RUN_AS_NODE: "1" };

  it.skipIf(process.platform === "win32")("is whole in a running command's output", async () => {
    let output = "";
    await new Promise<void>((resolve, reject) => {
      startInDirectory(tmpdir(), `'${process.execPath}' -e '${script}' 2>/dev/null`, { onOutput: (text) => { output += text; }, onExit: () => resolve(), onError: reject }, env);
    });
    expect(output).toBe("\u2500\u{1F680}");
  });

  it("is whole in what a program printed, which is still cut at its limit", async () => {
    const run = (maxBytes: number) => runProgram(tmpdir(), process.execPath, ["-e", script], { env, timeoutMs: 10_000, maxBytes });
    expect(await run(1024)).toMatchObject({ stdout: "\u2500\u{1F680}", stderr: "\u2500\u{1F680}", code: 0 });
    expect((await run(1)).stdout).toBe("\u2500");
  });
});
