import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";
import { setGitTrust } from "@capsule/filesystem";
import { beforeEach, describe, expect, it } from "vitest";
import { agentGitHeld } from "./agent-git.js";
import { cleanups, temp } from "./test-fixture.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd });
let root = "";

/** A clean repository, with one inside it that its index does not know and whose settings start a program. */
beforeEach(() => {
  setGitTrust({ isTrusted: () => false });
  cleanups.push(() => setGitTrust(undefined));
  root = realpathSync(temp("capsule-agent-git-"));
  const inner = path.join(root, "vendor", "part one");
  mkdirSync(inner, { recursive: true });
  mkdirSync(path.join(root, "sub"));
  git(root, "init", "-q");
  git(inner, "init", "-q");
  git(inner, "config", "core.fsmonitor", "./watch.sh");
  symlinkSync(inner, path.join(root, "link"));
});

describe("an agent's Git command", () => {
  it.each([
    'git -C "vendor/part one" status', 'git -C vendor -C "part one" status', "git --no-pager -C vendor/part\\ one log -1", 'git -c color.ui=never -C vendor -C "part one" diff',
    'cd vendor && cd "part one" && git status', '"cd" "vendor/part one" && git status', "c\\d link && git status", '(cd "vendor/part one" && git diff)', 'pushd "vendor/part one"; git log',
    `bash -c 'cd "vendor/part one" && git status'`, `cd vendor && sh -c 'git -C "part one" status'`, 'timeout 5 git -C "vendor/part one" status', 'cd -- link; git status', "git -C link status",
  ])("is held for the inner repository it goes to: %s", async (command) => {
    expect(await agentGitHeld(command, root)).toContain("./watch.sh");
  });

  it.each([
    'env -C "vendor/part one" git status', 'git --git-dir="vendor/part one/.git" status', 'GIT_DIR="vendor/part one/.git" git status', "cd $WHERE && git status", "cd missing && git status",
    'cd "$(cat where)" && git status', "for d in vendor/*; do git -C $d status; done", "for d in 1 2; do git status; cd sub; done", "ls | xargs -I{} git -C {} status", "git -C", "cd ~nobody/x && git status",
    'go() { cd "vendor/part one"; }; go; git status', "cd vend* && git status", "find . -execdir git status \\;",
  ])("is held when where it goes is not certain: %s", async (command) => {
    expect(await agentGitHeld(command, root)).toContain("cannot tell");
  });

  it.each([
    "git status", "git status --short && ls -la", "cd . && git status", "git -C . diff", "cd sub && cd .. && git status 2>&1 | head -5", "git log -C --stat", "git grep -C 3 word",
    'cd "$(git rev-parse --show-toplevel)" && git status', 'git commit -m "cd into $(date) place"', 'git commit -m "why\ncd nowhere"', "git commit -F - <<'EOF'\ncd nowhere\nEOF",
    "git commit -m \"$(cat <<'EOF'\nfix: say it's done\n\ncd nowhere\nEOF\n)\"", "for f in a b; do git log -- $f; done", "cd sub; cd -; git status", "echo cd nowhere; git status", "# cd nowhere\ngit status",
  ])("asks nothing more in clean repositories: %s", async (command) => {
    expect(await agentGitHeld(command, root)).toBeUndefined();
    expect(await agentGitHeld(`cd ${root} && ${command}`, path.join(root, "sub"))).toBeUndefined();
  });

  it("is held when the folder it starts in is not known, or is gone", async () => {
    expect(await agentGitHeld("git status", undefined)).toContain("cannot tell");
    expect(await agentGitHeld("git status", path.join(root, "gone"))).toContain("cannot tell");
  });
});
