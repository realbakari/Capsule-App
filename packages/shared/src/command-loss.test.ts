import { expect, it } from "vitest";
import { commandLoss } from "./index.js";

const at = "/work/app";
const deletes = (command: string, folder: string | undefined = at) => {
  const loss = commandLoss(command, folder);
  return loss?.kind === "delete" ? loss.targets.map(({ path, glob }) => `${path}${glob ? " (glob)" : ""}`) : loss;
};

it("names what is deleted, from the folder the command is in by then", () => {
  expect(deletes("rm -rf dist build")).toEqual(["/work/app/dist", "/work/app/build"]);
  expect(deletes("cd web && rm -rf dist 2>/dev/null && echo done")).toEqual(["/work/app/web/dist"]);
  expect(deletes("rm -f *.log")).toEqual(["/work/app/*.log (glob)"]);
  expect(deletes("rm -f '*.log'")).toEqual(["/work/app/*.log"]);
  expect(deletes("rm -- -odd")).toEqual(["/work/app/-odd"]);
  expect(deletes("sudo rm -r /work/app/dist", undefined)).toEqual(["/work/app/dist"]);
  expect(deletes("rm a; rm b\npnpm build")).toEqual(["/work/app/a", "/work/app/b"]);
  expect(commandLoss("rm a", at)).toMatchObject({ recursive: false });
  expect(commandLoss("rm -fR a", at)).toMatchObject({ recursive: true });
});

it("asks Git only for a list", () => {
  expect(commandLoss("git reset --hard", at)).toEqual({ kind: "discard", folder: at, diff: ["HEAD"] });
  expect(commandLoss("git reset --hard HEAD~2", at)).toEqual({ kind: "discard", folder: at, diff: ["HEAD"] });
  expect(commandLoss("git checkout -f main", at)).toEqual({ kind: "discard", folder: at, diff: ["HEAD"] });
  expect(commandLoss("git checkout -- src", at)).toEqual({ kind: "discard", folder: at, diff: ["--", "src"] });
  expect(commandLoss("git checkout HEAD -- src", at)).toEqual({ kind: "discard", folder: at, diff: ["HEAD", "--", "src"] });
  expect(commandLoss("git restore .", at)).toEqual({ kind: "discard", folder: at, diff: ["--", "."] });
  expect(commandLoss("git restore -S -W .", at)).toEqual({ kind: "discard", folder: at, diff: ["HEAD", "--", "."] });
  expect(commandLoss("git clean -fdx web", at)).toEqual({ kind: "clean", folder: at, list: ["clean", "-ndx", "--", "web"] });
});

it.each([
  // Nothing is lost.
  "pnpm test", "git status", "git checkout main", "git restore --staged .", "git clean -n", "git stash",
  // It could not be read with certainty.
  'rm -rf "$OUT"', "rm -rf $(cat list)", "rm -rf ~/work", "rm -rf {a,b}", "ls | xargs rm", "bash clean.sh && rm a", "git stash && git reset --hard",
  "rm a && find . -delete", "rm a && ./x && sudo rm -rf /", "git -C ../other reset --hard", "git clean -ffd", "git clean -fd -e keep", "git restore --source main .",
  "git checkout main ./src", "git checkout topic -- src", "git restore *.ts", "cd $DIR && rm a", "cd - && rm a", "rm a && git reset --hard", "rm a > log",
])("gives nothing for %s", (command) => { expect(commandLoss(command, at)).toBeUndefined(); });

it("gives nothing for a relative path when the folder is not known", () => {
  expect(commandLoss("rm -rf dist")).toBeUndefined();
  expect(commandLoss("git reset --hard")).toBeUndefined();
});
