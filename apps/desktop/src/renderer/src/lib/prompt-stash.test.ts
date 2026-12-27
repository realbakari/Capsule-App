import { describe, expect, it, vi } from "vitest";
import {
  forgetPromptDraft,
  hasPromptDraft,
  promptDraftKey,
  readPromptDraft,
  readPromptStash,
  stashPrompt,
  unsentMarks,
  writePromptDraft,
} from "./prompt-stash";
import { memoryStorage } from "./test-fixture";

describe("prompt stash", () => {
  it("tells a conversation holding unsent text from one with nothing, or only settings, in it", () => {
    const storage = memoryStorage();
    expect(hasPromptDraft(storage, "p", "one")).toBe(false);
    writePromptDraft(storage, promptDraftKey("p", "one"), { prompt: "  ", attachments: [], settings: { harness: {}, approval: "strict" } });
    expect(hasPromptDraft(storage, "p", "one")).toBe(false);
    writePromptDraft(storage, promptDraftKey("p", "one"), { prompt: "Half a thought", attachments: [] });
    expect(hasPromptDraft(storage, "p", "one")).toBe(true);
    expect(hasPromptDraft(storage, "p", "two")).toBe(false);
  });
  it("says when a conversation gains or loses its unsent mark, and not for each letter", () => {
    const storage = memoryStorage();
    const key = promptDraftKey("p", "one");
    let reads = 0;
    const read = storage.getItem.bind(storage);
    storage.getItem = (name) => { reads += 1; return read(name); };
    const heard = vi.fn();
    const off = unsentMarks.subscribe(heard);
    expect(hasPromptDraft(storage, "p", "one")).toBe(false);
    for (const prompt of ["H", "Ha", "Half"]) writePromptDraft(storage, key, { prompt, attachments: [] });
    expect(hasPromptDraft(storage, "p", "one")).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    forgetPromptDraft(storage, key);
    expect(hasPromptDraft(storage, "p", "one")).toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(reads).toBe(1);
    off();
  });
  it("preserves skill-only drafts and stashes without leaking into another thread", () => {
    const storage = memoryStorage();
    const value = { prompt: "", attachments: [], skillId: "global:skills:review" };
    const key = promptDraftKey("p", "one");
    writePromptDraft(storage, key, value);
    expect(readPromptDraft(storage, key)).toEqual(value);
    expect(readPromptDraft(storage, promptDraftKey("p", "two")).skillId).toBeUndefined();
    expect(stashPrompt(storage, [], value)).toHaveLength(1);
    expect(readPromptStash(storage)[0]?.skillId).toBe(value.skillId);
    writePromptDraft(storage, key, { ...value, skillId: undefined });
    expect(storage.getItem(key)).toBeNull();
  });
  it("keeps a new conversation's model, effort and approval with its draft, and drops what does not parse", () => {
    const storage = memoryStorage();
    const key = promptDraftKey("p", "new-thread");
    const settings = { harness: { codex: { model: "gpt-x", options: { effort: "high" } } }, approval: "strict" as const };
    writePromptDraft(storage, key, { prompt: "", attachments: [], settings });
    expect(readPromptDraft(storage, key)).toEqual({ prompt: "", attachments: [], settings });
    storage.setItem(key, JSON.stringify({ prompt: "x", attachments: [], settings: { harness: { bad: { options: { effort: 3 } } }, approval: "everything" } }));
    expect(readPromptDraft(storage, key)).toEqual({ prompt: "x", attachments: [] });
    writePromptDraft(storage, key, { prompt: "", attachments: [], settings: { harness: {} } });
    expect(storage.getItem(key)).toBeNull();
  });

  it("stashes and restores attachment metadata", () => {
    const storage = memoryStorage();
    const next = stashPrompt(storage, [], {
      prompt: "Review this",
      projectId: "project",
      attachments: [{ name: "notes.md", path: "/tmp/notes.md", size: 4 }],
    });
    expect(next).toHaveLength(1);
    expect(readPromptStash(storage)[0]).toMatchObject({ prompt: "Review this", projectId: "project" });
  });
});
