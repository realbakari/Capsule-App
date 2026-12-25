import { describe, expect, it } from "vitest";
import {
  hasPromptDraft,
  promptDraftKey,
  readPromptDraft,
  readPromptStash,
  stashPrompt,
  writePromptDraft,
  type PromptStorage,
} from "./prompt-stash";

function memoryStorage(): PromptStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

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

  it("persists drafts by project and conversation", () => {
    const storage = memoryStorage();
    const key = promptDraftKey("project", "session");
    expect(writePromptDraft(storage, key, { prompt: "hello", attachments: [] })).toBe(true);
    expect(readPromptDraft(storage, key).prompt).toBe("hello");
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
