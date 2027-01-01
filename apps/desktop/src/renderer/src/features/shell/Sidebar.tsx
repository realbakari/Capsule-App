import "./sidebar-rows.css";
import { ProjectMark } from "./ProjectMark";
import { UpdateButton } from "./UpdateButton";
import { ProjectPullRequests } from "./ProjectPullRequests";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { hasPromptDraft, unsentMarks } from "../../lib/prompt-stash";
import { DEFAULT_SIDEBAR_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, clampSidebarWidth, usePanelResize } from "../../lib/panel-resize";
import { groupThreadsByTag, matchesTerms, ownWords, parseThreadQuery, pullRequestBadge, searchTerms, threadShelf, type Session } from "@capsule/shared";
import { useSessionActions } from "../triage/session-actions";
import { useBulkActions } from "../triage/bulk-actions";
import { extendThreads, keepThreads, NO_THREADS, toggleThread, type ThreadSelection } from "../../lib/thread-selection";
import { formatWakeTime, useThreadTriage } from "../../lib/thread-triage";
import {
  buildProjectActionMenuItems,
  copyAnchor,
  type ActionMenuItem,
  type MenuAnchor,
} from "../../lib/action-menu";
import { showNativeContextMenu } from "../../lib/bridge";
import { RunElapsed } from "../conversation/RunElapsed";
import { ThreadPullRequestMark, ThreadTemporaryMark } from "../threads/ThreadMarks";
import { NewConversationButton } from "../threads/NewConversationMenu";
import { useChannels } from "../channels/Channels";
import {
  formatWorkingDurationLabel,
  isWorkingHarnessState,
  latestSidebarRuns,
  indexSidebarThreads,
  groupSidebarThreads,
  readSidebarGrouping,
  SIDEBAR_GROUPING_KEY,
  STATUS_THREAD_PREVIEW,
  visibleStatusThreads,
  previewThreads,
  SHELF_GROUPS,
  type SidebarGrouping,
  type SidebarStatusGroupId,
  resolveSidebarThreadKind,
  resolveProjectThreadKind,
  SETTLED_THREAD_PREVIEW,
  shouldRecedeThread,
  splitProjectThreads,
  holdThread,
  type HeldThread,
  type SidebarThreadKind,
  threadActivityAt,
  readFoldedProjects,
  matchesThreadTags,
  orderNeighbour,
  pinnedFirst,
  threadMatcher,
  readShowMore,
  SIDEBAR_FOLDED_KEY,
  SIDEBAR_PROJECT_FILTER_KEY,
  SIDEBAR_SHOW_MORE_KEY,
} from "../../lib/sidebar";
import { publishSidebarOrder, readSidebarOrder } from "../../lib/session-cycle";
import { useMessageSearch } from "../../lib/message-search";
import { isMac, shortcutLabel, withShortcut } from "../../lib/keybindings";
import { useJumpHintsHeld } from "./useJumpHints";
import { JUMP_COMMAND_PREFIX } from "@capsule/shared";
import { SETTINGS_TABS } from "../settings/SettingsView";
import { isModifiedQuery, searchSettings } from "../settings/settings-search";
import { revealSetting } from "../settings/reveal";
import { modifiedKeys, pendingTrust } from "../../lib/config-view";
import { useWorkspace, type View } from "../../lib/workspace";
import { ActionMenu } from "./ActionMenu";
import { useImportSessions } from "../import/ImportSessions";
import { copyText } from "../share/copy-text";
import { MenuSelect } from "./MenuSelect";
import { AddProjectPicker, type ProjectSourceId } from "./AddProjectPicker";
import { NewProjectDialog } from "../onboarding/NewProjectDialog";
import { CLONE_REPOSITORY_EVENT } from "../../lib/clone-request";
import { CloneRepositoryDialog } from "./CloneRepositoryDialog";
import { FirstRunHost } from "../onboarding/FirstRun";
import { AgentUpdatesPill } from "../harness/AgentUpdatesPill";
import { SetupChecklist } from "../onboarding/SetupChecklist";
import { RowText, VisibleText } from "../harness/ApprovalDetails";
import { failureReason, requestsFor, waitingRequest } from "../../lib/thread-waiting";
import { requestLead, requestPlace, requestRisks, summarizeRequest } from "../../lib/request-summary";
import { SidebarToggle } from "./SidebarControl";
import { ProjectFilterSummary, SidebarProjectFilter } from "./SidebarProjectFilter";
import { RelativeTime } from "./RelativeTime";
import { SidebarThreadPreview } from "./SidebarThreadPreview";
import { useFolderDrop } from "./useFolderDrop";
import { formatUserError } from "../../lib/errors";
import { useToasts } from "../../lib/toasts";
import { AgentGlyph } from "./AgentGlyph";
import { AutomationChip } from "../automations/AutomationChip";
import {
  BellIcon,
  BellOffIcon,
  CheckIcon,
  CpuIcon,
  ListIcon,
  PinOffIcon,
  PencilIcon,
  SquarePenIcon,
  UndoIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  FolderPlusIcon,
  GitBranchIcon,
  HashIcon,
  MessageSquareIcon,
  MoreHorizontalIcon,
  PauseIcon,
  PinIcon,
  PlusIcon,
  ChartIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  AlertTriangleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CompareIcon,
  XIcon,
} from "./icons";
import { comparisonStatus, foldComparisons, type SidebarEntry } from "../../lib/best-of-n";
import { useBestOfN } from "../best-of-n/BestOfN";

/*
 * The footer rail, kept short on purpose. A request waiting on the user is
 * marked on its own conversation, above, and the other places are in the
 * command palette. Usage earns its place because it is read often.
 */
const LIBRARY: Array<{ id: View; label: string; icon: typeof CpuIcon }> = [
  { id: "channels", label: "Channels", icon: HashIcon },
  { id: "usage", label: "Usage", icon: ChartIcon },
];

interface MenuState {
  kind: "project" | "session";
  id: string;
  items: ActionMenuItem[];
  point: { x: number; y: number };
  anchor?: MenuAnchor;
  keyboard?: boolean;
  scope: string;
}

/** The one row being renamed. A thread with two tags has two rows, so its list is part of which row it is. */
interface EditState {
  kind: "project" | "session";
  id: string;
  value: string;
  scope: string;
  /** What decides a conversation's place, so its row does not move while its title is typed. */
  held?: HeldThread;
}
const editKey = (edit: Omit<EditState, "value">) => `${edit.kind}:${edit.id}:${edit.scope}`;

/** ↑ and ↓ walk a list of buttons; ↑ from the first returns to the search field above it. */
function moveInList(event: ReactKeyboardEvent, list: HTMLElement) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const rows = Array.from(list.querySelectorAll<HTMLButtonElement>("button"));
  const next = rows.indexOf(document.activeElement as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1);
  event.preventDefault();
  if (next < 0) list.closest(".sidebar")?.querySelector<HTMLInputElement>("input[type='search']")?.focus();
  else rows[next]?.focus();
}

/** A list with nothing in it yet, and the way to put something there. */
function NoConversations({ onNew }: { onNew?: () => void }) {
  return <div className="sidebar-onboarding">
    <p>No conversations yet</p>
    {onNew && <button type="button" className="chip" onClick={onNew}><PlusIcon size={12} /> New conversation</button>}
  </div>;
}

/** The rest of a cut list, with a dot when something in it is unread. */
function ShowMore({ label, unread, title, onClick }: { label: string; unread: number; title?: string; onClick: () => void }) {
  return <button type="button" className="show-more" title={title} aria-label={unread ? `${label}, ${unread} unread` : undefined} onClick={onClick}>
    {label}{unread > 0 && <span className="thread-unread-dot" aria-hidden />}
  </button>;
}

const NO_MATCH = "No conversations match this search.";

const SIDEBAR_SHELVES_KEY = "capsule.sidebarOpenShelves";
function readOpenShelves(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SIDEBAR_SHELVES_KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((key): key is string => typeof key === "string") : []);
  } catch { return new Set(); }
}

function toggled<T>(set: ReadonlySet<T>, id: T): Set<T> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

