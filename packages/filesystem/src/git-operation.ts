import fs from "node:fs/promises";
import path from "node:path";
import type { GitOperation } from "@capsule/shared";
import { git, inRepository } from "./git-process.js";

/** A continued rebase replays every commit left, hooks included. */
const OPERATION_TIMEOUT = 10 * 60_000;

/** What Git was part-way through in this folder. A rebase stops on conflicts with a cherry-pick's own marker, so it is looked for first. */
export async function readGitOperation(cwd: string): Promise<GitOperation | undefined> {
  const located = await git(cwd, ["rev-parse", "--absolute-git-dir"]);
  if (!located.ok) return undefined;
  const dir = located.stdout.trim();
  const read = (name: string) => fs.readFile(path.join(dir, name), "utf8").then((text) => text.trim(), () => undefined);
  const present = (name: string) => fs.access(path.join(dir, name)).then(() => true, () => false);
  for (const [folder, at, of] of [["rebase-merge", "msgnum", "end"], ["rebase-apply", "next", "last"]] as const) {
    if (!await present(folder)) continue;
    const [step, total, head] = await Promise.all([read(`${folder}/${at}`), read(`${folder}/${of}`), read(`${folder}/head-name`)]);
    const branch = head?.startsWith("refs/heads/") ? head.slice("refs/heads/".length) : undefined;
    return { kind: await present(`${folder}/applying`) ? "am" : "rebase", ...(branch ? { branch } : {}),
      ...(Number(step) && Number(total) ? { step: Number(step), total: Number(total) } : {}) };
  }
  if (await present("MERGE_HEAD")) return { kind: "merge" };
  // The marker goes with each commit made, while the list of what is left to pick stays.
  const left = await read("sequencer/todo");
  if (await present("CHERRY_PICK_HEAD") || left?.startsWith("pick")) return { kind: "cherry-pick" };
  if (await present("REVERT_HEAD") || left?.startsWith("revert")) return { kind: "revert" };
  return undefined;
}

const NAMES: Record<GitOperation["kind"], string> = { merge: "merge", rebase: "rebase", "cherry-pick": "cherry-pick", revert: "revert", am: "set of patches" };
export const operationName = (operation: GitOperation): string => NAMES[operation.kind];

/**
 * Carries on with, or gives up, whatever Git is part-way through. `stopped`
 * means it went on and then met the next conflict, which is progress rather
 * than a failure.
 */
export async function changeGitOperation(cwd: string, action: "continue" | "abort"): Promise<{ ok: boolean; stopped?: boolean; detail: string }> {
  return inRepository(cwd, async () => {
    const operation = await readGitOperation(cwd);
    if (!operation) return { ok: false, detail: "Nothing is in progress in this folder any more." };
    const name = operationName(operation);
    if (action === "continue" && await unmerged(cwd)) return { ok: false, detail: `Resolve the conflicts and stage each file, then continue the ${name}.` };
    const args = action === "continue" && operation.kind === "merge" ? ["commit", "--no-edit"] : [operation.kind, `--${action}`];
    // Git asks for each message in an editor nobody would see; `true` accepts the one it has.
    const result = await git(cwd, args, { ...process.env, GIT_EDITOR: "true", GIT_SEQUENCE_EDITOR: "true" }, OPERATION_TIMEOUT);
    if (result.ok) return { ok: true, detail: action === "abort" ? `Aborted the ${name}.` : `Finished the ${name}.` };
    if (action === "continue" && await unmerged(cwd)) return { ok: false, stopped: true, detail: `The ${name} stopped at the next conflict.` };
    return { ok: false, detail: `${result.stderr}\n${result.stdout}`.trim() || `Git could not ${action} the ${name}.` };
  });
}

const unmerged = async (cwd: string) => Boolean((await git(cwd, ["ls-files", "-u"])).stdout.trim());
