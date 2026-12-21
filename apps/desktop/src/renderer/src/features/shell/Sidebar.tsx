import { ProjectMark } from "./ProjectMark";
import { UpdateButton } from "./UpdateButton";
import { ProjectPullRequests } from "./ProjectPullRequests";
import { gatewayConnectionLabel } from "../../lib/harness";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from "react";
import { usePanelResize } from "../../lib/panel-resize";
import { groupThreadsByTag, hasTags, parseThreadQuery, threadShelf, type Session } from "@capsule/shared";
import { useSessionActions } from "../triage/session-actions";
import { formatWakeTime, useThreadTriage } from "../../lib/thread-triage";
import {
  buildProjectActionMenuItems,
  copyAnchor,
  type ActionMenuItem,
  type MenuAnchor,
} from "../../lib/action-menu";
import { showNativeContextMenu } from "../../lib/bridge";
import { ThreadPullRequestMark, ThreadTemporaryMark } from "../threads/ThreadMarks";
import { NewConversationButton } from "../threads/NewConversationMenu";
import { CHANNEL_PREFS_EVENT, loadChannelPrefs, unreadChannelCount } from "../../lib/channel-prefs";
import {
  compactRelativeTime,
  formatWorkingDurationLabel,
  isWorkingHarnessState,
  latestSidebarRuns,
  indexSidebarThreads,
  groupSidebarThreads,
  readSidebarGrouping,
  SIDEBAR_GROUPING_KEY,
  STATUS_THREAD_PREVIEW,
  visibleStatusThreads,
  SHELF_GROUPS,
  type SidebarGrouping,
  type SidebarStatusGroupId,
  resolveSidebarThreadKind,
  resolveProjectThreadKind,
  SETTLED_THREAD_PREVIEW,
  shouldRecedeThread,
  splitProjectThreads,
  type SidebarThreadKind,
  threadActivityAt,
  readFoldedProjects,
  readShowMore,
  SIDEBAR_FOLDED_KEY,
  SIDEBAR_SHOW_MORE_KEY,
} from "../../lib/sidebar";
import { publishSidebarOrder, readSidebarOrder } from "../../lib/session-cycle";
import { useMessageSearch } from "../../lib/message-search";
import { shortcutLabel, withShortcut } from "../../lib/keybindings";
import { useJumpHintsHeld } from "./useJumpHints";
import { JUMP_COMMAND_PREFIX } from "@capsule/shared";
import { SETTINGS_TABS } from "../settings/SettingsView";
import { isModifiedQuery, searchSettings } from "../settings/settings-search";
import { revealSetting } from "../settings/reveal";
import { modifiedKeys, pendingTrust } from "../../lib/config-view";
import { useWorkspace, type View } from "../../lib/workspace";
import { ActionMenu } from "./ActionMenu";
import { useImportSessions } from "../import/ImportSessions";
import { MenuSelect } from "./MenuSelect";
import { AddProjectPicker, type ProjectSourceId } from "./AddProjectPicker";
import { CloneRepositoryDialog } from "./CloneRepositoryDialog";
import { FirstRunHost } from "../onboarding/FirstRun";
import { AgentUpdatesPill } from "../harness/AgentUpdatesPill";
import { SetupChecklist } from "../onboarding/SetupChecklist";
import { SidebarToggle } from "./SidebarControl";
import { ProjectFilterSummary, SidebarProjectFilter } from "./SidebarProjectFilter";
import { SidebarThreadPreview } from "./SidebarThreadPreview";
import { useFolderDrop } from "./useFolderDrop";
import { formatUserError } from "../../lib/errors";
import { AgentGlyph } from "./AgentGlyph";
import { AutomationChip } from "../automations/AutomationChip";
import {
  BellIcon,
  CheckIcon,
  CpuIcon,
  ListIcon,
  PinOffIcon,
  SquarePenIcon,
  UndoIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  FolderPlusIcon,
  GitBranchIcon,
  HistoryIcon,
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
  SparkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CompareIcon,
  XIcon,
} from "./icons";
import { comparisonStatus, foldComparisons, type SidebarEntry } from "../../lib/best-of-n";
import { useBestOfN } from "../best-of-n/BestOfN";

/*
 * The footer rail, not a full navigation. Seven unlabelled glyphs in a 264px
 * column is a puzzle rather than a menu: the eye cannot tell them apart and
 * nothing says what any of them does.
 *
 * Approvals earns its place because it carries a live badge and is
 * time-sensitive; Usage because it is read often. Harnesses, Skills and
 * History are one keystroke away in the command palette, which already lists
 * all three, so dropping them from the rail costs nothing but the clutter.
 */
const LIBRARY: Array<{ id: View; label: string; icon: typeof CpuIcon }> = [
  { id: "channels", label: "Channels", icon: MessageSquareIcon },
  { id: "approvals", label: "Approvals", icon: ShieldIcon },
  { id: "usage", label: "Usage", icon: ChartIcon },
];

