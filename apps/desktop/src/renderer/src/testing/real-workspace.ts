import { useComposerDraft, useWorkspace } from "../lib/workspace.js";

/** The real provider's workspace with what is being written, which only the composer reads. */
export function useRealWorkspace() {
  return { ...useWorkspace(), ...useComposerDraft() };
}
