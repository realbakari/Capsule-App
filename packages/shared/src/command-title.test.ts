import { expect, it } from "vitest";
import { commandTitle } from "./command-title.js";

it.each([
  ["/bin/zsh -lc 'pnpm test'", "pnpm test"],
  [`/bin/zsh -lc 'd=/tmp/a; export CACHE="$d/cache" PATH="$PWD/bin:$PATH"; pnpm bench'`, "pnpm bench"],
  // Cut short by a limit, so the closing quote never arrives.
  ["/bin/zsh -lc 'd=/tmp/a; pnpm bench --files 64 --na", "pnpm bench --files 64 --na"],
  ['bash -lc "cd /tmp/a && echo \\"$HOME\\""', 'echo "$HOME"'],
  ["zsh -lc 'echo it'\\''s'", "echo it's"],
  ["cd '/tmp/a b' && ls", "ls"],
  ["set -euo pipefail\n\ncd src\nmake all\nmake check", "make all"],
])("starts %s at what it does", (command, title) => expect(commandTitle(command)).toBe(title));

it.each([
  "pnpm test",
  "NODE_ENV=test pnpm test",
  // These run something, so they are the command.
  'dir="$(git clean)"; ls',
  "dir=$(mktemp -d); ls $dir",
  "cd `git clean`; ls",
  // Nothing but setup, and more than one script.
  "cd /tmp/a",
  "export A=1",
  "bash -c 'a' 'b'",
])("keeps %s whole", (command) => expect(commandTitle(command)).toBe(command));

it("reads a long line quickly", () => {
  const started = performance.now();
  for (const line of [`a=${"b".repeat(50_000)}`, `cd ${"'a'".repeat(20_000)}`, `bash -c "${"\\".repeat(50_001)}`, "a=1 ".repeat(20_000)]) commandTitle(line);
  expect(performance.now() - started).toBeLessThan(1_000);
});
