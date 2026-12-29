import { execFileSync } from "node:child_process";
import fs from "node:fs";
import files from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GitRefName } from "@capsule/shared";
import { discardFile } from "./git.js";
import { restorePausedWorktree, savePausedWorktree } from "./pause-snapshot.js";
import { readRemovalState } from "./worktree-removal.js";
import { presentSubmodules } from "./submodules.js";
import { createWorktree, rebaseFreshWorktree, removeWorktree, restoreWorktree, setAsideWorktree } from "./worktrees.js";

let base: string;
let root: string;
let destination: string;
let trashed: string[];
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "protocol.file.allow=always", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
/** Stands in for the system Trash: a folder the test can look into. */
const trash = async (item: string) => { const to = path.join(base, "trash", path.basename(item)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(item, to); trashed.push(to); };

function repository(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "capsule@example.test");
  git(dir, "config", "user.name", "Capsule Test");
}
function commit(dir: string, message = "change") { git(dir, "add", "-A"); git(dir, "commit", "-qm", message); }

const saved = { ...process.env };
beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "capsule-removal-")));
  root = path.join(base, "project");
  destination = path.join(base, "threads", "one");
  trashed = [];
  // Submodules in these tests are local folders, which Git refuses by default.
  Object.assign(process.env, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "protocol.file.allow", GIT_CONFIG_VALUE_0: "always" });
  repository(root);
  write(path.join(root, ".gitignore"), ".env\ndata/\nnode_modules/\n");
  write(path.join(root, "README.md"), "base\n");
  write(path.join(root, "apps/web/index.ts"), "export {}\n");
  commit(root, "initial");
});
afterEach(() => { process.env = { ...saved }; fs.rmSync(base, { recursive: true, force: true }); });

