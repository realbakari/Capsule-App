import { hasTags, isInternalVerdict, matchesTerms, searchTerms, threadShelf, type ApprovalRequest, type Run, type Session } from "@capsule/shared";

export type SidebarGrouping = "project" | "status" | "recent" | "tag";
export const SIDEBAR_GROUPING_KEY = "capsule.sidebarGrouping";

export function readSidebarGrouping(read: () => string | null): SidebarGrouping {
  try {
    const stored = read();
    return stored === "status" || stored === "project" || stored === "tag" ? stored : "recent";
  }
  catch { return "recent"; }
}

/** Folded projects and each project's "Show more" depth, kept across launches. */
export const SIDEBAR_FOLDED_KEY = "capsule.sidebarFolded";
export const SIDEBAR_SHOW_MORE_KEY = "capsule.sidebarShowMore";

export function readFoldedProjects(read: () => string | null): Set<string> {
  try {
    const parsed: unknown = JSON.parse(read() ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  }
  catch { return new Set(); }
}

/** The projects the list is narrowed to, kept across launches; empty shows every project. */
export const SIDEBAR_PROJECT_FILTER_KEY = "capsule.sidebarProjects";

export function readShowMore(read: () => string | null): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(read() ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isInteger(entry[1]) && entry[1] > 0));
  }
  catch { return {}; }
}

/**
 * When a thread last had a turn: its latest run's start or finish, or its
 * creation when it has none. Lists sort on this rather than `updatedAt`,
 * which every rename, pin and setting change moves.
 */
export function threadActivityAt(session: Pick<Session, "createdAt">, run?: Pick<Run, "createdAt" | "completedAt">): string {
  let latest = session.createdAt ?? "";
  for (const time of [run?.createdAt, run?.completedAt]) if (time && time > latest) latest = time;
  return latest;
}

export function latestSidebarRuns(runs: readonly Run[]): Map<string, Run> {
  const latest = new Map<string, Run>();
  for (const run of runs) {
    const previous = latest.get(run.sessionId);
    if (!previous || run.createdAt > previous.createdAt) latest.set(run.sessionId, run);
  }
  return latest;
}

/**
 * Whether a thread answers the words typed in search: every one, in any
 * order, somewhere in its title, project, branch or pull request number.
 */
export function threadMatcher(query: string): (session: Pick<Session, "title" | "worktreeBranch" | "pullRequest">, projectName?: string) => boolean {
  const terms = searchTerms(query);
  return (session, projectName) => matchesTerms(threadSearchText(session, projectName).join("\n"), terms);
}

/** What a search reads of a thread besides its messages. */
export function threadSearchText(session: Pick<Session, "title" | "worktreeBranch" | "pullRequest">, projectName?: string): string[] {
  return [session.title, projectName, session.worktreeBranch, session.pullRequest && `#${session.pullRequest.number}`].filter((text): text is string => Boolean(text));
}

/** `#name` in a search is a tag; `#42` is also the pull request with that number. */
export function matchesThreadTags(session: Pick<Session, "tags" | "pullRequest">, tags: readonly string[]): boolean {
  return tags.every((tag) => hasTags(session, [tag]) || (session.pullRequest !== undefined && tag === String(session.pullRequest.number)));
}

export type SidebarStatusGroupId = "attention" | "working" | "review" | "other" | "snoozed" | "settled";
export interface SidebarStatusGroup {
  id: SidebarStatusGroupId;
  label: string;
  threads: Session[];
}

/** What a conversation is doing now, in the sidebar's words, when that matters more than when it last moved. */
export function threadStatusText(session: Session, run: Run | undefined): string | undefined {
  const kind = resolveSidebarThreadKind({ liveHarness: isWorkingHarnessState(session.harnessState), runStatus: run?.status, runError: run?.error });
  return kind === "approval" ? "Needs you" : kind === "working" ? "Working" : kind === "failed" ? "Failed" : undefined;
}

