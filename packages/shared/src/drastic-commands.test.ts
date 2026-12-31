import { describe, expect, it } from "vitest";
import { drasticCommand } from "./drastic-commands.js";

const root = "/Users/sam/shop";
const why = (command: string) => drasticCommand(command, root);

describe("commands a person always answers for", () => {
  it.each([
    "rm -rf ../other", "rm ~/notes.txt", "rm -rf /Users/sam", "rm -rf .", "rm -rf ./", "rm -rf /", "rm -rf /*", "rm -rf .git", 'rm -rf "$HOME/x"', "rm -rf */../../x", "rm -rf /tmp", "rm -rf /tmp/../etc", "rm -rf /var/folders/ab/c1/T", "rm -rf /var/folders/ab/c1/T/../C/x", "rm -rf /var/folders/ab/c1/C/x",
    "npm test && rm -rf ../dist", "cd .. && rm -rf dist", "cd ~ ; rm notes.txt", "ls ../old | xargs rm", "echo $(rm -rf ../x)", "rm -rf $(cat list.txt)", "(cd ..; rm -rf x)",
    "find .. -name '*.log' -delete", "find ~/Downloads -exec rm {} \\;", 'bash -c "rm -rf ../x"', "FORCE=1 /bin/rm ../x", "bash <<EOF\nrm -rf ../x\nEOF",
  ])("deleting outside the folder: %s", (command) => expect(why(command)).toMatch(/deletes something outside/));

  it.each([
    ["git push", /remote/], ["git -C . push --force origin main", /remote/], ["git commit -m x && git push", /remote/], ["git reset --hard HEAD~1", /not committed/], ["git clean -fdx", /not committed/], ["git stash drop", /not committed/],
    ["sudo npm i -g x", /administrator/], ["npm publish", /publishes/], ["docker push me/app", /publishes/], ["gh pr merge 4", /GitHub/], ["diskutil eraseDisk JHFS+ X disk2", /disk/], ["env A=1 sudo ls", /administrator/],
    ["nice -n 10 sudo ls", /administrator/], ["env -u A sudo ls", /administrator/], ["timeout 5 rm -rf ../x", /outside/], ["ls | xargs -n 1 rm", /outside/], ["timeout 60 git push", /remote/],
    ...["checkout -- .", "checkout .", "checkout -- src/a.ts", "checkout HEAD -- src/a.ts", "checkout -f main", "restore .", "restore src/a.ts", "restore -SW a.ts", "switch -f main", "switch --discard-changes main", "worktree remove --force ../x"].map((rest) => [`git ${rest}`, /not committed/] as const),
  ] as const)("%s", (command, reason) => expect(why(command)).toMatch(reason));

  it.each([
    "rm -rf dist node_modules", "rm -f src/a.ts && npm test", "rm *.log", "rm -rf /Users/sam/shop/out", "rm -rf /tmp/build-1", "kill 4242; rm -rf /var/folders/ab/c1/T/tmp.x1", "rm -rf /private/var/folders/ab/c1/T/tmp.x1", "cd packages/web && rm -rf dist", "find . -name '*.log' -delete",
    'T=$(mktemp -d); cp a "$T"; rm -rf "$T"', 'rm -rf "$TMPDIR/x"', "git push --dry-run", "git reset HEAD~1", "git clean -n", "git status", "git checkout main", "git checkout -b topic", "git checkout main --", "git switch main", "git restore --staged a.ts", "git worktree remove ../x", "timeout 60 npm test", "git commit -m 'sudo rm -rf ../x'", "npm publish --dry-run", "npm test", "gh pr view 4", "curl https://example.com",
    "cat > notes.md <<'EOF'\nsudo rm -rf /\nEOF", "git commit -m \"$(cat <<'EOF'\ngit push comes later\nEOF\n)\"", "grep -r 'git push' .",
  ])("leaves the rest to the agent's review: %s", (command) => expect(why(command)).toBeUndefined());
});
