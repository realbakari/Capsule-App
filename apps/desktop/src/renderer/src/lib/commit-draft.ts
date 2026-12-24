import { useSyncExternalStore } from "react";
import { KeptMap } from "./kept-map";

/*
 * The commit message being written, one per folder. Review and the header's
 * commit menu commit the same files, so they share it.
 */
const messages = new KeptMap<string>("capsule.commitMessages", 40, (value): value is string => typeof value === "string");
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function setCommitMessage(folder: string, message: string): void {
  messages.set(folder, message || undefined);
  for (const listener of listeners) listener();
}

/** Clears what was committed, and leaves anything typed since. */
export function commitMessageUsed(folder: string, committed: string): void {
  if ((messages.get(folder) ?? "").trim() === committed.trim()) setCommitMessage(folder, "");
}

export function useCommitMessage(folder: string): string {
  return useSyncExternalStore(subscribe, () => messages.get(folder) ?? "", () => "");
}