describe("removing a worktree that holds files Git ignores", () => {
  beforeEach(async () => {
    expect((await createWorktree(root, destination, "capsule/one")).ok).toBe(true);
    write(path.join(destination, ".env"), "TOKEN=x\n");
    write(path.join(destination, "data/local.db"), "rows\n");
    write(path.join(destination, "node_modules/a/index.js"), "x\n");
  });

  it("says beforehand what moves to the Trash and what is deleted", async () => {
    expect(await readRemovalState(root, destination)).toMatchObject({ localFiles: [".env", "data/"], localCount: 2, rebuilt: ["node_modules"], uncommittedCount: 0 });
    expect(await readRemovalState(root, destination)).not.toHaveProperty("keeps");
  });

  it("moves them to the Trash together, and leaves out what an install makes again", async () => {
    let stopped = 0;
    expect(await removeWorktree(root, destination, { trash, beforeRemove: () => { stopped += 1; } })).toMatchObject({ ok: true, localFiles: { count: 2 } });
    expect(stopped).toBe(1);
    expect(fs.existsSync(destination)).toBe(false);
    expect(trashed).toHaveLength(1);
    expect(fs.readFileSync(path.join(trashed[0]!, ".env"), "utf8")).toBe("TOKEN=x\n");
    expect(fs.readFileSync(path.join(trashed[0]!, "data/local.db"), "utf8")).toBe("rows\n");
    expect(fs.existsSync(path.join(trashed[0]!, "node_modules"))).toBe(false);
  });

  it("keeps the worktree when there is no Trash to use", async () => {
    expect(await removeWorktree(root, destination)).toMatchObject({ ok: false, reason: expect.stringContaining(".env") });
    expect(fs.readFileSync(path.join(destination, ".env"), "utf8")).toBe("TOKEN=x\n");
  });

  it("leaves the files in a folder it names when the Trash refuses them", async () => {
    const result = await removeWorktree(root, destination, { trash: async () => { throw new Error("no"); } });
    expect(result.ok).toBe(true);
    expect(fs.readFileSync(path.join(result.localFiles!.folder!, ".env"), "utf8")).toBe("TOKEN=x\n");
  });

  it("puts them back when Git refuses to remove the folder", async () => {
    git(root, "worktree", "lock", destination);
    expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: false });
    expect(fs.readFileSync(path.join(destination, ".env"), "utf8")).toBe("TOKEN=x\n");
    expect(trashed).toEqual([]);
  });

  describe("on a full disk", () => {
    const full = () => Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    afterEach(() => { vi.restoreAllMocks(); });

    it("moves them to the Trash one by one, since there is no room to gather them", async () => {
      vi.spyOn(files, "mkdtemp").mockRejectedValue(full());
      expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: true, detail: expect.stringContaining("in the Trash"), localFiles: { count: 2 } });
      expect(fs.existsSync(destination)).toBe(false);
      expect(trashed.map((item) => path.basename(item))).toEqual([".env", "data"]);
      expect(fs.readFileSync(path.join(base, "trash/.env"), "utf8")).toBe("TOKEN=x\n");
      expect(fs.readFileSync(path.join(base, "trash/data/local.db"), "utf8")).toBe("rows\n");
    });

    it("does the same when the room runs out part way through gathering", async () => {
      const mkdir = files.mkdir;
      let made = 0;
      vi.spyOn(files, "mkdir").mockImplementation((async (...args: Parameters<typeof mkdir>) => { if (++made === 2) throw full(); return mkdir(...args); }) as typeof mkdir);
      expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: true, localFiles: { count: 2 } });
      expect(trashed.map((item) => path.basename(item))).toEqual([".env", "data"]);
      expect(fs.readdirSync(path.dirname(destination))).toEqual([]);
    });

    it("keeps the worktree when the Trash refuses one, and says what is there already", async () => {
      vi.spyOn(files, "mkdtemp").mockRejectedValue(full());
      const result = await removeWorktree(root, destination, { trash: async (item) => { if (item.endsWith("data")) throw new Error("no"); await trash(item); } });
      expect(result.ok).toBe(false);
      expect(`${result.detail} ${result.reason ?? ""}`).toContain("data/ could not be moved to the Trash. 1 of its local files is there already.");
      expect(fs.readFileSync(path.join(destination, "data/local.db"), "utf8")).toBe("rows\n");
    });

    it("moves nothing out of a worktree Git would refuse to remove", async () => {
      vi.spyOn(files, "mkdtemp").mockRejectedValue(full());
      git(root, "worktree", "lock", destination);
      expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: false });
      expect(trashed).toEqual([]);
      expect(fs.existsSync(path.join(destination, ".env"))).toBe(true);
    });
  });

  it("names uncommitted files and stops nothing when the folder stays", async () => {
    write(path.join(destination, "README.md"), "edited\n");
    expect(await readRemovalState(root, destination)).toMatchObject({ uncommitted: ["README.md"], uncommittedCount: 1, keeps: expect.stringContaining("1 uncommitted file") });
    let stopped = 0;
    expect((await removeWorktree(root, destination, { trash, beforeRemove: () => { stopped += 1; } })).ok).toBe(false);
    expect(stopped).toBe(0);
  });

  it("does the same when a conversation is set aside", async () => {
    const ref = "refs/capsule/test/set-aside";
    expect(await setAsideWorktree(root, destination, ref)).toMatchObject({ ok: false, detail: expect.stringContaining(".env") });
    write(path.join(destination, "new.txt"), "work\n");
    expect(await setAsideWorktree(root, destination, ref, { trash })).toMatchObject({ ok: true });
    expect(fs.existsSync(path.join(trashed[0]!, ".env"))).toBe(true);
    expect((await restoreWorktree(root, destination, "capsule/one", ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(destination, "new.txt"), "utf8")).toBe("work\n");
  });
});

describe("a project that is a folder inside its repository", () => {
  it("works in the same folder of the worktree", async () => {
    const created = await createWorktree(path.join(root, "apps/web"), destination, "capsule/web");
    expect(created).toMatchObject({ ok: true, path: destination, folder: path.join(destination, "apps/web") });
    expect(fs.existsSync(path.join(created.folder!, "index.ts"))).toBe(true);
    expect((await removeWorktree(path.join(root, "apps/web"), destination)).ok).toBe(true);
  });

  it("is refused when the branch does not have the folder, and leaves nothing behind", async () => {
    write(path.join(root, "apps/new/index.ts"), "export {}\n");
    expect(await createWorktree(path.join(root, "apps/new"), destination, "capsule/new")).toMatchObject({ ok: false, detail: expect.stringContaining("apps/new is not in HEAD") });
    expect(fs.existsSync(destination)).toBe(false);
    expect(git(root, "branch", "--list", "capsule/new")).toBe("");
  });
});

