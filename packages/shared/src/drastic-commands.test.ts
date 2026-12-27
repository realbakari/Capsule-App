import { describe, expect, it } from "vitest";
import { drasticCommand } from "./drastic-commands.js";

const root = "/Users/sam/shop";
const why = (command: string) => drasticCommand(command, root);

describe("commands a person always answers for", () => {
  it.each([
    "rm -rf ../other", "rm ~/notes.txt", "rm -rf /Users/sam", "rm -rf .", "rm -rf ./", "rm -rf /", "rm -rf /*", "rm -rf .git", 'rm -rf "$HOME/x"', "rm -rf */../../x", "rm -rf /tmp", "rm -rf /tmp/../etc",
    "npm test && rm -rf ../dist", "cd .. && rm -rf dist", "cd ~ ; rm notes.txt", "ls ../old | xargs rm", "echo $(rm -rf ../x)", "rm -rf $(cat list.txt)", "(cd ..; rm -rf x)",
    "find .. -name '*.log' -delete", "find ~/Downloads -exec rm {} \\;", 'bash -c "rm -rf ../x"', "FORCE=1 /bin/rm ../x", "bash <<EOF\nrm -rf ../x\nEOF",
  ])("deleting outside the folder: %s", (command) => expect(why(command)).toMatch(/deletes something outside/));

  it.each([
    ["git push", /remote/], ["git -C . push --force origin main", /remote/], ["git commit -m x && git push", /remote/], ["git reset --hard HEAD~1", /not committed/], ["git clean -fdx", /not committed/], ["git stash drop", /not committed/],
    ["sudo npm i -g x", /administrator/], ["npm publish", /publishes/], ["docker push me/app", /publishes/], ["gh pr merge 4", /GitHub/], ["diskutil eraseDisk JHFS+ X disk2", /disk/], ["env A=1 sudo ls", /administrator/],
  ] as const)("%s", (command, reason) => expect(why(command)).toMatch(reason));

  it.each([
    "rm -rf dist node_modules", "rm -f src/a.ts && npm test", "rm *.log", "rm -rf /Users/sam/shop/out", "rm -rf /tmp/build-1", "cd packages/web && rm -rf dist", "find . -name '*.log' -delete",
    'T=$(mktemp -d); cp a "$T"; rm -rf "$T"', 'rm -rf "$TMPDIR/x"', "git push --dry-run", "git reset HEAD~1", "git clean -n", "git status", "git commit -m 'sudo rm -rf ../x'", "npm publish --dry-run", "npm test", "gh pr view 4", "curl https://example.com",
    "cat > notes.md <<'EOF'\nsudo rm -rf /\nEOF", "git commit -m \"$(cat <<'EOF'\ngit push comes later\nEOF\n)\"", "grep -r 'git push' .",
  ])("leaves the rest to the agent's review: %s", (command) => expect(why(command)).toBeUndefined());
});
