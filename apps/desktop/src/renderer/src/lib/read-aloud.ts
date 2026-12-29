import { useSyncExternalStore } from "react";
import { spokenParts } from "./spoken-text";

/*
 * Reads one reply at a time with the computer's own voice. Only voices that
 * run on this device are used: a reply is never sent anywhere to be spoken.
 */
let reading: string | undefined;
/** Counts what was asked for and given up on, so a reply that arrives late knows whether it is still wanted. */
let asked = 0;
/** The browser lists the voices a moment after it is first asked for them. */
const VOICES_WAIT_MS = 2_000;
let stopWaiting: (() => void) | undefined;
const listeners = new Set<() => void>();
const set = (id: string | undefined) => { reading = id; for (const listener of listeners) listener(); };

const synth = () => typeof window === "undefined" ? undefined : window.speechSynthesis;

export function localVoice(voices: readonly SpeechSynthesisVoice[], language: string): SpeechSynthesisVoice | undefined {
  const local = voices.filter((voice) => voice.localService);
  const base = language.split("-")[0]!.toLowerCase();
  return local.find((voice) => voice.default) ?? local.find((voice) => voice.lang.toLowerCase().startsWith(base)) ?? local[0];
}

export function canReadAloud(): boolean {
  return Boolean(synth());
}

/** Asks for a reply that still has to be fetched. The answer says whether it is still wanted: not after leaving, dictating or asking for another. */
export function askToRead(): () => boolean {
  const mine = asked += 1;
  stopWaiting?.();
  return () => mine === asked;
}

export function stopReading(): void {
  asked += 1;
  stopWaiting?.();
  if (reading === undefined) return;
  set(undefined);
  synth()?.cancel();
}

/** The voices, once there are any. While it waits the reply counts as being read, so it can be stopped. */
async function listedVoices(engine: SpeechSynthesis, id: string): Promise<SpeechSynthesisVoice[]> {
  const voices = engine.getVoices();
  if (voices.length) return voices;
  set(id);
  await new Promise<void>((resolve) => {
    const listed = () => { if (engine.getVoices().length) stopWaiting?.(); };
    const timer = setTimeout(() => stopWaiting?.(), VOICES_WAIT_MS);
    engine.addEventListener("voiceschanged", listed);
    stopWaiting = () => {
      stopWaiting = undefined;
      clearTimeout(timer);
      engine.removeEventListener("voiceschanged", listed);
      set(undefined);
      resolve();
    };
  });
  return engine.getVoices();
}

/** Returns why it could not start, or nothing once it has or is no longer wanted. */
export async function readAloud(id: string, markdown: string): Promise<string | undefined> {
  const engine = synth();
  const parts = spokenParts(markdown);
  if (!engine) return "This device has no voice to read with.";
  if (!parts.length) return "There is nothing to read in this reply.";
  const wanted = askToRead();
  const voice = localVoice(await listedVoices(engine, id), navigator.language);
  if (!wanted()) return undefined;
  if (!voice) return "No voice is ready on this computer yet. Try again in a moment.";
  engine.cancel();
  set(id);
  parts.forEach((part, index) => {
    const line = new SpeechSynthesisUtterance(part);
    line.voice = voice;
    line.lang = voice.lang;
    const done = () => { if (reading === id) set(undefined); };
    if (index === parts.length - 1) line.onend = done;
    // Cancelling reports an error on every queued line; a newer reply already owns the voice by then.
    line.onerror = (event) => { if (event.error !== "canceled" && event.error !== "interrupted") { done(); engine.cancel(); } };
    engine.speak(line);
  });
  return undefined;
}

export function useReading(id: string): boolean {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => reading === id, () => false);
}
