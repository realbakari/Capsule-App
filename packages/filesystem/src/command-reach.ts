import type { Stats } from "node:fs";
import { lstat, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import type { CommandLoss, CommandReach } from "@capsule/shared";
import { isPathContained } from "./contained-path.js";
import { git } from "./git-process.js";

/** Someone is waiting to answer, so a folder too large to count in this time is counted as far as it got. */
const TIME_LIMIT = 1_000;
const FILE_LIMIT = 50_000;
const TARGET_LIMIT = 1_000;

const asPattern = (glob: string) => new RegExp(`^${glob.replace(/[.+^${}()|\\]/gu, "\\$&").replaceAll("*", ".*").replaceAll("?", ".")}$`, "u");

/** The paths a shell would hand over. Only `*` and `?` in a name are followed; anything else gives nothing. */
async function expand({ path: target, glob }: { path: string; glob: boolean }): Promise<string[] | undefined> {
  if (!glob) return [target];
  const [folder, name] = [path.dirname(target), path.basename(target)];
  if (/[*?[]/u.test(folder) || name.includes("[") || target.endsWith("/")) return undefined;
  const matches = asPattern(name);
  return (await readdir(folder)).filter((entry) => (!entry.startsWith(".") || name.startsWith(".")) && matches.test(entry)).map((entry) => path.join(folder, entry));
}

/** Each path with its folder's links followed, or nothing when one is outside `roots`: Capsule looks at no other place on the computer. */
async function located(targets: string[], roots: readonly string[]): Promise<string[] | undefined> {
  const homes = await Promise.all(roots.map((root) => realpath(root)));
  const found = await Promise.all(targets.map(async (target) => {
    // With a slash at its end, a link stands for the folder it leads to.
    const folder = await realpath(target.endsWith("/") ? target : path.dirname(target)).catch(() => undefined);
    return folder && (target.endsWith("/") ? folder : path.join(folder, path.basename(target)));
  }));
  const there = found.flatMap((target) => target ? [target] : []);
  return there.every((target) => homes.some((home) => isPathContained(home, target) && target !== home)) ? there : undefined;
}

async function count(targets: string[], recursive: boolean): Promise<Omit<CommandReach, "kind"> & { paths: string[] }> {
  const until = performance.now() + TIME_LIMIT;
  const paths: string[] = [];
  let [files, bytes, over] = [0, 0, false];
  const add = async (place: string, info: Stats | undefined): Promise<void> => {
    if (!info || over) return;
    if (!info.isDirectory()) { files++; bytes += info.size; return; }
    if (files >= FILE_LIMIT || performance.now() > until) { over = true; return; }
    const entries = await readdir(place);
    for (let from = 0; from < entries.length && !over; from += 256) {
      const batch = entries.slice(from, from + 256).map((name) => path.join(place, name));
      const infos = await Promise.all(batch.map((item) => lstat(item).catch(() => undefined)));
      for (const [index, item] of batch.entries()) await add(item, infos[index]);
    }
  };
  const named = [...new Set(targets)];
  // One inside another is counted with it.
  for (const target of named.filter((item) => !recursive || !named.some((other) => other !== item && isPathContained(other, item)))) {
    const info = await lstat(target).catch(() => undefined);
    if (!info || (info.isDirectory() && !recursive)) continue;
    paths.push(target);
    await add(target, info);
  }
  return { files, bytes, paths, ...(over ? { over: true as const } : {}) };
}

/** What a command would take away if it ran now. Reads names and sizes only, inside `roots`, and gives nothing when unsure. */
export async function commandReach(loss: CommandLoss, roots: readonly string[]): Promise<CommandReach | undefined> {
  try {
    let targets: string[] = [];
    if (loss.kind !== "delete") {
      // A name inside it, since the folder itself may be the root.
      if (!(await located([path.join(loss.folder, "x")], roots))?.length) return undefined;
      const listed = await git(loss.folder, loss.kind === "clean" ? ["-c", "core.quotePath=false", ...loss.list]
        : ["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", "--ignore-submodules", ...loss.diff], undefined, TIME_LIMIT);
      if (!listed.ok) return undefined;
      if (loss.kind === "discard") return { kind: "discard", files: listed.stdout.split("\0").filter(Boolean).length };
      const lines = listed.stdout.split("\n").filter((line) => line && !line.startsWith("Would skip "));
      if (!lines.every((line) => line.startsWith("Would remove ") && !line.endsWith('"'))) return undefined;
      targets = lines.map((line) => path.join(loss.folder, line.slice("Would remove ".length)).replace(/\/$/u, ""));
    } else {
      for (const target of loss.targets) {
        const paths = await expand(target);
        if (!paths) return undefined;
        targets.push(...paths);
      }
    }
    if (targets.length > TARGET_LIMIT) return undefined;
    const places = await located(targets, roots);
    if (!places) return undefined;
    const { paths, ...counted } = await count(places, loss.kind === "clean" || loss.recursive);
    if (!counted.files) return undefined;
    const status = await git(path.dirname(paths[0]!), ["--literal-pathspecs", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", ...paths], undefined, TIME_LIMIT);
    const uncommitted = status.ok ? status.stdout.split("\0").filter((line) => line && !line.slice(0, 2).includes("D")).length : 0;
    return { kind: "delete", ...counted, ...(uncommitted ? { uncommitted } : {}) };
  } catch { return undefined; }
}
