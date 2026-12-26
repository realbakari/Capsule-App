import { findSecrets } from "./secrets.js";
import { sanitizeUntrusted } from "./untrusted.js";
import type { HarnessId } from "./harness.js";

/**
 * What a project's agents should know, whichever maker's agent is asked. Kept
 * by Capsule on this computer and handed to every agent at the start of a
 * conversation, so a fact one of them learned is not learned again by the next.
 */
export interface ProjectNote {
  id: string;
  projectId: string;
  text: string;
  /**
   * An agent's note waits as a suggestion until the person keeps it: a note
   * reaches every later conversation, so nothing an agent read somewhere may
   * put itself there.
   */
  state: "kept" | "suggested";
  /** The conversation and agent that suggested it. Absent on a note the person wrote. */
  from?: { sessionId: string; harnessId?: HarnessId };
  createdAt: string;
  updatedAt: string;
}

export type ProjectNoteOp =
  | { type: "add"; text: string }
  | { type: "edit"; id: string; text: string }
  | { type: "keep"; id: string }
  | { type: "remove"; id: string };

export const NOTE_TEXT_LIMIT = 600;
/** Kept notes in one project. Past this the oldest have to be tidied, not silently dropped. */
export const NOTE_LIMIT = 60;
/** Suggestions waiting in one project, so an agent in a loop cannot bury the useful ones. */
export const NOTE_SUGGESTION_LIMIT = 20;
/** What the notes may add to the first turn of a conversation. */
export const NOTE_CONTEXT_LIMIT = 8_000;

const SECRET = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:sk|pk|rk)[-_](?:live|test|ant|proj|or)[-_A-Za-z0-9]{12,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /\b(?:password|passwd|secret|token|api[-_ ]?key)\s*[:=]\s*["']?[^\s"'$<{]{8,}/i,
];

/** One line of text, or why it cannot be a note. It is kept as the screen shows it, so what the person agrees to is what agents get. */
export function readNoteText(value: unknown): { text: string } | { error: string } {
  if (typeof value !== "string" || !value.trim()) return { error: "Write the note first." };
  const text = sanitizeUntrusted(value.replace(/\s+/g, " "), { singleLine: true, maxChars: Infinity });
  if (!text) return { error: "Write the note first." };
  if (text.length > NOTE_TEXT_LIMIT) return { error: `Keep a note under ${NOTE_TEXT_LIMIT} characters.` };
  if (findSecrets(text).length || SECRET.some((pattern) => pattern.test(text))) return { error: "That looks like it holds a password or key. Notes go to every agent, so leave it out." };
  return { text };
}

export function readProjectNoteOp(value: unknown): ProjectNoteOp | undefined {
  if (!value || typeof value !== "object") return undefined;
  const op = value as Record<string, unknown>;
  const id = typeof op.id === "string" && op.id.length > 0 && op.id.length <= 256 ? op.id : undefined;
  const text = typeof op.text === "string" && op.text.length <= 20_000 ? op.text : undefined;
  if (op.type === "add" && text !== undefined) return { type: "add", text };
  if (op.type === "edit" && id && text !== undefined) return { type: "edit", id, text };
  if (op.type === "keep" && id) return { type: "keep", id };
  if (op.type === "remove" && id) return { type: "remove", id };
  return undefined;
}

/** The same thing said twice, whatever the capitals and the full stop. */
export function sameNote(a: string, b: string): boolean {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return plain(a) === plain(b);
}

/**
 * The kept notes as a conversation's first turn carries them: newest first up
 * to the limit, and a line saying how many were left out when they do not fit.
 */
export function notesForAgent(notes: readonly ProjectNote[]): string | undefined {
  const kept = notes.filter((note) => note.state === "kept").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!kept.length) return undefined;
  const lines: string[] = [];
  let size = 0;
  for (const note of kept) {
    const line = `- ${note.text}`;
    if (size + line.length > NOTE_CONTEXT_LIMIT) break;
    lines.push(line);
    size += line.length + 1;
  }
  if (lines.length < kept.length) lines.push(`- (${kept.length - lines.length} older notes did not fit.)`);
  return lines.join("\n");
}

/** `/remember …` in the message field, or undefined when the text is anything else. */
export function rememberCommand(value: string): { text: string } | undefined {
  const match = /^\/remember(?=\s|$)\s*([\s\S]*)$/iu.exec(value.trim());
  return match ? { text: match[1]!.trim() } : undefined;
}
