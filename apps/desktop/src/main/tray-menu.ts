import { approvalNotice, attentionLabel, type ApprovalRequest, type AttentionState, type AttentionSummary, type MenuBarCommand, type MenuBarModel, type MenuBarThread, type RunEvent } from "@capsule/shared";

/*
 * What the menu bar shows, as data: the Mac's panel, and the menu that Windows
 * and a right-click get. Both answer "does anything need me?" first, then get
 * the person back to work in one step. Anything else, such as About, already
 * lives in the window and is left there.
 */

export interface TrayThread {
  id: string;
  title: string;
  projectId: string;
  harnessId?: string;
  state: string;
  createdAt: string;
}

export interface TrayRun {
  id: string;
  sessionId: string;
  createdAt: string;
  completedAt?: string | null;
}

export interface TrayMenuInput {
  summary: AttentionSummary;
  sessions: readonly TrayThread[];
  latestRuns: readonly TrayRun[];
  projectNames: ReadonlyMap<string, string>;
  /** False while the window cannot open yet (first launch, a failed start). */
  canOpenWindow: boolean;
}

export type TrayAction = MenuBarCommand | { kind: "quit" | "quick-task" };

export interface TrayMenuItem {
  label?: string;
  sublabel?: string;
  type?: "separator" | "submenu";
  enabled?: boolean;
  accelerator?: string;
  action?: TrayAction;
  submenu?: TrayMenuItem[];
}

export const ATTENTION_MARK: Record<AttentionState, string> = {
  "needs-input": "●",
  blocked: "✕",
  ready: "✓",
  running: "○",
};

/** At most this many threads in each list; the rest are a click away in the window. */
const LISTED = 8;
const RECENT = 6;
const PANEL_RECENT = 3;

function activityOf(session: TrayThread, run: TrayRun | undefined): string {
  let latest = session.createdAt;
  for (const time of [run?.createdAt, run?.completedAt]) if (time && time > latest) latest = time;
  return latest;
}

/** Recent work that does not already want something, newest activity first. */
function recentThreads({ summary, sessions, latestRuns }: TrayMenuInput): Array<{ session: TrayThread; at: string }> {
  const listed = new Set(summary.items.map((item) => item.sessionId));
  const runs = new Map(latestRuns.map((run) => [run.sessionId, run]));
  return sessions
    .filter((session) => session.state === "active" && !listed.has(session.id))
    .map((session) => ({ session, at: activityOf(session, runs.get(session.id)) }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RECENT);
}

export function menuBarModel(input: TrayMenuInput & {
  approvals: readonly ApprovalRequest[];
  eventsOf(runId: string): RunEvent[];
  limits: MenuBarModel["limits"];
  timeFormat?: MenuBarModel["timeFormat"];
}): MenuBarModel {
  const { summary, sessions, latestRuns, projectNames, approvals, limits, timeFormat } = input;
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const runs = new Map(latestRuns.map((run) => [run.sessionId, run]));
  const named = (id: string): Pick<MenuBarThread, "project" | "harnessId"> => {
    const session = byId.get(id);
    return { project: session && projectNames.get(session.projectId), harnessId: session?.harnessId };
  };
  const threads = summary.items.slice(0, LISTED).map((item): MenuBarThread => {
    const run = runs.get(item.sessionId);
    const asked = item.state === "needs-input" ? approvals.find((approval) => approval.runId === run?.id) : undefined;
    return { id: item.sessionId, title: item.title, state: item.state, at: item.at, ...named(item.sessionId),
      ...(asked ? { asks: approvalNotice(asked).detail } : {}),
      ...(item.state === "running" && run ? { events: input.eventsOf(run.id) } : {}) };
  });
  return {
    ready: input.canOpenWindow, counts: summary.counts, threads, more: summary.items.length - threads.length, limits, timeFormat,
    recent: recentThreads(input).slice(0, PANEL_RECENT).map(({ session, at }) => ({ id: session.id, title: session.title, at, ...named(session.id) })),
  };
}

/** What waits for the person, then recent work: one click from either to the conversation. */
function threadItems(input: TrayMenuInput): { waiting: TrayMenuItem[]; recent: TrayMenuItem[] } {
  const { summary, sessions, projectNames } = input;
  const project = (sessionId: string) => {
    const session = sessions.find((item) => item.id === sessionId);
    return session ? projectNames.get(session.projectId) : undefined;
  };

  const waiting = summary.items.slice(0, LISTED).map((item): TrayMenuItem => ({
    label: `${ATTENTION_MARK[item.state]}  ${item.title}`,
    sublabel: project(item.sessionId),
    enabled: input.canOpenWindow,
    action: { kind: "open-session", sessionId: item.sessionId },
  }));
  const recent = recentThreads(input)
    .map(({ session }): TrayMenuItem => ({
      label: session.title,
      sublabel: projectNames.get(session.projectId),
      enabled: input.canOpenWindow,
      action: { kind: "open-session", sessionId: session.id },
    }));
  return { waiting, recent };
}

/** The Dock icon's menu, above what macOS adds. Its lists are short, so nothing is behind a submenu. */
export function dockMenuTemplate(input: TrayMenuInput): TrayMenuItem[] {
  const { waiting, recent } = threadItems(input);
  return [
    ...waiting,
    ...(waiting.length ? [{ type: "separator" } satisfies TrayMenuItem] : []),
    { label: "New Conversation", enabled: input.canOpenWindow, action: { kind: "new-conversation" } },
    { label: "Quick Task", enabled: input.canOpenWindow, action: { kind: "quick-task" } },
    ...(recent.length ? [{ type: "separator" } satisfies TrayMenuItem, ...recent] : []),
  ];
}

export function trayMenuTemplate(input: TrayMenuInput): TrayMenuItem[] {
  const { summary } = input;
  const { waiting, recent } = threadItems(input);
  const more = summary.items.length - waiting.length;

  return [
    { label: attentionLabel(summary) ?? "Nothing needs you", enabled: false },
    ...waiting,
    ...(more > 0 ? [{ label: `${more} more in Capsule`, enabled: input.canOpenWindow, action: { kind: "show" } } satisfies TrayMenuItem] : []),
    { type: "separator" },
    { label: "New Conversation", accelerator: "CmdOrCtrl+N", enabled: input.canOpenWindow, action: { kind: "new-conversation" } },
    ...(recent.length > 0 ? [{ label: "Recent", type: "submenu", submenu: recent } satisfies TrayMenuItem] : []),
    { label: "Show Capsule", enabled: input.canOpenWindow, action: { kind: "show" } },
    { type: "separator" },
    { label: "Settings…", accelerator: "CmdOrCtrl+,", enabled: input.canOpenWindow, action: { kind: "settings" } },
    { type: "separator" },
    { label: "Quit Capsule", accelerator: "CmdOrCtrl+Q", action: { kind: "quit" } },
  ];
}
