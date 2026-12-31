import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { PendingTrustItem } from "@capsule/shared";

/* What reading any agent's own files in a repository takes. Each agent's file says which of them matter. */

/** One thing a file asks for, with all of it to compare. That can hold a key, so only `item` is ever shown. */
export type Found = { item: PendingTrustItem; whole: string };

export const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export const strings = (value: unknown) => list(value).filter((item): item is string => typeof item === "string");

const MOST_FILES = 5_000;

/** The folder and those above it, up to the top of its repository. Agents look for a project's files in all of them. */
export function within(folder: string): string[] {
  const folders: string[] = [];
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    folders.push(at);
    if (existsSync(path.join(at, ".git"))) return folders;
    if (at === path.dirname(at)) return folders.slice(0, 1);
  }
}

/** The files below a folder with a wanted name, through links too, or nothing when there are too many to look through. Throws when the folder is missing. */
export function filesBelow(folder: string, wanted: RegExp): string[] | undefined {
  const files: string[] = [];
  let left = MOST_FILES;
  const look = (at: string): boolean => readdirSync(path.join(folder, at), { withFileTypes: true }).every((entry) => {
    const name = path.join(at, entry.name);
    if (--left < 0) return false;
    if (entry.isDirectory() || (entry.isSymbolicLink() && statSync(path.join(folder, name), { throwIfNoEntry: false })?.isDirectory())) return look(name);
    if (wanted.test(name)) files.push(name);
    return true;
  });
  return look("") ? files.sort() : undefined;
}
