import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { logEntry } from "@capsule/shared";
import { describeError, describeFailure, ErrorLimit, LogFile, shareableLog } from "./log-file";

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
function folder() {
  const directory = mkdtempSync(path.join(tmpdir(), "capsule-log-"));
  directories.push(directory);
  return directory;
}
const read = (directory: string) => readdirSync(directory).map((name) => readFileSync(path.join(directory, name), "utf8")).join("");

it("has each line on disk as soon as it is written, with no clean stop", () => {
  const directory = folder();
  new LogFile(directory).write({ text: "Capsule engine started" });
  expect(readFileSync(path.join(directory, "capsule.log"), "utf8")).toMatch(/^\d{4}-\d\d-\d\dT\S+ {2}info {3}app {7}Capsule engine started\n$/);
  new LogFile(directory).write({ text: "Started again" });
  expect(read(directory).split("\n").filter(Boolean)).toHaveLength(2);
  expect(statSync(path.join(directory, "capsule.log")).mode & 0o077).toBe(0);
});

it("stays within its size and keeps the newest lines", () => {
  const directory = folder();
  const log = new LogFile(directory, 4_000);
  for (let index = 0; index < 1_000; index++) log.write({ text: `Line ${index}` });
  expect(readdirSync(directory).sort()).toEqual(["capsule.1.log", "capsule.log"]);
  for (const name of readdirSync(directory)) expect(statSync(path.join(directory, name)).size).toBeLessThanOrEqual(4_000);
  expect(read(directory)).toContain("Line 999\n");
});

it.each([
  ["Pair with capsule://pair?host=mac.local&code=Zx81Qp&fp=ab12", ["Zx81Qp", "mac.local"]],
  ["Open http://192.168.1.4:8787/#token=s3cr3tvalue now", ["s3cr3tvalue"]],
  ["Could not reach https://user:hunter2@example.test/repo?key=abc", ["hunter2", "abc"]],
  ["Authorization: Bearer abc.def-ghi", ["abc.def-ghi"]],
  ['{"gatewayToken":"tiny","password": "pass word"}', ["tiny", "pass word"]],
  ["Refused sk-ant-REDACTED and ghp_abcdEFGH1234", ["abcdef123456", "abcdEFGH1234"]],
  ["Refused Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZg", ["Zm9vYmFyYmF6"]],
])("keeps secrets out of %s", (line, secrets) => {
  const directory = folder();
  new LogFile(directory).write({ text: line });
  for (const secret of secrets) expect(read(directory)).not.toContain(secret);
});

it("keeps ordinary details, one bounded line each", () => {
  const directory = folder();
  const log = new LogFile(directory);
  log.write({ text: "Could not save run run_3f2a in /Users/someone/Developer/project: SQLITE_FULL\n    at insertMessage (engine.js:1)" });
  log.write({ text: `Failed: ${"long words ".repeat(1_000)}` });
  const lines = read(directory).split("\n").filter(Boolean);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain("run_3f2a in /Users/someone/Developer/project  | SQLITE_FULL");
  expect(lines[0]).not.toContain("engine.js");
  expect(lines[1]!.length).toBeLessThan(700);
});

it("never throws when the log cannot be written", () => {
  const directory = folder();
  const log = new LogFile(path.join(directory, "missing", "\0"));
  expect(() => log.write({ text: "Still running" })).not.toThrow();
  expect(existsSync(path.join(directory, "missing"))).toBe(false);
});

it("says what failed and where in one line, without this computer's folders", () => {
  const error = new TypeError("Cannot read 'x'\nsecond line");
  error.stack = "TypeError: Cannot read 'x'\n    at open (/Users/someone/My/app/out/main/index.js:10:5)\n    at async start (file:///Users/someone/app/a.js:1:2)";
  expect(describeError(error)).toBe("TypeError: Cannot read 'x' [at open (index.js:10:5) < at async start (a.js:1:2)]");
  expect(describeError("plain")).toBe("plain");
  expect(describeFailure("Renderer error Error: broke\n    at Row (http://localhost:5173/assets/index.js:3:4)")).toMatch(/^Renderer error Error: broke \[at Row \(.*index\.js:3:4\)\]$/u);
});

it("lets a page's errors through until it repeats or floods", () => {
  let now = 0;
  const limit = new ErrorLimit(2, 1_000, () => now);
  expect([limit.allows("a"), limit.allows("a"), limit.allows("b"), limit.allows("c")]).toEqual([true, false, true, false]);
  now = 1_000;
  expect(limit.allows("a")).toBe(true);
});

it("reads back the end of the log, and nothing when there is none", () => {
  const directory = folder();
  const log = new LogFile(directory);
  expect(log.tail(5)).toEqual([]);
  for (const line of ["one", "two", "three"]) log.write({ text: line });
  expect(log.tail(2).map((entry) => entry.text)).toEqual(["two", "three"]);
});

it("takes secrets and the account's name out of lines that leave this computer", () => {
  const entry = logEntry({ text: "Refused Bearer abc.def-ghi", detail: "Saved /Users/someone/notes.md", sessionId: "0f5c2a10-77de-4b1c-9a1e-2f6f0c1d9b3a" }, "2026-12-31T08:06:17.872Z");
  expect(shareableLog([entry], "/Users/someone")).toEqual([{ ...entry, text: "Refused Bearer [removed]", detail: "Saved ~/notes.md" }]);
});

it("keeps which conversation a line is about, though its id looks like a secret", () => {
  const log = new LogFile(folder());
  log.write({ text: "Codex failed after 3s", detail: "Refused sk-ant-api03-abcdef123456\n    at run (agent.js:1)", sessionId: "0f5c2a10-77de-4b1c-9a1e-2f6f0c1d9b3a", area: "turn" });
  expect(log.tail(1)).toEqual([expect.objectContaining({ level: "warn", area: "turn", detail: "Refused [removed]", sessionId: "0f5c2a10-77de-4b1c-9a1e-2f6f0c1d9b3a" })]);
});
