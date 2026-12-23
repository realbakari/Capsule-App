import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { claudeMcpServers } from "./mcp.js";

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function launch(config: unknown, cwd: string): { cwd: string; args: string[] } {
  const { command, args } = config as { command: string; args: string[] };
  return JSON.parse(execFileSync(command, args, { cwd, encoding: "utf8" })) as { cwd: string; args: string[] };
}

it.skipIf(process.platform === "win32")("starts a server in its configured folder, which the SDK cannot be told", () => {
  const project = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-claude-mcp-")));
  made.push(project);
  const folder = path.join(project, "it's a $HOME folder");
  mkdirSync(folder);
  const args = ["-e", "console.log(JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(1) }))", "two words", "$HOME", "`id`"];
  const servers = claudeMcpServers([
    { name: "absolute", command: process.execPath, args, env: [], cwd: folder },
    { name: "relative", command: process.execPath, args, env: [], cwd: path.basename(folder) },
  ]);
  const expected = { cwd: folder, args: ["two words", "$HOME", "`id`"] };
  expect(launch(servers.absolute, tmpdir())).toEqual(expected);
  expect(launch(servers.relative, project)).toEqual(expected);
});

it("leaves a server without a folder as it was written", () => {
  expect(claudeMcpServers([{ name: "docs", command: "docs-mcp", args: ["--stdio"], env: [{ name: "TOKEN", value: "t" }] }])).toEqual({
    docs: { type: "stdio", command: "docs-mcp", args: ["--stdio"], env: { TOKEN: "t" } },
  });
});
