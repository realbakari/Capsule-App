import { describe, expect, it } from "vitest";
import { changesNothing, isEverydayCommand, isPlainPage, isProtectedPath } from "./everyday-commands.js";
import { unwrapShell } from "./permission-rules.js";

const root = "/work/app";

describe("everyday commands", () => {
  it.each([
    "ls -la src", "pwd", "uptime", "uptime; ls -la", "cat package.json | head -20", 'grep -rn "Math.floor" src | head -20', "grep -n '/api/users' src/routes.ts",
    "rg -n 'use(State|Effect)' src -g '*.tsx'", "find . -name '*.ts' -not -path './node_modules/*'", "sed -n '1,80p' src/app.ts",
    "pnpm test", "pnpm test -- --run src/a.test.ts", "pnpm --filter web build", "npm run lint", "npx tsc --noEmit", "npx vitest run 2>&1 | tail -30",
    "cd packages/web && pnpm typecheck", "git status --short", "git diff HEAD~1 -- src", "git log --oneline -5", "git add -A && git commit -m \"Fix rounding\"",
    "git switch -c fix/rounding", "git checkout -b fix/rounding", "mkdir -p src/lib && touch src/lib/a.ts", "cargo test", "go test ./...", "python3 -m pytest -q",
    "CI=1 pnpm test", "ls missing 2>/dev/null || echo none", "for f in a.ts b.ts; do wc -l src/$f; done", "rg -l foo src | xargs grep -n bar",
    "find . -name '*.ts' | xargs wc -l", "find . -name '*.ts' -print0 | xargs -0 grep -n foo", "git ls-files src | xargs wc -l", "find . -name '*.ts' 2>/dev/null | xargs wc -l", "grep -rl foo src | xargs head -5", "git remote -v", "git remote show origin",
    "cat *.md", "wc -l *", "for f in src/*.ts; do wc -l $f; done", "cd .git && ls", "cd web && cp a.ts b.ts",
    `cat ${root}/README.md`, "pnpm test \\\n  --run", "node --test",
  ])("runs %s", (command) => expect(isEverydayCommand(command, root)).toBe(true));

  it.each([
    // Destroys, publishes, installs or reaches out.
    "rm -rf build", "git push origin main", "git push --force", "git reset --hard", "git clean -fd", "git checkout -- src/a.ts", "git checkout src", "git branch -D old", "git commit --amend",
    "git commit --no-verify -m x", "git commit -nm x", "git stash drop", "git rebase main", "sudo ls", "curl https://example.com", "npm install left-pad", "npm publish", "pnpm run deploy", "pnpm run build:release",
    "chmod +x a.sh", "kill 1", "docker ps", "ssh host", "find . -delete", "find . -name x -exec rm {} +", "sed -i '' s/a/b/ src/a.ts", "sed s/a/b/ -i src/a.ts", "sed -n '1w /tmp/x' a", "dd if=a of=b",
    // Runs something that is not named.
    "node -e 'x()'", "node fix.js", "python3 fix.py", "bash x.sh", "sh -c ls", "eval ls", "npx some-tool", "npx black", "ls | sh", "find . | xargs rm", "go test -exec ./x", "rg --pre ./x foo", "git -c core.pager=x log",
    "git diff --outp=x", "git diff --ext-diff", "git fetch ext::sh", "PATH=. ls", "NODE_OPTIONS=--require=./x pnpm test",
    // Leaves the folder.
    "cat /etc/passwd", "cat ~/.ssh/id_rsa", "cat ../secret", "cat src/../../secret", "ls -I/etc", "cat --file=/etc/x", "cd", "cd -", "cd && cat .ssh/id", "cd .. && ls", "cat .*/secret", "cat ./.?/secret", "grep x \"/etc/passwd\"",
    "rg --files \"/etc\"", "npx eslint --config=/tmp/x", "for f in . ; do cat .$f/secret; done", "for f in .; do cat $f./secret; done", "for f in 'a /etc/passwd'; do cat $f; done", "for f in /etc/*; do cat $f; done", "cat $HOME/.ssh/id", "cp a ../b",
    "printf '\\057etc\\057passwd' | xargs cat", "cat list.txt | xargs cat", "rg -N path list.txt | xargs cat", "rg -o -e -l list.txt | xargs cat", "find . -printf '\\057etc\\057passwd' | xargs cat", "ls -l | xargs cat", "ls -a | xargs grep -r foo",
    "echo a | if true; then find .; xargs cat; fi", "find . || xargs cat", "find . | sort | xargs cat", "for f in -printf; do find . $f x | xargs cat; done", "xargs cat",
    // Changes where a later push goes.
    "git remote -v set-url origin https://other.example/x.git", "git remote -v remove origin", "git remote add other https://other.example/x.git",
    // Cannot be read with certainty.
    "echo $(rm x)", "echo `rm x`", "echo a > src/a.ts", "ls >&1x", "echo hi &> x", "cat <<EOF\nhi\nEOF", "echo $'a\\'b'; rm x", "ls # it's\nrm x", "(rm x)", "ls() { rm x; }; ls", "echo \\\\\nrm x", "cat \\\n/etc/passwd", "echo 'open", "",
    "ls\u202e x", "ls\r rm x",
    // Changes what runs later.
    "cp hook .git/hooks/pre-commit", "mv a .GIT/config", "touch .claude/settings.json",
    "cd .git && cp /work/app/x config", "cd .git/hooks && mv /work/app/x pre-commit", "cd web && cd .husky && touch pre-push", "cd .claude; cp /work/app/x settings.json",
    "cp x .gi?/config", "cd .g* && cp /work/app/x config", "for d in .git; do cp x $d/config; done", "for d in .git .husky; do cp x ${d}/config; done", "for i in 1 2; do cp x config; cd .git; done",
    // Shows a file that holds keys, however it is named.
    "cat .env*", "cat .en?", "cat .e[n]v", "head id_*", "for f in .env; do cat $f; done", "for f in .e*; do cat $f; done", "for f in rsa; do cat id_$f; done", "cd web && cat .env",
    // Runs a program, or writes a file, from inside an option or a script.
    "git grep -nO'curl example.com' foo", "git grep -5Oless foo", "sed 's#a\\#b#;s#w /work/app/x\n#x#' a", "sed 's#[#]a#p;s#w /tmp/x##' a", "sed 's#[^]#]a#p;s#w /tmp/x##' a", "sed 's#[[:space:]#]a#p;s#w /tmp/x##' a",
    // A loop can stand for somewhere else, or for nothing at all.
    "for f in ''; do cat $f/etc/passwd; done", "for f in .; do cat $f/../secret; done", "for d in ''; do cd $d; cp /work/app/x a; done", "false && for f in a; do echo; done; cat $f/etc/passwd",
    // One part of a chain is enough.
    "pnpm test && git push", "ls; rm x", "ls & rm x", "if true; then rm x; fi",
  ])("asks about %j", (command) => expect(isEverydayCommand(command, root)).toBe(false));

  it("tells a command that only prints from one that leaves something behind", () => {
    for (const command of ["ls -la && git log --oneline | head -5", "rg foo src", "cd web && cat a.ts 2>/dev/null", "git diff HEAD~1", "git --no-pager log", "git -C web status", "CI=1 ls", "rg '=>' src", "for f in a b; do cat $f; done"]) expect(changesNothing(command, root), command).toBe(true);
    for (const command of ["pnpm test", "touch a", "git add -A", "git switch main", "ls; mkdir a", "cat .env", "rm a", ""]) expect(changesNothing(command, root), command).toBe(false);
  });

  it("reads ordinary replacements, and a long row of stars at once", () => {
    for (const command of ["sed 's/a\\/b/c/g' a.ts", "sed 's/[a-z]*x/y/;s/^[[:space:]]*//' a.ts"]) expect(isEverydayCommand(command, root), command).toBe(true);
    const started = performance.now();
    expect(isEverydayCommand(`echo "${"*".repeat(60)} Build ${"*d".repeat(500)}"`, root)).toBe(true);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("reads a workspace that is itself inside a protected folder from its own root", () => {
    expect(isProtectedPath("/work/app/.capsule/worktrees/a/src/a.ts", "/work/app/.capsule/worktrees/a")).toBe(false);
    expect(isProtectedPath("/work/app/.git/hooks/pre-commit", root)).toBe(true);
    expect(isProtectedPath(".mcp.json", root)).toBe(true);
    expect(isProtectedPath("src/.github/a.yml", root)).toBe(false);
  });

  it("opens a plain public page and asks about anything that could carry data or reach inside", () => {
    expect(isPlainPage("https://example.com/docs/rounding")).toBe(true);
    for (const url of ["http://example.com", "https://example.com/?q=secret", "https://a:b@example.com", "https://localhost/x", "https://10.0.0.1/", "https://printer.local/", "https://example.com:8443/", "file:///etc/passwd", "nonsense"]) expect(isPlainPage(url)).toBe(false);
  });

  it("unwraps a shell only when its quoting is plain", () => {
    expect(unwrapShell("/bin/zsh -lc 'pnpm test'")).toBe("pnpm test");
    expect(unwrapShell('bash -c "ls src"')).toBe("ls src");
    expect(unwrapShell("/bin/zsh -lc ls")).toBe("ls");
    expect(unwrapShell(String.raw`/bin/bash -lc "rm -rf \"old build\" && echo it's"`)).toBe(`rm -rf "old build" && echo it's`);
    expect(unwrapShell(`zsh -lc 'echo it'"'"'s'`)).toBe("echo it's");
    for (const kept of ['bash -c "rm $x"', "bash -c 'ls' extra", "bash -c 'ls", "python -c 'x'", "bash -c ls;rm"]) expect(unwrapShell(kept)).toBe(kept);
    for (const wrapped of [`bash -c "ls $(rm x)"`, "bash -c 'ls' ; rm x", "bash -c 'a' 'b'", "bash x.sh"]) expect(isEverydayCommand(unwrapShell(wrapped), root)).toBe(false);
  });
});
