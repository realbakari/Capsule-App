import { useSyncExternalStore } from "react";
import type { ProjectAction } from "@capsule/shared";
import { StoredMap } from "./stored-map";

/*
 * The action each project last ran, offered as the one-click button. A view
 * preference on this device: it lives in local storage and never reaches the
 * engine or the project file.
 */
const lastActions = new StoredMap("capsule.lastProjectAction.v1", (action): action is string => typeof action === "string");
const listeners = new Set<() => void>();

export function rememberLastAction(projectId: string, actionId: string): void {
  lastActions.set(projectId, actionId);
  for (const listener of listeners) listener();
}

/** The last action run here while it still exists, else the first one. */
export function primaryAction(projectId: string | undefined, actions: readonly ProjectAction[]): ProjectAction | undefined {
  const last = lastActions.get(projectId);
  return actions.find((action) => action.id === last) ?? actions[0];
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrimaryAction(projectId: string | undefined, actions: readonly ProjectAction[]): ProjectAction | undefined {
  useSyncExternalStore(subscribe, () => lastActions.get(projectId));
  return primaryAction(projectId, actions);
}
