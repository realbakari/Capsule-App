import type { DictationSettingsPane } from "@capsule/shared";

/** Fired by the dictation chord; the mounted composer starts or finishes. */
export const TOGGLE_DICTATION_EVENT = "capsule:toggle-dictation";

/** The draft around the caret when dictation began. Spoken text goes between. */
export interface DictationAnchor {
  original: string;
  before: string;
  after: string;
}

export type DictationState =
  | { phase: "idle" }
  | { phase: "starting"; anchor: DictationAnchor }
  | { phase: "listening"; anchor: DictationAnchor; text: string; startedAt: number; limitMs: number }
  | { phase: "finishing"; anchor: DictationAnchor; text: string }
  /** Cancelled after a while, so what was said can still be put back `where` it was. */
  | { phase: "discarded"; text: string; where: DictationAnchor }
  | { phase: "error"; message: string; settings?: DictationSettingsPane };

export type ActiveDictation = Extract<DictationState, { anchor: DictationAnchor }>;

export function isDictating(state: DictationState): state is ActiveDictation {
  return "anchor" in state;
}

/** A selection is replaced by what is said, the way system dictation does. */
export function anchorAt(draft: string, start: number, end: number): DictationAnchor {
  const from = Math.max(0, Math.min(start, end, draft.length));
  const to = Math.min(draft.length, Math.max(start, end, from));
  return { original: draft, before: draft.slice(0, from), after: draft.slice(to) };
}

/** The draft with spoken text at the anchor, spaced from its neighbours, and the caret after it. */
export function spliceDictation(anchor: DictationAnchor, text: string): { draft: string; caret: number } {
  const spoken = text.trim();
  if (!spoken) return { draft: anchor.before + anchor.after, caret: anchor.before.length };
  const lead = anchor.before && !/\s$/.test(anchor.before) ? " " : "";
  const trail = anchor.after && !/^[\s.,;:!?)\]}]/.test(anchor.after) ? " " : "";
  const draft = anchor.before + lead + spoken + trail + anchor.after;
  return { draft, caret: anchor.before.length + lead.length + spoken.length };
}

/**
 * The anchor after the person changed the draft from `shown` to `now`. Their
 * words join the text before or after the spoken ones. Undefined when they
 * changed the spoken words themselves, which a later refinement would undo.
 */
export function moveAnchor(anchor: DictationAnchor, shown: string, now: string): DictationAnchor | undefined {
  const most = Math.min(shown.length, now.length);
  let start = 0;
  while (start < most && shown[start] === now[start]) start++;
  let same = 0;
  while (same < most - start && shown[shown.length - 1 - same] === now[now.length - 1 - same]) same++;
  const spokenEnd = shown.length - anchor.after.length;
  const selection = anchor.original.slice(anchor.before.length, anchor.original.length - anchor.after.length);
  let { before, after } = anchor;
  if (shown.length - same <= before.length) before = now.slice(0, before.length + now.length - shown.length);
  else if (start >= spokenEnd) after = now.slice(spokenEnd);
  else return undefined;
  return { original: before + selection + after, before, after };
}

/** Where the caret goes when the spoken words change: it stays with words the person typed beside them. */
export function keepCaret(anchor: DictationAnchor, shown: string, caret: number, next: { draft: string; caret: number }): number {
  const fromEnd = shown.length - caret;
  if (caret <= anchor.before.length) return caret;
  return fromEnd < anchor.after.length ? next.draft.length - fromEnd : next.caret;
}

/**
 * The names in a piece of text that speech would misspell, such as `startProject`, `DRAFT_LIMIT` or
 * `src/app.ts`, the last one first. A path gives its file name, since that is the part people say.
 */
export function namesIn(text: string): string[] {
  const found = text.match(/[\p{L}_$][\p{L}\p{N}_$./-]*[\p{L}\p{N}_]/gu) ?? [];
  const names = found.map((name) => /\.\p{L}\w{0,4}$/u.test(name) ? name.slice(name.lastIndexOf("/") + 1) : name)
    .filter((name) => /\p{Ll}\p{Lu}|_|^\p{Lu}{2,6}$|\w\.\p{L}\w{0,4}$/u.test(name));
  return [...new Set(names.reverse())];
}

/** Why this device cannot dictate, or undefined when it can try. */
export function dictationUnavailableReason(api: { isDesktop?: boolean; platform?: string }): string | undefined {
  if (api.isDesktop === false) return "Dictation runs on the Mac. Dictate from Capsule on that Mac, then the text appears here.";
  if (api.platform && api.platform !== "darwin") return "Dictation is unavailable here. It uses on-device speech recognition on macOS.";
  return undefined;
}

/** Quieter than this is the room, not a voice. */
export const VOICE_FLOOR = 0.03;

/**
 * How tall to draw a moment, against the loudest this person has been lately, so a quiet
 * voice shows as clearly as a loud one. The least peak keeps a silent room flat.
 */
export function followVoice(peak: number, level: number): { peak: number; height: number } {
  const next = Math.max(level, peak * 0.985, 0.2);
  return { peak: next, height: level > VOICE_FLOOR ? level / next : 0 };
}

export const COUNTDOWN_MS = 15_000;

function formatClock(seconds: number): string {
  const whole = Math.max(0, seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Elapsed time while there is room, then a countdown near the cap. */
export function recordingClock(elapsedMs: number, limitMs: number): { label: string; ending: boolean } {
  const remaining = limitMs - elapsedMs;
  if (remaining <= COUNTDOWN_MS) return { label: `Stops in ${formatClock(Math.ceil(remaining / 1000))}`, ending: true };
  return { label: formatClock(Math.floor(elapsedMs / 1000)), ending: false };
}
