import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askToRead, localVoice, readAloud, stopReading } from "./read-aloud";

const voice = (name: string, lang: string, localService: boolean, isDefault = false) => ({ name, lang, localService, default: isDefault, voiceURI: name });
it("never picks a voice that sends the text away", () => {
  expect(localVoice([voice("Cloud", "en-US", false, true), voice("Here", "en-GB", true)], "en-US")?.name).toBe("Here");
  expect(localVoice([voice("Cloud", "en-US", false, true)], "en-US")).toBeUndefined();
});
it("prefers the computer's own default, then the reader's language", () => {
  expect(localVoice([voice("A", "fr-FR", true), voice("B", "en-US", true, true)], "fr-FR")?.name).toBe("B");
  expect(localVoice([voice("A", "de-DE", true), voice("B", "fr-CA", true)], "fr-FR")?.name).toBe("B");
});

describe("the first press after launch, before the voices are listed", () => {
  let voices: ReturnType<typeof voice>[], spoken: string[], listening: number;
  const synth = new (class extends EventTarget {
    getVoices() { return voices; }
    cancel() {}
    speak(line: { text: string }) { spoken.push(line.text); }
    override addEventListener(...args: Parameters<EventTarget["addEventListener"]>) { listening += 1; super.addEventListener(...args); }
    override removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) { listening -= 1; super.removeEventListener(...args); }
  })();
  const listed = () => { voices = [voice("Here", "en-US", true, true)]; synth.dispatchEvent(new Event("voiceschanged")); };
  beforeEach(() => {
    voices = []; spoken = []; listening = 0;
    vi.useFakeTimers();
    vi.stubGlobal("window", { speechSynthesis: synth });
    vi.stubGlobal("navigator", { language: "en-US" });
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(readonly text: string) {} });
  });
  afterEach(() => {
    stopReading();
    expect([listening, vi.getTimerCount()]).toEqual([0, 0]);
    vi.useRealTimers(); vi.unstubAllGlobals();
  });

  it("waits for them and then reads", async () => {
    const problem = readAloud("one", "Hello");
    synth.dispatchEvent(new Event("voiceschanged"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(spoken).toEqual([]);
    listed();
    expect(await problem).toBeUndefined();
    expect(spoken).toEqual(["Hello"]);
  });
  it("says so when none come in time", async () => {
    let problem: string | undefined;
    void Promise.resolve(readAloud("one", "Hello")).then((said) => { problem = said; });
    await vi.advanceTimersByTimeAsync(1_900);
    expect(problem).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(problem).toMatch(/^No voice is ready/);
    listed();
    expect(spoken).toEqual([]);
  });
  it("gives up when stopped or when another reply is asked for", async () => {
    const stopped = readAloud("one", "Hello");
    stopReading();
    const replaced = readAloud("two", "Second");
    expect(askToRead()()).toBe(true);
    const wanted = readAloud("three", "Third");
    listed();
    expect(await Promise.all([stopped, replaced, wanted])).toEqual([undefined, undefined, undefined]);
    expect(spoken).toEqual(["Third"]);
  });
});
