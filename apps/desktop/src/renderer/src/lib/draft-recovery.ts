import { forgetPromptDraft, isDraftOf, readPromptDraft, writePromptDraft, type DraftOwner, type PromptDraft, type PromptStorage } from "./prompt-stash";

export type DraftSaved = "saved" | "temporary" | "full";
interface Waiting { storage: PromptStorage; value: PromptDraft; done?: (result: DraftSaved) => void }

/** Long enough to cover a run of typing, short enough that a crash costs a word or two. */
const SAVE_AFTER_MS = 300;

/** A picture's preview is made again from its file, so a draft does not carry it through every save. */
const withoutPreviews = (draft: PromptDraft): PromptDraft => draft.attachments.some((file) => file.thumbnail)
  ? { ...draft, attachments: draft.attachments.map(({ thumbnail: _thumbnail, ...file }) => file) } : draft;
const filesOf = (draft: PromptDraft) => draft.attachments.map((file) => file.path).join("\n");

/** Drafts on their way to storage, and those it refused. Never evict another unsaved draft. */
export class DraftRecovery {
  private readonly drafts = new Map<string, PromptDraft>();
  private readonly waiting = new Map<string, Waiting>();
  private timer?: ReturnType<typeof setTimeout>;

  read(storage: PromptStorage, key: string): PromptDraft {
    return this.waiting.get(key)?.value ?? this.drafts.get(key) ?? readPromptDraft(storage, key);
  }

  /** Save soon. A draft that was emptied, or whose files changed, is saved now. */
  queue(storage: PromptStorage, key: string, value: PromptDraft, done?: (result: DraftSaved) => void): void {
    const empty = !value.prompt && !value.attachments.length && !value.skillId;
    if (empty || filesOf(value) !== filesOf(this.read(storage, key))) {
      const result = this.save(storage, key, value);
      done?.(result);
      return;
    }
    this.waiting.set(key, { storage, value, done });
    this.timer ??= setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }

  /** Save everything that is waiting, before the window can go away. */
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const [key, { storage, value, done }] of [...this.waiting]) {
      const result = this.save(storage, key, value);
      done?.(result);
    }
  }

  /** Drop what was written in conversations that are deleted, wherever it is held. */
  forget(storage: PromptStorage & Pick<Storage, "length" | "key">, of: DraftOwner): void {
    const stored = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? "");
    for (const key of new Set([...stored, ...this.waiting.keys(), ...this.drafts.keys()])) {
      if (!isDraftOf(key, of)) continue;
      this.waiting.delete(key);
      this.drafts.delete(key);
      forgetPromptDraft(storage, key);
    }
  }

  save(storage: PromptStorage, key: string, draft: PromptDraft): DraftSaved {
    this.waiting.delete(key);
    const value = withoutPreviews(draft);
    if (writePromptDraft(storage, key, value)) {
      this.drafts.delete(key);
      return "saved";
    }
    const size = (item: PromptDraft) => JSON.stringify(item).length * 2;
    let bytes = size(value);
    for (const [otherKey, other] of this.drafts) if (otherKey !== key) bytes += size(other);
    if ((!this.drafts.has(key) && this.drafts.size >= 32) || bytes > 8 * 1024 * 1024) return "full";
    this.drafts.set(key, value);
    return "temporary";
  }
}
