import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, summarizeRun, type ChatMessage, type Project, type Run, type RunEvent, type Session } from "@capsule/shared";
import App from "../App";
import { createDemoBridge } from "../features/landing/demoBridge";
import { settle, until } from "./control-harness";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

export const fixtureProject = (id = "p"): Project => ({
  id, workspaceId: "local", name: `Project ${id}`, description: "", workingDirectory: `/tmp/${id}`,
  defaultAgentId: "claude", defaultMode: "code", defaultSkillIds: [], createdAt: at(0), updatedAt: at(0),
});
export const fixtureSession = (id: string, values: Partial<Session> = {}): Session => ({
  id, workspaceId: "local", projectId: "p", agentId: "claude", harnessId: "claude", harnessState: "waiting", openclawSessionKey: `direct:acp:claude:${id}`,
  title: `Conversation ${id}`, mode: "code", state: "active", createdAt: at(1), updatedAt: at(1), ...values,
});
export const fixtureRun = (id: string, sessionId: string, values: Partial<Run> = {}): Run => ({
  id, sessionId, projectId: "p", agentId: "claude", status: "completed", prompt: "Fix it", result: "Fixed", createdAt: at(2), updatedAt: at(3), completedAt: at(3), ...values,
});
export const fixtureMessage = (id: string, sessionId: string, role: ChatMessage["role"], content: string, runId?: string): ChatMessage => ({ id, sessionId, role, content, runId, createdAt: at(2) });

export interface AppData { projects: Project[]; sessions: Session[]; messages: ChatMessage[]; runs: Run[]; events: RunEvent[]; settings: Record<string, unknown> }

/** The real app over a stand-in for the computer. `calls` records every method used, and `emit` is main speaking. */
export async function openApp(data: Partial<AppData>, api: Record<string, unknown> = {}) {
  const state: AppData = { projects: [fixtureProject()], sessions: [], messages: [], runs: [], events: [], settings: {}, ...data };
  const calls: Array<[string, unknown[]]> = [];
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const demo = createDemoBridge() as unknown as Record<string, unknown>;
  const own: Record<string, unknown> = {
    isDesktop: true, platform: "darwin", homeDir: "/Users/test",
    on: (channel: string, handler: (payload: unknown) => void) => {
      const set = listeners.get(channel) ?? new Set();
      listeners.set(channel, set.add(handler));
      return () => { set.delete(handler); };
    },
    getStatus: async () => ({ kind: "openclaw", state: "connected" }),
    getSettings: async () => ({ ...DEFAULT_CAPSULE_SETTINGS, ...state.settings }),
    updateSettings: async (patch: Record<string, unknown>) => ({ ...DEFAULT_CAPSULE_SETTINGS, ...Object.assign(state.settings, patch) }),
    listProjects: async () => [...state.projects],
    listSessions: async () => [...state.sessions], listHarnessSessions: async () => [...state.sessions],
    listMessagePage: async (id: string) => ({ messages: state.messages.filter((message) => message.sessionId === id), hasMore: false }),
    listLatestRuns: async () => state.runs.map(summarizeRun),
    listRunPage: async (query: { sessionId?: string } = {}) => ({ runs: state.runs.filter((run) => !query.sessionId || run.sessionId === query.sessionId).map(summarizeRun), hasMore: false }),
    listRunEventPage: async (id: string) => ({ events: state.events.filter((event) => event.runId === id), hasMore: false }),
    harnessStatus: async () => undefined, gitStatus: async () => ({ available: true, isRepo: false }),
    flushStorage: async () => undefined, attachSimulator: async () => undefined, markSessionViewed: async () => undefined,
    ...api,
  };
  const previous = window.capsule;
  window.capsule = new Proxy(own, {
    get: (target, key: string) => {
      const value = target[key] ?? demo[key];
      return typeof value === "function" && key !== "on" ? (...args: unknown[]) => { calls.push([key, args]); return (value as (...args: unknown[]) => unknown)(...args); } : value;
    },
  }) as unknown as typeof window.capsule;
  localStorage.clear();
  const host = document.getElementById("root")!;
  const root = createRoot(host);
  root.render(<App />);
  await until(() => host.querySelector(".workspace"), "the app opened");
  await settle();
  return {
    host, state, calls,
    called: (name: string) => calls.filter(([key]) => key === name).map(([, args]) => args),
    emit: async (channel: string, payload: unknown) => { for (const handler of listeners.get(channel) ?? []) handler(payload); await settle(); },
    /** Opens a conversation from the sidebar, as a person does. */
    open: async (id: string) => {
      const row = await until(() => host.querySelector<HTMLElement>(`[data-thread-id="${id}"]`), `no row for ${id}`);
      row.click();
      await until(() => host.querySelector(`[data-thread-id="${id}"].active`), `${id} did not open`); await settle();
    },
    close: () => { root.unmount(); window.capsule = previous; },
  };
}
export const minute = at;
