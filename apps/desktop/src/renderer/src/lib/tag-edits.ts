import { normalizeTags } from "@capsule/shared";

export interface TagEdit {
  add?: readonly string[];
  remove?: readonly string[];
}

/** Applies one edit to the tags a thread has now, so two quick edits both land. */
export function applyTagEdit(tags: readonly string[], { add = [], remove = [] }: TagEdit): string[] {
  return normalizeTags([...tags.filter((tag) => !remove.includes(tag)), ...add]);
}