interface MenuState {
  kind: "project" | "session";
  id: string;
  items: ActionMenuItem[];
  point: { x: number; y: number };
  anchor?: MenuAnchor;
  keyboard?: boolean;
  location: "recent" | "project";
}

function WorkingDuration({ startedAt }: { startedAt: string }) {
  const startedMs = Date.parse(startedAt);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (Number.isNaN(startedMs)) return;
    const id = window.setInterval(() => setTick((tick) => tick + 1), 1_000);
    return () => window.clearInterval(id);
  }, [startedMs]);
  if (Number.isNaN(startedMs)) return null;
  return (
    <span className="thread-duration">{formatWorkingDurationLabel(Date.now() - startedMs)}</span>
  );
}

export function Sidebar() {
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
    connected,
    status,
    settings,
    renameProject,
    deleteProject,
    renameSession,
    deleteSession,
    sidebarWidth,
    sidebarCollapsed,
    setSidebarWidth,
    pinSession,
    reorderPinnedSessions,
    regenerateTitle,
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
  const [openComparisons, setOpenComparisons] = useState<Set<string>>(new Set());
  const sessionActions = useSessionActions();
  const folderDrop = useFolderDrop();
  const triage = useThreadTriage();
  const [openShelves, setOpenShelves] = useState<Set<string>>(new Set());
  const toggleShelf = (key: string) => setOpenShelves((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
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
    inert: Boolean(sidebarCollapsed),
    onFocusCapture: () => { focusedInside.current = true; },
    onBlurCapture: (event: FocusEvent<HTMLElement>) => {
      // Setting inert can blur the focused child during the DOM commit, before
      // the layout effect hands focus to the visible titlebar control.
      if (!event.currentTarget.inert && event.relatedTarget && event.relatedTarget !== document.body &&
        !event.currentTarget.contains(event.relatedTarget)) focusedInside.current = false;
    },
  };
  const [editing, setEditing] = useState<{ kind: "project" | "session"; id: string; value: string; location?: "recent" | "project" }>();
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [projectFilter, setProjectFilter] = useState<Set<string>>(() => new Set());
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
  useEffect(() => {
    if (!filterOpen && !scoped && projectFilter.size) setProjectFilter(new Set());
  }, [filterOpen, scoped, projectFilter]);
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
  const [cloneOpen, setCloneOpen] = useState<"git-url" | "github">();
  const [addProjectOpen, setAddProjectOpen] = useState(false);

  /* One entry point, three ways in. */
  function addProject(source: ProjectSourceId) {
    setAddProjectOpen(false);
    if (source === "folder") void createProjectFromFolder();
    else setCloneOpen(source);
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
  const latestRuns = useMemo(() => latestSidebarRuns(projectRuns), [projectRuns]);
  /* Lists sort by the latest turn: a rename, pin or new title never makes a thread look new. */
  const activityOf = (session: Session) => threadActivityAt(session, latestRuns.get(session.id));
  const pendingApprovals = approvals.filter((item) => item.status === "pending").length;
  const askingRuns = useMemo(() => new Set(approvals.filter((item) => item.status === "pending" && item.details?.questions?.length).map((item) => item.runId)), [approvals]);
  const [channelUnread, setChannelUnread] = useState(() => unreadChannelCount(loadChannelPrefs()));
  useEffect(() => {
    const sync = () => setChannelUnread(unreadChannelCount(loadChannelPrefs()));
    window.addEventListener(CHANNEL_PREFS_EVENT, sync);
    return () => window.removeEventListener(CHANNEL_PREFS_EVENT, sync);
  }, []);

  /* `#tag` or `tag:name` in the search keeps only threads with that tag, in every grouping. */
  const threadQuery = useMemo(() => parseThreadQuery(query), [query]);
  const needle = threadQuery.text;
  const tagFilter = threadQuery.tags;
  const searching = Boolean(needle) || tagFilter.length > 0;
  const visibleSessions = useMemo(() => scoped || tagFilter.length ? sessions.filter((session) =>
    (!scoped || projectFilter.has(session.projectId)) && (!tagFilter.length || hasTags(session, tagFilter)),
  ) : sessions, [sessions, scoped, projectFilter, tagFilter]);
  const threadsByProject = useMemo(() => indexSidebarThreads(visibleSessions), [visibleSessions]);
  const projectNames = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);
  const canReorderProjects = grouping === "project" && !scoped && !searching && api.isDesktop !== false && projects.length > 1;
  /* Recent is a way of grouping the one list, not a second copy of it under the projects. */
  const recentThreads = useMemo(() => grouping === "recent" ? [...threadsByProject.values()].flat()
    .filter((thread) => projectNames.has(thread.projectId) && threadShelf(thread) !== "snoozed" && (!needle || thread.title.toLowerCase().includes(needle)))
    .sort((left, right) => activityOf(right).localeCompare(activityOf(left))) : [], [grouping, threadsByProject, projectNames, needle, latestRuns]);

  const THREAD_KIND_SPOKEN: Record<SidebarThreadKind, string> = { working: "working", approval: "needs your approval", failed: "failed", ready: "" };
  const kindOf = (session: Session): SidebarThreadKind => {
    const run = latestRuns.get(session.id);
    return resolveSidebarThreadKind({
      liveHarness: isWorkingHarnessState(session.harnessState),
      runStatus: run?.status,
      runAnswered: run?.hasResult ?? Boolean(run?.result?.trim()),
      runError: run?.error,
    });
  };

  const statusGroups = useMemo(() => grouping === "status" ? groupSidebarThreads(visibleSessions, projects, latestRuns, needle) : [], [grouping, visibleSessions, projects, latestRuns, needle]);
  /* By tag is across projects, like Recent; a thread with two tags sits under both. */
  const tagGroups = useMemo(() => grouping === "tag" ? groupThreadsByTag([...threadsByProject.values()].flat()
    .filter((thread) => projectNames.has(thread.projectId) && (!needle || thread.title.toLowerCase().includes(needle)))
    .sort((left, right) => activityOf(right).localeCompare(activityOf(left)))) : [], [grouping, threadsByProject, projectNames, needle, latestRuns]);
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
        (!tagFilter.length && project.name.toLowerCase().includes(needle)) ||
        threadsByProject.get(project.id)?.some(
          (session) =>
            session.projectId === project.id && session.title.toLowerCase().includes(needle),
        ),
    );
  }, [threadsByProject, needle, searching, tagFilter.length, scopedProjects]);

  function sessionsFor(projectIdValue: string) {
    const list = threadsByProject.get(projectIdValue) ?? [];
    if (!needle || (!tagFilter.length && projectNames.get(projectIdValue)?.toLowerCase().includes(needle))) return list;
    return list.filter((session) => session.title.toLowerCase().includes(needle));
  }

  function runAction(kind: MenuState["kind"], id: string, action: string, location: MenuState["location"]) {
    setMenu(undefined);
    if (kind === "project") {
      const project = projects.find((item) => item.id === id);
      if (action === "settings") {
        setProjectId(id);
        setView("project");
        return;
      }
      if (action === "rename") {
        setEditing({ kind: "project", id, value: project?.name ?? "" });
        return;
      }
      if (action === "new-conversation") {
        setProjectId(id);
        void createTask();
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
        void navigator.clipboard.writeText(project.workingDirectory);
        return;
      }
      if (action === "import-sessions") {
        importSessions.openImport(id);
        return;
      }
      if (action === "trust" || action === "revoke-trust") {
        void api.configTrust(id, action === "trust").catch(() => undefined);
        return;
      }
      if (action === "delete") deleteProject(id);
      return;
    }
    const session = sessions.find((item) => item.id === id);
    if (!session) return;
    if (sessionActions.run(session, action) === "rename") {
      setEditing({ kind: "session", id, value: session.title, location });
    }
  }

  function itemsFor(kind: MenuState["kind"], id: string): ActionMenuItem[] {
    if (kind === "project") {
      const project = projects.find((item) => item.id === id);
      const inbox = project?.name === "Inbox";
      // Trust is known for the open project only, from its settings snapshot.
      const scoped = api.isDesktop === true && config?.project?.projectId === id ? config.project : undefined;
      return buildProjectActionMenuItems({
        hasFolder: Boolean(project?.workingDirectory),
        canDelete: !inbox,
        canRename: !inbox,
        canImport: !inbox && !importSessions.disabledReason,
        trust: scoped?.trusted ? "trusted" : scoped && pendingTrust(config, configDiagnostics).length ? "untrusted" : undefined,
      });
    }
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
    const items = itemsFor(kind, id);
    const target = event.currentTarget as HTMLElement;
    const location = target.closest(".sidebar-recents") ? "recent" : "project";
    const rect = target.getBoundingClientRect();
    const point = { x: event.clientX ?? rect.right, y: event.clientY ?? rect.bottom };
    const fromTrigger = event.type !== "contextmenu";
    const anchor = fromTrigger ? copyAnchor(rect) : undefined;
    const keyboard =
      event.type === "keydown" || (event.type === "contextmenu" && (event.button ?? 0) === 0);
    if (event.type === "contextmenu") {
      const native = await showNativeContextMenu(items, point);
      if (native !== "unavailable") {
        if (native) runAction(kind, id, native, location);
        return;
      }
    }
    setMenu({ kind, id, items, point, anchor, keyboard, location });
  }

  function toggleExpanded(id: string, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function openProject(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setProjectId(id);
    setView("chat");
  }

  function openThread(session: Session, event: MouseEvent) {
    if (event.detail > 1) return;
    setProjectId(session.projectId, session.id);
    setView("chat");
  }

  /* Enter then a click away would save twice; one save at a time, and the field always closes. */
  const committing = useRef(false);
  async function commitEdit(refocus = false) {
    if (!editing || committing.current) return;
    committing.current = true;
    const { kind, id, value } = editing;
    try {
      if (kind === "project") await renameProject(id, value);
      else await renameSession(id, value);
    } catch (error) {
      setNotice(formatUserError(error));
    } finally {
      committing.current = false;
      setEditing(undefined);
      if (refocus && kind === "session") focusRow(id);
    }
  }
  function cancelEdit() {
    const target = editing;
    setEditing(undefined);
    if (target?.kind === "session") focusRow(target.id);
  }
  /* A keyboard rename gives focus back to the row it started on. */
  function focusRow(id: string) {
    requestAnimationFrame(() => sidebarRef.current?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));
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
    // A jump from history, the palette, or a notification must reveal its destination.
    if (owner && scoped && !projectFilter.has(owner)) setProjectFilter(new Set());
    if (owner) setCollapsed((current) => {
      if (!current.has(owner)) return current;
      const next = new Set(current);
      next.delete(owner);
      return next;
    });
    const frame = requestAnimationFrame(() => {
      sidebarRef.current?.querySelector(`[data-thread-id="${CSS.escape(sessionId)}"]`)?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [sessionId]);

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
  const messageSearch = useMessageSearch(api, needle, tagFilter.length === 0);
  const activeIds = useMemo(() => new Set(visibleSessions.filter((item) => item.state === "active").map((item) => item.id)), [visibleSessions]);
  const messageHits = messageSearch.messages.filter((hit) => activeIds.has(hit.sessionId)).slice(0, 20);
  const [searchHighlight, setSearchHighlight] = useState<string>();
  useEffect(() => { setSearchHighlight(undefined); }, [query, projectFilter]);
  function openSearchResult(key: string) {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (kind === "message") {
      const hit = messageHits.find((item) => item.id === id);
      if (hit) findInThread(hit.projectId, hit.sessionId, needle);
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
    requestAnimationFrame(() => list?.querySelector(kind === "thread" ? `[data-thread-id="${CSS.escape(id)}"]` : `[data-message-hit="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }));
  }

  const { startResize } = usePanelResize(!sidebarCollapsed);

  function renderThread(session: Session, location: "recent" | "project" = "project", label?: string, scope: string = location) {
    const previewId = `${scope}-thread-preview-${session.id}`;
    if (editing?.kind === "session" && editing.id === session.id && (editing.location ?? "project") === location) {
      return (
        <input
          key={session.id}
          autoFocus
          type="text"
          value={editing.value}
          aria-label="Conversation title"
          onChange={(event) => setEditing({ ...editing, value: event.target.value })}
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
    const kind = kindOf(session);
    const activity = activityOf(session);
    const active = session.id === sessionId;
    const unread = !active && triage.isUnread(session);
    const shelf = threadShelf(session);
    const recede = !unread && shouldRecedeThread(kind, active);
    const run = latestRuns.get(session.id);
    const startedAt =
      kind === "working" && run && ["running", "queued", "waiting"].includes(run.status)
        ? run.createdAt
        : undefined;
    /* One triage move per row, the one its shelf makes next. Work in flight or
       waiting on a decision is never shelved, so it offers none. */
    const triageAction = readOnlyPeer || !triage.writable ? undefined
      : shelf === "snoozed" ? { id: "wake", label: "Wake now", Icon: BellIcon }
      : shelf === "settled" ? { id: "unsettle", label: "Return to active", Icon: UndoIcon }
      : kind === "ready" || kind === "failed" ? { id: "settle", label: "Settle conversation", Icon: CheckIcon }
      : undefined;
    const agentName = session.harnessId ? (harnesses ?? []).find((item) => item.id === session.harnessId)?.name ?? session.harnessId : undefined;
    return (
      <SidebarThreadPreview key={session.id} id={previewId} title={session.title}
        project={projectNames.get(session.projectId)} updatedAt={activity} disabled={sidebarCollapsed || Boolean(menu) || Boolean(editing)}>
      <div
        role="button"
        tabIndex={0}
        data-thread-item
        data-thread-id={session.id}
        data-menu-open={menu?.kind === "session" && menu.id === session.id ? "true" : undefined}
        /* The row is a button made of divs, so it has no name of its own —
           every conversation in the sidebar read as an unnamed control. */
        /* The name carries what the dot and the status word show: a screen reader hears "needs your approval", not just "unread". */
        aria-label={[session.title, THREAD_KIND_SPOKEN[kind], unread ? "unread" : "", shelf === "snoozed" && session.snoozedUntil ? `snoozed until ${formatWakeTime(session.snoozedUntil, new Date(), settings?.timeFormat)}` : ""].filter(Boolean).join(", ")}
        aria-current={active ? "page" : undefined}
        aria-describedby={previewId}
        className={`thread-row ${location === "recent" ? "sidebar-recent-row" : ""} ${active ? "active" : ""} ${recede ? "recede" : ""} ${unread ? "unread" : ""}${searchHighlight === `thread:${session.id}` ? " search-highlight" : ""}`}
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
          const ordered = sessionsFor(session.projectId)
            .filter((item) => item.pinned)
            .map((item) => item.id);
          const sourceIndex = ordered.indexOf(sourceId);
          const targetIndex = ordered.indexOf(session.id);
          if (sourceIndex < 0 || targetIndex < 0) return;
          ordered.splice(sourceIndex, 1);
          ordered.splice(targetIndex, 0, sourceId);
          setDraggedPinnedId(undefined);
          void reorderPinnedSessions(session.projectId, ordered);
        }}
        onClick={(event) => openThread(session, event)}
        onDoubleClick={(event) => {
          if (event.target instanceof Element && event.target.closest("button")) return;
          event.preventDefault();
          setEditing({ kind: "session", id: session.id, value: session.title, location });
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setProjectId(session.projectId, session.id);
            setView("chat");
          }
          if (event.key === "F2" && !readOnlyPeer) {
            event.preventDefault();
            setEditing({ kind: "session", id: session.id, value: session.title, location });
          }
        }}
        onContextMenu={(event) => void openActions(event, "session", session.id)}
      >
        <span className="row-slot" aria-hidden>{unread ? <span className="thread-unread-dot" title="Unread" /> : null}</span>
        <span className="row-slot">
          {session.pinned ? readOnlyPeer ? <PinIcon size={11} /> : (
            <button type="button" className="thread-pin" aria-label="Unpin conversation" title="Unpin conversation"
              onClick={(event) => { event.stopPropagation(); void pinSession(session.id, false); }}>
              <PinIcon size={11} /><PinOffIcon size={11} />
            </button>
          ) : session.workspaceMode === "worktree" ? (
            <span className="thread-worktree" title={session.worktreeBranch ? `Own worktree on ${session.worktreeBranch}` : "Own worktree"} aria-label="Runs in its own worktree"><GitBranchIcon size={11} /></span>
          ) : null}
        </span>
        <span className="thread-title">
          <span className="thread-title-line"><span className="truncate">{label ?? session.title}</span><ThreadTemporaryMark session={session} /></span>
          {grouping !== "project" && <small className="thread-project">{projectNames.get(session.projectId)}</small>}
          <AutomationChip session={session} />
        </span>
        <span className="thread-meta">
          <ThreadPullRequestMark session={session} />
          {/* Which coding agent this conversation runs, as its mark, ahead of the age so ages line up. */}
          {session.harnessId && agentName ? (
            <span className="thread-agent" title={agentName}>
              <AgentGlyph id={session.harnessId} name={agentName} size={11} />
            </span>
          ) : null}
          {session.paused ? (
            <span className="thread-status paused" title="Paused: its work is saved and its processes are stopped"><PauseIcon size={10} />Paused</span>
          ) : kind === "working" ? (
            <span className="thread-status working">
              Working
              {startedAt ? <WorkingDuration startedAt={startedAt} /> : null}
            </span>
          ) : kind === "approval" ? (
            askingRuns.has(run?.id ?? "") ? <span className="thread-status approval"><MessageSquareIcon size={10} />Question</span>
              : <span className="thread-status approval"><ShieldIcon size={10} />Approval</span>
          ) : kind === "failed" ? (
            <span className="thread-status failed"><AlertTriangleIcon size={10} />Failed</span>
          ) : shelf === "snoozed" && session.snoozedUntil ? (
            <span className="thread-wake" title={`Wakes ${formatWakeTime(session.snoozedUntil, new Date(), settings?.timeFormat)}`}>{formatWakeTime(session.snoozedUntil, new Date(), settings?.timeFormat, true)}</span>
          ) : (
            <span className="thread-time">{compactRelativeTime(activity)}</span>
          )}
          {jumpLabels?.has(session.id) ? <kbd className="thread-jump-hint" aria-hidden>{jumpLabels.get(session.id)}</kbd> : null}
        </span>
        <span className="thread-quick-actions">
        {triageAction && <button type="button" className="thread-quick-action" aria-label={triageAction.label} title={triageAction.label}
          onClick={(event) => { event.stopPropagation(); sessionActions.run(session, triageAction.id); }}><triageAction.Icon size={13} /></button>}
        <button
          type="button"
          className="thread-more"
          aria-label="Conversation actions"
          aria-haspopup="menu"
          aria-expanded={menu?.kind === "session" && menu.id === session.id}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => void openActions(event, "session", session.id)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") void openActions(event, "session", session.id);
          }}
        >
          <MoreHorizontalIcon size={13} />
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
  function renderEntry(entry: SidebarEntry) {
    if (entry.kind === "thread") return renderThread(entry.session);
    const { group, sessions: members } = entry;
    const holdsActive = members.some((member) => member.id === sessionId);
    const expanded = openComparisons.has(group.id) !== holdsActive;
    const toggle = () => setOpenComparisons((current) => {
      const next = new Set(current);
      if (next.has(group.id)) next.delete(group.id);
      else next.add(group.id);
      return next;
    });
    const agentName = (member: Session) => (harnesses ?? []).find((item) => item.id === member.harnessId)?.name ?? member.harnessId ?? "agent";
    const status = comparisonStatus(group, members, latestRuns, agentName);
    const prompt = group.prompt.split("\n").find((line) => line.trim())?.trim() || "Comparison";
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
          <span className="row-slot" aria-hidden />
          <span className="row-slot" aria-hidden>{expanded ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}</span>
          <span className="thread-title">
            <span className="truncate">{prompt}</span>
            <small className="thread-group-status">{status}</small>
          </span>
          <span className="thread-meta">
            <span className="thread-group-agents" aria-hidden>
              {members.slice(0, 4).map((member) => <AgentGlyph key={member.id} id={member.harnessId} name={agentName(member)} size={11} />)}
            </span>
          </span>
          <span className="thread-quick-actions">
            <button type="button" className="thread-quick-action" aria-label="Compare candidates" title="Compare candidates"
              onClick={(event) => { event.stopPropagation(); bestOfN.openCompare(group); }}><CompareIcon size={13} /></button>
          </span>
        </div>
        {expanded && <div className="thread-group-members">{/* Under its prompt, a candidate is named by its agent and model. */}{members.map((member) => renderThread(member, "project", member.title.split(" · ").at(-1)))}</div>}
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
          <nav className="settings-nav" aria-label="Settings sections">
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
                <ChevronRightIcon size={13} />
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
      {folderDrop.over && <div className="sidebar-drop-hint" aria-hidden><FolderPlusIcon size={18} />Drop a folder to add it as a project</div>}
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
        {ready && projects.length > 0 && <MenuSelect ariaLabel="Group conversations" iconOnly icon={<ListIcon size={15} />}
          value={view === "board" ? "board" : grouping}
          options={[{ id: "project", label: "By project" }, { id: "status", label: "By status" }, { id: "recent", label: "Recent" }, { id: "tag", label: "By tag", detail: "Your tags, across projects" },
            { id: "board", label: "Board", detail: "Cards in status columns, in the main area" },
            ...(projects.length > 1 ? [{ id: "filter-projects", label: "Filter projects…", group: "Sidebar" }] : [])]}
          onChange={(value) => {
            if (value === "filter-projects") { setFilterOpen(true); return; }
            if (value === "board") { setView("board"); return; }
            changeGrouping(value);
            if (view === "board") setView("chat");
          }} />}
        {!readOnlyPeer && <button type="button" className="icon-btn" title="Add project" aria-label="Add project" onClick={() => setAddProjectOpen(true)}>
          <FolderPlusIcon size={15} />
        </button>}
        <NewConversationButton onNew={() => {
          if (projectId) setCollapsed((current) => { const next = new Set(current); next.delete(projectId); return next; });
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
      <div className="sidebar-scroll">
        {/* Loading, empty and "your search found nothing" are three different
            things, and a bare label in the corner said none of them. */}
        {!ready ? (
          <div className="sidebar-loading" aria-label="Loading projects">
            <span className="skeleton skeleton-line medium" />
            <span className="skeleton skeleton-line short" />
            <span className="skeleton skeleton-line medium" />
          </div>
        ) : grouping === "project" && filteredProjects.length === 0 && searching ? (
          <div className="sidebar-empty">{tagFilter.length ? "No conversations match this search." : `No project matches “${needle}”.`}</div>
        ) : (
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
            const expanded = expandedGroups.has(group.id);
            const visible = visibleStatusThreads(group, expanded, sessionId);
            const hidden = group.threads.length - visible.length;
            return <section className="sidebar-status-group" key={group.id} aria-label={group.label}>
              <h3 className="session-label">{group.label}<span>{group.threads.length}</span></h3>
              {visible.map((session) => renderThread(session))}
              {SHELF_GROUPS.has(group.id) ? <button type="button" className="show-more" aria-expanded={expanded} onClick={() => setExpandedGroups((current) => {
                const next = new Set(current);
                if (next.has(group.id)) next.delete(group.id);
                else next.add(group.id);
                return next;
              })}>{expanded ? "Hide" : `Show ${group.label.toLowerCase()}`}</button> : hidden > 0 || (expanded && group.threads.length > STATUS_THREAD_PREVIEW) ? <button type="button" className="show-more" onClick={() => setExpandedGroups((current) => {
                const next = new Set(current);
                if (next.has(group.id)) next.delete(group.id);
                else next.add(group.id);
                return next;
              })}>{hidden > 0 ? `Show ${hidden} more` : "Show fewer"}</button> : null}
            </section>;
          })}
          {ready && projects.length > 0 && statusGroups.length === 0 && <div className="sidebar-empty">{searching ? "No conversations match this search." : "No conversations"}</div>}
        </> : grouping === "recent" ? <section className="sidebar-recents" aria-label="Recent conversations">
          {/* The open thread stays listed past the cut, as it does under a project. */}
          {recentThreads.filter((thread, index) => index < recentLimit || thread.id === sessionId).map((thread) => renderThread(thread, "recent"))}
          {recentThreads.length > recentLimit && <button type="button" className="show-more" onClick={() => setRecentLimit((limit) => limit + 20)}>Show more</button>}
          {recentLimit > 20 && <button type="button" className="show-more" onClick={() => setRecentLimit(20)}>Show fewer</button>}
          {ready && projects.length > 0 && recentThreads.length === 0 && <div className="sidebar-empty">{searching ? "No conversations match this search." : "No conversations"}</div>}
        </section> : grouping === "tag" ? <>
          {tagGroups.map((group) => {
            const key = group.tag ?? "";
            const expanded = expandedTags.has(key);
            const visible = expanded ? group.threads : group.threads.slice(0, STATUS_THREAD_PREVIEW);
            const hidden = group.threads.length - visible.length;
            return <section className="sidebar-status-group sidebar-tag-group" key={key || "untagged"} aria-label={group.tag ? `Tag ${group.tag}` : "No tag"}>
              <h3 className="session-label">{group.tag ? `#${group.tag}` : "No tag"}<span>{group.threads.length}</span></h3>
              {visible.map((session) => renderThread(session, "project", undefined, `tag-${key}`))}
              {hidden > 0 || (expanded && group.threads.length > STATUS_THREAD_PREVIEW) ? <button type="button" className="show-more" onClick={() => setExpandedTags((current) => {
                const next = new Set(current);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })}>{hidden > 0 ? `Show ${hidden} more` : "Show fewer"}</button> : null}
            </section>;
          })}
          {ready && projects.length > 0 && tagGroups.length === 0 && <div className="sidebar-empty">{searching ? "No conversations match this search." : "No conversations"}</div>}
          {ready && tagGroups.length > 0 && tagGroups.every((group) => !group.tag) && !searching && <div className="sidebar-empty">No tags yet. Add one from a conversation’s menu.</div>}
        </> : filteredProjects.map((item) => {
          const threads = sessionsFor(item.id);
          const isOpen = searching ? threads.length > 0 || item.id === projectId : !collapsed.has(item.id);
          const limit = restLimit[item.id] ?? SETTLED_THREAD_PREVIEW;
          const groups = splitProjectThreads(threads, kindOf, activityOf, searching ? threads.length : limit, threads.find((thread) => thread.id === sessionId));
          const liveKind = resolveProjectThreadKind(threads.map(kindOf));
          const conversationCount = threadsByProject.get(item.id)?.length ?? 0;
          return (
            <div key={item.id} className="project-block">
              {editing?.kind === "project" && editing.id === item.id ? (
                <input
                  autoFocus
                  type="text"
                  value={editing.value}
                  aria-label="Project name"
                  onChange={(event) => setEditing({ ...editing, value: event.target.value })}
                  onFocus={(event) => event.currentTarget.select()}
                  onBlur={() => void commitEdit()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !composing(event)) void commitEdit();
                    if (event.key === "Escape" && !composing(event)) setEditing(undefined);
                  }}
                />
              ) : (
                <SidebarThreadPreview id={`project-preview-${item.id}`} title={item.name}
                  project={`${conversationCount} ${conversationCount === 1 ? "conversation" : "conversations"}`}
                  detail={item.workingDirectory} disabled={sidebarCollapsed || Boolean(menu) || Boolean(editing)}>
                <div
                  role="button"
                  tabIndex={0}
                  className={`project-row ${item.id === projectId ? "active" : ""}${projectDropTarget === item.id && draggedProjectId !== item.id ? " project-drop-target" : ""}`}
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
                  aria-label={item.name}
                  onClick={() => openProject(item.id)}
                  onDoubleClick={() => setEditing({ kind: "project", id: item.id, value: item.name })}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openProject(item.id);
                    }
                  }}
                  onContextMenu={(event) => void openActions(event, "project", item.id)}
                >
                  <button
                    type="button"
                    className="project-toggle"
                    aria-label={isOpen ? "Collapse project" : "Expand project"}
                    aria-expanded={isOpen}
                    onClick={(event) => toggleExpanded(item.id, event)}
                  >
                    {isOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
                  </button>
                  <span className="row-slot project-icon">
                    <ProjectMark name={item.name} image={item.iconDataUrl} />
                  </span>
                  <span className="truncate">{item.name}</span>
                  {/* Folded, the row still says what it hides: a turn that needs you, and how many conversations. */}
                  <span className="thread-meta">
                    {!isOpen && liveKind ? (
                      <span className={`thread-status ${liveKind === "working" ? "working" : liveKind === "approval" ? "approval" : "failed"}`}>
                        {liveKind === "working" ? "Working" : liveKind === "approval" ? "Approval" : "Failed"}
                      </span>
                    ) : null}
                    {!isOpen && threads.length > 0 ? (
                      <span className="project-hidden-count" title={`${threads.length} ${threads.length === 1 ? "conversation" : "conversations"}`}>{threads.length}</span>
                    ) : null}
                  </span>
                  <span className="project-actions">
                  {item.workingDirectory && api.isDesktop !== false ? <ProjectPullRequests projectId={item.id} projectName={item.name} /> : null}
                  {!readOnlyPeer && <button
                    type="button"
                    className="thread-more project-new"
                    aria-label={`New conversation in ${item.name}`}
                    title={`New conversation in ${item.name}`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCollapsed((current) => { const next = new Set(current); next.delete(item.id); return next; });
                      void createTask(item.id);
                    }}
                  >
                    <SquarePenIcon size={13} />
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
                    <MoreHorizontalIcon size={13} />
                  </button>
                  </span>
                </div>
                </SidebarThreadPreview>
              )}
              {isOpen && (
                <div className="session-list">
                  {threads.length === 0 ? (
                    <div className="sidebar-empty">No conversations</div>
                  ) : (
                    <>
                      {groups.pinned.length > 0 && <div className="session-label">Pinned</div>}
                      {foldComparisons([groups.pinned, groups.live, groups.rest], bestOfN.groups, threads).map((entries) => entries.map(renderEntry))}
                      {groups.hidden > 0 && (
                        <button
                          type="button"
                          className="show-more"
                          onClick={() =>
                            setRestLimit((current) => ({
                              ...current,
                              [item.id]: (current[item.id] ?? SETTLED_THREAD_PREVIEW) + SETTLED_THREAD_PREVIEW,
                            }))
                          }
                        >
                          Show {groups.hidden} more
                        </button>
                      )}
                      {!searching && limit > SETTLED_THREAD_PREVIEW && <button type="button" className="show-more"
                        onClick={() => setRestLimit((current) => ({ ...current, [item.id]: SETTLED_THREAD_PREVIEW }))}>Show fewer</button>}
                      {([["snoozed", "Snoozed", groups.shelvedSnoozed], ["settled", "Settled", groups.shelvedSettled]] as const).map(([shelfId, label, shelved]) => {
                        if (shelved.length === 0) return null;
                        const key = `${item.id}:${shelfId}`;
                        const open = Boolean(needle) || openShelves.has(key);
                        const shown = open ? shelved : shelved.filter((thread) => thread.id === sessionId);
                        return <Fragment key={shelfId}>
                          <button type="button" className="sidebar-shelf-toggle" aria-expanded={open} onClick={() => toggleShelf(key)}>
                            {label}<span className="shelf-count">{shelved.length}</span>
                            <ChevronDownIcon size={11} />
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
        })}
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
            <SettingsIcon size={15} />
            {config?.problemCount ? <span className="util-badge">{config.problemCount > 9 ? "9+" : config.problemCount}</span> : null}
          </button>
          {LIBRARY.map((item) => {
            const Icon = item.icon;
            const badge = item.id === "approvals" && pendingApprovals > 0 ? pendingApprovals : item.id === "channels" ? channelUnread : 0;
            return (
              <button
                key={item.id}
                type="button"
                className={`icon-btn ${view === item.id ? "active" : ""}`}
                title={item.label}
                aria-label={item.label}
                onClick={() => setView(item.id)}
              >
                <Icon size={15} />
                {badge > 0 ? <span className="util-badge">{badge > 9 ? "9+" : badge}</span> : null}
              </button>
            );
          })}
          <span className="grow" />
          {/* Updating replaces the app on the host; a paired device never drives that. */}
          {/* Agent updates run package managers here; a paired device never drives them either. */}
          {api.isDesktop !== false ? <AgentUpdatesPill /> : null}
          {api.isDesktop !== false ? <UpdateButton /> : null}
          {/* Direct mode runs agents here; the optional Gateway's state is not theirs to show. */}
          {settings?.runtimeMode !== "direct" ? (
            <span
              className={`dot ${connected ? "on" : status?.state === "connecting" ? "warn live" : "off"}`}
              title={gatewayConnectionLabel(connected, status?.state)}
            />
          ) : null}
        </div>
      </div>
      <div
        className="sidebar-rail"
        onPointerDown={(event) => startResize(event, (delta) => setSidebarWidth(sidebarWidth + delta))}
        onDoubleClick={() => setSidebarWidth(264)}
        title="Drag to resize"
      />
      {menu ? (
        <ActionMenu
          items={menu.items}
          point={menu.point}
          anchor={menu.anchor}
          keyboard={menu.keyboard}
          onClose={() => setMenu(undefined)}
          onSelect={(action) => runAction(menu.kind, menu.id, action, menu.location)}
        />
      ) : null}
      {addProjectOpen ? (
        <AddProjectPicker onPick={addProject} onClose={() => setAddProjectOpen(false)} />
      ) : null}
      {cloneOpen ? (
        <CloneRepositoryDialog source={cloneOpen} onClose={() => setCloneOpen(undefined)} />
      ) : null}
      <FirstRunHost />
    </aside>
  );
}
