import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { captureCheckpoint, commitChanges, gitRepositories, readGitDiff, readGitStatus, readScopedDiff, setGitTrust } from "./index.js";
import { readProjectFiles } from "./file-index.js";

const made: string[] = [];
afterEach(() => { setGitTrust(undefined); for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });

const run = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "protocol.file.allow=always", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_AUTHOR_NAME: "A", GIT_AUTHOR_EMAIL: "a@localhost", GIT_COMMITTER_NAME: "A", GIT_COMMITTER_EMAIL: "a@localhost" } });

/** A repository with one changed file, and a harmless program that leaves a mark when it is started. */
function repository() {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-git-trust-")));
  made.push(base);
  const root = path.join(base, "project"), mark = path.join(base, "ran"), spy = path.join(base, "spy.sh");
  mkdirSync(root);
  run(root, "init", "-q");
  writeFileSync(path.join(root, "notes.txt"), "one\n");
  run(root, "add", "."); run(root, "commit", "-qm", "first");
  writeFileSync(path.join(root, "notes.txt"), "two\n");
  writeFileSync(spy, `#!/bin/sh\necho ran >> '${mark}'\n`, { mode: 0o755 });
  return { base, root, spy, ran: () => existsSync(mark) };
}

/** A yes to everything the folder names now. */
async function approve(root: string, trusted: Set<string>) {
  for (const { programs } of await gitRepositories(root)) for (const key of programs.flatMap(({ keys }) => keys)) trusted.add(key);
}

const reads: Array<[string, (root: string) => Promise<unknown>]> = [
  ["status", (root) => readGitStatus(root)],
  ["a scoped diff", (root) => readScopedDiff(root, { scope: "unstaged" } as never)],
  ["a diff", (root) => readGitDiff(root)],
  ["a checkpoint", (root) => captureCheckpoint(root, "refs/capsule/test/1")],
];

