import type { DictationContext, DictationOutcome, DictationSettingsPane } from "./dictation.js";
import { record } from "./values.js";
import type { MessageAttachment } from "./types.js";

/* The task window that opens over any app. Like the menu bar panel it has its own small bridge, and can only start a task and open what it started. */
export const QUICK_TASK_ARGUMENT = "--capsule-quick-task";

export const QUICK_TASK_CHANNELS = {
  read: "capsule:quickTask:read",
  model: "capsule:quickTask:model",
  given: "capsule:quickTask:given",
  start: "capsule:quickTask:start",
  open: "capsule:quickTask:open",
  close: "capsule:quickTask:close",
  height: "capsule:quickTask:height",
} as const;

export interface QuickTaskModel {
  /** Last used first. `agentId` is who a new conversation there starts with. */
  projects: Array<{ id: string; name: string; agentId: string }>;
  /** Those that can start work now. */
  agents: Array<{ id: string; name: string }>;
}

/** What another app sent: words to quote, files to attach, and why something could not be. */
export interface QuickTaskGiven {
  text?: string;
  files: MessageAttachment[];
  problem?: string;
}

export interface QuickTaskInput {
  projectId: string;
  agentId: string;
  content: string;
  attachments: MessageAttachment[];
}

export interface QuickTaskApi {
  read(): Promise<{ model: QuickTaskModel; given: QuickTaskGiven[] }>;
  /** Each time the window opens, and when what it offers changes. */
  onModel(handler: (model: QuickTaskModel) => void): () => void;
  onGiven(handler: (given: QuickTaskGiven) => void): () => void;
  /** Resolves once the task is on record in its conversation. */
  start(input: QuickTaskInput): Promise<{ sessionId: string }>;
  open(sessionId: string): void;
  close(): void;
  height(pixels: number): void;
  startDictation(context: DictationContext): Promise<DictationOutcome>;
  finishDictation(): Promise<void>;
  cancelDictation(): Promise<void>;
  openDictationSettings(pane: DictationSettingsPane): Promise<void>;
  on(event: "dictation", handler: (payload: unknown) => void): () => void;
}

const isId = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,80}$/u.test(value);

export function readQuickTask(value: unknown): QuickTaskInput | undefined {
  const { projectId, agentId, content, attachments } = record(value);
  if (!isId(projectId) || !isId(agentId) || typeof content !== "string" || content.length > 200_000) return undefined;
  const files = Array.isArray(attachments) ? attachments.map(record) : [];
  if (!content.trim() && !files.length || files.some(({ name, path }) => typeof name !== "string" || typeof path !== "string")) return undefined;
  return { projectId, agentId, content, attachments: files as unknown as MessageAttachment[] };
}

/** Whether the shortcut that opens the window works, for Settings. */
export interface QuickTaskShortcut {
  /** As written in keybindings.json. Left out when it has none. */
  keys?: string;
  problem?: string;
}
