import { useSyncExternalStore } from "react";
import { KeptMap } from "./kept-map";

/*
 * The commit message being written, one per folder, kept while Review is closed.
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

/*
 * "Commit…" elsewhere opens Review and asks its form for focus. The form may
 * not be mounted yet, so the request waits here until it is.
 */
let requested = false;
const requests = new Set<() => void>();

export function requestCommit(): void {
  requested = true;
  for (const listener of requests) listener();
}

export const commitRequested = (): boolean => requested;

export function takeCommitRequest(): boolean {
  const taken = requested;
  requested = false;
  return taken;
}

export function onCommitRequest(listener: () => void): () => void {
  requests.add(listener);
  return () => { requests.delete(listener); };
}
