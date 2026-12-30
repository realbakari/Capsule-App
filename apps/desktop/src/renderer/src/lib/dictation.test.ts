import { describe, expect, it } from "vitest";
import { anchorAt, dictationUnavailableReason, followVoice, keepCaret, moveAnchor, namesIn, recordingClock, spliceDictation } from "./dictation";

describe("dictation splicing", () => {
  it("inserts at the caret with a space on either side when needed", () => {
    const anchor = anchorAt("Fix thebug", 7, 7);
    expect(spliceDictation(anchor, "login")).toEqual({ draft: "Fix the login bug", caret: 13 });
  });
  it("replaces each refinement instead of appending it", () => {
    const anchor = anchorAt("Say ", 4, 4);
    spliceDictation(anchor, "hello");
    expect(spliceDictation(anchor, "Hello world.").draft).toBe("Say Hello world.");
  });
  it("replaces a selection, and restores it when nothing was said", () => {
    const anchor = anchorAt("keep THIS end", 5, 9);
    expect(spliceDictation(anchor, "that").draft).toBe("keep that end");
    expect(spliceDictation(anchor, "  ").draft).toBe("keep  end");
    expect(anchor.original).toBe("keep THIS end");
  });
  it("does not pad before punctuation or in an empty draft", () => {
    expect(spliceDictation(anchorAt("Hi.", 2, 2), "there").draft).toBe("Hi there.");
    expect(spliceDictation(anchorAt("", 0, 0), "Hello").draft).toBe("Hello");
  });
  it("clamps a stale caret to the draft", () => {
    expect(spliceDictation(anchorAt("ab", 9, 9), "c")).toEqual({ draft: "ab c", caret: 4 });
  });
});

describe("typing while dictating", () => {
  /** Speak, then type, then have the recognizer refine what it heard. */
  const after = (start: string, at: number, spoken: string, edit: (shown: string) => string, refined: string) => {
    const anchor = anchorAt(start, at, at);
    const shown = spliceDictation(anchor, spoken).draft;
    const moved = moveAnchor(anchor, shown, edit(shown));
    return moved && { draft: spliceDictation(moved, refined).draft, cancelled: moved.original };
  };

  it("keeps words typed after the spoken ones, on refining and on Escape", () => {
    expect(after("Say ", 4, "hello", (shown) => `${shown} to Sam`, "Hello world")).toEqual({ draft: "Say Hello world to Sam", cancelled: "Say  to Sam" });
  });
  it("keeps words typed or deleted before them", () => {
    expect(after("Say ", 4, "hello", (shown) => `Please ${shown}`, "hello there")).toEqual({ draft: "Please Say hello there", cancelled: "Please Say " });
    expect(after("Now say ", 8, "hello", (shown) => shown.slice(4), "hello there")).toEqual({ draft: "say hello there", cancelled: "say " });
  });
  it("puts what is said after words typed before anything was heard", () => {
    expect(after("Say ", 4, "", (shown) => `${shown}just `, "hello")).toEqual({ draft: "Say just hello", cancelled: "Say just " });
  });
  it("restores a replaced selection with the words typed since", () => {
    const anchor = anchorAt("keep THIS end", 5, 9);
    const shown = spliceDictation(anchor, "that").draft;
    expect(moveAnchor(anchor, shown, `${shown}!`)!.original).toBe("keep THIS end!");
  });
  it("gives up its place when the spoken words themselves were changed", () => {
    expect(after("Say ", 4, "hello", (shown) => shown.replace("hello", "hullo"), "hello there")).toBeUndefined();
    expect(after("Say ", 4, "hello", () => "", "hello there")).toBeUndefined();
  });
  it("leaves the caret with the person's words", () => {
    const anchor = moveAnchor(anchorAt("", 0, 0), "hello", "hello to Sam")!;
    const next = spliceDictation(anchor, "Hello world");
    expect(keepCaret(anchor, "hello to Sam", 12, next)).toBe(next.draft.length);
    expect(keepCaret(anchor, "hello to Sam", 8, next)).toBe("Hello world to".length);
    expect(keepCaret(anchorAt("ab", 2, 2), "ab hi", 1, { draft: "ab hi there", caret: 11 })).toBe(1);
  });
});

describe("dictation clock", () => {
  it("counts up, then counts down near the cap", () => {
    expect(recordingClock(42_400, 120_000)).toEqual({ label: "0:42", ending: false });
    expect(recordingClock(105_000, 120_000)).toEqual({ label: "Stops in 0:15", ending: true });
    expect(recordingClock(119_100, 120_000)).toEqual({ label: "Stops in 0:01", ending: true });
  });
});

describe("dictation availability", () => {
  it("explains the remote viewer and other systems instead of offering a dead control", () => {
    expect(dictationUnavailableReason({ isDesktop: false, platform: "darwin" })).toMatch(/runs on the Mac/);
    expect(dictationUnavailableReason({ isDesktop: true, platform: "win32" })).toMatch(/unavailable/);
    expect(dictationUnavailableReason({ isDesktop: true, platform: "darwin" })).toBeUndefined();
  });
});

describe("the voice trace", () => {
  const settle = (level: number) => { let peak = 0, height = 0; for (let i = 0; i < 40; i++) ({ peak, height } = followVoice(peak, level)); return height; };
  it("draws a quiet voice nearly as tall as a loud one, and an empty room flat", () => {
    expect(settle(0.9)).toBe(1);
    expect(settle(0.15)).toBeGreaterThan(0.7);
    expect(settle(0.02)).toBe(0);
  });
  it("recovers after one loud noise", () => {
    let { peak } = followVoice(0, 1);
    for (let i = 0; i < 80; i++) ({ peak } = followVoice(peak, 0.3));
    expect(followVoice(peak, 0.3).height).toBeGreaterThan(0.9);
  });
});

describe("names speech would misspell", () => {
  it("finds code names, constants and file names, the last one first", () => {
    expect(namesIn("Call `startProject` in src/lib/workspace.tsx, then set DRAFT_LIMIT and check the API.")).toEqual(["API", "DRAFT_LIMIT", "workspace.tsx", "startProject"]);
  });
  it("leaves ordinary words, versions and sentence ends alone", () => {
    expect(namesIn("Open the first run. It is read-only, and/or slow, since 0.24.0. I think so.")).toEqual([]);
  });
});
