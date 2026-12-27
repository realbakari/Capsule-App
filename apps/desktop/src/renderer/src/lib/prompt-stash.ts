import { HARNESS_PERMISSION_PROFILES, type HarnessPermissionProfile, type MessageAttachment } from "@capsule/shared";

export const PROMPT_STASH_KEY = "capsule.promptStash.v1";
export const PROMPT_DRAFT_PREFIX = "capsule.promptDraft.v1";
export const MAX_PROMPT_STASH_ENTRIES = 20;
/** Files one message can carry. */
export const MAX_ATTACHMENTS = 8;
/** Prompts Capsule puts in the stash itself, such as one that failed to send, may go past the limit: nothing already there is dropped for them. */
const MAX_STORED_ENTRIES = 60;

/** What a conversation that has not started will run with, chosen before its first message. */
export interface DraftSettings {
  /** Model and agent options per agent, as the composer's pickers set them. */
  harness?: Record<string, { model?: string; options: Record<string, string> }>;
  approval?: HarnessPermissionProfile;
}

export interface PromptDraft {
  prompt: string;
  attachments: MessageAttachment[];
  skillId?: string;
  settings?: DraftSettings;
}

export interface PromptStashEntry extends PromptDraft {
  id: string;
  createdAt: string;
  projectId?: string;
  /** Kept for this app session only because durable storage rejected the write. */
  temporary?: boolean;
}

export interface PromptStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function attachment(value: unknown): value is MessageAttachment {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<MessageAttachment>;
  return (
    typeof row.name === "string" &&
    typeof row.path === "string" &&
    typeof row.size === "number" &&
    Number.isFinite(row.size)
  );
}

const strings = (value: unknown): value is Record<string, string> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.values(value as object).every((item) => typeof item === "string");

function settings(value: unknown): DraftSettings | undefined {
  if (!value || typeof value !== "object") return undefined;
  const row = value as Record<string, unknown>;
  const harness = row.harness && typeof row.harness === "object" && !Array.isArray(row.harness)
    ? Object.fromEntries(Object.entries(row.harness as Record<string, unknown>).flatMap(([agent, config]) => {
      const entry = config as { model?: unknown; options?: unknown } | null;
      if (!entry || typeof entry !== "object" || !strings(entry.options ?? {}) || (entry.model !== undefined && typeof entry.model !== "string")) return [];
      return [[agent, { ...(typeof entry.model === "string" ? { model: entry.model } : {}), options: (entry.options ?? {}) as Record<string, string> }]];
    }))
    : undefined;
  const approval = HARNESS_PERMISSION_PROFILES.find((profile) => profile === row.approval);
  if (!harness && !approval) return undefined;
  return { ...(harness && Object.keys(harness).length ? { harness } : {}), ...(approval ? { approval } : {}) };
}

function emptySettings(value: DraftSettings | undefined): boolean {
  return !value?.approval && !Object.keys(value?.harness ?? {}).length;
}

function draft(value: unknown): PromptDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const row = value as Partial<PromptDraft>;
  if (typeof row.prompt !== "string" || !Array.isArray(row.attachments)) return undefined;
  const chosen = settings(row.settings);
  return {
    prompt: row.prompt, attachments: row.attachments.filter(attachment).slice(0, MAX_ATTACHMENTS),
    ...(typeof row.skillId === "string" ? { skillId: row.skillId } : {}),
    ...(chosen && !emptySettings(chosen) ? { settings: chosen } : {}),
  };
}

export function promptDraftKey(projectId?: string, sessionId?: string): string {
  return `${PROMPT_DRAFT_PREFIX}:${projectId ?? "none"}:${sessionId ?? "new"}`;
}

export function readPromptDraft(storage: PromptStorage, key: string): PromptDraft {
  try {
    return draft(JSON.parse(storage.getItem(key) ?? "null")) ?? { prompt: "", attachments: [] };
  } catch {
    return { prompt: "", attachments: [] };
  }
}

const QUEUED_EDIT_PREFIX = "capsule.queuedEdit.v1";
const UNSENT_PREFIX = "capsule.unsent.v1";

/** Where the edit of a queued message is kept while it is open, apart from the draft it set aside. */
export function queuedEditKey(draftKey: string): string {
  return `${QUEUED_EDIT_PREFIX}${draftKey.slice(PROMPT_DRAFT_PREFIX.length)}`;
}

/** Where a message is kept from the moment it leaves the composer until the agent has it, so closing Capsule in between does not lose it. */
export function unsentKey(draftKey: string): string {
  return `${UNSENT_PREFIX}${draftKey.slice(PROMPT_DRAFT_PREFIX.length)}`;
}

export type DraftOwner = { projectId: string } | { sessionIds: readonly string[] };