/** Group only lightweight summaries; a settled row does not imply verification. */
export function groupSidebarThreads(
  sessions: readonly Session[],
  projects: readonly { id: string; name: string }[],
  latestRuns: ReadonlyMap<string, Run>,
  query = "",
): SidebarStatusGroup[] {
  const groups: SidebarStatusGroup[] = [
    { id: "attention", label: "Needs you", threads: [] },
    { id: "working", label: "Working", threads: [] },
    { id: "review", label: "Ready for review", threads: [] },
    { id: "other", label: "Other conversations", threads: [] },
    { id: "snoozed", label: "Snoozed", threads: [] },
    { id: "settled", label: "Settled", threads: [] },
  ];
  const now = Date.now();
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const seen = new Set<string>();
  const matches = threadMatcher(query);
  for (const session of sessions) {
    const projectName = projectNames.get(session.projectId);
    if (session.state !== "active" || projectName === undefined || seen.has(session.id)) continue;
    seen.add(session.id);
    if (!matches(session, projectName)) continue;
    const run = latestRuns.get(session.id);
    const answered = run?.hasResult ?? Boolean(run?.result?.trim());
    const kind = resolveSidebarThreadKind({
      liveHarness: isWorkingHarnessState(session.harnessState),
      runStatus: run?.status, runError: run?.error,
    });
    // Work in flight or waiting on a decision is never hidden by a shelf.
    const shelf = kind === "approval" || kind === "working" ? "active" : threadShelf(session, now);
    const group = shelf === "snoozed" ? groups[4]!
      : shelf === "settled" ? groups[5]!
      : kind === "approval" || kind === "failed" ? groups[0]!
      : kind === "working" ? groups[1]!
      : run?.status === "completed" && answered ? groups[2]! : groups[3]!;
    group.threads.push(session);
  }
  const activity = (session: Session) => threadActivityAt(session, latestRuns.get(session.id));
  for (const group of groups) {
    group.threads.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
      || activity(b).localeCompare(activity(a)) || a.id.localeCompare(b.id));
  }
  return groups.filter((group) => group.threads.length);
}

export const STATUS_THREAD_PREVIEW = 20;

/** Shelves stay folded until opened; the selected thread is the one exception. */
export const SHELF_GROUPS: ReadonlySet<SidebarStatusGroupId> = new Set(["snoozed", "settled"]);

/** A list cut to its first rows still shows the threads to keep, the open one among them, wherever they fall. */
export function previewThreads<T extends { id: string }>(threads: readonly T[], limit: number, ...keep: Array<string | undefined>): T[] {
  return threads.filter((thread, index) => index < limit || keep.includes(thread.id));
}

export function visibleStatusThreads(group: SidebarStatusGroup, expanded: boolean, ...keep: Array<string | undefined>): Session[] {
  if (expanded || group.id === "attention" || group.id === "working") return group.threads;
  if (SHELF_GROUPS.has(group.id)) return group.threads.filter((session) => keep.includes(session.id));
  const lastKept = group.threads.map((session) => keep.includes(session.id)).lastIndexOf(true);
  return group.threads.slice(0, Math.max(STATUS_THREAD_PREVIEW, lastKept + 1));
}

/** A conversation being renamed, as it was when that began. */
export interface HeldThread {
  session: Session;
  run?: Run;
  since: number;
}

/**
 * The lists with the renamed conversation where the rename began. Its place
 * follows from its state, its shelf and its latest turn, and any of them can
 * change under the title being typed. Once archived or deleted it is let go.
 */
export function holdThread(sessions: readonly Session[], runs: Map<string, Run>, held: HeldThread | undefined, now = Date.now()): { sessions: readonly Session[]; runs: Map<string, Run> } {
  if (!held) return { sessions, runs };
  const { session, run, since } = held;
  if (!sessions.some((item) => item.id === session.id && item.state === "active")) return { sessions, runs };
  /* One that wakes meanwhile sleeps on until the title is done. */
  const wakes = Date.parse(session.snoozedUntil ?? "");
  const place = wakes > since && wakes <= now ? { ...session, snoozedUntil: new Date(now + 60_000).toISOString() } : session;
  const heldRuns = new Map(runs);
  if (run) heldRuns.set(session.id, run);
  else heldRuns.delete(session.id);
  return { sessions: sessions.map((item) => item.id === session.id ? place : item), runs: heldRuns };
}

