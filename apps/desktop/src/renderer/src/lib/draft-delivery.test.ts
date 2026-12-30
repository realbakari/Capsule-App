import { describe, expect, it } from "vitest";
import { changeDraft, replaceTyped, returnText, withFiles, type DraftPlaces } from "./draft-delivery";
import type { PromptDraft } from "./prompt-stash";

const file = (name: string) => ({ name, path: `/work/${name}`, size: 1 });

/** Two conversations, one of them in the composer, as the workspace keeps them. */
function desk(start: Record<string, Partial<PromptDraft>> = {}) {
  const saved = new Map(Object.entries(start).map(([key, value]) => [key, { prompt: "", attachments: [], ...value } as PromptDraft]));
  const stash: PromptDraft[] = [], gone = new Set<string>();
  let key = "a", full = false;
  const read = (which: string) => saved.get(which) ?? { prompt: "", attachments: [] };
  const places: DraftPlaces = {
    shown: () => ({ key, value: read(key) }), show: (value) => void saved.set(key, value),
    exists: (which) => !gone.has(which), read,
    save: (which, value) => { if (full) return false; saved.set(which, value); return true; },
    stash: (value) => void stash.push(value),
  };
  return { places, stash, gone, read, open: (next: string) => { key = next; }, type: (text: string) => void saved.set(key, { ...read(key), prompt: read(key).prompt + text }), fill: () => { full = true; } };
}
/** Work that ends when told to, so the test can type or switch while it runs. */
function work<T>() { let finish!: (value: T) => void; const done = new Promise<T>((resolve) => { finish = resolve; }); return { done, finish }; }

describe("work that ends after its draft moved on", () => {
  it("adds a file to the conversation it was attached in, not the one now open", async () => {
    const { places, open, read, type } = desk();
    const check = work<ReturnType<typeof file>[]>();
    const attaching = check.done.then((files) => changeDraft(places, "a", (draft) => withFiles(draft, files)));
    type("look at this");
    open("b");
    type("something else");
    check.finish([file("shot.png")]);
    expect(await attaching).toBe("saved");
    expect(read("a")).toEqual({ prompt: "look at this", attachments: [file("shot.png")] });
    expect(read("b")).toEqual({ prompt: "something else", attachments: [] });
  });

  it("adds it to the composer when the person is back", async () => {
    const { places, open, read } = desk();
    const check = work<ReturnType<typeof file>[]>();
    const attaching = check.done.then((files) => changeDraft(places, "a", (draft) => withFiles(draft, files)));
    open("b"); open("a");
    check.finish([file("shot.png")]);
    expect(await attaching).toBe("shown");
    expect(read("a").attachments).toHaveLength(1);
  });

  it("gives a failed command back without touching what was typed since", async () => {
    const { places, stash, read, type, open } = desk();
    const run = work<void>();
    const failing = run.done.then(() => returnText(places, "a", { prompt: "!make", attachments: [] }));
    type("meanwhile");
    run.finish();
    expect(await failing).toBe("stash");
    expect(read("a").prompt).toBe("meanwhile");
    expect(stash).toEqual([{ prompt: "!make", attachments: [] }]);

    open("b");
    expect(returnText(places, "c", { prompt: "!make", attachments: [] })).toBe("saved");
    expect(read("c").prompt).toBe("!make");
    expect(read("b").prompt).toBe("");
  });

  it("puts text back under what the draft quotes", () => {
    const { places, read, type } = desk({ a: { prompt: "> Round last\n\n" } });
    expect(returnText(places, "a", { prompt: "!make", attachments: [] })).toBe("shown");
    expect(read("a").prompt).toBe("> Round last\n\n!make");
    type(" it");
    expect(returnText(places, "a", { prompt: "!make", attachments: [] })).toBe("stash");
  });

  it("uses Stash when the conversation is gone or cannot be saved to", () => {
    const { places, stash, gone, fill, open } = desk();
    open("b");
    gone.add("a");
    expect(returnText(places, "a", { prompt: "one", attachments: [] })).toBe("stash");
    fill();
    expect(returnText(places, "c", { prompt: "two", attachments: [] })).toBe("stash");
    expect(stash.map((item) => item.prompt)).toEqual(["one", "two"]);
  });
});

it("takes each file once and never past what a message can carry", () => {
  const draft = { prompt: "", attachments: [file("a"), file("b")] };
  expect(withFiles(draft, [file("b"), file("c")])!.attachments.map((item) => item.name)).toEqual(["a", "b", "c"]);
  expect(withFiles(draft, Array.from({ length: 7 }, (_, index) => file(`x${index}`)))).toBeUndefined();
});

it("replaces only words that are still where they were", () => {
  expect(replaceTyped("/review and more", 0, "/review", "Look at the diff")).toBe("Look at the diff and more");
  expect(replaceTyped("so /review", 0, "/review", "Look")).toBeUndefined();
  expect(replaceTyped("keep that", 5, "this", "")).toBeUndefined();
});

it("puts a file that took longer to prepare where it was added", () => {
  const order = new Map([["/work/slow.png", 1], ["/work/quick.txt", 2], ["/work/last.txt", 3]]);
  const draft = { prompt: "", attachments: [file("older.txt"), file("quick.txt")] };
  const names = withFiles(draft, [file("slow.png")], order)!.attachments.map((item) => item.name);
  expect(names).toEqual(["older.txt", "slow.png", "quick.txt"]);
  expect(withFiles(draft, [file("last.txt")], order)!.attachments.at(-1)!.name).toBe("last.txt");
});