export function Sidebar() {
  // Drawn again when a conversation gains or loses its unsent mark.
  useSyncExternalStore(unsentMarks.subscribe, unsentMarks.version);
  const {
    projects,
    sessions,
    projectId,
    sessionId,
    api,
    view,
    setView,
    settingsTab,
    config,
    configDiagnostics,
    setSettingsTab,
    setProjectId,
    createTask,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    createProjectFromFolder,
    pickProjectDirectory,
    addProjectFolder,
    settings,
    renameProject,
    deleteProject,
    renameSession,
    sidebarWidth,
    sidebarCollapsed,
    setSidebarWidth,
    pinSession,
    movePinnedSession,
    projectRuns,
    approvals,
    openPath,
    ready,
    harnesses,
    refresh,
    setNotice,
    keyBindings,
    findInThread,
  } = useWorkspace();
  /* A read-only paired device sees the list; changing it belongs to the desktop or a control pairing. */
  const readOnlyPeer = api.isDesktop === false && api.remoteMode !== "control";
  const importSessions = useImportSessions();
  const [menu, setMenu] = useState<MenuState>();
  const bestOfN = useBestOfN();
  /* What the person last chose for each comparison; one they have not touched is open while it holds the thread on screen. */
  const [openComparisons, setOpenComparisons] = useState<ReadonlyMap<string, boolean>>(new Map());
  const { show: showToast } = useToasts();
  const showFailure = (title: string, error: unknown) => showToast({ key: title, tone: "error", title, detail: formatUserError(error) });
  const sessionActions = useSessionActions();
  const folderDrop = useFolderDrop();
  const triage = useThreadTriage();
  /* Conversations picked with ⌘ or Shift to act on together. Picking changes this computer's list, so a paired device has none. */
  const [picked, setPicked] = useState<ThreadSelection>(NO_THREADS);
  const canPick = api.isDesktop !== false;
  const bulkActions = useBulkActions();
  const [openShelves, setOpenShelves] = useState<Set<string>>(readOpenShelves);
  const toggleShelf = (key: string) => setOpenShelves((current) => {
    const next = toggled(current, key);
    try { localStorage.setItem(SIDEBAR_SHELVES_KEY, JSON.stringify([...next])); }
    catch { /* The fold still works for this window when storage is denied. */ }
    return next;
  });
  const sidebarRef = useRef<HTMLElement>(null);
  const focusedInside = useRef(false);
  useLayoutEffect(() => {
    if (!sidebarCollapsed) return;
    setMenu(undefined);
    const restoreFocus = focusedInside.current || sidebarRef.current?.contains(document.activeElement) ||
      Boolean(menu && document.activeElement?.closest(".action-menu"));
    focusedInside.current = false;
    // Chromium may finish blurring an inert descendant after the DOM commit.
    // Hand off on the next frame, once the titlebar has its visible toggle.
    const frame = requestAnimationFrame(() => {
      if (restoreFocus && (document.activeElement === document.body || sidebarRef.current?.contains(document.activeElement))) {
        document.querySelector<HTMLElement>('.workspace [data-sidebar-control]')?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [sidebarCollapsed]);
  const focusProps = {
    ref: sidebarRef,
    /* Escape lets go of the picked conversations before it does anything else. */
    onKeyDownCapture: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key !== "Escape" || !picked.ids.length || menu || editing) return;
      event.preventDefault();
      event.stopPropagation();
      setPicked(NO_THREADS);
    },
    inert: Boolean(sidebarCollapsed),
    onFocusCapture: () => { focusedInside.current = true; },
    onBlurCapture: (event: FocusEvent<HTMLElement>) => {
      // Setting inert can blur the focused child during the DOM commit, before
      // the layout effect hands focus to the visible titlebar control.
      if (!event.currentTarget.inert && event.relatedTarget && event.relatedTarget !== document.body &&
        !event.currentTarget.contains(event.relatedTarget)) focusedInside.current = false;
    },
  };
  const [editing, setEditing] = useState<EditState>();
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [projectFilter, setProjectFilterState] = useState<Set<string>>(() => readFoldedProjects(() => localStorage.getItem(SIDEBAR_PROJECT_FILTER_KEY)));
  const setProjectFilter = (next: Set<string>) => {
    setProjectFilterState(next);
    try { localStorage.setItem(SIDEBAR_PROJECT_FILTER_KEY, JSON.stringify([...next])); }
    catch { /* The filter still works for this window when storage is denied. */ }
  };
  const scopedProjects = useMemo(() => {
    if (!projectFilter.size) return projects;
    const included = projects.filter((project) => projectFilter.has(project.id));
    return included.length && included.length < projects.length ? included : projects;
  }, [projects, projectFilter]);
  const scoped = scopedProjects !== projects;
  const focusGroupMenu = () => requestAnimationFrame(() => {
    sidebarRef.current?.querySelector<HTMLButtonElement>(".sidebar-toolbar .menu-select-trigger")?.focus();
  });
  useEffect(() => {
    if (sidebarCollapsed || view === "settings" || projects.length < 2) setFilterOpen(false);
  }, [sidebarCollapsed, view, projects.length]);
  /* Once projects are known: one that is gone leaves the filter, and a filter that hides nothing is none. */
  useEffect(() => {
    if (!ready || filterOpen || !projectFilter.size) return;
    const known = [...projectFilter].filter((id) => projects.some((project) => project.id === id));
    if (!scoped) setProjectFilter(new Set());
    else if (known.length < projectFilter.size) setProjectFilter(new Set(known));
  }, [ready, filterOpen, scoped, projectFilter, projects]);
  const [settingsQuery, setSettingsQuery] = useState("");
  const [draggedPinnedId, setDraggedPinnedId] = useState<string>();
  const [draggedProjectId, setDraggedProjectId] = useState<string>();
  const [projectDropTarget, setProjectDropTarget] = useState<string>();
  async function moveProject(sourceId: string, targetId: string) {
    const ordered = projects.map((project) => project.id);
    const from = ordered.indexOf(sourceId);
    const to = ordered.indexOf(targetId);
    if (from < 0 || to < 0 || from === to) return;
    ordered.splice(from, 1);
    ordered.splice(to, 0, sourceId);
    try { await api.reorderProjects(ordered); await refresh(); }
    catch (error) { setNotice(formatUserError(error)); }
  }
  const [cloneOpen, setCloneOpen] = useState<{ source: "git-url" | "github"; address?: string }>();
  useEffect(() => {
    const show = (event: Event) => setCloneOpen({ source: "git-url", address: (event as CustomEvent<string>).detail });
    window.addEventListener(CLONE_REPOSITORY_EVENT, show);
    return () => window.removeEventListener(CLONE_REPOSITORY_EVENT, show);
  }, []);
  const [addProjectOpen, setAddProjectOpen] = useState(false);
  const [newProjectOpen, setNewProjectOpen] = useState(false);

  /* One entry point, four ways in. */
  function addProject(source: ProjectSourceId, address?: string) {
    setAddProjectOpen(false);
    if (source === "folder") void createProjectFromFolder();
    else if (source === "new") setNewProjectOpen(true);
    else setCloneOpen({ source, address });
  }

  /* Folded projects and how far each one's list is opened outlast a relaunch, like the grouping. */
  const [collapsed, setCollapsedState] = useState(() => readFoldedProjects(() => localStorage.getItem(SIDEBAR_FOLDED_KEY)));
  const [restLimit, setRestLimitState] = useState(() => readShowMore(() => localStorage.getItem(SIDEBAR_SHOW_MORE_KEY)));
  const setCollapsed = (update: (current: Set<string>) => Set<string>) => setCollapsedState((current) => {
    const next = update(current);
    if (next !== current) {
      try { localStorage.setItem(SIDEBAR_FOLDED_KEY, JSON.stringify([...next])); }
      catch { /* Folding still works for this session when storage is denied. */ }
    }
    return next;
  });
  const setRestLimit = (update: (current: Record<string, number>) => Record<string, number>) => setRestLimitState((current) => {
    const next = update(current);
    try { localStorage.setItem(SIDEBAR_SHOW_MORE_KEY, JSON.stringify(next)); }
    catch { /* As above. */ }
    return next;
  });
  const [recentLimit, setRecentLimit] = useState(20);
  const [grouping, setGrouping] = useState(() => readSidebarGrouping(() => localStorage.getItem(SIDEBAR_GROUPING_KEY)));
  const [expandedGroups, setExpandedGroups] = useState<Set<SidebarStatusGroupId>>(new Set());
  const newestRuns = useMemo(() => latestSidebarRuns(projectRuns), [projectRuns]);
  const held = editing?.held;
  const { sessions: placedSessions, runs: latestRuns } = useMemo(() => holdThread(sessions, newestRuns, held), [sessions, newestRuns, held]);
  /** The conversations a cut or folded list still shows: the open one, and one being renamed. */
  const keptIds = [sessionId, held?.session.id];
  /* Lists sort by the latest turn: a rename, pin or new title never makes a thread look new. */
  const activityOf = (session: Session) => threadActivityAt(session, latestRuns.get(session.id));
  const askingRuns = useMemo(() => new Set(approvals.filter((item) => item.status === "pending" && item.details?.questions?.length).map((item) => item.runId)), [approvals]);
  const channelUnread = (useChannels().channels ?? []).reduce((sum, { channel, unread }) => sum + (channel.endedAt ? 0 : unread), 0);

  /* `#tag` or `tag:name` in the search keeps only threads with that tag, in every grouping. */
  const threadQuery = useMemo(() => parseThreadQuery(query), [query]);
  const needle = threadQuery.text;
  const tagFilter = threadQuery.tags;
  const searching = Boolean(needle) || tagFilter.length > 0;
  const matches = useMemo(() => threadMatcher(needle), [needle]);
  const visibleSessions = useMemo(() => scoped || tagFilter.length ? placedSessions.filter((session) =>
    (!scoped || projectFilter.has(session.projectId)) && matchesThreadTags(session, tagFilter),
  ) : placedSessions, [placedSessions, scoped, projectFilter, tagFilter]);
  /*
   * A search opens every fold and list so no match is out of sight. Folding
   * one while searching lasts until the search changes, and leaves the saved
   * folds as they were.
   */
  const [searchFolds, setSearchFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  useEffect(() => { setSearchFolds(new Map()); }, [query]);
  const isUnfolded = (key: string, saved: boolean) => searching ? searchFolds.get(key) ?? true : saved;
  const toggleFold = (key: string, open: boolean, save: () => void) => {
    if (searching) setSearchFolds((current) => new Map(current).set(key, !open));
    else save();
  };
  const threadsByProject = useMemo(() => indexSidebarThreads(visibleSessions), [visibleSessions]);
  const projectNames = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);
  const projectIcons = useMemo(() => new Map(projects.map((project) => [project.id, project.iconDataUrl])), [projects]);
  const canMoveProjects = !scoped && !searching && api.isDesktop !== false && projects.length > 1;
  const canReorderProjects = canMoveProjects && grouping === "project";
  const kindOf = (session: Session): SidebarThreadKind => {
    const run = latestRuns.get(session.id);
    return resolveSidebarThreadKind({
      liveHarness: isWorkingHarnessState(session.harnessState),
      runStatus: run?.status,
      runError: run?.error,
    });
  };
  /** Finished and not read, on a row that has not been put away and is not the one on screen. */
  const isNews = (session: Session) => !(session.id === sessionId && view === "chat") && threadShelf(session) === "active" && triage.isUnread(session);
  const unreadBeyond = (all: readonly Session[], shown: readonly Session[]) => all.filter((thread) => !shown.includes(thread) && isNews(thread)).length;
  /*
   * Recent is one list across projects: pins first, in their own order, then by latest turn.
   * What is snoozed or settled waits in a shelf below it. Work in flight or
   * waiting on a decision stays in the list whatever its shelf says.
   */
  const threadsByActivity = useMemo(() => grouping === "recent" || grouping === "tag" ? [...threadsByProject.values()].flat()
    .filter((thread) => projectNames.has(thread.projectId) && matches(thread, projectNames.get(thread.projectId)))
    .sort((left, right) => activityOf(right).localeCompare(activityOf(left))) : [], [grouping, threadsByProject, projectNames, matches, latestRuns]);
  const recentThreads = grouping === "recent" ? threadsByActivity : [];
  const shelfOf = (thread: Session) => ["working", "approval"].includes(kindOf(thread)) ? "active" : threadShelf(thread);
  const recentActive = pinnedFirst(recentThreads.filter((thread) => shelfOf(thread) === "active"));
  /* What waits on you comes first and in full. A comparison stays one row, wherever its candidates stand. */
  const waitsOnYou = (thread: Session) => kindOf(thread) === "approval" && !(thread.groupId && bestOfN.groups.has(thread.groupId));
  const recentWaiting = recentActive.filter(waitsOnYou);
  const recentQuiet = recentActive.filter((thread) => !waitsOnYou(thread));

  const THREAD_KIND_SPOKEN: Record<SidebarThreadKind | "unread", string> = { unread: "unread", working: "working", approval: "needs your approval", failed: "failed", ready: "" };

  const statusGroups = useMemo(() => grouping === "status" ? groupSidebarThreads(visibleSessions, projects, latestRuns, needle) : [], [grouping, visibleSessions, projects, latestRuns, needle]);
  /* By tag is across projects, like Recent; a thread with two tags sits under both. */
  const tagGroups = useMemo(() => grouping === "tag" ? groupThreadsByTag(threadsByActivity) : [], [grouping, threadsByActivity]);
  const [expandedTags, setExpandedTags] = useState<Set<string>>(new Set());

  function changeGrouping(value: string) {
    const next: SidebarGrouping = value === "status" || value === "recent" || value === "tag" ? value : "project";
    setGrouping(next);
    setDraggedPinnedId(undefined);
    try { localStorage.setItem(SIDEBAR_GROUPING_KEY, next); }
    catch { /* This view preference remains usable when storage is denied. */ }
  }

  const filteredProjects = useMemo(() => {
    if (!searching) return scopedProjects;
    return scopedProjects.filter(
      (project) =>
        (!tagFilter.length && matchesTerms(project.name, searchTerms(needle))) ||
        threadsByProject.get(project.id)?.some((session) => matches(session, project.name)),
    );
  }, [threadsByProject, needle, matches, searching, tagFilter.length, scopedProjects]);

  function sessionsFor(projectIdValue: string) {
    return (threadsByProject.get(projectIdValue) ?? []).filter((session) => matches(session, projectNames.get(projectIdValue)));
  }

  function runAction(kind: MenuState["kind"], id: string, action: string, scope: string) {
    setMenu(undefined);
    if (kind === "session" && isPicked(id)) {
      const targets = pickedThreads;
      if (action !== "tags") setPicked(NO_THREADS);
      bulkActions.run(targets, action, isBusy);
      return;
    }
    if (kind === "project") {
      const project = projects.find((item) => item.id === id);
      if (action === "settings") {
        setProjectId(id);
        setView("project");
        return;
      }
      if (action === "rename") {
        setEditing({ kind: "project", id, value: project?.name ?? "", scope });
        return;
      }
      if (action === "new-conversation") {
        void createTask(id);
        return;
      }
      if (action === "change-folder") {
        setProjectId(id);
        void pickProjectDirectory(id);
        return;
      }
      if (action === "add-folder") {
        setProjectId(id);
        void addProjectFolder(id);
        return;
      }
      if (action === "open-folder" && project?.workingDirectory) {
        void openPath(project.workingDirectory);
        return;
      }
      if (action === "copy-path" && project?.workingDirectory) {
        void copyText(project.workingDirectory).catch((error: unknown) => showFailure("Could not copy the path", error));
        return;
      }
      if (action === "import-sessions") {
        importSessions.openImport(id);
        return;
      }
      if (action === "trust" || action === "revoke-trust") {
        void api.configTrust(id, action === "trust").catch((error: unknown) => showFailure("Could not change project trust", error));
        return;
      }
      if (action === "move-up" || action === "move-down") {
        const target = orderNeighbour(projects.map((item) => item.id), id)[action === "move-up" ? "up" : "down"];
        if (target) void moveProject(id, target);
        return;
      }
      if (action === "delete") deleteProject(id);
      return;
    }
    const session = sessions.find((item) => item.id === id);
    if (!session) return;
    if (sessionActions.run(session, action) === "rename") {
      renameThread(session, scope);
    }
  }

  function itemsFor(kind: MenuState["kind"], id: string): ActionMenuItem[] {
    if (kind === "project") {
      const project = projects.find((item) => item.id === id);
      const inbox = project?.name === "Inbox";
      const place = orderNeighbour(projects.map((item) => item.id), id);
      // Trust is known for the open project only, from its settings snapshot.
      const scoped = api.isDesktop === true && config?.project?.projectId === id ? config.project : undefined;
      return buildProjectActionMenuItems({
        hasFolder: Boolean(project?.workingDirectory),
        canDelete: !inbox,
        canRename: !inbox,
        canImport: !inbox && !importSessions.disabledReason,
        ...(canMoveProjects ? { move: { up: Boolean(place.up), down: Boolean(place.down) } } : {}),
        trust: scoped?.trusted ? "trusted" : scoped && pendingTrust(config, configDiagnostics).length ? "untrusted" : undefined,
      });
    }
    if (isPicked(id)) return bulkActions.items(pickedThreads, isBusy);
    const session = sessions.find((item) => item.id === id);
    return session ? sessionActions.items(session) : [];
  }

  async function openActions(
    event: { preventDefault(): void; stopPropagation(): void; type: string; button?: number; clientX?: number; clientY?: number; currentTarget: EventTarget },
    kind: MenuState["kind"],
    id: string,
  ) {
    event.preventDefault();
    event.stopPropagation();
    // A menu opened on another row is about that row.
    if (!isPicked(id)) setPicked(NO_THREADS);
    const items = itemsFor(kind, id);
    const target = event.currentTarget as HTMLElement;
    const scope = target.closest<HTMLElement>("[data-thread-scope]")?.dataset.threadScope ?? "project";
    const rect = target.getBoundingClientRect();
    const point = { x: event.clientX ?? rect.right, y: event.clientY ?? rect.bottom };
    const fromTrigger = event.type !== "contextmenu";
    const anchor = fromTrigger ? copyAnchor(rect) : undefined;
    const keyboard =
      event.type === "keydown" || (event.type === "contextmenu" && (event.button ?? 0) === 0);
    if (event.type === "contextmenu") {
      const native = await showNativeContextMenu(items, point);
      if (native !== "unavailable") {
        if (native) runAction(kind, id, native, scope);
        return;
      }
    }
    setMenu({ kind, id, items, point, anchor, keyboard, scope });
  }

  const unfoldProject = (id: string) => setCollapsed((current) => current.has(id) ? toggled(current, id) : current);

  function openProject(id: string) {
    unfoldProject(id);
    setProjectId(id);
    setView("chat");
  }

  /* Only what is on screen, so an action never reaches a conversation that has left the list or is folded away. One being renamed is a field for now, not a row. */
  useLayoutEffect(() => {
    if (!picked.ids.length || view === "settings") return;
    const shown = new Set(rowsShown());
    setPicked((current) => keepThreads(current, (id) => shown.has(id) || (editing?.kind === "session" && editing.id === id)));
  });
  useEffect(() => { setPicked(NO_THREADS); }, [query, grouping, view]);
  const pickedThreads = picked.ids.length > 1 ? picked.ids.flatMap((id) => sessions.find((session) => session.id === id) ?? []) : [];
  /** One of several, so its menu is about all of them. */
  const isPicked = (id: string) => pickedThreads.some((session) => session.id === id);
  const isBusy = (session: Session) => ["working", "approval"].includes(kindOf(session));
  /* The rows themselves, whatever the grouping, fold and search; a thread under two tags has two. */
  const threadRows = () => Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>("[data-thread-item]") ?? []).filter((row) => row.getClientRects().length > 0);
  const rowsShown = () => sidebarRef.current ? readSidebarOrder(sidebarRef.current) : [];

  /* Whether the second click of a double click is what opened its row: two rows clicked in quick succession, not one clicked twice. */
  const openedLate = useRef(false);
  function openThread(session: Session, event: MouseEvent) {
    const adds = event.metaKey || (!isMac() && event.ctrlKey);
    if (canPick && (adds || event.shiftKey)) {
      const order = rowsShown();
      const open = view === "chat" && sessionId && order.includes(sessionId) ? sessionId : undefined;
      setPicked((current) => adds ? toggleThread(current, session.id, open) : extendThreads(current, order, session.id, open));
      return;
    }
    // The second click of a double click, which starts a rename.
    if (event.detail > 1 && session.id === sessionId && view === "chat") return;
    openedLate.current = event.detail > 1;
    setPicked(NO_THREADS);
    setProjectId(session.projectId, session.id);
    setView("chat");
  }

  function renameThread(session: Session, scope: string) {
    setEditing({ kind: "session", id: session.id, value: session.title, scope, held: { session, run: newestRuns.get(session.id), since: Date.now() } });
  }
  /* Enter then a click away would save twice; one save at a time, and the field always closes. */
  const committing = useRef(new Set<string>());
  async function commitEdit(refocus = false) {
    if (!editing || committing.current.has(editKey(editing))) return;
    const { kind, id, value } = editing;
    const key = editKey(editing);
    committing.current.add(key);
    try {
      if (kind === "project") await renameProject(id, value);
      else await renameSession(id, value);
    } catch (error) {
      setNotice(formatUserError(error));
    } finally {
      committing.current.delete(key);
      // A rename started on another row while this one saved stays open.
      // Closed at once: a frame can come before React has, and the field would still hold the focus.
      flushSync(() => setEditing((current) => current && editKey(current) !== key ? current : undefined));
      if (refocus) focusRow(editing);
    }
  }
  /* A rename ends with its field: what was typed is saved, unless the conversation itself has gone. */
  const renameInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (!editing || renameInput.current) return;
    if (editing.kind === "session" && !sessions.some((item) => item.id === editing.id && item.state === "active")) setEditing(undefined);
    else void commitEdit();
  });
  function cancelEdit() {
    const target = editing;
    flushSync(() => setEditing(undefined));
    if (target) focusRow(target);
  }
  /* A keyboard rename gives focus back to the row it started on. */
  function focusRow({ kind, id, scope }: Omit<EditState, "value">) {
    const row = kind === "project" ? `[data-project-id="${CSS.escape(id)}"]` : `[data-thread-id="${CSS.escape(id)}"][data-thread-scope="${CSS.escape(scope)}"]`;
    requestAnimationFrame(() => {
      // Only when closing the field left focus nowhere; the person may have moved on.
      if (document.activeElement && document.activeElement !== document.body) return;
      sidebarRef.current?.querySelector<HTMLElement>(row)?.focus({ preventScroll: true });
    });
  }
  /* Enter while an input method is composing picks the candidate; it is not a save. */
  const composing = (event: ReactKeyboardEvent) => event.nativeEvent.isComposing || event.keyCode === 229;

  /*
   * However a thread is reached (palette, ⌃Tab, ⌘1–9, Back, a toast), its
   * project opens and its row scrolls into view. Folding the project that
   * holds the open thread still sticks: only a change of thread unfolds.
   */
  const shownSession = useRef(sessionId);
  useEffect(() => {
    if (shownSession.current === sessionId) return;
    shownSession.current = sessionId;
    if (!sessionId) return;
    const owner = sessions.find((item) => item.id === sessionId)?.projectId ?? projectId;
    // A jump from history, the palette, or a notification must reveal its destination, and keep the filter the person chose.
    if (owner && scoped && !projectFilter.has(owner)) setProjectFilter(new Set([...projectFilter, owner]));
    const comparison = sessions.find((item) => item.id === sessionId)?.groupId;
    if (comparison) setOpenComparisons((current) => {
      if (current.get(comparison) !== false) return current;
      const next = new Map(current);
      next.delete(comparison);
      return next;
    });
    if (owner) unfoldProject(owner);
    const frame = requestAnimationFrame(() => {
      sidebarRef.current?.querySelector(`[data-thread-id="${CSS.escape(sessionId)}"]`)?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [sessionId]);

  /*
   * Settings takes the list's place, so leaving it draws the list anew. It
   * comes back where it was, or at the open conversation when that changed.
   */
  const inSettings = view === "settings";
  const listTop = useRef(0);
  const listSession = useRef(sessionId);
  useLayoutEffect(() => {
    if (inSettings) return;
    const list = sidebarRef.current?.querySelector(".sidebar-scroll");
    if (list) list.scrollTop = listTop.current;
    if (sessionId && listSession.current !== sessionId) list?.querySelector(`[data-thread-id="${CSS.escape(sessionId)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [inSettings]);
  useEffect(() => { if (!inSettings) listSession.current = sessionId; }, [inSettings, sessionId]);

  /*
   * Settling, archiving or waking a conversation takes its row away, and the
   * keyboard with it. When that leaves focus nowhere, it goes to the row now
   * in that place. A row that only moved, as when its agent finishes, keeps it.
   */
  const heldRow = useRef<{ row: HTMLElement; index: number; shelf?: string }>(undefined);
  const shelfById = (id: string | undefined) => { const session = sessions.find((item) => item.id === id && item.state === "active"); return session && threadShelf(session); };
  const holdRow = (event: FocusEvent<HTMLElement>) => {
    const row = event.target.closest<HTMLElement>("[data-thread-item]");
    heldRow.current = row ? { row, index: threadRows().indexOf(row), shelf: shelfById(row.dataset.threadId) } : undefined;
  };
  useLayoutEffect(() => {
    const held = heldRow.current;
    if (!held) return;
    const rows = threadRows();
    const adrift = !document.activeElement || document.activeElement === document.body;
    if (held.row.isConnected) {
      held.index = rows.indexOf(held.row);
      // Only the button pressed is gone.
      if (adrift) held.row.focus({ preventScroll: true });
      return;
    }
    heldRow.current = undefined;
    if (!adrift) return;
    const { threadId, threadScope } = held.row.dataset;
    const moved = shelfById(threadId) === held.shelf ? rows.find((row) => row.dataset.threadId === threadId && row.dataset.threadScope === threadScope) : undefined;
    (moved ?? rows[Math.min(held.index, rows.length - 1)])?.focus({ preventScroll: true });
  });

  /* The order ⌃Tab and ⌘1–9 walk is the one on screen, read after each draw. */
  useLayoutEffect(() => {
    const list = sidebarRef.current?.querySelector(".sidebar-scroll");
    if (view !== "settings" && list) publishSidebarOrder(readSidebarOrder(list));
  });
  const jumpHintsHeld = useJumpHintsHeld(view !== "settings" && !sidebarCollapsed);
  /* Numbers for the rows ⌘1–⌘9 open, from the order the last draw published. */
  const jumpLabels = useMemo(() => {
    if (!jumpHintsHeld || document.activeElement?.closest(".agent-model-picker")) return undefined;
    const labels = new Map<string, string>();
    readSidebarOrder(sidebarRef.current?.querySelector(".sidebar-scroll") ?? document.createDocumentFragment()).slice(0, 9).forEach((id, index) => {
      const label = shortcutLabel(`${JUMP_COMMAND_PREFIX}${index + 1}`, keyBindings);
      if (label) labels.set(id, label);
    });
    return labels;
  }, [jumpHintsHeld, keyBindings]);

  /*
   * Search reads like a list: arrows move a highlight through the matching
   * threads and then the messages whose text matched, Enter opens it, Escape
   * clears. A message opens its thread with find on the words.
   */
  const messageSearch = useMessageSearch(api, needle, tagFilter.length === 0, { projectIds: scoped ? scopedProjects.map((project) => project.id) : undefined });
  const activeIds = useMemo(() => new Set(visibleSessions.filter((item) => item.state === "active").map((item) => item.id)), [visibleSessions]);
  const messageHits = messageSearch.messages.filter((hit) => activeIds.has(hit.sessionId)).slice(0, 20);
  /* The list says nothing matched only once the message search has found nothing either. */
  const messagesMatch = messageSearch.active && (messageHits.length > 0 || messageSearch.pending);
  const [searchHighlight, setSearchHighlight] = useState<string>();
  /* The keyboard stays in the field, so a screen reader is told which result the arrows are on. */
  const [highlightSpoken, setHighlightSpoken] = useState("");
  useEffect(() => { setSearchHighlight(undefined); setHighlightSpoken(""); }, [query, projectFilter]);
  /* Seen in the list and announced; both wait for the message search, which may still find something. */
  const nothingFound = !ready || !searching || messagesMatch ? undefined
    : grouping === "project" ? filteredProjects.length ? undefined : tagFilter.length ? NO_MATCH : `No project matches “${needle}”.`
    : projects.length > 0 && !(grouping === "status" ? statusGroups : grouping === "recent" ? recentThreads : tagGroups).length ? NO_MATCH : undefined;
  function openSearchResult(key: string) {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (kind === "message") {
      const hit = messageHits.find((item) => item.id === id);
      if (hit) findInThread(hit.projectId, hit.sessionId, hit.match ?? needle, hit.id);
      return;
    }
    const target = sessions.find((item) => item.id === id);
    if (!target) return;
    setProjectId(target.projectId, target.id);
    setView("chat");
  }
  function onSearchKey(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (composing(event)) return;
    if (event.key === "Escape") {
      if (!query) return;
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
      return;
    }
    if (!searching || !["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
    const list = sidebarRef.current?.querySelector(".sidebar-scroll");
    const results = [...(list ? readSidebarOrder(list) : []).map((id) => `thread:${id}`), ...messageHits.map((hit) => `message:${hit.id}`)];
    if (results.length === 0) return;
    event.preventDefault();
    const index = searchHighlight ? results.indexOf(searchHighlight) : -1;
    if (event.key === "Enter") {
      openSearchResult(results[Math.max(0, index)]!);
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = results[index < 0 ? (step === 1 ? 0 : results.length - 1) : (index + step + results.length) % results.length]!;
    setSearchHighlight(next);
    const [kind, id] = [next.slice(0, next.indexOf(":")), next.slice(next.indexOf(":") + 1)];
    const row = list?.querySelector(kind === "thread" ? `[data-thread-id="${CSS.escape(id)}"]` : `[data-message-hit="${CSS.escape(id)}"]`);
    const hit = kind === "message" ? messageHits.find((item) => item.id === id) : undefined;
    setHighlightSpoken(`${hit ? `Message in ${hit.sessionTitle}: ${hit.excerpt}` : row?.getAttribute("aria-label") ?? ""}, ${results.indexOf(next) + 1} of ${results.length}`);
    requestAnimationFrame(() => row?.scrollIntoView({ block: "nearest" }));
  }

  const { startResize } = usePanelResize(!sidebarCollapsed);

  function renameField(edit: EditState, label: string) {
    return (
      <input
        key={edit.id}
        ref={renameInput}
        autoFocus
        type="text"
        value={edit.value}
        aria-label={label}
        onChange={(event) => setEditing({ ...edit, value: event.target.value })}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => void commitEdit()}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !composing(event)) void commitEdit(true);
          if (event.key === "Escape" && !composing(event)) cancelEdit();
        }}
        onClick={(event) => event.stopPropagation()}
      />
    );
  }

  function renderThread(session: Session, location: "recent" | "waiting" | "project" = "project", label?: string, scope: string = location) {
    const previewId = `${scope}-thread-preview-${session.id}`;
    if (editing?.kind === "session" && editing.id === session.id && editing.scope === scope) return renameField(editing, "Conversation title");
    const kind = kindOf(session);
    const activity = activityOf(session);
    /* Usage and Channels cover the conversation, so its row is not the page being shown there. */
    const active = session.id === sessionId && view === "chat";
    const unread = !active && triage.isUnread(session);
    const shelf = threadShelf(session);
    const recede = !unread && shouldRecedeThread(kind, active);
    const run = latestRuns.get(session.id);
    const startedAt =
      kind === "working" && run && ["running", "queued", "waiting"].includes(run.status)
        ? run.createdAt
        : undefined;
    /* One triage move per row, the one its shelf makes next. Work in flight or
       waiting on a decision is never shelved, so it offers none, and neither
       does a row picked with others: its menu acts on them all. */
    const triageAction = readOnlyPeer || !triage.writable || isPicked(session.id) ? undefined
      : shelf === "snoozed" ? { id: "wake", label: "Wake now", Icon: BellIcon }
      : shelf === "settled" ? { id: "unsettle", label: "Return to active", Icon: UndoIcon }
      : kind === "ready" || kind === "failed" ? { id: "settle", label: "Settle conversation", Icon: CheckIcon }
      : undefined;
    const agentName = session.harnessId ? (harnesses ?? []).find((item) => item.id === session.harnessId)?.name ?? session.harnessId : undefined;
    const wakes = shelf === "snoozed" && session.snoozedUntil ? session.snoozedUntil : undefined;
    const asking = kind === "approval" && askingRuns.has(run?.id ?? "");
    /* In Recent a conversation is one quiet line led by its project's mark, or a full account of what it waits for. */
    const waiting = location === "waiting";
    const quiet = location === "recent";
    const wants = waiting ? waitingRequest(requestsFor(approvals, projectRuns, session.id)) : undefined;
    const place = wants && requestPlace(session, projects.find((item) => item.id === session.projectId), api.homeDir);
    const summary = wants && !wants.question ? summarizeRequest(wants.request, place) : undefined;
    const risks = wants && !wants.question ? requestRisks(wants.request, place) : [];
    const lead = summary && requestLead(summary);
    const projectMark = <ProjectMark name={projectNames.get(session.projectId) ?? ""} image={projectIcons.get(session.projectId)} />;
    const pullRequest = session.workspaceMode === "worktree" ? pullRequestBadge(session.pullRequest)?.title : undefined;
    /* The marks at the row's end give way to its actions on hover, so what they stand for is said here. */
    const unsent = !active && hasPromptDraft(localStorage, session.projectId, session.id);
    const facts = [
      agentName,
      session.paused ? "Paused: its work is saved and its processes are stopped"
        : kind === "working" ? "Working"
        : kind === "approval" ? asking ? "Asked you a question" : "Needs your approval"
        : kind === "failed" ? ["Failed", quiet && failureReason(run)].filter(Boolean).join(": ")
        : wakes ? `Wakes ${formatWakeTime(wakes, new Date(), settings?.timeFormat)}` : undefined,
      unread ? "Unread" : undefined,
      unsent ? "Holds an unsent message" : undefined,
      session.pinned ? "Pinned" : undefined,
      wants?.question ?? (summary && [summary.verb, summary.code ?? summary.noun].join(" ")),
      ...risks,
      quiet && session.automationId ? "Started by an automation" : undefined,
      session.workspaceMode === "worktree" ? session.worktreeBranch ? `Own worktree on ${session.worktreeBranch}` : "Own worktree" : undefined,
      session.muted ? "Muted" : undefined,
      pullRequest,
    ].filter((fact): fact is string => Boolean(fact));
    /* One slot: news first, else the pin, else the worktree mark. The preview names whatever it leaves out,
       and a pinned row with news shows its Unpin button on hover or focus. */
    const slot = (
        <span className="row-slot">
          {unread && !waiting ? <span className="thread-unread-dot" aria-hidden /> : null}
          {session.pinned ? readOnlyPeer ? unread ? null : <PinIcon size={12} /> : (
            <button type="button" className="thread-pin" aria-label="Unpin conversation" title="Unpin conversation"
              onClick={(event) => { event.stopPropagation(); void pinSession(session.id, false); }}>
              <PinIcon size={12} /><PinOffIcon size={12} />
            </button>
          ) : session.muted && !unread && !quiet && !waiting ? (
            <span className="thread-worktree" title="Muted. Only a decision it waits for is announced."><BellOffIcon size={12} /></span>
          ) : session.workspaceMode === "worktree" && !unread && !quiet && !waiting ? (
            <span className="thread-worktree" aria-hidden><GitBranchIcon size={12} /></span>
          ) : null}
        </span>
    );
    const state = <>
          {session.paused ? (
            <span className="thread-status paused"><PauseIcon size={12} />Paused</span>
          ) : kind === "working" ? (
            <span className="thread-status working">
              Working
              {startedAt ? <RunElapsed startedAt={startedAt} className="thread-duration" format={formatWorkingDurationLabel} /> : null}
            </span>
          ) : kind === "approval" ? (
            asking ? <span className="thread-status approval"><MessageSquareIcon size={12} />Question</span>
              : <span className="thread-status approval"><ShieldIcon size={12} />Approval</span>
          ) : kind === "failed" ? (
            <span className="thread-status failed"><AlertTriangleIcon size={12} />Failed</span>
          ) : wakes ? (
            <span className="thread-wake">{formatWakeTime(wakes, new Date(), settings?.timeFormat, true)}</span>
          ) : (
            <span className="thread-time">{unsent ? <PencilIcon size={12} /> : null}<RelativeTime at={activity} /></span>
          )}
    </>;
    const jump = jumpLabels?.has(session.id) ? <kbd className="thread-jump-hint" aria-hidden>{jumpLabels.get(session.id)}</kbd> : null;
    const titleLine = <span className="thread-title-line"><span className="truncate">{label ?? session.title}</span><ThreadTemporaryMark session={session} /></span>;
    /* Which coding agent this conversation runs, as its mark. */
    const agentMark = session.harnessId && agentName ? (
      <span className="thread-agent">
        <AgentGlyph id={session.harnessId} name={agentName} size={waiting ? 14 : 12} />
      </span>
    ) : null;
    return (
      <SidebarThreadPreview key={session.id} id={previewId} title={session.title} detail={facts}
        project={projectNames.get(session.projectId)} updatedAt={activity} disabled={sidebarCollapsed || Boolean(menu) || Boolean(editing) || (waiting && !active)}>
      <div
        role="button"
        tabIndex={0}
        data-thread-item
        data-thread-id={session.id}
        data-thread-scope={scope}
        data-menu-open={menu?.kind === "session" && menu.id === session.id && menu.scope === scope ? "true" : undefined}
        /* The row is a button made of divs, so it has no name of its own —
           every conversation in the sidebar read as an unnamed control. */
        /* The name carries what the dot and the status word show: a screen reader hears "needs your approval", not just "unread". */
        aria-label={[session.title, THREAD_KIND_SPOKEN[kind], unread ? "unread" : "", picked.ids.includes(session.id) ? "selected" : "", shelf === "snoozed" && session.snoozedUntil ? `snoozed until ${formatWakeTime(session.snoozedUntil, new Date(), settings?.timeFormat)}` : ""].filter(Boolean).join(", ")}
        aria-current={active ? "page" : undefined}
        aria-describedby={previewId}
        /* Read when the row takes focus, before the preview it refers to has opened. */
        aria-description={facts.join(", ") || undefined}
        className={`thread-row ${waiting ? "thread-ask" : quiet ? "thread-quiet" : ""} ${active ? "active" : ""} ${recede ? "recede" : ""} ${unread ? "unread" : ""}${picked.ids.includes(session.id) ? " picked" : ""}${folderDrop.threadId === session.id ? " file-drop-target" : ""}${searchHighlight === `thread:${session.id}` ? " search-highlight" : ""}`}
        data-actions={triageAction ? 2 : 1}
        draggable={location === "project" && grouping === "project" && Boolean(session.pinned)}
        onDragStart={(event) => {
          if (grouping !== "project" || !session.pinned) return;
          setDraggedPinnedId(session.id);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", session.id);
        }}
        onDragEnd={() => setDraggedPinnedId(undefined)}
        onDragOver={(event) => {
          if (location !== "project" || grouping !== "project" || !session.pinned || !draggedPinnedId || draggedPinnedId === session.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={(event) => {
          if (location !== "project" || grouping !== "project" || !session.pinned) return;
          event.preventDefault();
          const sourceId = draggedPinnedId || event.dataTransfer.getData("text/plain");
          if (!sourceId || sourceId === session.id) return;
          setDraggedPinnedId(undefined);
          void movePinnedSession(session.projectId, sourceId, session.id);
        }}
        onClick={(event) => openThread(session, event)}
        onDoubleClick={(event) => {
          if (readOnlyPeer || openedLate.current || event.metaKey || event.ctrlKey || event.shiftKey || (event.target instanceof Element && event.target.closest("button"))) return;
          event.preventDefault();
          renameThread(session, scope);
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setPicked(NO_THREADS);
            setProjectId(session.projectId, session.id);
            setView("chat");
          }
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && !event.metaKey && !event.altKey && !event.ctrlKey && (!event.shiftKey || canPick)) {
            const rows = threadRows();
            const at = rows.indexOf(event.currentTarget);
            const next = event.key === "Home" ? rows[0] : event.key === "End" ? rows.at(-1) : rows[at + (event.key === "ArrowDown" ? 1 : -1)];
            event.preventDefault();
            next?.focus();
            const reached = next?.dataset.threadId;
            if (event.shiftKey && reached) setPicked((current) => extendThreads(current.ids.length ? current : { ids: [], anchor: session.id }, rowsShown(), reached));
          }
          if (event.key === "F2" && !readOnlyPeer) {
            event.preventDefault();
            renameThread(session, scope);
          }
        }}
        onContextMenu={(event) => void openActions(event, "session", session.id)}
      >
        {waiting ? <>
          <span className="thread-ask-top">
            <span className="thread-title">{titleLine}</span>
            {session.pinned && slot}
            <span className="thread-meta"><span className="thread-time"><RelativeTime at={wants?.request.createdAt ?? activity} /></span>{jump}</span>
          </span>
          {risks.length > 0 && <span className="thread-ask-risk"><AlertTriangleIcon size={12} />{risks.join(" · ")}</span>}
          <span className={`thread-ask-text${wants?.question ? " question" : ""}`}>
            {wants?.question ? <VisibleText text={wants.question} />
              : summary ? <>{summary.verb} {lead?.code ? <code dir="ltr"><RowText text={lead.code} /></code> : summary.noun}</>
              : asking ? "Asked you a question" : "Needs your approval"}
          </span>
          {lead && lead.more > 0 && <span className="thread-ask-rest">and {lead.more} more {lead.more === 1 ? "line" : "lines"}</span>}
          <span className="thread-ask-foot">{projectMark}<span className="thread-project">{projectNames.get(session.projectId)}</span>
            {wants && wants.more > 0 && <span className="thread-ask-more">{wants.more} more</span>}{agentMark}</span>
        </> : quiet ? <>
          <span className="thread-quiet-mark">{projectMark}</span>
          <span className="thread-title">{titleLine}</span>
          <span className="thread-meta"><ThreadPullRequestMark session={session} />{(session.pinned || unread) && slot}{agentMark}{state}{jump}</span>
        </> : <>
          {slot}
          <span className="thread-title">
            {titleLine}
            {grouping !== "project" && <small className="thread-project">{projectNames.get(session.projectId)}</small>}
            <AutomationChip session={session} />
          </span>
          {/* The agent's mark comes ahead of the age, so ages line up. */}
          <span className="thread-meta"><ThreadPullRequestMark session={session} />{agentMark}{state}{jump}</span>
        </>}
        <span className="thread-quick-actions">
        {triageAction && <button type="button" className="thread-quick-action" aria-label={triageAction.label} title={triageAction.label}
          onClick={(event) => { event.stopPropagation(); sessionActions.run(session, triageAction.id); }}><triageAction.Icon size={14} /></button>}
        <button
          type="button"
          className="thread-more"
          aria-label="Conversation actions"
          aria-haspopup="menu"
          aria-expanded={menu?.kind === "session" && menu.id === session.id && menu.scope === scope}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => void openActions(event, "session", session.id)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") void openActions(event, "session", session.id);
          }}
        >
          <MoreHorizontalIcon size={14} />
        </button>
        </span>
      </div>
      </SidebarThreadPreview>
    );
  }

  /*
   * A comparison is one row: its prompt, its agents and where it stands, with
   * Compare beside it. Its candidates open under it, and it starts open when
   * the thread on screen is one of them.
   */
  function renderEntry(entry: SidebarEntry, location: "recent" | "project" = "project") {
    if (entry.kind === "thread") return renderThread(entry.session, location);
    const { group, sessions: members } = entry;
    const holdsActive = members.some((member) => member.id === sessionId);
    const expanded = openComparisons.get(group.id) ?? members.some((member) => keptIds.includes(member.id));
    const toggle = () => setOpenComparisons((current) => new Map(current).set(group.id, !expanded));
    const agentName = (member: Session) => (harnesses ?? []).find((item) => item.id === member.harnessId)?.name ?? member.harnessId ?? "agent";
    const status = comparisonStatus(group, members, latestRuns, agentName);
    const prompt = ownWords(group.prompt).split("\n").find((line) => line.trim())?.trim() || "Comparison";
    return (
      <div key={`group-${group.id}`} className="thread-group" role="group" aria-label={`Comparison: ${prompt}`}>
        <div
          role="button"
          tabIndex={0}
          className={`thread-row thread-group-row${holdsActive && !expanded ? " active" : ""}`}
          aria-expanded={expanded}
          aria-label={`${prompt}, ${status}`}
          onClick={toggle}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
          }}
        >
          <span className="row-slot" aria-hidden>{expanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}</span>
          <span className="thread-title">
            <span className="truncate">{prompt}</span>
            <small className="thread-group-status">{status}</small>
          </span>
          <span className="thread-meta">
            <span className="thread-group-agents" aria-hidden>
              {members.slice(0, 4).map((member) => <AgentGlyph key={member.id} id={member.harnessId} name={agentName(member)} size={12} />)}
            </span>
          </span>
          <span className="thread-quick-actions">
            <button type="button" className="thread-quick-action" aria-label="Compare candidates" title="Compare candidates"
              onClick={(event) => { event.stopPropagation(); bestOfN.openCompare(group); }}><CompareIcon size={14} /></button>
          </span>
        </div>
        {expanded && <div className="thread-group-members">{/* Under its prompt, a candidate is named by its agent and model. */}{members.map((member) => renderThread(member, "project", member.title.split(" · ").at(-1)))}</div>}
      </div>
    );
  }

  /** A project and its conversations. In the flat list it is the row alone: a way to start there or change it. */
  function renderProject(item: (typeof projects)[number], flat = false) {
  const threads = sessionsFor(item.id);
  const foldKey = `project:${item.id}`;
  const isOpen = flat ? false : searching ? searchFolds.get(foldKey) ?? (threads.length > 0 || item.id === projectId) : !collapsed.has(item.id);
  const limit = restLimit[item.id] ?? SETTLED_THREAD_PREVIEW;
  const groups = splitProjectThreads(threads, kindOf, activityOf, searching ? threads.length : limit, threads.filter((thread) => keptIds.includes(thread.id)));
  const liveKind = resolveProjectThreadKind(threads.map(kindOf), threads.some(isNews));
  const renamable = !readOnlyPeer && item.name !== "Inbox";
  const conversationCount = threadsByProject.get(item.id)?.length ?? 0;
  const dropsHere = projectDropTarget === item.id && Boolean(draggedProjectId) && draggedProjectId !== item.id;
  /* It takes this project's place, so one dragged down lands under this project and all it lists. */
  const dropsBelow = dropsHere && projects.findIndex((project) => project.id === draggedProjectId) < projects.findIndex((project) => project.id === item.id);
  return (
    <div key={item.id} className={`project-block${dropsBelow ? " project-drop-below" : ""}`}>
      {editing?.kind === "project" && editing.id === item.id ? renameField(editing, "Project name") : (
        <SidebarThreadPreview id={`project-preview-${item.id}`} title={item.name}
          project={`${conversationCount} ${conversationCount === 1 ? "conversation" : "conversations"}`}
          detail={item.workingDirectory} disabled={sidebarCollapsed || Boolean(menu) || Boolean(editing)}>
        <div
          role="button"
          tabIndex={0}
          className={`project-row ${item.id === projectId ? "active" : ""}${dropsHere && !dropsBelow ? " project-drop-target" : ""}`}
          draggable={canReorderProjects}
          onDragStart={(event) => {
            if (!canReorderProjects) return;
            setDraggedProjectId(item.id);
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-capsule-project", item.id);
          }}
          onDragEnd={() => { setDraggedProjectId(undefined); setProjectDropTarget(undefined); }}
          onDragOver={(event) => {
            if (!draggedProjectId || !Array.from(event.dataTransfer.types).includes("application/x-capsule-project")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setProjectDropTarget(item.id);
          }}
          onDrop={(event) => {
            const sourceId = event.dataTransfer.getData("application/x-capsule-project");
            if (!sourceId) return;
            event.preventDefault();
            event.stopPropagation();
            setDraggedProjectId(undefined);
            setProjectDropTarget(undefined);
            void moveProject(sourceId, item.id);
          }}
          aria-describedby={`project-preview-${item.id}`}
          data-menu-open={menu?.kind === "project" && menu.id === item.id ? "true" : undefined}
          data-project-id={item.id}
          /* Folded, the name also carries what the row shows: a turn inside that needs you. */
          aria-label={!isOpen && liveKind ? `${item.name}, ${THREAD_KIND_SPOKEN[liveKind]}` : item.name}
          onClick={() => openProject(item.id)}
          onDoubleClick={(event) => {
            if (!renamable || (event.target instanceof Element && event.target.closest("button"))) return;
            setEditing({ kind: "project", id: item.id, value: item.name, scope: "project" });
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openProject(item.id);
            }
            if (event.key === "F2" && renamable) {
              event.preventDefault();
              setEditing({ kind: "project", id: item.id, value: item.name, scope: "project" });
            }
          }}
          onContextMenu={(event) => void openActions(event, "project", item.id)}
        >
          {flat ? <span /> : <button
            type="button"
            className="project-toggle"
            aria-label={isOpen ? "Collapse project" : "Expand project"}
            aria-expanded={isOpen}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toggleFold(foldKey, isOpen, () => setCollapsed((current) => toggled(current, item.id)));
            }}
          >
            {isOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          </button>}
          <span className="row-slot project-icon">
            <ProjectMark name={item.name} image={item.iconDataUrl} />
          </span>
          <span className="truncate">{item.name}</span>
          {/* Folded, the row still says what it hides: a turn that needs you, and how many conversations. */}
          <span className="thread-meta">
            {!isOpen && liveKind === "unread" ? <span className="thread-unread-dot" aria-hidden />
            : !isOpen && liveKind ? (
              <span className={`thread-status ${liveKind === "working" ? "working" : liveKind === "approval" ? "approval" : "failed"}`}>
                {liveKind === "working" ? "Working" : liveKind === "approval" ? "Needs you" : "Failed"}
              </span>
            ) : null}
            {!isOpen && threads.length > 0 ? (
              <span className="project-hidden-count" title={`${threads.length} ${threads.length === 1 ? "conversation" : "conversations"}`}>{threads.length}</span>
            ) : null}
          </span>
          <span className="project-actions">
          {item.workingDirectory && item.name !== "Inbox" && api.isDesktop !== false ? <ProjectPullRequests projectId={item.id} projectName={item.name} /> : null}
          {!readOnlyPeer && <button
            type="button"
            className="thread-more project-new"
            aria-label={`New conversation in ${item.name}`}
            title={`New conversation in ${item.name}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              unfoldProject(item.id);
              void createTask(item.id);
            }}
          >
            <SquarePenIcon size={14} />
          </button>}
          <button
            type="button"
            className="thread-more"
            aria-label="Project actions"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === "project" && menu.id === item.id}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => void openActions(event, "project", item.id)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") void openActions(event, "project", item.id);
            }}
          >
            <MoreHorizontalIcon size={14} />
          </button>
          </span>
        </div>
        </SidebarThreadPreview>
      )}
      {isOpen && (
        <div className="session-list">
          {threads.length === 0 ? (
            <div className="sidebar-empty">No conversations yet</div>
          ) : (
            <>
              {groups.pinned.length > 0 && <div className="session-label">Pinned</div>}
              {foldComparisons([groups.pinned, groups.live, groups.rest], bestOfN.groups, threads).map((entries) => entries.map((entry) => renderEntry(entry)))}
              {groups.hidden > 0 && (
                <ShowMore
                  label={`Show ${groups.nextReveal} more`}
                  unread={groups.folded.filter(isNews).length}
                  title={`${groups.hidden} hidden`}
                  onClick={() =>
                    setRestLimit((current) => ({
                      ...current,
                      [item.id]: (current[item.id] ?? SETTLED_THREAD_PREVIEW) + SETTLED_THREAD_PREVIEW,
                    }))
                  }
                />
              )}
              {!searching && limit > SETTLED_THREAD_PREVIEW && <button type="button" className="show-more"
                onClick={() => setRestLimit((current) => ({ ...current, [item.id]: SETTLED_THREAD_PREVIEW }))}>Show fewer</button>}
              {([["snoozed", "Snoozed", groups.shelvedSnoozed], ["settled", "Settled", groups.shelvedSettled]] as const).map(([shelfId, label, shelved]) => {
                if (shelved.length === 0) return null;
                const key = `${item.id}:${shelfId}`;
                const open = isUnfolded(`shelf:${key}`, openShelves.has(key));
                const shown = open ? shelved : shelved.filter((thread) => keptIds.includes(thread.id));
                return <Fragment key={shelfId}>
                  <button type="button" className="sidebar-shelf-toggle" aria-expanded={open} onClick={() => toggleFold(`shelf:${key}`, open, () => toggleShelf(key))}>
                    {label}<span className="shelf-count">{shelved.length}</span>
                    <ChevronDownIcon size={12} />
                  </button>
                  {shown.map((thread) => renderThread(thread))}
                </Fragment>;
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
  }

  /*
   * Settings takes over the sidebar rather than opening a second nav column
   * inside the panel. Ten sections is more than anyone keeps in their head, so
   * the nav doubles as a way in by name, and a result names the section it
   * lives in — knowing where a setting is is half the answer.
   */
  if (view === "settings") {
    const results = searchSettings(settingsQuery, undefined, modifiedKeys(config));
    const searching = settingsQuery.trim().length >= 2;
    return (
      <aside {...focusProps} className="sidebar" data-testid="app-sidebar">
        <div className="sidebar-header">
          <SidebarToggle />
          <span className="brand">Capsule</span>
        </div>
        <div className="sidebar-toolbar">
          <label className="sidebar-search">
            <SearchIcon size={14} />
            <input
              type="search"
              placeholder="Search settings"
              aria-label="Search settings"
              value={settingsQuery}
              onChange={(event) => setSettingsQuery(event.target.value)}
              onKeyDown={(event) => {
                const results = sidebarRef.current?.querySelectorAll<HTMLButtonElement>(".settings-nav button");
                if (event.key === "ArrowDown") { event.preventDefault(); results?.[0]?.focus(); }
                else if (event.key === "Enter" && searching && !event.nativeEvent.isComposing) { event.preventDefault(); results?.[0]?.click(); }
              }}
            />
            {settingsQuery ? (
              <button
                type="button"
                className="icon-btn search-clear"
                aria-label="Clear search"
                onClick={() => setSettingsQuery("")}
              >
                <XIcon size={12} />
              </button>
            ) : null}
          </label>
        </div>
        <div className="sidebar-scroll">
          <nav className="settings-nav" aria-label="Settings sections" onKeyDown={(event) => moveInList(event, event.currentTarget)}>
            {searching ? (
              results.length === 0 ? (
                <p className="sidebar-empty">{isModifiedQuery(settingsQuery) ? "No settings file sets any of these." : "No setting matches that."}</p>
              ) : (
                results.map((result) => (
                  <button
                    key={`${result.section}:${result.title}`}
                    type="button"
                    className="settings-result"
                    onClick={() => {
                      revealSetting(result.title);
                      setSettingsTab(result.section);
                      setSettingsQuery("");
                    }}
                  >
                    <span className="truncate">{result.title}</span>
                    <span className="settings-result-section">{result.sectionLabel}</span>
                  </button>
                ))
              )
            ) : (
              SETTINGS_TABS.map((item) => (
                <Fragment key={item.id}>
                  {item.group ? <h3 className="settings-nav-group">{item.group}</h3> : null}
                  <button
                    type="button"
                    className={settingsTab === item.id ? "active" : ""}
                    aria-current={settingsTab === item.id ? "page" : undefined}
                    onClick={() => setSettingsTab(item.id)}
                  >
                    <item.icon size={14} />
                    {item.label}
                    {item.id === "diagnostics" && config?.problemCount ? (
                      <span className="settings-nav-count" title="Customization problems">{config.problemCount}</span>
                    ) : null}
                  </button>
                </Fragment>
              ))
            )}
          </nav>
        </div>
        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-text-btn"
            onClick={() => setView("chat")}
          >
            <span className="inline-icon">
              <span className="rotate-180" aria-hidden>
                <ChevronRightIcon size={14} />
              </span>
              Back
            </span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside {...focusProps} {...folderDrop.handlers} className={`sidebar${folderDrop.over ? " folder-drop-over" : ""}`} data-testid="app-sidebar">
      {folderDrop.over && <div className="sidebar-drop-hint" aria-hidden><FolderPlusIcon size={16} />Drop files on a conversation, or a folder to add a project</div>}
      <div className="sidebar-header">
        <SidebarToggle />
        <span className="brand">Capsule</span>
        <span className="sidebar-history">
          <button type="button" className="icon-btn" title={withShortcut("Back", "history-back", keyBindings)} aria-label="Back" disabled={!canGoBack} onClick={goBack}><ArrowLeftIcon size={14} /></button>
          <button type="button" className="icon-btn" title={withShortcut("Forward", "history-forward", keyBindings)} aria-label="Forward" disabled={!canGoForward} onClick={goForward}><ArrowRightIcon size={14} /></button>
        </span>
      </div>
      <div className="sidebar-toolbar">
        <label className="sidebar-search">
          <SearchIcon size={14} />
          <input
            type="search"
            placeholder="Search"
            value={query}
            aria-label="Search conversations"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onSearchKey}
          />
          {query ? (
            <button
              type="button"
              className="icon-btn search-clear"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <XIcon size={12} />
            </button>
          ) : null}
        </label>
        {/* One row: the list's way in, how it is grouped, and the two things that add to it. */}
        {ready && projects.length > 0 && <MenuSelect ariaLabel="Group conversations" iconOnly icon={<ListIcon size={16} />}
          value={view === "board" ? "board" : grouping}
          options={[{ id: "recent", label: "Recent" }, { id: "project", label: "By project" }, { id: "status", label: "By status" }, { id: "tag", label: "By tag", detail: "Your tags, across projects" },
            { id: "board", label: "Board", detail: "Cards in status columns, in the main area" },
            ...(projects.length > 1 ? [{ id: "filter-projects", label: "Filter projects…", group: "Sidebar" }] : [])]}
          onChange={(value) => {
            if (value === "filter-projects") { setFilterOpen(true); return; }
            if (value === "board") { setView("board"); return; }
            changeGrouping(value);
            if (view === "board") setView("chat");
          }} />}
        {!readOnlyPeer && <button type="button" className="icon-btn" title="Add project" aria-label="Add project" onClick={() => setAddProjectOpen(true)}>
          <FolderPlusIcon size={16} />
        </button>}
        <NewConversationButton onNew={() => {
          if (projectId) unfoldProject(projectId);
          void createTask();
        }} />
      </div>
      {ready && projects.length > 1 && (filterOpen ?
        <SidebarProjectFilter projects={projects} selected={projectFilter} onChange={setProjectFilter}
          onClose={(restoreFocus) => {
            setFilterOpen(false);
            if (restoreFocus) focusGroupMenu();
          }} /> :
        scoped && <ProjectFilterSummary projects={scopedProjects} onOpen={() => setFilterOpen(true)}
          onClear={() => { setProjectFilter(new Set()); focusGroupMenu(); }} />)}
      <div className="sidebar-scroll" onScroll={(event) => { listTop.current = event.currentTarget.scrollTop; }}
        onFocus={holdRow} onBlur={() => { heldRow.current = undefined; }}>
        {/* Loading, empty and "your search found nothing" are three different
            things, and a bare label in the corner said none of them. */}
        {!ready ? (
          <div className="sidebar-loading" aria-label="Loading projects">
            <span className="skeleton skeleton-line medium" />
            <span className="skeleton skeleton-line short" />
            <span className="skeleton skeleton-line medium" />
          </div>
        ) : grouping === "project" && filteredProjects.length === 0 && searching ? nothingFound ? <div className="sidebar-empty">{nothingFound}</div> : null : (
          <SetupChecklist fallback={projects.length === 0 ? (
            <div className="sidebar-onboarding">
              <p>No projects yet</p>
              <button type="button" className="chip" onClick={() => setAddProjectOpen(true)}>
                <PlusIcon size={12} /> Add project
              </button>
            </div>
          ) : null} />
        )}
        {grouping === "status" ? <>
          {statusGroups.map((group) => {
            const foldKey = `status:${group.id}`;
            const expanded = isUnfolded(foldKey, expandedGroups.has(group.id));
            const visible = visibleStatusThreads(group, expanded, ...keptIds);
            const hidden = group.threads.length - visible.length;
            const toggle = () => toggleFold(foldKey, expanded, () => setExpandedGroups((current) => toggled(current, group.id)));
            return <section className="sidebar-status-group" key={group.id} aria-label={group.label}>
              {SHELF_GROUPS.has(group.id) ? <button type="button" className="sidebar-shelf-toggle" aria-expanded={expanded} onClick={toggle}>
                {group.label}<span className="shelf-count">{group.threads.length}</span><ChevronDownIcon size={12} />
              </button> : <h3 className="session-label">{group.label}<span>{group.threads.length}</span></h3>}
              {visible.map((session) => renderThread(session))}
              {SHELF_GROUPS.has(group.id) ? null : hidden > 0 || (expanded && group.threads.length > STATUS_THREAD_PREVIEW) ? <ShowMore label={hidden > 0 ? `Show ${hidden} more` : "Show fewer"} unread={unreadBeyond(group.threads, visible)} onClick={toggle} /> : null}
            </section>;
          })}
          {ready && projects.length > 0 && statusGroups.length === 0 && !messagesMatch && (nothingFound ? <div className="sidebar-empty">{nothingFound}</div> : <NoConversations onNew={readOnlyPeer ? undefined : () => void createTask()} />)}
        </> : grouping === "recent" ? <section className="sidebar-recents" aria-label="Recent conversations">
          {/* The open thread stays listed past the cut, as it does under a project. */}
          {recentWaiting.length > 0 && <section className="sidebar-waiting" aria-label="Waiting on you">
            <h3>Waiting on you<span>{recentWaiting.length}</span></h3>
            {/* The open one keeps its full row: shortening it would move the rest of the list under the pointer. */
              recentWaiting.map((thread) => renderThread(thread, "waiting"))}
          </section>}
          {foldComparisons([previewThreads(recentQuiet, recentLimit, ...keptIds)], bestOfN.groups, recentActive).map((entries) => entries.map((entry) => renderEntry(entry, "recent")))}
          {recentQuiet.length > recentLimit && <ShowMore label="Show more" unread={unreadBeyond(recentQuiet, previewThreads(recentQuiet, recentLimit, ...keptIds))} onClick={() => setRecentLimit((limit) => limit + 20)} />}
          {recentLimit > 20 && <button type="button" className="show-more" onClick={() => setRecentLimit(20)}>Show fewer</button>}
          {ready && projects.length > 0 && recentThreads.length === 0 && !messagesMatch && (nothingFound ? <div className="sidebar-empty">{nothingFound}</div> : <NoConversations onNew={readOnlyPeer ? undefined : () => void createTask()} />)}
          {ready && <div className="sidebar-shelves">
            {([["snoozed", "Snoozed"], ["settled", "Settled"]] as const).map(([shelfId, label]) => {
              const shelved = recentThreads.filter((thread) => shelfOf(thread) === shelfId);
              if (shelved.length === 0) return null;
              const key = `recent:${shelfId}`;
              const open = isUnfolded(`shelf:${key}`, openShelves.has(key));
              return <Fragment key={shelfId}>
                <button type="button" className="sidebar-shelf-toggle" aria-expanded={open} onClick={() => toggleFold(`shelf:${key}`, open, () => toggleShelf(key))}>
                  {label}<span className="shelf-count">{shelved.length}</span><ChevronDownIcon size={12} />
                </button>
                {(open ? shelved : shelved.filter((thread) => keptIds.includes(thread.id))).map((thread) => renderThread(thread, "recent"))}
              </Fragment>;
            })}
            {filteredProjects.length > 0 && <>
              <button type="button" className="sidebar-shelf-toggle" aria-expanded={isUnfolded("shelf:projects", openShelves.has("projects"))}
                onClick={() => toggleFold("shelf:projects", isUnfolded("shelf:projects", openShelves.has("projects")), () => toggleShelf("projects"))}>
                Projects<span className="shelf-count">{filteredProjects.length}</span><ChevronDownIcon size={12} />
              </button>
              {isUnfolded("shelf:projects", openShelves.has("projects")) && filteredProjects.map((item) => renderProject(item, true))}
            </>}
          </div>}
        </section> : grouping === "tag" ? <>
          {tagGroups.map((group) => {
            const key = group.tag ?? "";
            const foldKey = `tag:${key}`;
            const expanded = isUnfolded(foldKey, expandedTags.has(key));
            const visible = expanded ? group.threads : previewThreads(group.threads, STATUS_THREAD_PREVIEW, ...keptIds);
            const hidden = group.threads.length - visible.length;
            return <section className="sidebar-status-group sidebar-tag-group" key={key || "untagged"} aria-label={group.tag ? `Tag ${group.tag}` : "No tag"}>
              <h3 className="session-label">{group.tag ? `#${group.tag}` : "No tag"}<span>{group.threads.length}</span></h3>
              {visible.map((session) => renderThread(session, "project", undefined, `tag-${key}`))}
              {hidden > 0 || (expanded && group.threads.length > STATUS_THREAD_PREVIEW) ? <ShowMore label={hidden > 0 ? `Show ${hidden} more` : "Show fewer"} unread={unreadBeyond(group.threads, visible)} onClick={() => toggleFold(foldKey, expanded, () => setExpandedTags((current) => toggled(current, key)))} /> : null}
            </section>;
          })}
          {ready && projects.length > 0 && tagGroups.length === 0 && !messagesMatch && (nothingFound ? <div className="sidebar-empty">{nothingFound}</div> : <NoConversations onNew={readOnlyPeer ? undefined : () => void createTask()} />)}
          {ready && tagGroups.length > 0 && tagGroups.every((group) => !group.tag) && !searching && <div className="sidebar-empty">No tags yet. Add one from a conversation’s menu.</div>}
        </> : filteredProjects.map((item) => renderProject(item))}
        {searching && messageSearch.active && (messageHits.length > 0 || messageSearch.error) ? (
          <section className="sidebar-message-hits" aria-label="Messages" aria-busy={messageSearch.pending}>
            <h3 className="session-label">Messages</h3>
            {messageSearch.error ? (
              <div className="sidebar-empty">
                {messageSearch.error} <button type="button" className="show-more" onClick={messageSearch.retry}>Try again</button>
              </div>
            ) : null}
            {messageHits.map((hit) => (
              <button key={hit.id} type="button" data-message-hit={hit.id}
                className={`sidebar-message-hit${searchHighlight === `message:${hit.id}` ? " search-highlight" : ""}`}
                onClick={() => openSearchResult(`message:${hit.id}`)}>
                <span className="truncate">{hit.sessionTitle}</span>
                <small className="sidebar-message-excerpt">{hit.excerpt}</small>
              </button>
            ))}
          </section>
        ) : null}
        {messageSearch.active && !messageSearch.pending && sessions.some((session) => session.state === "archived") &&
          <p className="sidebar-empty">{`Archived conversations are in the command palette${shortcutLabel("palette", keyBindings) ? `, ${shortcutLabel("palette", keyBindings)}` : ""}.`}</p>}
      </div>
      <div className="sidebar-footer">
        <div className="sidebar-utils">
          <button
            type="button"
            className="icon-btn"
            title={config?.problemCount ? `Settings · ${config.problemCount} customization ${config.problemCount === 1 ? "problem" : "problems"}` : "Settings"}
            aria-label="Settings"
            onClick={() => setView("settings")}
          >
            <SettingsIcon size={16} />
            {config?.problemCount ? <span className="util-badge">{config.problemCount > 9 ? "9+" : config.problemCount}</span> : null}
          </button>
          {LIBRARY.map((item) => {
            const Icon = item.icon;
            const badge = item.id === "channels" ? channelUnread : 0;
            return (
              <button
                key={item.id}
                type="button"
                className={`icon-btn ${view === item.id ? "active" : ""}`}
                title={item.label}
                aria-label={item.label}
                onClick={() => setView(item.id)}
              >
                <Icon size={16} />
                {badge > 0 ? <span className="util-badge">{badge > 9 ? "9+" : badge}</span> : null}
              </button>
            );
          })}
          <span className="grow" />
          {/* Updating replaces the app on the host; a paired device never drives that. Drawn only while there is something to decide. */}
          {/* Agent updates run package managers here; a paired device never drives them either. */}
          {api.isDesktop !== false ? <AgentUpdatesPill /> : null}
          {api.isDesktop !== false ? <UpdateButton /> : null}
        </div>
      </div>
      <div
        className="sidebar-rail"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuenow={sidebarWidth}
        aria-valuemin={SIDEBAR_MIN_WIDTH}
        aria-valuemax={SIDEBAR_MAX_WIDTH}
        tabIndex={0}
        onPointerDown={(event) => {
          /* The drag moves the width itself; saving it re-renders the app, so that waits for the release. */
          const frame = event.currentTarget.closest<HTMLElement>(".app") ?? sidebarRef.current;
          let width = sidebarWidth;
          startResize(event, (delta) => {
            width = clampSidebarWidth(sidebarWidth + delta);
            frame?.style.setProperty("--sidebar-width", `${width}px`);
          }, () => { if (width !== sidebarWidth) setSidebarWidth(width); });
        }}
        onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
        onKeyDown={(event) => {
          const next = event.key === "ArrowLeft" ? sidebarWidth - 16 : event.key === "ArrowRight" ? sidebarWidth + 16
            : event.key === "Home" ? SIDEBAR_MIN_WIDTH : event.key === "End" ? SIDEBAR_MAX_WIDTH : undefined;
          if (next === undefined) return;
          event.preventDefault();
          setSidebarWidth(clampSidebarWidth(next));
        }}
        title="Drag to resize. Double-click to reset."
      />
      {menu ? (
        <ActionMenu
          items={menu.items}
          point={menu.point}
          anchor={menu.anchor}
          keyboard={menu.keyboard}
          onClose={() => setMenu(undefined)}
          onSelect={(action) => runAction(menu.kind, menu.id, action, menu.scope)}
        />
      ) : null}
      {addProjectOpen ? (
        <AddProjectPicker onPick={addProject} onClose={() => setAddProjectOpen(false)} />
      ) : null}
      {newProjectOpen ? <NewProjectDialog onClose={() => setNewProjectOpen(false)} /> : null}
      {cloneOpen ? (
        <CloneRepositoryDialog source={cloneOpen.source} address={cloneOpen.address} onClose={() => setCloneOpen(undefined)} />
      ) : null}
      <span className="sr-only" role="status">{pickedThreads.length ? `${pickedThreads.length} conversations selected` : highlightSpoken || nothingFound}</span>
      <FirstRunHost />
    </aside>
  );
}