export type SidebarThreadKind = "working" | "approval" | "failed" | "ready";

/** A collapsed project must not hide a waiting decision behind another turn, nor a finished one nobody has read. */
export function resolveProjectThreadKind(kinds: readonly SidebarThreadKind[], unread = false): Exclude<SidebarThreadKind, "ready"> | "unread" | undefined {
  for (const kind of ["approval", "working", "failed"] as const) {
    if (kinds.includes(kind)) return kind;
  }
  return unread ? "unread" : undefined;
}

/** In-flight ACP only. `waiting` is an idle persistent session, not work. */
export function isWorkingHarnessState(state: string | undefined): boolean {
  return state === "running" || state === "spawning";
}

export function resolveSidebarThreadKind(input: {
  liveHarness: boolean;
  runStatus?: string;
  /** The error that run stored, if it stored one. */
  runError?: string;
}): SidebarThreadKind {
  if (input.runStatus === "approval_required" || input.runStatus === "blocked") return "approval";
  if (
    input.liveHarness ||
    input.runStatus === "running" ||
    input.runStatus === "queued" ||
    input.runStatus === "waiting"
  ) {
    return "working";
  }
  // Text written before a crash does not make a turn a success. Only Capsule's
  // own verdict on a turn that did finish is not a failure.
  if (input.runStatus === "failed" && !isInternalVerdict(input.runError)) return "failed";
  return "ready";
}