describe("submodules", () => {
  let library: string;
  beforeEach(() => {
    library = path.join(base, "library");
    repository(library);
    write(path.join(library, "lib.ts"), "export const a = 1\n");
    commit(library, "library");
    git(root, "submodule", "add", "-q", library, "vendor/lib");
    commit(root, "add library");
  });

  it("fills them in a new worktree, and removes the worktree again while they hold nothing new", async () => {
    expect(await createWorktree(root, destination, "capsule/sub")).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(destination, "vendor/lib/lib.ts"), "utf8")).toContain("a = 1");
    expect((await removeWorktree(root, destination)).ok).toBe(true);
    expect(fs.existsSync(destination)).toBe(false);
  });

  it("counts one whose name starts with two dots", async () => {
    git(root, "submodule", "add", "-q", library, "..vendor");
    expect(await presentSubmodules(root)).toEqual(["vendor/lib", "..vendor"]);
  });

  it("moves them with the base of an unused worktree, and says so when one cannot be moved", async () => {
    git(root, "branch", "older");
    write(path.join(library, "lib.ts"), "export const a = 2\n");
    commit(library, "newer library");
    git(path.join(root, "vendor/lib"), "pull", "-q", "origin", "main");
    commit(root, "newer library");
    git(root, "branch", "newer");
    const file = path.join(destination, "vendor/lib/lib.ts");
    expect(await createWorktree(root, destination, "capsule/sub", { baseRef: "newer" as GitRefName })).toMatchObject({ ok: true });
    for (const [base, text] of [["older", "a = 1"], ["newer", "a = 2"]] as const) {
      expect(await rebaseFreshWorktree(root, destination, "capsule/sub", base as GitRefName)).toMatchObject({ ok: true, detail: `capsule/sub now starts from ${base}.` });
      expect(fs.readFileSync(file, "utf8")).toContain(text);
      expect(git(destination, "status", "--porcelain")).toBe("");
    }
    git(root, "update-index", "--cacheinfo", `160000,${"1".repeat(40)},vendor/lib`);
    git(root, "commit", "-qm", "a commit nobody has");
    expect(await rebaseFreshWorktree(root, destination, "capsule/sub", "main" as GitRefName)).toMatchObject({ ok: true, note: expect.stringContaining("vendor/lib") });
  });

  it("fills one that only the new base has", async () => {
    expect(await createWorktree(root, destination, "capsule/sub", { baseRef: git(root, "rev-parse", "HEAD~1").trim() as GitRefName })).toMatchObject({ ok: true });
    expect(fs.existsSync(path.join(destination, "vendor"))).toBe(false);
    expect(await rebaseFreshWorktree(root, destination, "capsule/sub", "main" as GitRefName)).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(destination, "vendor/lib/lib.ts"), "utf8")).toContain("a = 1");
  });

  it("does not fetch one the project folder does not have", async () => {
    git(root, "submodule", "deinit", "-q", "-f", "vendor/lib");
    expect(await createWorktree(root, destination, "capsule/sub")).toMatchObject({ ok: true });
    expect(fs.readdirSync(path.join(destination, "vendor/lib"))).toEqual([]);
  });

  it("keeps the worktree and says so when one cannot be fetched", async () => {
    fs.renameSync(library, `${library}-gone`);
    const created = await createWorktree(root, destination, "capsule/sub");
    expect(created).toMatchObject({ ok: true, note: expect.stringContaining("vendor/lib could not be fetched") });
    expect(fs.existsSync(path.join(destination, "README.md"))).toBe(true);
  });

  it("keeps a worktree whose submodule has a commit that exists nowhere else", async () => {
    await createWorktree(root, destination, "capsule/sub");
    const inner = path.join(destination, "vendor/lib");
    git(inner, "config", "user.email", "a@example.test"); git(inner, "config", "user.name", "A");
    git(inner, "commit", "-q", "--allow-empty", "-m", "only here");
    git(destination, "add", "vendor/lib"); git(destination, "commit", "-qm", "point at it");
    expect(await removeWorktree(root, destination)).toMatchObject({ ok: false, reason: expect.stringContaining("vendor/lib") });
    expect(fs.existsSync(inner)).toBe(true);
  });

  it("sets aside, restores and resumes with an untouched submodule", async () => {
    await createWorktree(root, destination, "capsule/sub");
    write(path.join(destination, "README.md"), "edited\n");
    const ref = "refs/capsule/test/set-aside";
    expect(await setAsideWorktree(root, destination, ref)).toMatchObject({ ok: true });
    expect((await restoreWorktree(root, destination, "capsule/sub", ref)).ok).toBe(true);
    expect(fs.readFileSync(path.join(destination, "README.md"), "utf8")).toBe("edited\n");
    expect(fs.existsSync(path.join(destination, "vendor/lib/lib.ts"))).toBe(true);

    const paused = "refs/capsule/test/paused";
    expect((await savePausedWorktree(destination, paused)).ok).toBe(true);
    git(root, "worktree", "remove", "--force", destination);
    expect(await restorePausedWorktree(destination, paused, { repository: root, branch: "capsule/sub" })).toMatchObject({ ok: true, outcome: "restored" });
    expect(fs.existsSync(path.join(destination, "vendor/lib/lib.ts"))).toBe(true);
  });

  it("does not set aside a submodule with edits of its own", async () => {
    await createWorktree(root, destination, "capsule/sub");
    write(path.join(destination, "vendor/lib/lib.ts"), "export const a = 2\n");
    expect(await setAsideWorktree(root, destination, "refs/capsule/test/x")).toMatchObject({ ok: false, detail: expect.stringContaining("vendor/lib") });
  });

  it("explains a submodule and a nested repository instead of failing to discard them", async () => {
    write(path.join(root, "vendor/lib/lib.ts"), "export const a = 3\n");
    git(path.join(root, "vendor/lib"), "-c", "user.email=a@example.test", "-c", "user.name=A", "commit", "-qam", "inner");
    expect(await discardFile(root, "vendor/lib")).toMatchObject({ ok: false, detail: expect.stringContaining("is a submodule") });
    repository(path.join(root, "other"));
    write(path.join(root, "other/a.txt"), "a\n"); commit(path.join(root, "other"));
    expect(await discardFile(root, "other/")).toMatchObject({ ok: false, detail: expect.stringContaining("separate Git repository") });
    expect(fs.readFileSync(path.join(root, "vendor/lib/lib.ts"), "utf8")).toContain("a = 3");
    expect(fs.existsSync(path.join(root, "other/a.txt"))).toBe(true);
  });
});