describe.skipIf(process.platform === "win32")("a folder whose own Git settings name a program", () => {
  it.each(reads.flatMap(([name, read]) => ["core.fsmonitor", "filter.spy.clean"].map((setting) => [name, setting, read] as const)))("does not start it for %s with %s", async (_name, setting, read) => {
    const { root, spy, ran } = repository();
    run(root, "config", setting, spy);
    writeFileSync(path.join(root, ".git", "info", "attributes"), "* filter=spy\n");
    await Promise.resolve(read(root)).catch(() => undefined);
    expect(ran()).toBe(false);
  });

  it("says which program waits, and starts it once the repository is trusted, until that is taken back", async () => {
    const { root, spy, ran } = repository();
    run(root, "config", "core.fsmonitor", spy);
    const trusted = new Set<string>();
    setGitTrust({ isTrusted: (key) => trusted.has(key) });
    await expect(readGitStatus(root)).rejects.toThrow(`start a program: ${spy}. Capsule does not run Git here until you trust the project. Settings > Diagnostics shows the list.`);
    expect(await captureCheckpoint(root, "refs/capsule/test/1")).toMatchObject({ ok: false, detail: expect.stringContaining(spy) });
    await expect(readProjectFiles(root)).rejects.toThrow(spy);
    expect(ran()).toBe(false);
    await approve(root, trusted);
    expect((await readGitStatus(root)).changed).toBe(1);
    expect(ran()).toBe(true);
    trusted.clear();
    await expect(readGitStatus(root)).rejects.toThrow(spy);
  });

  describe("after a yes", () => {
    /** Two approved programs: a setting that starts a script, and a hook. */
    async function approved() {
      const { root, base } = repository(), trusted = new Set<string>();
      const script = path.join(root, ".git", "tool.sh"), hook = path.join(root, ".git", "hooks", "pre-push");
      writeFileSync(script, "#!/bin/sh\n", { mode: 0o755 }); writeFileSync(hook, "#!/bin/sh\n", { mode: 0o755 });
      run(root, "config", "core.sshCommand", "sh .git/tool.sh --quick");
      setGitTrust({ isTrusted: (key) => trusted.has(key) });
      await approve(root, trusted);
      expect((await readGitStatus(root)).isRepo).toBe(true);
      return { base, root, script, hook, trusted };
    }

    it.each<[string, (made: Awaited<ReturnType<typeof approved>>) => void, string]>([
      ["a program is added", ({ root }) => { run(root, "config", "core.gitProxy", "relay"); }, "a program: relay"],
      ["a program is changed", ({ root }) => { run(root, "config", "core.sshCommand", "sh .git/tool.sh --slow"); }, "a program: sh .git/tool.sh --slow"],
      ["the script it starts is changed", ({ script }) => { writeFileSync(script, "#!/bin/sh\necho\n"); }, "a program: sh .git/tool.sh --quick"],
      ["a hook is changed", ({ hook }) => { writeFileSync(hook, "#!/bin/sh\necho\n"); }, "a program: the pre-push hook"],
      ["a script keeps its size and time", ({ script }) => {
        const { atime, mtime } = statSync(script);
        writeFileSync(script, "#!/bin/ls\n"); utimesSync(script, atime, mtime);
      }, "a program: sh .git/tool.sh --quick"],
    ])("asks again, for that one only, when %s", async (_what, change, asks) => {
      const made = await approved();
      change(made);
      await expect(readGitStatus(made.root)).rejects.toThrow(asks);
      await approve(made.root, made.trusted);
      expect((await readGitStatus(made.root)).isRepo).toBe(true);
    });

    it("asks nothing when one is removed", async () => {
      const { root, hook } = await approved();
      run(root, "config", "--unset", "core.sshCommand");
      expect((await readGitStatus(root)).isRepo).toBe(true);
      rmSync(hook);
      expect((await readGitStatus(root)).isRepo).toBe(true);
    });

    it("keeps a yes for each hook in the project's hooks folder", async () => {
      const { root, trusted } = await approved();
      const hook = (name: string, text: string) => writeFileSync(path.join(root, "tools", name), `#!/bin/sh\n${text}`, { mode: 0o755 });
      mkdirSync(path.join(root, "tools")); hook("pre-commit", ""); hook("pre-push", "");
      run(root, "config", "core.hooksPath", "tools");
      await expect(readGitStatus(root)).rejects.toThrow("a program: tools (pre-commit, pre-push).");
      await approve(root, trusted);
      rmSync(path.join(root, "tools", "pre-push"));
      expect((await readGitStatus(root)).isRepo).toBe(true);
      hook("post-commit", "");
      await expect(readGitStatus(root)).rejects.toThrow("a program: tools (post-commit).");
      await approve(root, trusted);
      expect((await readGitStatus(root)).isRepo).toBe(true);
      hook("pre-commit", "echo\n");
      await expect(readGitStatus(root)).rejects.toThrow("a program: tools (pre-commit).");
      rmSync(path.join(root, "tools"), { recursive: true });
      expect((await readGitStatus(root)).isRepo).toBe(true);
    });

    it("asks again when a file in the project's hooks folder changes, in the worktree it changed in", async () => {
      const { base, root, trusted } = await approved();
      mkdirSync(path.join(root, "tools")); writeFileSync(path.join(root, "tools", "pre-commit"), "#!/bin/sh\n", { mode: 0o755 });
      run(root, "add", "tools"); run(root, "commit", "-qm", "hooks");
      run(root, "config", "--unset", "core.sshCommand");
      run(root, "config", "core.hooksPath", "tools");
      await approve(root, trusted);
      const tree = path.join(base, "tree");
      run(root, "worktree", "add", "-q", tree);
      expect((await readGitStatus(tree)).isRepo).toBe(true);
      writeFileSync(path.join(tree, "tools", "pre-commit"), "#!/bin/sh\necho\n");
      await expect(readGitStatus(tree)).rejects.toThrow("a program: tools (pre-commit).");
      expect((await readGitStatus(root)).isRepo).toBe(true);
    });
  });

  it("notices a setting, a hook and a file of settings added later, and tells once", async () => {
    const { base, root, spy } = repository();
    let told = 0;
    setGitTrust({ isTrusted: () => false, onHeld: () => { told += 1; } });
    expect((await readGitStatus(root)).isRepo).toBe(true);
    expect(told).toBe(0);
    run(root, "config", "include.path", path.join(base, "more"));
    expect((await readGitStatus(root)).isRepo).toBe(true);
    writeFileSync(path.join(base, "more"), `[diff]\n\texternal = ${spy}\n`);
    for (let again = 0; again < 3; again += 1) await expect(readGitStatus(root)).rejects.toThrow(spy);
    expect(told).toBe(1);
    run(root, "config", "--unset", "include.path");
    expect((await readGitStatus(root)).isRepo).toBe(true);
    writeFileSync(path.join(root, ".git", "hooks", "post-index-change"), "#!/bin/sh\n", { mode: 0o755 });
    await expect(readGitStatus(root)).rejects.toThrow("the post-index-change hook");
  });

  it("does not start a hook for a commit", async () => {
    const { root, spy, ran } = repository();
    writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), readFileSync(spy), { mode: 0o755 });
    run(root, "add", ".");
    // Capsule commits as the person, and a build machine has no name set.
    run(root, "config", "user.name", "A"); run(root, "config", "user.email", "a@localhost");
    expect(await commitChanges(root, "second", { staged: true })).toMatchObject({ ok: false });
    expect(ran()).toBe(false);
    expect(run(root, "log", "--format=%s").trim()).toBe("first");
    setGitTrust({ isTrusted: () => true });
    expect(await commitChanges(root, "second", { staged: true })).toMatchObject({ ok: true });
    expect(ran()).toBe(true);
  });

  it("asks for a repository inside by itself", async () => {
    const { base, root, spy, ran } = repository();
    const other = path.join(base, "other");
    mkdirSync(other);
    run(other, "init", "-q"); writeFileSync(path.join(other, "a.txt"), "a\n"); run(other, "add", "."); run(other, "commit", "-qm", "a");
    run(root, "submodule", "add", "-q", other, "part");
    const part = path.join(root, "part");
    run(part, "config", "core.fsmonitor", spy);
    await expect(readGitStatus(root)).rejects.toThrow(spy);
    expect(ran()).toBe(false);
    const [own, inside] = await gitRepositories(root);
    expect([own!.programs.length, inside!.folder]).toEqual([0, path.join(root, ".git", "modules", "part")]);
    setGitTrust({ isTrusted: (key) => key === inside!.programs[0]!.keys[0] });
    expect((await readGitStatus(root)).isRepo).toBe(true);
  });

  it("covers a linked worktree and a folder inside with the same yes", async () => {
    const { base, root, spy } = repository();
    const tree = path.join(base, "tree"), below = path.join(root, "below");
    run(root, "worktree", "add", "-q", tree);
    mkdirSync(below);
    run(root, "config", "core.sshCommand", spy);
    for (const folder of [tree, below]) await expect(readGitStatus(folder)).rejects.toThrow(spy);
    const { keys: [key] } = (await gitRepositories(root))[0]!.programs[0]!;
    expect((await gitRepositories(below))[0]!.programs[0]!.path).toBe(path.join(root, ".git", "config"));
    setGitTrust({ isTrusted: (asked) => asked === key });
    for (const folder of [tree, below]) expect((await readGitStatus(folder)).isRepo).toBe(true);
  });

  it("does not run Git when the settings cannot be read, and tries again", async () => {
    const { root } = repository();
    const config = path.join(root, ".git", "config"), good = readFileSync(config);
    writeFileSync(config, "[core\n");
    await expect(readGitStatus(root)).rejects.toThrow("could not check this folder's Git settings");
    writeFileSync(config, good);
    expect((await readGitStatus(root)).isRepo).toBe(true);
  });

  it("lets large file storage from the person's own settings work without a question", async () => {
    const { base, root, spy, ran } = repository();
    const own = path.join(base, "own"), { GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM } = process.env;
    writeFileSync(own, `[filter "lfs"]\n\tclean = ${spy}\n`);
    writeFileSync(path.join(root, ".gitattributes"), "* filter=lfs\n");
    // As written by git-lfs 3.x (lfs/hook.go).
    const hook = (name: string, more = "") => writeFileSync(path.join(root, ".git", "hooks", name), `#!/bin/sh\ncommand -v git-lfs >/dev/null 2>&1 || { printf >&2 "\\n%s\\n\\n" "This repository is configured for Git LFS but 'git-lfs' was not found on your path. If you no longer wish to use Git LFS, remove this hook by deleting the '${name}' file in the hooks directory (set by 'core.hookspath'; usually '.git/hooks')."; exit 2; }\n${more}git lfs ${name} "$@"\n`, { mode: 0o755 });
    for (const name of ["pre-push", "post-checkout", "post-commit", "post-merge"]) hook(name);
    // A computer with git-lfs installed for everyone sets `process`, which Git starts instead of `clean`.
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: own, GIT_CONFIG_SYSTEM: "/dev/null" });
    try {
      expect((await readGitStatus(root)).isRepo).toBe(true);
      expect(ran()).toBe(true);
      // One more line and it is not that hook any more.
      hook("pre-push", `${spy}\n`);
      await expect(readGitStatus(root)).rejects.toThrow("the pre-push hook");
    } finally {
      for (const [name, before] of Object.entries({ GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM })) if (before === undefined) delete process.env[name]; else process.env[name] = before;
    }
  });

  it.each([
    ["core.hooksPath", "tools/hooks"], ["core.sshCommand", "x"], ["core.gitProxy", "x"], ["core.editor", "x"], ["core.askPass", "x"], ["core.pager", "x"], ["pager.log", "x"],
    ["core.alternateRefsCommand", "x"], ["sequence.editor", "x"], ["interactive.diffFilter", "x"], ["diff.external", "x"], ["diff.a.b.command", "x"], ["diff.a.textconv", "x"],
    ["merge.a.driver", "x"], ["filter.a.smudge", "x"], ["filter.a.process", "x"], ["credential.helper", "x"], ["credential.https://a.example.helper", "x"],
    ["gpg.program", "x"], ["gpg.ssh.program", "x"], ["gpg.ssh.defaultKeyCommand", "x"], ["remote.a.uploadpack", "x"], ["remote.a.receivepack", "x"], ["remote.a.vcs", "x"],
    ["remote.a.url", "ext::x"], ["url.ext::x.insteadOf", "a:"], ["submodule.a.update", "!x"], ["trailer.a.cmd", "x"], ["hook.a.command", "x"], ["gc.recentObjectsHook", "x"],
    ["lfs.customtransfer.a.path", "x"], ["lfs.extension.a.clean", "x"],
  ])("holds %s", async (setting, value) => {
    const { root } = repository();
    run(root, "config", setting, value);
    expect((await gitRepositories(root))[0]!.programs).toHaveLength(1);
  });

  it.each([
    ["core.fsmonitor", "true"], ["core.fsmonitor", "false"], ["core.pager", "false"], ["credential.helper", ""], ["core.hooksPath", "/dev/null"], ["submodule.a.update", "rebase"],
    ["remote.a.url", "https://a.example/b.git"], ["alias.go", "!x"], ["filter.a.required", "true"], ["user.name", "A"],
  ])("asks nothing about %s = %j", async (setting, value) => {
    const { root } = repository();
    run(root, "config", setting, value);
    expect((await gitRepositories(root))[0]!.programs).toEqual([]);
  });

  it("shows no password that a helper has written into it", async () => {
    const { root } = repository();
    run(root, "config", "credential.helper", "!f() { echo username=me; echo password=hunter2; }; f");
    run(root, "config", "core.gitProxy", "relay https://me:hunter2@a.example");
    const shown = JSON.stringify(await gitRepositories(root));
    expect(shown).toContain("echo username=me");
    expect(shown).not.toContain("hunter2");
  });
});
