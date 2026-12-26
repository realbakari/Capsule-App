import { MAX_ATTACHMENTS, type PromptDraft } from "./prompt-stash";

/** Where a conversation's draft can be: in the composer, saved, or gone with its conversation. */
export interface DraftPlaces {
  shown: () => { key: string; value: PromptDraft };
  show: (value: PromptDraft) => void;
  /** False once the conversation is archived or deleted. */
  exists: (key: string) => boolean;
  read: (key: string) => PromptDraft;
  save: (key: string, value: PromptDraft) => boolean;
  stash: (value: PromptDraft) => void;
}

/**
 * Change the draft some work was started for, wherever it is by the time the
 * work ends. `change` sees that draft as it is now, with everything typed
 * since, and returns nothing to leave it alone.
 */
export function changeDraft(places: DraftPlaces, key: string, change: (draft: PromptDraft) => PromptDraft | undefined): "shown" | "saved" | undefined {
  const shown = places.shown();
  if (shown.key === key) {
    const next = change(shown.value);
    if (!next) return undefined;
    places.show(next);
    return "shown";
  }
  if (!places.exists(key)) return undefined;
  const next = change(places.read(key));
  return next && places.save(key, next) ? "saved" : undefined;
}

/** Text taken from a draft for something that failed: back into that draft while it is still empty, or else to Stash. */
export function returnText(places: DraftPlaces, key: string, value: PromptDraft): "shown" | "saved" | "stash" {
  const empty = (draft: PromptDraft) => !draft.prompt.trim() && !draft.attachments.length && !draft.skillId;
  const back = changeDraft(places, key, (draft) => empty(draft) ? { ...draft, ...value } : undefined);
  if (back) return back;
  places.stash(value);
  return "stash";
}

/** Files added to a draft once each, or nothing when it has no room for them. */
export function withFiles(draft: PromptDraft, files: PromptDraft["attachments"]): PromptDraft | undefined {
  const byPath = new Map([...draft.attachments, ...files].map((file) => [file.path, file]));
  return byPath.size > MAX_ATTACHMENTS ? undefined : { ...draft, attachments: [...byPath.values()] };
}

/** `text` in place of `typed` at `at`, if those words are still there; anything typed around them stays. */
export function replaceTyped(prompt: string, at: number, typed: string, text: string): string | undefined {
  return prompt.startsWith(typed, at) ? prompt.slice(0, at) + text + prompt.slice(at + typed.length) : undefined;
}