/** Whether a storage key holds unsent text, or an open edit, of these conversations or of anything in this project. */
export function isDraftOf(key: string, of: DraftOwner): boolean {
  const prefix = [PROMPT_DRAFT_PREFIX, QUEUED_EDIT_PREFIX, UNSENT_PREFIX].find((item) => key.startsWith(`${item}:`));
  if (!prefix) return false;
  const [projectId, sessionId] = key.slice(prefix.length + 1).split(":");
  return "projectId" in of ? projectId === of.projectId : of.sessionIds.includes(sessionId ?? "");
}

/** Edits that were open when the app went away. Each is handed over once. */
export function takeInterruptedEdits(storage: PromptStorage & Pick<Storage, "length" | "key">): Array<PromptDraft & { projectId?: string }> {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? "").filter((key) => key.startsWith(`${QUEUED_EDIT_PREFIX}:`));
  return keys.flatMap((key) => {
    const value = readPromptDraft(storage, key);
    storage.removeItem(key);
    const project = key.split(":")[1];
    return value.prompt.trim() || value.attachments.length ? [{ ...value, ...(project && project !== "none" ? { projectId: project } : {}) }] : [];
  });
}

/* Which drafts hold anything, read once each: the sidebar asks about every row it draws. */
const unsent = new WeakMap<PromptStorage, Map<string, boolean>>();
const unsentListeners = new Set<() => void>();
let unsentVersion = 0;
const holdsText = (value: PromptDraft) => Boolean(value.prompt.trim() || value.attachments.length);

/** Whether a conversation holds text that was written and never sent. */
export function hasPromptDraft(storage: PromptStorage, projectId: string | undefined, sessionId: string): boolean {
  const key = promptDraftKey(projectId, sessionId);
  let known = unsent.get(storage);
  if (!known) unsent.set(storage, known = new Map());
  let held = known.get(key);
  if (held === undefined) known.set(key, held = holdsText(readPromptDraft(storage, key)));
  return held;
}

/** A saved draft now holds something, or no longer does. */
function noteUnsent(storage: PromptStorage, key: string, held: boolean): void {
  const known = unsent.get(storage);
  if (!known?.has(key) || known.get(key) === held) return;
  known.set(key, held);
  unsentVersion += 1;
  for (const listener of unsentListeners) listener();
}

export function forgetPromptDraft(storage: PromptStorage, key: string): void {
  storage.removeItem(key);
  noteUnsent(storage, key, false);
}

/** Changes when a conversation gains or loses its unsent mark, not with each letter of one. */
export const unsentMarks = {
  subscribe: (listener: () => void) => { unsentListeners.add(listener); return () => { unsentListeners.delete(listener); }; },
  version: () => unsentVersion,
};

export function writePromptDraft(storage: PromptStorage, key: string, value: PromptDraft): boolean {
  try {
    if (!value.prompt && value.attachments.length === 0 && !value.skillId && emptySettings(value.settings)) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
    noteUnsent(storage, key, holdsText(value));
    return true;
  } catch {
    return false;
  }
}

export function readPromptStash(storage: PromptStorage): PromptStashEntry[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(PROMPT_STASH_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    const entries: PromptStashEntry[] = [];
    for (const value of parsed) {
      const base = draft(value);
      const row = value as Partial<PromptStashEntry>;
      if (!base || typeof row.id !== "string" || typeof row.createdAt !== "string") continue;
      entries.push({
        ...base,
        id: row.id,
        createdAt: row.createdAt,
        ...(typeof row.projectId === "string" ? { projectId: row.projectId } : {}),
      });
      if (entries.length >= MAX_STORED_ENTRIES) break;
    }
    return entries;
  } catch {
    return [];
  }
}

export function writePromptStash(storage: PromptStorage, entries: PromptStashEntry[]): boolean {
  try {
    storage.setItem(PROMPT_STASH_KEY, JSON.stringify(entries.slice(0, MAX_STORED_ENTRIES)));
    return true;
  } catch {
    return false;
  }
}

/** Returns `current` itself when nothing was stashed: the draft is empty, the stash is full, or storage refused it. */
export function stashPrompt(
  storage: PromptStorage,
  current: PromptStashEntry[],
  value: PromptDraft & { projectId?: string },
): PromptStashEntry[] {
  if (!value.prompt.trim() && value.attachments.length === 0 && !value.skillId) return current;
  if (current.length >= MAX_PROMPT_STASH_ENTRIES) return current;
  const entry: PromptStashEntry = {
    ...value,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...current];
  return writePromptStash(storage, next) ? next : current;
}

/** Failed submissions must remain recoverable even when local storage is full. */
export function recoverFailedPrompt(
  storage: PromptStorage,
  current: PromptStashEntry[],
  value: PromptDraft & { projectId?: string },
): { entries: PromptStashEntry[]; persisted: boolean } {
  const entry: PromptStashEntry = { ...value, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  const next = [entry, ...current].slice(0, MAX_STORED_ENTRIES);
  // A successful write also makes any previous temporary entries durable.
  const durable = next.map(({ temporary: _temporary, ...saved }) => saved);
  if (writePromptStash(storage, durable)) return { entries: durable, persisted: true };
  return { entries: [{ ...entry, temporary: true }, ...next.slice(1)], persisted: false };
}