describe("discarding a file that exists nowhere else", () => {
  it("moves new and never-committed files to the Trash", async () => {
    write(path.join(root, "new.txt"), "new\n");
    write(path.join(root, "staged.txt"), "staged\n");
    git(root, "add", "staged.txt");
    expect(await discardFile(root, "new.txt", { trash })).toMatchObject({ ok: true, detail: expect.stringContaining("Trash") });
    expect(await discardFile(root, "staged.txt", { trash })).toMatchObject({ ok: true });
    expect(trashed.map((item) => path.basename(item))).toEqual(["new.txt", "staged.txt"]);
    expect(git(root, "status", "--porcelain")).toBe("");
  });

  it("leaves the file where it is when the Trash refuses it", async () => {
    write(path.join(root, "new.txt"), "new\n");
    expect(await discardFile(root, "new.txt", { trash: async () => { throw new Error("no"); } })).toMatchObject({ ok: false, detail: expect.stringContaining("left in place") });
    expect(fs.existsSync(path.join(root, "new.txt"))).toBe(true);
  });
});

describe.skipIf(process.platform === "win32")("a folder Git let go of but could not empty", () => {
  // A folder that cannot be written stands in for a program that keeps adding files: Git drops its record and leaves the rest.
  const stuck = () => path.join(destination, "apps/web");
  beforeEach(async () => {
    expect((await createWorktree(root, destination, "capsule/one")).ok).toBe(true);
    write(path.join(destination, ".env"), "TOKEN=x\n");
  });
  afterEach(() => { for (const folder of [stuck(), ...trashed.map((item) => path.join(item, "apps/web"))]) if (fs.existsSync(folder)) fs.chmodSync(folder, 0o755); });
  const listed = () => git(root, "worktree", "list");

  it("finishes the removal and leaves nothing half there", async () => {
    fs.chmodSync(stuck(), 0o555);
    const result = await removeWorktree(root, destination, { trash });
    expect(result).toMatchObject({ ok: true, localFiles: { count: 1 } });
    expect(result.detail).toContain("Trash");
    expect(fs.existsSync(destination)).toBe(false);
    expect(listed()).not.toContain(destination);
    expect((await createWorktree(root, destination, "capsule/two")).ok).toBe(true);
  });

  it("never calls it removed while files are left, and finishes at a later try", async () => {
    write(path.join(destination, "apps/web/.keep"), "");
    commit(destination);
    fs.chmodSync(stuck(), 0o555);
    const refuses = async () => { throw new Error("no Trash here"); };
    for (const attempt of [1, 2]) {
      const result = await removeWorktree(root, destination, { trash: refuses });
      expect([attempt, result.ok, fs.existsSync(path.join(stuck(), "index.ts"))]).toEqual([attempt, false, true]);
      expect(result.detail).toContain(`only part of the worktree is left`);
      expect(result.detail).toContain(destination);
    }
    expect((await removeWorktree(root, destination)).ok).toBe(false);
    expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: true });
    expect(fs.existsSync(destination)).toBe(false);
  });

  it("removes one whose files are read-only, with a repository cloned inside it", async () => {
    write(path.join(destination, "data/clone/file.txt"), "x\n");
    repository(path.join(destination, "data/clone"));
    commit(path.join(destination, "data/clone"));
    for (const name of ["README.md", "data/clone/file.txt"]) fs.chmodSync(path.join(destination, name), 0o444);
    expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: true });
    expect(fs.existsSync(destination)).toBe(false);
    expect(fs.readFileSync(path.join(trashed[0]!, "data/clone/file.txt"), "utf8")).toBe("x\n");
  });

  it("can still be restored when it was set aside", async () => {
    write(path.join(destination, "notes.txt"), "mine\n");
    fs.chmodSync(stuck(), 0o555);
    expect(await setAsideWorktree(root, destination, "refs/capsule/test/set-aside", { trash })).toMatchObject({ ok: true });
    expect(fs.existsSync(destination)).toBe(false);
    expect(await restoreWorktree(root, destination, "capsule/one", "refs/capsule/test/set-aside")).toMatchObject({ ok: true });
    expect(fs.readFileSync(path.join(destination, "notes.txt"), "utf8")).toBe("mine\n");
  });

  it("names the saved copy when what is left cannot be moved", async () => {
    fs.chmodSync(stuck(), 0o555);
    const calls: string[] = [];
    const result = await setAsideWorktree(root, destination, "refs/capsule/test/set-aside", { trash: async (item) => { calls.push(item); throw new Error("no Trash here"); } });
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("refs/capsule/test/set-aside");
    expect(result.detail).toContain(destination);
    expect(calls).toContain(destination);
  });
});

