/** Whether this computer can turn speech into text for the composer. */
export interface DictationAvailability {
  available: boolean;
  detail?: string;
}

/** The macOS settings pane that unblocks a speech failure. */
export type DictationSettingsPane = "microphone" | "speech" | "dictation";
export const DICTATION_SETTINGS_PANES: readonly DictationSettingsPane[] = ["microphone", "speech", "dictation"];

/** What the person is likely to name while dictating, so it is spelled as it is written. */
export interface DictationContext {
  /** Its file names are added on the computer that has them. */
  projectId?: string;
  root?: string;
  /** Names already in the conversation, the likeliest first. */
  words: string[];
}

/** How one composer dictation ended. Expected failures resolve; they are not thrown. */
export type DictationOutcome =
  | { kind: "text"; text: string }
  | { kind: "cancelled" }
  | { kind: "error"; message: string; settings?: DictationSettingsPane };

/** Streamed to the window that started dictation, and never to a paired device. */
export type DictationEvent =
  | { phase: "listening"; limitMs: number }
  | { phase: "partial"; text: string }
  | { phase: "level"; value: number };

/** The names worth sending to the recognizer: bounded, one line each and without repeats. */
export function dictationWords(values: readonly unknown[], limit = 1000): string[] {
  const words = values.filter((value): value is string => typeof value === "string" && value.length <= 64 && /^[^\p{Cc}]*\p{L}[^\p{Cc}]*$/u.test(value));
  return [...new Set(words)].slice(0, limit);
}
