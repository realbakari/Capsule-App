import { useRef, useSyncExternalStore } from "react";
import { GIT_TEXT_NOTES_LIMIT, gitWriter, type GitTextDraft, type GitTextKind, type GitTextRequest } from "@capsule/shared";
import { formatUserError } from "./errors";
import { useWorkspace } from "./workspace";

/*
 * Text an agent is writing for a commit or a pull request, one per box. Kept
 * outside the boxes, because closing the commit menu does not stop the agent:
 * the message lands in the folder's draft and is there when it opens again.
 */
interface Writing {
  busy: boolean;
  kind?: GitTextKind;
  error?: string;
  /** What the box held before, for Undo, and what was put there. */
  before?: string;
  written?: string;
  writer?: string;
  mock?: boolean;
}

const IDLE: Writing = { busy: false };
const writings = new Map<string, Writing>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function set(key: string, value: Writing | undefined) {
  if (value) writings.set(key, value); else writings.delete(key);
  for (const listener of listeners) listener();
}

export interface GitWriterControls extends Writing {
  /** Who writes here, by name. Absent where nobody can, and then nothing is offered. */
  name?: string;
  write(): void;
  stop(): void;
  undo(): void;
}

/**
 * `text` is the box as one string and `apply` puts one there, so Undo can
 * tell a draft that is still as written from one the person has changed.
 */
export function useGitWriter(box: string, options: { request?: GitTextRequest; text: string; apply(text: string): void; asText(draft: GitTextDraft): string }): GitWriterControls {
  const { api, harnesses, project, projectId, session, settings } = useWorkspace();
  const state = useSyncExternalStore(subscribe, () => writings.get(box) ?? IDLE, () => IDLE);
  const latest = useRef(options);
  latest.current = options;
  const writer = api.isDesktop === false || !projectId ? undefined
    : gitWriter(harnesses ?? [], [session?.harnessId, project?.defaultAgentId, settings?.defaultAgentId], settings?.agentOverrides);
  const sessionId = session?.id;

  async function write() {
    const { request, text } = latest.current;
    if (!request || !writer || !projectId || writings.get(box)?.busy) return;
    const mine: Writing = { busy: true, kind: request.kind, writer: writer.name };
    set(box, mine);
    try {
      const notes = text.trim().slice(0, GIT_TEXT_NOTES_LIMIT);
      const draft: GitTextDraft = await api.writeGitText(projectId, { ...request, ...(notes ? { notes } : {}) }, sessionId);
      if (writings.get(box) !== mine) return;
      const written = options.asText(draft);
      options.apply(written);
      set(box, { busy: false, before: text, written, writer: draft.writer, mock: draft.mock });
    } catch (error) {
      if (writings.get(box) === mine) set(box, { busy: false, error: formatUserError(error) });
    }
  }

  return {
    ...state, name: writer?.name,
    write: () => void write(),
    stop: () => {
      const current = writings.get(box);
      if (!current?.busy || !current.kind || !projectId) return;
      set(box, undefined);
      void api.cancelGitText(projectId, current.kind, sessionId).catch(() => undefined);
    },
    undo: () => { if (state.before !== undefined) options.apply(state.before); set(box, undefined); },
  };
}