describe("a worktree Git is part-way through something in", () => {
  /** Stops a rebase at a commit, with an uncommitted edit set aside by Git where no status shows it. */
  const pausedRebase = async () => {
    expect((await createWorktree(root, destination, "capsule/one")).ok).toBe(true);
    write(path.join(destination, "one.txt"), "one\n");
    commit(destination, "one");
    write(path.join(destination, "README.md"), "not committed\n");
    process.env.GIT_SEQUENCE_EDITOR = "sed -i.bak s/^pick/edit/";
    git(destination, "rebase", "-q", "-i", "--autostash", "HEAD~1");
    expect(git(destination, "status", "--porcelain")).toBe("");
  };

  it("is kept, and says why", async () => {
    await pausedRebase();
    expect(await readRemovalState(root, destination)).toMatchObject({ keeps: expect.stringContaining("A rebase is in progress") });
    expect(await removeWorktree(root, destination, { trash })).toMatchObject({ ok: false, detail: expect.stringContaining("rebase") });
    git(destination, "rebase", "--continue");
    expect(fs.readFileSync(path.join(destination, "README.md"), "utf8")).toBe("not committed\n");
  });

  it("is not set aside either", async () => {
    await pausedRebase();
    const ref = "refs/capsule/test/set-aside";
    expect(await setAsideWorktree(root, destination, ref, { trash })).toMatchObject({ ok: false, detail: expect.stringContaining("A rebase is in progress") });
    expect(git(root, "for-each-ref", ref)).toBe("");
    expect(fs.existsSync(destination)).toBe(true);
  });
});
