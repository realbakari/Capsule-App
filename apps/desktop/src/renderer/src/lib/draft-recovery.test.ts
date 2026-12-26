import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DraftRecovery } from "./draft-recovery";
import { takeInterruptedEdits, queuedEditKey, promptDraftKey } from "./prompt-stash";

it("restores the latest failed write, retries persistence and clears accepted text", () => {
  const rows = new Map<string, string>();
  let fail = false;
  const storage = { getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { if (fail) throw new Error("Quota"); rows.set(key, value); },
    removeItem: (key: string) => { if (fail) throw new Error("Quota"); rows.delete(key); } };
  const recovery = new DraftRecovery();
  const draft = (prompt: string) => ({ prompt, attachments: [] });
  recovery.save(storage, "one", draft("old")); fail = true;
  expect(recovery.save(storage, "one", draft("new"))).toBe("temporary");
  recovery.save(storage, "two", draft("other"));
  expect(recovery.read(storage, "one").prompt).toBe("new");
  fail = false;
  expect(recovery.save(storage, "one", recovery.read(storage, "one"))).toBe("saved");
  expect(new DraftRecovery().read(storage, "one").prompt).toBe("new");
  fail = true;
  recovery.save(storage, "one", draft(""));
  expect(recovery.read(storage, "one").prompt).toBe("");
});

it("refuses overflow without evicting an existing unsaved draft", () => {
  const storage = { getItem: () => null, setItem: () => { throw new Error("Quota"); }, removeItem: () => {} };
  const recovery = new DraftRecovery();
  for (let index = 0; index < 32; index++) recovery.save(storage, String(index), { prompt: "keep", attachments: [] });
  expect(recovery.save(storage, "overflow", { prompt: "new", attachments: [] })).toBe("full");
  expect(recovery.read(storage, "0").prompt).toBe("keep");
});

describe("saving while someone types", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = () => {
    const rows = new Map<string, string>();
    const writes: string[] = [];
    const storage = { getItem: (key: string) => rows.get(key) ?? null, removeItem: (key: string) => void rows.delete(key),
      setItem: (key: string, value: string) => { writes.push(value); rows.set(key, value); } };
    return { rows, writes, storage, recovery: new DraftRecovery() };
  };
  const text = (prompt: string) => ({ prompt, attachments: [] });

  it("writes once for a run of keystrokes, and at once when asked to", () => {
    const { writes, storage, recovery } = setup();
    for (const prompt of ["h", "he", "hel"]) recovery.queue(storage, "a", text(prompt));
    expect(writes).toHaveLength(0);
    expect(recovery.read(storage, "a").prompt).toBe("hel");
    vi.advanceTimersByTime(300);
    expect(writes).toHaveLength(1);
    recovery.queue(storage, "a", text("hell"));
    recovery.flush();
    expect(new DraftRecovery().read(storage, "a").prompt).toBe("hell");
    vi.advanceTimersByTime(1000);
    expect(writes).toHaveLength(2);
  });

  it("never brings back a prompt that was sent while its save was waiting", () => {
    const { storage, recovery } = setup();
    recovery.queue(storage, "a", text("send me"));
    recovery.save(storage, "a", text(""));
    vi.advanceTimersByTime(1000);
    expect(recovery.read(storage, "a").prompt).toBe("");
    recovery.queue(storage, "a", text("one"));
    recovery.queue(storage, "a", text(""));
    expect(storage.getItem("a")).toBeNull();
  });

  it("saves a new file at once and leaves its picture out", () => {
    const { rows, storage, recovery } = setup();
    recovery.queue(storage, "a", { prompt: "look", attachments: [{ name: "a.png", path: "/w/a.png", size: 1, mimeType: "image/png", thumbnail: "data:image/png;base64,AAAA" }] });
    expect(rows.get("a")).toContain("/w/a.png");
    expect(rows.get("a")).not.toContain("base64");
  });

  it("tells whoever asked when a waiting save could not be made", () => {
    const recovery = new DraftRecovery();
    const results: string[] = [];
    recovery.queue({ getItem: () => null, removeItem: () => {}, setItem: () => { throw new Error("Quota"); } }, "a", text("x"), (result) => results.push(result));
    vi.advanceTimersByTime(300);
    expect(results).toEqual(["temporary"]);
  });
});

it("finds the edit of a queued message that was open when the app went away", () => {
  const rows = new Map<string, string>();
  const storage = { get length() { return rows.size; }, key: (index: number) => [...rows.keys()][index] ?? null,
    getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => void rows.set(key, value), removeItem: (key: string) => void rows.delete(key) };
  const draftKey = promptDraftKey("project", "thread");
  new DraftRecovery().save(storage, draftKey, { prompt: "set aside", attachments: [] });
  new DraftRecovery().save(storage, queuedEditKey(draftKey), { prompt: "a careful rewrite", attachments: [] });
  expect(takeInterruptedEdits(storage)).toEqual([{ projectId: "project", prompt: "a careful rewrite", attachments: [] }]);
  expect(takeInterruptedEdits(storage)).toEqual([]);
  expect(rows.has(draftKey)).toBe(true);
});

it("forgets a deleted conversation's text, or a whole project's, and nothing else", () => {
  const rows = new Map<string, string>();
  const storage = { getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => void rows.set(key, value),
    removeItem: (key: string) => void rows.delete(key), key: (index: number) => [...rows.keys()][index] ?? null, get length() { return rows.size; } };
  const recovery = new DraftRecovery();
  const text = { prompt: "private", attachments: [] };
  for (const key of [promptDraftKey("a", "one"), promptDraftKey("a", "two"), promptDraftKey("a"), promptDraftKey("b", "three"), queuedEditKey(promptDraftKey("a", "one")), "capsule.theme"]) recovery.save(storage, key, text);
  recovery.queue(storage, promptDraftKey("a", "one"), { ...text, prompt: "private, still typing" });
  recovery.forget(storage, { sessionIds: ["one"] });
  recovery.flush();
  expect([...rows.keys()].sort()).toEqual([promptDraftKey("a", "two"), promptDraftKey("a"), promptDraftKey("b", "three"), "capsule.theme"].sort());
  recovery.forget(storage, { projectId: "a" });
  expect([...rows.keys()].sort()).toEqual([promptDraftKey("b", "three"), "capsule.theme"].sort());
});
