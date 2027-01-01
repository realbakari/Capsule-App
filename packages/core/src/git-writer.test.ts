import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_CAPSULE_SETTINGS, type HarnessStatus } from "@capsule/shared";
import { GitWriter } from "./git-writer.js";

let root: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
const write = (name: string, text: string) => { mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); writeFileSync(path.join(root, name), text); };
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "capsule-git-writer-"));
  git("init", "-b", "main");
  git("config", "user.email", "fixture@example.test");
  git("config", "user.name", "Capsule Test");
  write("src/a.ts", "one\n");
  git("add", ".");
  git("commit", "-m", "feat: first");
});
afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

const claude = { id: "claude", name: "Claude Code", binaryPath: "/bin/claude", loginState: "logged_in" } as HarnessStatus;
function setup(answer: unknown = { subject: "fix: second", body: "Why." }, harnesses = [claude]) {
  const ask = vi.fn(async (_id: string, _request: { prompt: string; folder: string; signal?: AbortSignal }): Promise<unknown> => answer);
  const writer = new GitWriter({ folder: path.join(root, "never-created"), mock: false, harnesses: async () => harnesses, ask });
  const place = { cwd: root, settings: { ...DEFAULT_CAPSULE_SETTINGS, commitInstructions: "Be brief.", prInstructions: "Add a risk line." }, preferred: ["claude"] };
  return { writer, place, ask, prompt: () => ask.mock.lastCall![1].prompt };
}

it("describes only what would be committed, and changes nothing", async () => {
  const { writer, place, prompt } = setup();
  write("src/a.ts", "one\nstaged\n");
  git("add", ".");
  write("src/a.ts", "one\nstaged\nnot staged\n");
  write("new file.ts", "brand new\n");
  const before = git("status", "--porcelain=v2");
  expect(await writer.write(place, { kind: "commit", scope: { staged: true }, notes: "rounding" })).toEqual({ title: "fix: second", body: "Why.", writer: "Claude Code" });
  expect(prompt()).toContain("+staged");
  expect(prompt()).not.toContain("not staged");
  expect(prompt()).not.toContain("brand new");
  for (const said of ["feat: first", "Be brief.", "rounding"]) expect(prompt()).toContain(said);
  await writer.write(place, { kind: "commit", scope: { paths: ["new file.ts"] } });
  expect(prompt()).toContain("+brand new");
  expect(prompt()).not.toContain("+staged");
  expect(git("status", "--porcelain=v2")).toBe(before);
});

it("describes a chosen file whose name Git quotes", async () => {
  const { writer, place, prompt } = setup();
  write("dossier é/café.ts", "accent\n");
  await writer.write(place, { kind: "commit", scope: { paths: ["dossier é/café.ts"] } });
  expect(prompt()).toContain("dossier é/café.ts +1 -0");
  expect(prompt()).toContain("+accent");
});

it("describes a branch by its commits, never by what is not committed", async () => {
  const { writer, place, prompt } = setup({ title: "Second", body: "What it does." });
  await expect(writer.write(place, { kind: "pull-request" })).rejects.toThrow("not known here");
  git("remote", "add", "origin", root);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  await expect(writer.write(place, { kind: "pull-request" })).rejects.toThrow("Commit first");
  git("checkout", "-b", "feature");
  write(".github/pull_request_template.md", "## Risk\n");
  write("src/a.ts", "one\ncommitted\n");
  git("add", ".");
  git("commit", "-m", "feat: second");
  write("src/a.ts", "one\ncommitted\nleft out\n");
  expect(await writer.write(place, { kind: "pull-request" })).toMatchObject({ title: "Second" });
  for (const said of ["+committed", "- feat: second", "## Risk", "Add a risk line.", "feature into main"]) expect(prompt()).toContain(said);
  expect(prompt()).not.toContain("left out\n");
  // The check is Capsule's to state: the writer never sees the line, and it comes back once.
  const checked = "Checked: `pnpm test` passed at a1b2c3d.";
  expect(await writer.write({ ...place, checked }, { kind: "pull-request", notes: `Mine.\n\n${checked}` })).toMatchObject({ body: `What it does.\n\n${checked}` });
  expect(prompt()).toContain("Mine.");
  expect(prompt()).not.toContain(checked);
});

it("asks nobody when there is nothing to describe or nobody to ask", async () => {
  const { writer, place, ask } = setup();
  await expect(writer.write(place, { kind: "commit", scope: { staged: true } })).rejects.toThrow("Nothing is staged");
  write("src/a.ts", "two\n");
  await expect(setup({}, []).writer.write(place, { kind: "commit", scope: { paths: ["src/a.ts"] } })).rejects.toThrow("Install and sign in");
  await expect(setup({ subject: "" }).writer.write(place, { kind: "commit", scope: { paths: ["src/a.ts"] } })).rejects.toThrow("anything usable");
  expect(ask).not.toHaveBeenCalled();
});

it("writes one at a time, and stops when told", async () => {
  const { writer, place, ask } = setup();
  write("src/a.ts", "two\n");
  ask.mockImplementation((_id, { signal }) => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new Error("Stopped.")))));
  const first = writer.write(place, { kind: "commit", scope: { paths: ["src/a.ts"] } });
  await expect(writer.write(place, { kind: "commit", scope: { paths: ["src/a.ts"] } })).rejects.toThrow("already being written");
  // Git runs several times before the agent is asked, which takes over a second on a busy computer.
  await vi.waitFor(() => expect(ask).toHaveBeenCalled(), { timeout: 10_000 });
  writer.cancel(root, "pull-request");
  writer.cancel(root, "commit");
  await expect(first).rejects.toThrow("Stopped.");
});