export function compactRelativeTime(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, Math.floor((now - then) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

export function formatWorkingDurationLabel(elapsedMs: number): string {
  const seconds = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function shouldRecedeThread(kind: SidebarThreadKind, isActive: boolean): boolean {
  if (isActive) return false;
  return kind === "ready";
}

export const SETTLED_THREAD_PREVIEW = 3;

export function splitProjectThreads<T extends { pinned?: boolean; settledAt?: string; snoozedUntil?: string }>(
  threads: readonly T[],
  kindOf: (thread: T) => SidebarThreadKind,
  activityOf: (thread: T) => string,
  preview = SETTLED_THREAD_PREVIEW,
  keep: readonly T[] = [],
  now = Date.now(),
): {
  pinned: T[];
  live: T[];
  rest: T[];
  hidden: number;
  /** Those hidden threads, newest first. */
  folded: T[];
  /** How many of those the next "Show more" reveals. */
  nextReveal: number;
  /** Threads the person called done, newest first; a shelf, folded by default. */
  shelvedSettled: T[];
  /** Threads hidden until a time, soonest wake first. */
  shelvedSnoozed: T[];
} {
  const pinned: T[] = [];
  const live: T[] = [];
  const settled: T[] = [];
  const shelvedSettled: T[] = [];
  const shelvedSnoozed: T[] = [];
  for (const thread of threads) {
    const kind = kindOf(thread);
    const busy = kind === "working" || kind === "approval";
    const shelf = busy ? "active" : threadShelf(thread, now);
    if (shelf === "snoozed") shelvedSnoozed.push(thread);
    else if (shelf === "settled") shelvedSettled.push(thread);
    else if (thread.pinned) pinned.push(thread);
    else if (busy) live.push(thread);
    else settled.push(thread);
  }
  shelvedSettled.sort((left, right) => ((left.settledAt ?? "") < (right.settledAt ?? "") ? 1 : -1));
  shelvedSnoozed.sort((left, right) => ((left.snoozedUntil ?? "") < (right.snoozedUntil ?? "") ? -1 : 1));
  settled.sort((left, right) => activityOf(right).localeCompare(activityOf(left)));
  const rest = settled.slice(0, preview);
  rest.push(...settled.slice(preview).filter((thread) => keep.includes(thread)));
  return {
    pinned,
    live,
    rest,
    hidden: settled.length - rest.length,
    folded: settled.filter((thread) => !rest.includes(thread)),
    nextReveal: settled.slice(preview, preview + SETTLED_THREAD_PREVIEW).filter((thread) => !rest.includes(thread)).length,
    shelvedSettled,
    shelvedSnoozed,
  };
}

/** Index once per snapshot rather than scanning every thread for each project. */
export function indexSidebarThreads(sessions: readonly Session[]) {
  const byProject = new Map<string, Session[]>();
  for (const session of sessions) {
    if (session.state !== "active") continue;
    const list = byProject.get(session.projectId);
    if (list) list.push(session);
    else byProject.set(session.projectId, [session]);
  }
  return byProject;
}

/**
 * The pinned order Undo puts back after an unpin: the order from before it,
 * with anything pinned in the meantime kept after, in its own order.
 */
export function restoredPinOrder(before: readonly string[], pinnedNow: readonly { id: string; pinOrder?: number }[]): string[] {
  const rank = (item: { id: string; pinOrder?: number }) => {
    const index = before.indexOf(item.id);
    return index < 0 ? before.length + (item.pinOrder ?? Number.MAX_SAFE_INTEGER) : index;
  };
  return [...pinnedNow].sort((a, b) => rank(a) - rank(b)).map((item) => item.id);
}

/**
 * A project's whole pinned order after dragging one pinned thread onto
 * another. The engine takes only a complete order, so this starts from every
 * pinned thread the project has, including those a search, a tag, a shelf or
 * the archive keeps off screen. Undefined when nothing moves.
 */
export function movePinned(
  sessions: readonly Pick<Session, "id" | "projectId" | "pinned" | "pinOrder">[],
  projectId: string,
  sourceId: string,
  targetId: string,
): string[] | undefined {
  const order = pinnedFirst(sessions.filter((session) => session.projectId === projectId && session.pinned)).map((session) => session.id);
  const from = order.indexOf(sourceId);
  const to = order.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return undefined;
  order.splice(from, 1);
  order.splice(to, 0, sourceId);
  return order;
}

/** Pinned threads first, in the order the person gave them within a project; everything else keeps its order. */
export function pinnedFirst<T extends Pick<Session, "pinned" | "pinOrder">>(threads: readonly T[]): T[] {
  const place = (thread: T) => thread.pinned ? thread.pinOrder ?? Number.MAX_SAFE_INTEGER : Infinity;
  return [...threads].sort((left, right) => place(left) === place(right) ? 0 : place(left) - place(right));
}

/** What sits just above and below an id in a list. */
export function orderNeighbour(order: readonly string[], id: string): { up?: string; down?: string } {
  const at = order.indexOf(id);
  return { up: at > 0 ? order[at - 1] : undefined, down: at < 0 ? undefined : order[at + 1] };
}

/** The pins of its project a pinned thread can swap places with: those the list shows, not one asleep or put away between them. */
export function pinnedPlace(sessions: readonly Session[], session: Session, now = Date.now()): { up?: string; down?: string } | undefined {
  if (!session.pinned) return undefined;
  const shown = sessions.filter((item) => item.pinned && item.projectId === session.projectId && item.state === "active"
    && (item.id === session.id || threadShelf(item, now) === "active"));
  return orderNeighbour(pinnedFirst(shown).map((item) => item.id), session.id);
}

/** The conversation whose unanswered request has waited longest, among those still listed. */
export function oldestWaitingSession(
  approvals: readonly Pick<ApprovalRequest, "sessionId" | "status" | "createdAt">[],
  sessions: readonly Pick<Session, "id">[],
): string | undefined {
  const listed = new Set(sessions.map((session) => session.id));
  return approvals.filter((item) => item.status === "pending" && item.sessionId && listed.has(item.sessionId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]?.sessionId;
}
