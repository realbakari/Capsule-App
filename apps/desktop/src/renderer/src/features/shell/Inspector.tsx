import { useCallback, useMemo, useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { REVIEW_COMMAND_EVENT, takeReviewCommand } from "../../lib/review-commands";
import { usePanelResize } from "../../lib/panel-resize";
import type {
  FileEntry,
  FilePreview,
  GitPullRequest,
  GitPullRequestDetail,
  GitPullRequestStackAction,
  PullRequestReviewReceipt,
  LocalServer,
} from "@capsule/shared";
import { mergePrompt, rebasePrompt } from "../../lib/pull-request-stack";
import { DEFAULT_CAPSULE_SETTINGS, folderBasename, conversationFolderRoots } from "@capsule/shared";
import { useRememberedScroll } from "../../lib/remembered-scroll";
import { FileSaveCoordinator, isConflictError, lineEnding, withLineEnding } from "../../lib/file-save";
import { fileDrafts, fileOwnerKey } from "../../lib/file-drafts";
import { RecoverableFiles } from "./RecoverableFiles";
import { DirectoryListings } from "../../lib/directory-listings";
import { formatUserError } from "../../lib/errors";
import { clampPanelWidth, fitPanelWidth, restorePanelWidth } from "../../lib/panel-size";
import { formatProjectRoot, owningRoot, splitPathAndPosition, toWorkspaceRelative } from "../../lib/paths";
import { useWorkspace } from "../../lib/workspace";
import { shortcutLabel, withShortcut } from "../../lib/keybindings";
import { DiffView } from "./DiffView";
import { ReviewDiff } from "../review/ReviewDiff";
import { EmbeddedBrowser } from "./EmbeddedBrowser";
import { SimulatorPane, simulatorAttachedTo } from "./SimulatorPane";
import { FilePreviewView } from "./FilePreview";
import { OpenInControl } from "../open-in/OpenInPicker";
import { FileTreePane, sortTreeEntries } from "./FileTree";
import { fileRowMention } from "./file-row-actions";
import { useFileRowActions } from "./useFileRowActions";
import { ThreadAgents } from "./ThreadAgents";
import { SideChatPane } from "../side-chat/SideChatPane";
import { ComparePane } from "../best-of-n/ComparePane";
import { SecondOpinionRow } from "../review/SecondOpinionRow";
import { TeamPane } from "../teams/TeamPane";
import { useTeams } from "../teams/Teams";
import { SURFACES, applies, offered, tabForTool, toolFromTab, type InspectorTool } from "./surfaces";
import { InspectorHeadSlot } from "./inspector-slot";
import { useFollowAgent } from "./use-follow-agent";
import "./follow-agent.css";
import "./launcher.css";
import { MenuSelect } from "./MenuSelect";
import "./review-panel.css";
import { GitPullRequestDetail as PullRequestDetailView } from "./PullRequestDetail";
import { PullRequestList } from "./PullRequestList";
import { PullRequestCheckoutDialog } from "../worktree-base/PullRequestCheckoutDialog";
import { ReviewCheck } from "./ReviewCheck";
import { ReviewCommitForm } from "./ReviewCommitForm";
import { ReviewGitActions } from "./ReviewGitActions";
import { commitRequested, onCommitRequest } from "../../lib/commit-draft";
import { RequestScope } from "../../lib/request-scope";
import { useScopedState } from "../../lib/scoped-state";
import { ReviewScopeBar, useReviewTargets, useReviewTurns } from "../review/ReviewScopeBar";
import {
  changeStatus,
  fileIsStaged,
  chooseReview,
  ignoreWhitespaceFor,
  reviewBase,
  reviewSelection,
  setReviewBase,
  useReviewChoices,
  useReviewScope,
} from "../../lib/review-scope";
import {
  ColumnsIcon,
  DiffIcon,
  MaximizeIcon,
  MinimizeIcon,
  MousePointerClickIcon,
  MinusIcon,
  PlusIcon,
  UndoIcon,
  XIcon, PanelRightIcon, } from "./icons";

/** Bump when the inspector shell changes so a stuck error panel remounts. */
export const INSPECTOR_REVISION = 3;

export { SURFACES } from "./surfaces";

/* The panel's own bounds, and what the conversation keeps beside it. */
const PANEL_MIN_WIDTH = 340;
const PANEL_MAX_WIDTH = 1080;
const CONVERSATION_MIN_WIDTH = 480;
const FILES_SPLIT_MIN_WIDTH = 480;
/** How many folders "Expand all folders" opens before it stops, so a large tree stays responsive. */
const EXPAND_ALL_LIMIT = 200;

/** The width the panel and the conversation share. */
/** Surfaces that put their own controls in the panel header instead of a title. */
/** The file last open in each conversation's folder. Settings and other conversations take this panel down with them. */
const lastFiles = new Map<string, string>();
const HEAD_SLOT_TOOLS = new Set<InspectorTool>(["simulator", "browser"]);

/** Room for the conversation and the panel together: the window less the sidebar. */
function available(): number {
  const app = document.querySelector<HTMLElement>(".app");
  // Drawn outside the app shell (a preview, a test), the panel's own container is the room.
  if (!app) return document.querySelector<HTMLElement>(".inspector")?.parentElement?.clientWidth ?? window.innerWidth;
  const sidebar = document.querySelector<HTMLElement>(".app > .sidebar");
  return app.clientWidth - (sidebar && getComputedStyle(sidebar).position !== "absolute" ? sidebar.getBoundingClientRect().width : 0);
}

export function Inspector() {
  const {
    project,
    session,
    messages = [],
    activeRun,
    artifacts,
    git,
    files,
    pickProjectDirectory,
    openTerminal,
    setTerminalOpen,
    openPath,
    mentionFile,
    setDraft,
    setNotice,
    setView,
    toggleInspector,
    setInspectorOpen,
    initializeGit,
    inspectorOpen,
    api,
    projectId,
    inspectorTab,
    setInspectorTab,
    gitCommit,
    gitStage,
    gitUnstage,
    gitDiscard,
    gitFailure,
    fileRevision,
    gitMergePullRequestStack,
    reloadGit,
    gitRebasePullRequestStack,
    setConfirm,
    projectSettings,
    settings,
    browserUrl,
    setBrowserUrl,
    requestedFile,
    clearRequestedFile,
    events,
    updateSettings,
    keyBindings,
  } = useWorkspace();

  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      return restorePanelWidth(localStorage.getItem("capsule.inspectorWidth"), PANEL_MIN_WIDTH, PANEL_MAX_WIDTH, 520);
    } catch {
      return 520;
    }
  });
  /*
   * The inspector shows one tool at a time, so leaving a pane unmounts it.
   * Scoped by thread: a Review position belongs to the pull request being
   * read, and restoring it into a different thread is worse than the top.
   */
  const reviewScroll = useRememberedScroll<HTMLDivElement>(`review:${session?.id ?? ""}`);
  const [isMaximized, setIsMaximized] = useState(false);
  /*
   * Maximising changes the panel's width by a lot, and the width transition
   * turned that into the chat column being squeezed for the length of the
   * animation. A drag already opts out; so does this, for the two frames the
   * new width needs to land.
   */
  const [sizing, setSizing] = useState(false);
  useLayoutEffect(() => {
    setSizing(true);
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setSizing(false));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [isMaximized]);
  const { resizing, startResize } = usePanelResize(inspectorOpen && !isMaximized);
  useEffect(() => {
    // Persist committed React state, never as a side effect of a state updater.
    try { localStorage.setItem("capsule.inspectorWidth", String(panelWidth)); } catch { /* Optional preference. */ }
  }, [panelWidth]);
  const [showTree, setShowTree] = useState(true);
  const inspectorElement = useRef<HTMLElement>(null);
  const [compactFiles, setCompactFiles] = useState(false);
  useLayoutEffect(() => {
    const element = inspectorElement.current;
    if (!element) return;
    // Use the rendered width: the saved drag width is wrong when maximized
    // or constrained by a smaller window.
    const measure = () => setCompactFiles(element.clientWidth < FILES_SPLIT_MIN_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /* One surface at a time, chosen by the titlebar's icon bar; the workspace holds which. */
  const activeTool = toolFromTab(inspectorTab);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  /* This conversation's page stays loaded behind the other panels once opened, so a half-filled form is still there on the way back. */
  const browserKey = `${session?.id ?? projectId ?? "inbox"}:${session?.harnessId ?? ""}:${session?.openclawSessionKey ?? ""}`;
  const [keptBrowser, setKeptBrowser] = useState<string>();
  useEffect(() => { if (activeTool === "browser") setKeptBrowser(browserKey); else setKeptBrowser((kept) => kept === browserKey ? kept : undefined); }, [activeTool, browserKey]);

  const [fileRoot, setFileRoot] = useState<string>();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  // "Expand all folders" keeps opening folders as their listings arrive, until a folder is closed.
  const [expandingAll, setExpandingAll] = useState(false);
  const [refreshingFiles, setRefreshingFiles] = useState(false);
  const [fileSearch, setFileSearch] = useState("");
  const [fileSearchResult, setFileSearchResult] = useState<{ key: string; hits: FileEntry[]; loading: boolean; error?: string }>();
  const [fileSearchRetry, setFileSearchRetry] = useState(0);
  const retryFileSearch = useCallback(() => setFileSearchRetry((value) => value + 1), []);
  const [preview, setPreview] = useState("");
  const [previewDoc, setPreviewDoc] = useState<FilePreview>();
  const [previewEditing, setPreviewEditing] = useState(false);
  /* The line a transcript reference pointed at; a fresh object each time, so the same line can be shown again. */
  const [previewLine, setPreviewLine] = useState<{ path: string; line: number }>();
  const [editing, setEditing] = useState<{ projectId: string; root: string; path: string; truncated: boolean; revision: string; ending: "\r\n" | "\n" }>();
  const [saveState, setSaveState] = useState<
    "idle" | "pending" | "saving" | "saved" | "error" | "truncated" | "conflict"
  >("idle");
  const saverRef = useRef<FileSaveCoordinator | undefined>(undefined);
  const revisionRef = useRef<{ value?: string }>({});
  const fileRequest = useRef(0);
  const fileScope = useRef("");
  /** The scope a file was already asked for in, so bringing back the last one never replaces it. */
  const fileAskedIn = useRef("");

  const [localServers, setLocalServers] = useState<LocalServer[]>([]);
  const [serversLoading, setServersLoading] = useState(false);
  const [serversError, setServersError] = useState<string>();
  const [serversRefresh, setServersRefresh] = useState(0);
  // `undefined` means the lookup did not answer; an empty array means none.
  const [pullRequests, setPullRequests] = useState<GitPullRequest[] | undefined>();
  const [listRefreshVersion, setListRefreshVersion] = useState(0);
  const forceNextListRead = useRef(false);
  const [pullRequestsLoading, setPullRequestsLoading] = useState(false);
  const [pullRequestsError, setPullRequestsError] = useState<string>();
  const [selectedPullRequest, setSelectedPullRequest] = useState<GitPullRequest>();
  const [pullRequestDetail, setPullRequestDetail] = useState<GitPullRequestDetail>();
  const [pullRequestDetailLoading, setPullRequestDetailLoading] = useState(false);
  const [pullRequestDetailError, setPullRequestDetailError] = useState<string>();
  const [stackBusy, setStackBusy] = useState(false);
  const [checkoutPullRequest, setCheckoutPullRequest] = useState<GitPullRequest>();
  // Checking a pull request out writes to the repository; a paired viewer only reads.
  const workOnPullRequest = api.isDesktop === false ? undefined : setCheckoutPullRequest;
  const reviewScope = JSON.stringify([projectId, session?.id]);
  const latestReview = useRef({ scope: reviewScope, refresh: () => {} });
  const pullRequestRequest = useRef(0);




  const folderRoots = useMemo(() => conversationFolderRoots(project ?? {}, session?.workingDirectory), [project, session?.workingDirectory]);
  const activeRoot =
    (fileRoot && folderRoots.find((root) => root.toLowerCase() === fileRoot.toLowerCase())) ||
    (session?.workingDirectory ?? project?.workingDirectory);
  const conversationRoot = session?.workingDirectory ?? project?.workingDirectory;
  const fileSearchKey = JSON.stringify([projectId, activeRoot, fileSearch.trim()]);
  const searchingFiles = Boolean(projectId && fileSearch.trim().length >= 2);
  const currentFileSearch = fileSearchResult?.key === fileSearchKey ? fileSearchResult : undefined;
  const searchHits = searchingFiles ? currentFileSearch?.hits ?? [] : null;
  const fileSearchLoading = searchingFiles && (currentFileSearch?.loading ?? true);
  const scope = JSON.stringify([projectId, session?.id, activeRoot]);
  const diffRequests = useRef(new RequestScope()).current;
  const reviewPathScope = diffRequests.select(JSON.stringify([scope, git?.branch]));
  const [reviewPath, setReviewPath] = useScopedState<string | undefined>(reviewPathScope, undefined);
  /* What Review compares: the project's scope, and for a turn this thread's pick, remembered for this window's life. */
  const reviewThread = session?.id ?? `project:${projectId ?? ""}`;
  const reviewKind = useReviewScope(projectId);
  useReviewChoices();
  const reviewTurnList = useReviewTurns(session?.id);
  const reviewTargets = useReviewTargets(projectId, session?.id, reviewBase(projectId), Boolean(git?.isRepo));
  const diffScope = reviewSelection(reviewKind, reviewThread, reviewTurnList.turns, reviewTurnList.loading, projectId, reviewTargets);
  const diffTurn = diffScope.kind === "turn" ? reviewTurnList.turns.find((turn) => turn.runId === diffScope.runId) : undefined;
  /* "Commit…" elsewhere means the working tree, so it leaves a pull request or a past turn that Review was showing. */
  const showWorkingTree = useRef(() => {});
  showWorkingTree.current = () => {
    setSelectedPullRequest(undefined);
    if (projectId && diffScope.kind === "turn") chooseReview(projectId, reviewThread, "uncommitted");
  };
  useEffect(() => {
    if (commitRequested()) showWorkingTree.current();
    return onCommitRequest(() => showWorkingTree.current());
  }, []);
  const ignoreWhitespace = ignoreWhitespaceFor(reviewThread, settings?.diffIgnoreWhitespace ?? false);
  const directoryCache = useMemo(() => new DirectoryListings(async (path) => {
    if (!projectId || !activeRoot) return [];
    return sortTreeEntries(await api.listFiles(projectId, path || undefined, activeRoot));
  }), [api, projectId, activeRoot, scope]);
  const directoryStates = useSyncExternalStore(directoryCache.subscribe, directoryCache.getSnapshot);
  const refreshDirectory = useCallback((path: string) => { void directoryCache.load(path, true); }, [directoryCache]);
  // Only this cache knows which root owns its entries. The workspace's latest
  // listing may still belong to the previous conversation or another folder.
  const listing = directoryStates[""]?.entries ?? [];
  const childrenByDir = useMemo(() => Object.fromEntries(Object.entries(directoryStates)
    .filter((entry): entry is [string, typeof entry[1] & { entries: FileEntry[] }] => Boolean(entry[1].entries))
    .map(([path, value]) => [path, value.entries])), [directoryStates]);
  const visibleDirectories = useRef(expanded);
  visibleDirectories.current = expanded;
  if (fileScope.current !== scope) {
    fileScope.current = scope;
    fileRequest.current += 1;
  }

  useEffect(() => {
    const previous = saverRef.current;
    previous?.dispose();
    if (!editing) {
      saverRef.current = undefined;
      return;
    }
    const owner = editing;
    const revision = { value: editing.revision as string | undefined };
    revisionRef.current = revision;
    let mounted = true;
    const saver = new FileSaveCoordinator({
      debounceMs: 600,
      persist: async (contents) => {
        if (mounted) setSaveState("saving");
        const written = await api.writeFile(owner.projectId, owner.path, withLineEnding(contents, owner.ending), {
          origin: "user",
          expectedRevision: revision.value,
          root: owner.root,
        });
        revision.value = written?.revision;
      },
      onSaved: (contents) => {
        fileDrafts.saved(owner, contents, revision.value);
        if (mounted) setSaveState("saved");
      },
      onError: (error) => {
        const conflict = isConflictError(error);
        fileDrafts.failed(owner, conflict);
        if (mounted) setSaveState(conflict ? "conflict" : "error");
      },
    });
    saverRef.current = saver;
    const recovered = fileDrafts.get(owner);
    if (recovered) {
      saver.change(recovered.contents);
      if (recovered.state !== "pending") saver.pause();
    }
    // Leaving the window or closing it must not wait out the pause before a save.
    const now = () => saver.hurry();
    window.addEventListener("blur", now);
    window.addEventListener("pagehide", now);
    return () => { mounted = false; window.removeEventListener("blur", now); window.removeEventListener("pagehide", now); saver.dispose(); };
  }, [api, editing]);

  /*
   * Only when the conversation moves. This used to depend on `files`, which
   * changes on every workspace refresh — and a refresh happens on every
   * message an agent streams — so browsing a second project folder lasted
   * until the next frame arrived and snapped the tree back to the root.
   */
  useLayoutEffect(() => {
    setFileRoot(session?.workingDirectory ?? project?.workingDirectory);
  }, [project?.workingDirectory, projectId, session?.workingDirectory]);

  useEffect(() => {
    setExpanded(new Set());
    setExpandingAll(false);
  }, [projectId, project?.workingDirectory, session?.workingDirectory]);

  useEffect(() => {
    if (activeTool !== "browser") return undefined;
    let disposed = false;
    let running = false;
    const refreshServers = () => {
      if (running) return;
      running = true;
      setServersLoading(true);
      void api
        .listLocalServers()
        .then((servers) => {
          if (!disposed) { setLocalServers(servers as LocalServer[]); setServersError(undefined); }
        })
        .catch((error) => { if (!disposed) setServersError(formatUserError(error)); })
        .finally(() => {
          running = false;
          if (!disposed) setServersLoading(false);
        });
    };
    refreshServers();
    const timer = window.setInterval(refreshServers, 5_000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activeTool, api, serversRefresh]);

  useEffect(() => {
    if (activeTool !== "review" || !projectId || !git?.isRepo) {
      setPullRequests([]);
      setSelectedPullRequest(undefined);
      setPullRequestDetail(undefined);
      return;
    }
    let disposed = false;
    const force = forceNextListRead.current;
    forceNextListRead.current = false;
    setPullRequestsLoading(true);
    void api
      .listPullRequests(projectId, session?.id, force)
      .then((result) => {
        if (disposed) return;
        const answer = result as { items?: GitPullRequest[]; error?: string } | undefined;
        setPullRequests(answer?.items);
        setPullRequestsError(answer?.error);
      })
      .catch((error: unknown) => {
        if (!disposed) setPullRequestsError(formatUserError(error));
      })
      .finally(() => {
        if (!disposed) setPullRequestsLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [activeTool, api, git?.branch, git?.isRepo, projectId, session?.id, listRefreshVersion]);

  useEffect(() => {
    pullRequestRequest.current += 1;
    setSelectedPullRequest(undefined);
    setPullRequestDetail(undefined);
    setPullRequestDetailLoading(false);
    setPullRequestDetailError(undefined);
    setPullRequests(undefined);
    setPullRequestsError(undefined);
  }, [projectId, session?.id]);

  /* A pull request chosen from a project's sidebar list opens here once this panel shows that project. */
  const openPullRequestRef = useRef<(pullRequest: GitPullRequest) => void>(() => {});
  openPullRequestRef.current = (pullRequest) => openPullRequest(pullRequest);
  useEffect(() => {
    const take = () => { const command = takeReviewCommand(projectId); if (command) openPullRequestRef.current(command.pullRequest); };
    take();
    window.addEventListener(REVIEW_COMMAND_EVENT, take);
    return () => window.removeEventListener(REVIEW_COMMAND_EVENT, take);
  }, [projectId]);

  function openPullRequest(pullRequest: GitPullRequest, refresh = false) {
    if (!projectId) return;
    const request = ++pullRequestRequest.current;
    setSelectedPullRequest(pullRequest);
    if (!refresh) setPullRequestDetail(undefined);
    setPullRequestDetailError(undefined);
    setPullRequestDetailLoading(true);
    void api
      .getPullRequest(projectId, pullRequest.number, session?.id)
      .then((value) => {
        if (pullRequestRequest.current === request) {
          if (value) setPullRequestDetail(value as GitPullRequestDetail);
          else setPullRequestDetailError("GitHub did not return details for this pull request.");
        }
      })
      .catch((error: unknown) => {
        if (pullRequestRequest.current === request) setPullRequestDetailError(formatUserError(error));
      })
      .finally(() => {
        if (pullRequestRequest.current === request) setPullRequestDetailLoading(false);
      });
  }

  function refreshReview() {
    forceNextListRead.current = true;
    setListRefreshVersion((value) => value + 1);
    if (selectedPullRequest) openPullRequest(selectedPullRequest, true);
  }

  useLayoutEffect(() => {
    latestReview.current = { scope: reviewScope, refresh: refreshReview };
  });
  useEffect(() => { setStackBusy(false); }, [reviewScope]);

  function runStackAction(
    title: string,
    detail: string,
    confirmLabel: string,
    danger: boolean,
    operate: (action: GitPullRequestStackAction) => Promise<boolean>,
    action: GitPullRequestStackAction,
  ) {
    setConfirm({
      title,
      detail,
      confirmLabel,
      danger,
      onConfirm: () => {
        void (async () => {
          setConfirm(undefined);
          if (latestReview.current.scope !== reviewScope) return;
          setStackBusy(true);
          try {
            await operate(action);
          } finally {
            if (latestReview.current.scope === reviewScope) {
              // Refresh even after partial writes, without reselecting the PR
              // captured before the user navigated to another review.
              latestReview.current.refresh();
              setStackBusy(false);
            }
          }
        })();
      },
    });
  }

  useLayoutEffect(() => {
    fileAskedIn.current = "";
    setPreviewDoc(undefined);
    setShowTree(true);
    setPreviewEditing(false);
    setEditing(undefined);
    setPreview("");
    setSaveState("idle");
    setExpanded(new Set());
    setExpandingAll(false);
  }, [scope]);

  useEffect(() => {
    if (activeTool !== "files" || inspectorOpen === false) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const refreshVisible = async () => {
      if (!document.hidden) await directoryCache.refresh(["", ...visibleDirectories.current]);
      if (!disposed) timer = setTimeout(() => void refreshVisible(), 5000);
    };
    void refreshVisible();
    return () => { disposed = true; clearTimeout(timer); };
  }, [directoryCache, activeTool, inspectorOpen, files]);

  useEffect(() => {
    const query = fileSearch.trim();
    if (!projectId || query.length < 2) {
      setFileSearchResult(undefined);
      return;
    }
    let ignore = false;
    setFileSearchResult({ key: fileSearchKey, hits: [], loading: true });
    void api
      .searchFiles(projectId, query, activeRoot)
      .then((hits) => {
        if (!ignore) setFileSearchResult({ key: fileSearchKey, hits, loading: false });
      })
      .catch((error) => {
        if (!ignore) setFileSearchResult({ key: fileSearchKey, hits: [], loading: false, error: formatUserError(error) });
      });
    return () => {
      ignore = true;
    };
  }, [activeRoot, api, fileSearch, projectId, fileSearchKey, fileSearchRetry]);

  function selectTool(tool: InspectorTool) {
    if (tool !== "files") fileRequest.current += 1;
    setInspectorTab(tabForTool(tool, Boolean(previewDoc)));
  }

  /* Leaving Files abandons any read still in flight, however the surface changed. */
  const previousTool = useRef(activeTool);
  useEffect(() => {
    if (previousTool.current === "files" && activeTool !== "files") fileRequest.current += 1;
    previousTool.current = activeTool;
  }, [activeTool]);

  useEffect(() => () => { fileRequest.current += 1; }, []);

  // Once per listing, not per render: typing in the editor must not walk the tree.
  const folderNames = useMemo(() => files.map((entry) => entry.name), [files]);
  const teams = useTeams();
  const launcherState = {
    projectId, git, desktop: api.isDesktop !== false, platform: api.platform, groupId: session?.groupId, team: Boolean(teams.of(session?.id)), started: Boolean(session && (messages.length > 0 || activeRun)),
    folderNames, simulatorAttached: api.isDesktop !== false && simulatorAttachedTo(session?.id),
  };
  const PanelMark = SURFACES.find((surface) => surface.tool === activeTool)?.icon ?? PanelRightIcon;
  const launcherSurfaces = SURFACES.filter((surface) => applies(surface, launcherState));
  /* While the chooser shows, a surface's letter opens it, as the hint on each card says; typing in a field stays typing. */
  const launcherKeys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  launcherKeys.current = (event) => {
    if (activeTool !== "launcher" || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable], .sidebar, [role='dialog'], [role='menu'], [role='listbox']")) return;
    // The chooser is not in front while a dialog or menu is open over it.
    if (document.querySelector("[aria-modal='true'], .action-menu, .menu-select-pop, .header-popover")) return;
    const surface = launcherSurfaces.find((item) => item.key === event.key.toLowerCase());
    if (!surface || surface.blockedBy(launcherState)) return;
    event.preventDefault();
    selectTool(surface.tool);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => launcherKeys.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function resizeBy(delta: number) {
    setPanelWidth((current) => clampPanelWidth({
      requested: panelWidth - delta,
      current,
      available: available(),
      min: PANEL_MIN_WIDTH,
      max: PANEL_MAX_WIDTH,
      minContent: CONVERSATION_MIN_WIDTH,
    }));
  }

  /*
   * A width saved on a wide screen must not crush the conversation when the
   * window gets smaller — or when the app opens on a laptop display.
   */
  useEffect(() => {
    const refit = () => {
      setPanelWidth((current) =>
        fitPanelWidth({
          current,
          available: available(),
          min: PANEL_MIN_WIDTH,
          minContent: CONVERSATION_MIN_WIDTH,
        }),
      );
    };
    refit();
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, []);

  /*
   * A path clicked in the transcript. It used to open the file tree and stop
   * there, which is the folder the file is in rather than the file — so the
   * one thing the click was about still had to be found by hand.
   */
  useEffect(() => {
    if (!requestedFile || !projectId) return;
    if (requestedFile.projectId !== projectId || requestedFile.sessionId !== session?.id) { clearRequestedFile(); return; }
    // An absolute path names its own folder; one outside them all is not a file Capsule may read.
    const owner = owningRoot(requestedFile.path, folderRoots);
    if (owner === null) {
      setNotice(`${splitPathAndPosition(requestedFile.path).path} is outside this conversation's folders, so it can't be previewed here.`);
      clearRequestedFile();
      return;
    }
    const root = owner ?? requestedFile.root ?? conversationRoot;
    if (!root || !folderRoots.includes(root)) { clearRequestedFile(); return; }
    // Select the owning folder before starting a read; a relative path alone
    // must never inherit whichever extra folder happens to be open.
    if (activeRoot !== root) { setFileRoot(root); return; }
    const relative = toWorkspaceRelative(requestedFile.path, root);
    const line = Number(splitPathAndPosition(requestedFile.path).line);
    setPreviewLine(line > 0 ? { path: relative, line } : undefined);
    clearRequestedFile();
    followAgent.pause();
    // A full path names one file. A relative one may be from a folder the agent worked in.
    void previewFile(relative, false, { line: line > 0 ? line : undefined, elsewhere: owner === undefined });
    // The request is the trigger; folder ownership is checked inside previewFile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedFile, projectId, activeRoot]);

  const clearFileSearch = useCallback(() => setFileSearch(""), []);
  const openRoot = useCallback((root: string) => {
    setFileRoot(root);
    setExpanded(new Set());
    setExpandingAll(false);
  }, []);

  const toggleFolder = useCallback((path: string) => {
    const closing = expanded.has(path);
    if (closing) setExpandingAll(false);
    setExpanded((current) => {
      const next = new Set(current);
      if (closing) next.delete(path);
      else next.add(path);
      return next;
    });
    if (!closing) void directoryCache.load(path, true);
  }, [expanded, directoryCache]);

  useEffect(() => {
    if (!expandingAll) return;
    const next = new Set(expanded);
    for (const [folder, state] of Object.entries(directoryStates)) {
      if (folder !== "" && !expanded.has(folder)) continue;
      for (const entry of state.entries ?? []) {
        // An ignored folder such as node_modules can hold tens of thousands, and a linked one can lead back to itself; both still open by hand.
        if (entry.type !== "directory" || entry.ignored || entry.link || next.has(entry.path) || next.size >= EXPAND_ALL_LIMIT) continue;
        next.add(entry.path);
        void directoryCache.load(entry.path);
      }
    }
    if (next.size !== expanded.size) setExpanded(next);
  }, [expandingAll, expanded, directoryStates, directoryCache]);

  const refreshFiles = useCallback(() => {
    setRefreshingFiles(true);
    if (fileSearch.trim()) retryFileSearch();
    void directoryCache.refresh(["", ...expanded]).finally(() => setRefreshingFiles(false));
  }, [directoryCache, expanded, fileSearch, retryFileSearch]);

  const previewFile = useCallback(async (asked: string, again = false, link?: { line?: number; elsewhere: boolean }) => {
    if (!projectId || !activeRoot) return;
    const request = ++fileRequest.current;
    const requestedScope = fileScope.current;
    fileAskedIn.current = requestedScope;
    const current = () => request === fileRequest.current && requestedScope === fileScope.current;
    let relative = asked;
    let looked = "";
    try {
      const doc = await api.previewFile(projectId, asked, activeRoot).catch(async (missing: unknown) => {
        if (!link?.elsewhere || !current()) throw missing;
        const matches = (await api.searchFiles(projectId, asked, activeRoot).catch(() => [])).map((file: FileEntry) => file.path)
          .filter((path: string) => path === asked || path.endsWith(`/${asked}`));
        // Listed at that very path, it is there but could not be read.
        if (!current() || matches.includes(asked)) throw missing;
        if (matches.length !== 1) {
          looked = matches.length ? `Several files here end in ${asked}. Choose one in the file search.` : `No other folder here has ${asked} either.`;
          if (matches.length) setFileSearch(asked);
          throw missing;
        }
        relative = matches[0]!;
        return api.previewFile(projectId, relative, activeRoot);
      });
      if (!current()) return;
      if (link?.line && relative !== asked) setPreviewLine({ path: relative, line: link.line });
      const recovered = fileDrafts.get({ projectId, root: activeRoot, path: relative });
      lastFiles.set(requestedScope, relative);
      setPreviewDoc(doc);
      setPreview(recovered?.contents ?? doc.contents ?? "");
      setPreviewEditing(Boolean(recovered));
      setEditing(
        doc.kind === "text" && !doc.truncated && Boolean(doc.revision)
          ? {
              projectId,
              root: activeRoot,
              path: relative,
              truncated: false,
              revision: recovered?.revision ?? doc.revision ?? "",
              ending: lineEnding(doc.contents ?? ""),
            }
          : undefined,
      );
      setSaveState(recovered?.state ?? (doc.truncated ? "truncated" : "idle"));
      setReviewPath(undefined);

    } catch (error) {
      if (!current()) return;
      // Nobody asked for it just now, so a file that has gone is no news.
      if (again) { lastFiles.delete(requestedScope); return; }
      setPreviewDoc({
        path: relative,
        kind: "binary",
        truncated: false,
        size: 0,
        detail: looked ? `${formatUserError(error).replace(/\.$/, "")}. ${looked}` : formatUserError(error),
      });
      setEditing(undefined);
      setSaveState("idle");
    }
    setInspectorTab("preview");
    setInspectorOpen(true);
    if (inspectorElement.current && inspectorElement.current.clientWidth < FILES_SPLIT_MIN_WIDTH) {
      setShowTree(false);
    }
  }, [api, projectId, activeRoot, setInspectorOpen]);

  useEffect(() => {
    if (activeTool !== "files" || inspectorOpen === false || fileAskedIn.current === scope) return;
    const last = lastFiles.get(scope);
    if (last) void previewFile(last, true);
  }, [scope, activeTool, inspectorOpen, previewFile]);

  /* The open file follows the disk when an agent or a restore changes it. Unsaved text is left alone: saving it checks for itself. */
  const shownFile = useRef({ doc: previewDoc, owner: editing });
  shownFile.current = { doc: previewDoc, owner: editing };
  useEffect(() => {
    const { doc, owner } = shownFile.current;
    const unsaved = () => Boolean(owner && fileDrafts.get(owner));
    if (!fileRevision || !doc?.path || unsaved() || !projectId || !activeRoot) return;
    const request = fileRequest.current;
    const requestedScope = fileScope.current;
    void api.previewFile(projectId, doc.path, activeRoot).then((next) => {
      if (request !== fileRequest.current || requestedScope !== fileScope.current || shownFile.current.doc !== doc || shownFile.current.owner !== owner || unsaved()) return;
      // A save from this editor moves the revision on without reading the file again.
      const known = (owner && revisionRef.current.value) ?? doc.revision;
      if (next.revision ? next.revision === known : next.size === doc.size && next.contents === doc.contents) return;
      const editable = next.kind === "text" && !next.truncated && next.revision;
      setPreviewDoc(next);
      setPreview(next.contents ?? "");
      setEditing(editable ? { projectId, root: activeRoot, path: doc.path, truncated: false, revision: editable, ending: lineEnding(next.contents ?? "") } : undefined);
      if (!editable) setPreviewEditing(false);
      setSaveState(next.truncated ? "truncated" : "idle");
    }, () => undefined /* Gone or unreadable: what was read stays until it is opened again. */);
  }, [api, fileRevision, projectId, activeRoot]);

  /*
   * Follow agent. A path outside the open folder, or a file being edited by
   * hand, is left alone: following must never take a draft away.
   */
  const readOnlyPeer = api.isDesktop === false && api.remoteMode !== "control";
  // Staging and discarding stay on the computer, whatever a paired device may do.
  const desktop = api.isDesktop !== false;
  const followAgent = useFollowAgent({
    enabled: settings?.followAgent === true,
    visible: inspectorOpen && activeTool === "files",
    run: activeRun?.sessionId === session?.id ? activeRun : undefined,
    events,
    onFollow: (path) => {
      if (!activeRoot || previewEditing) return;
      const absolute = /^(?:\/|[A-Za-z]:[\\/])/u.test(path);
      if (absolute && !path.replace(/\\/gu, "/").toLowerCase().startsWith(`${activeRoot.replace(/\\/gu, "/").toLowerCase()}/`)) return;
      const relative = toWorkspaceRelative(path, activeRoot);
      const parts = relative.split("/").slice(0, -1);
      const parents = parts.map((_, index) => parts.slice(0, index + 1).join("/"));
      if (parents.length) {
        setExpanded((current) => new Set([...current, ...parents]));
        for (const parent of parents) void directoryCache.load(parent, true);
      }
      void previewFile(relative);
    },
  });
  const setFollowAgent = (on: boolean) => {
    followAgent.resume();
    void updateSettings({ followAgent: on }).catch((error: unknown) => setNotice(formatUserError(error)));
  };
  const pauseFollow = followAgent.pause;
  const previewByHand = useCallback((path: string) => { pauseFollow(); setPreviewLine(undefined); void previewFile(path); }, [pauseFollow, previewFile]);
  const fileRowActions = useFileRowActions(previewByHand);
  const toggleFolderByHand = useCallback((path: string) => { pauseFollow(); toggleFolder(path); }, [pauseFollow, toggleFolder]);
  const openRootByHand = useCallback((root: string) => { pauseFollow(); openRoot(root); }, [pauseFollow, openRoot]);
  const searchByHand = useCallback((value: string) => { pauseFollow(); setFileSearch(value); }, [pauseFollow]);
  const expandAllByHand = useCallback(() => { pauseFollow(); setExpandingAll(true); }, [pauseFollow]);
  const collapseAllByHand = useCallback(() => { pauseFollow(); setExpandingAll(false); setExpanded(new Set()); }, [pauseFollow]);

  /** Stage, Unstage and Discard for one file: only what its Git state allows. The staged diff offers only Unstage. */
  function reviewFileActions(file: { path: string }, stagedOnly = false) {
    const entry = git?.files?.find((item) => item.path === file.path);
    if (!entry) return null;
    return <>
      {fileIsStaged(entry.code) ? (
        <button type="button" className="icon-btn" title="Unstage file" aria-label={`Unstage ${entry.path}`} onClick={() => void gitUnstage(entry.path)}>
          <MinusIcon size={14} />
        </button>
      ) : null}
      {stagedOnly ? null : <>
      {entry.code[1] !== " " ? (
        <button type="button" className="icon-btn" title="Stage file" aria-label={`Stage ${entry.path}`} onClick={() => void gitStage(entry.path)}>
          <PlusIcon size={14} />
        </button>
      ) : null}
      <button type="button" className="icon-btn change-row-discard" title="Discard changes" aria-label={`Discard changes to ${entry.path}`} onClick={() => gitDiscard(entry.path)}>
        <UndoIcon size={14} />
      </button>
      </>}
    </>;
  }

  function showFileDiff(relative: string) {
    if (!projectId) return;
    setReviewPath(relative);
    setPreviewDoc(undefined);
    setEditing(undefined);
    selectTool("review");
    setInspectorOpen(true);
  }

  return (
    <>
    {checkoutPullRequest ? <PullRequestCheckoutDialog pullRequest={checkoutPullRequest} onClose={() => setCheckoutPullRequest(undefined)} /> : null}
    <aside
      ref={inspectorElement}
      className={`inspector panel-inspector${isMaximized ? " maximized" : ""}`}
      data-keymap-context="panel"
      data-resizing={resizing || sizing ? "true" : undefined}
      style={!isMaximized ? { width: `${panelWidth}px` } : undefined}
    >
      <div className="inspector-rail" onPointerDown={(event) => startResize(event, resizeBy)} title="Drag to resize pane" />

      {/*
        * One row: what this surface is on the left, the panel's own controls on
        * the right. The name is a menu of the other surfaces.
        */}
      <div className="panel-tab-bar inspector-head">
        {/*
          * The simulator portals its menus into this slot. It stays mounted
          * whichever surface shows: unmounting it in the same update as the
          * simulator left React removing the menus from a detached node.
          */}
        {/* Surfaces with their own header controls draw them here, in the titlebar's row. */}
        <span className="inspector-head-slot" ref={setHeadSlot} hidden={!HEAD_SLOT_TOOLS.has(activeTool)} data-title={SURFACES.find((surface) => surface.tool === activeTool)?.label} />
        <MenuSelect
          ariaLabel="Switch panel"
          value={activeTool}
          placeholder="Open a panel"
          iconOnly={HEAD_SLOT_TOOLS.has(activeTool)}
          icon={<PanelMark size={14} />}
          options={SURFACES.filter((surface) => offered(surface, launcherState)).map((surface) => ({
            id: surface.tool, label: surface.label, icon: <surface.icon size={14} />, disabledReason: surface.blockedBy(launcherState),
          }))}
          onChange={(id) => { const surface = SURFACES.find((item) => item.tool === id); if (surface) selectTool(surface.tool); }}
        />
        <span className="panel-breadcrumb inspector-title truncate" hidden={HEAD_SLOT_TOOLS.has(activeTool)}>
          {activeTool === "files" ? (
            <>
              {activeRoot ? (
                <span className="panel-breadcrumb-root">{folderBasename(activeRoot)}</span>
              ) : (
                <span>workspace</span>
              )}
              {previewDoc?.path?.includes("/") ? (
                <span className="panel-breadcrumb-dir">
                  /{previewDoc.path.split("/").slice(0, -1).join("/")}
                </span>
              ) : null}
              {previewDoc?.path ? (
                <span className="panel-breadcrumb-file" title={previewDoc.path}>/{folderBasename(previewDoc.path)}</span>
              ) : null}
            </>
          ) : activeTool === "review" ? (
            <>
              {git?.isRepo ? <span className="mono" title={git.branch}>{git.branch ?? "Detached HEAD"}</span> : null}
              {diffScope.kind === "turn" && !selectedPullRequest ? (
                <span className="panel-breadcrumb-count">{diffTurn ? `Turn ${diffTurn.number}` : "Saved turn"}</span>
              ) : null}
            </>
          ) : null}
        </span>
        <div className="panel-chrome-actions">
          {activeTool === "files" && !readOnlyPeer && (
            <button
              type="button"
              className={`icon-btn${followAgent.status !== "off" ? " active" : ""}`}
              title={followAgent.status === "off" ? "Follow agent: show the file the agent is on while a turn runs" : "Stop following the agent"}
              aria-label="Follow agent"
              aria-pressed={followAgent.status !== "off"}
              onClick={() => setFollowAgent(followAgent.status === "off")}
            >
              <MousePointerClickIcon size={14} />
            </button>
          )}
          {activeTool === "files" && previewDoc && activeRoot && (
            <button
              type="button"
              className={`icon-btn${showTree ? " active" : ""}`}
              title="Toggle workspace tree"
              aria-label="Toggle workspace tree"
              aria-expanded={showTree}
              onClick={() => setShowTree((prev) => !prev)}
            >
              <ColumnsIcon size={14} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title={isMaximized ? "Restore standard size" : "Maximize panel"}
            aria-label={isMaximized ? "Restore standard size" : "Maximize panel"}
            onClick={() => setIsMaximized((prev) => !prev)}
          >
            {isMaximized ? <MinimizeIcon size={14} /> : <MaximizeIcon size={14} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            title={withShortcut("Close panel", "toggle-inspector", keyBindings)}
            aria-label="Close panel"
            onClick={toggleInspector}
          >
            <XIcon size={16} />
          </button>
        </div>
      </div>

      <div className="panel-inspector-content">
        {activeTool === "launcher" && (
          <div className="panel-launcher">
            {/*
              * A short list: icon, name, key. What a panel is for sits in its
              * tooltip; one that cannot open says why on the row, because a
              * disabled control with no reason is a dead end.
              */}
            <div className="panel-launcher-list">
              {launcherSurfaces.map((surface) => {
                const Icon = surface.icon;
                const blocked = surface.blockedBy(launcherState);
                const keys = surface.command ? shortcutLabel(surface.command, keyBindings) : undefined;
                return (
                  <button
                    key={surface.tool}
                    type="button"
                    className="panel-launcher-row"
                    disabled={Boolean(blocked)}
                    aria-keyshortcuts={blocked ? undefined : surface.key.toUpperCase()}
                    title={blocked ? undefined : `${surface.detail}${keys ? ` (${keys})` : ""}`}
                    onClick={() => selectTool(surface.tool)}
                  >
                    <Icon size={16} />
                    <span className="panel-launcher-name">{surface.label}</span>
                    {surface.tool === "review" && !blocked && git?.dirty ? <span className="panel-launcher-fact"><span className="sr-only">{git.added ?? 0} lines added, {git.removed ?? 0} removed</span><span aria-hidden><span className="review-diff-add">+{git.added ?? 0}</span> <span className="review-diff-del">−{git.removed ?? 0}</span></span></span> : null}
                    {blocked ? <span className="panel-launcher-reason">{blocked}</span>
                      : <kbd className="panel-launcher-kbd" aria-hidden>{surface.key.toUpperCase()}</kbd>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTool === "files" && (
          <div className="panel-files-surface">
            <RecoverableFiles onError={setNotice} onDiscard={(owner) => {
              fileDrafts.discard(owner);
              if (editing && fileOwnerKey(editing) === fileOwnerKey(owner)) {
                saverRef.current?.discard();
                setEditing(undefined);
                setPreviewEditing(false);
                setSaveState("idle");
                void previewFile(owner.path);
              }
            }} />
            {(followAgent.status === "following" || followAgent.status === "paused") && (
              <div className="follow-agent-bar" role="status">
                {followAgent.status === "following" ? <>
                  <span className="follow-agent-dot" aria-hidden />
                  <span className="follow-agent-text">Following the agent{followAgent.path ? <> · <code title={followAgent.path}>{toWorkspaceRelative(followAgent.path, activeRoot)}</code></> : null}</span>
                  <button type="button" className="ghost" onClick={pauseFollow}>Pause</button>
                </> : <>
                  <span className="follow-agent-text">Paused while you browse Files.</span>
                  <button type="button" className="ghost" onClick={followAgent.resume}>Follow again</button>
                </>}
              </div>
            )}
            <div className={`panel-files-workspace${compactFiles ? " compact" : ""}${previewDoc ? "" : " no-file"}${(showTree || !previewDoc) && activeRoot ? " tree-visible" : ""}`}>
              <div className="panel-file-preview-pane">
                {previewDoc ? (
                  <FilePreviewView
                    doc={previewEditing ? { ...previewDoc, contents: preview } : previewDoc}
                    line={previewLine?.path === previewDoc.path ? previewLine : undefined}
                    editing={previewEditing}
                    contents={preview}
                    saveState={saveState}
                    onChange={(value) => {
                      if (!editing || !fileDrafts.change(editing, value, revisionRef.current.value)) {
                        setNotice("Unsaved file recovery is full. Save or discard another draft before continuing.");
                        return;
                      }
                      setPreview(value);
                      setSaveState("pending");
                      saverRef.current?.change(value);
                    }}
                    onMention={() => mentionFile(activeRoot ? fileRowMention({ root: activeRoot, path: previewDoc.path }, conversationRoot) : previewDoc.path)}
                    onOpen={() => {
                      if (!activeRoot) return;
                      void openPath(`${activeRoot.replace(/\/$/, "")}/${previewDoc.path}`);
                    }}
                    openIn={projectId && activeRoot ? (
                      <OpenInControl
                        target={{ projectId, sessionId: session?.id, path: `${activeRoot.replace(/\/$/, "")}/${previewDoc.path}` }}
                        what="file"
                        variant="bar"
                      />
                    ) : undefined}
                    onEdit={() => setPreviewEditing(true)}
                    onView={() => {
                      void saverRef.current?.flush();
                      setPreviewEditing(false);
                      setPreviewDoc((current) =>
                        current?.kind === "text" ? { ...current, contents: preview } : current,
                      );
                    }}
                    onReload={() => {
                      saverRef.current?.discard();
                      if (editing) fileDrafts.discard(editing);
                      void previewFile(previewDoc.path);
                    }}
                    onRetry={() => void saverRef.current?.flush()}
                    onCopy={() => void navigator.clipboard.writeText(preview).catch((error) => setNotice(formatUserError(error)))}
                    onOverwrite={() => {
                      revisionRef.current.value = undefined;
                      void saverRef.current?.flush();
                    }}
                  />
                ) : (
                  <div className="panel-empty-file-state">
                    <p>{activeRoot ? "Select a file to read it here." : "Attach a folder to browse its files."}</p>
                    {!activeRoot && (
                      <div className="actions" style={{ marginTop: 14 }}>
                        <button className="send-btn-pill" onClick={() => void pickProjectDirectory()}>
                          Attach folder
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {(showTree || !previewDoc) && activeRoot ? (
                <FileTreePane
                  listing={listing}
                  expanded={expanded}
                  childrenByDir={childrenByDir}
                  directoryStates={directoryStates}
                  onRefreshDirectory={refreshDirectory}
                  searchHits={searchHits}
                  searchLoading={fileSearchLoading}
                  searchError={currentFileSearch?.error}
                  onRetrySearch={retryFileSearch}
                  fileSearch={fileSearch}
                  folderRoots={folderRoots}
                  activeRoot={activeRoot}
                  previewPath={previewDoc?.path}
                  gitFiles={git?.files}
                  gitPrefix={git?.prefix}
                  refreshing={refreshingFiles}
                  onRefresh={refreshFiles}
                  onExpandAll={expandAllByHand}
                  onCollapseAll={collapseAllByHand}
                  onFileSearchChange={searchByHand}
                  onClearSearch={clearFileSearch}
                  onOpenRoot={openRootByHand}
                  onToggleFolder={toggleFolderByHand}
                  onPreviewFile={previewByHand}
                  rowActions={fileRowActions}
                />
              ) : null}
            </div>
          </div>
        )}

        {activeTool === "review" && (
          <div className="panel-tool-pane" ref={reviewScroll} data-keymap-context="review" data-find-pane tabIndex={-1}>
            {selectedPullRequest ? (
              <PullRequestDetailView
                key={selectedPullRequest.number}
                summary={selectedPullRequest}
                detail={pullRequestDetail}
                loading={pullRequestDetailLoading}
                error={pullRequestDetailError}
                onRefresh={() => openPullRequest(selectedPullRequest, true)}
                onLoadCommitDiff={async (oid) => {
                  if (!projectId) throw new Error("Select a project first.");
                  return await api.getCommitDiff(projectId, oid, session?.id) as string;
                }}
                onBack={() => {
                  pullRequestRequest.current += 1;
                  setSelectedPullRequest(undefined);
                  setPullRequestDetail(undefined);
                  setPullRequestDetailLoading(false);
                }}
                onOpenBrowser={() => {
                  setBrowserUrl(selectedPullRequest.url);
                  selectTool("browser");
                }}
                onOpenUrl={(url) => {
                  setBrowserUrl(url);
                  selectTool("browser");
                }}
                onSteerAgent={(prompt) => {
                  setDraft((current) => current.trim() ? `${current}\n\n${prompt}` : prompt);
                  setView("chat");
                }}
                confirm={(request) => setConfirm({ ...request, onConfirm: () => { setConfirm(undefined); request.onConfirm(); } })}
                onPostReview={api.isDesktop === false || !projectId ? undefined
                  : (review) => api.gitSubmitPullRequestReview(projectId, review, session?.id) as Promise<PullRequestReviewReceipt>}
                actions={api.isDesktop === false || !projectId ? undefined : {
                  merge: { method: (projectSettings ?? settings ?? DEFAULT_CAPSULE_SETTINGS).prMergeMethod, auto: (projectSettings ?? settings ?? DEFAULT_CAPSULE_SETTINGS).prAutoMerge },
                  run: async (action) => {
                    const said = await api.gitPullRequestAction(projectId, action, session?.id);
                    void reloadGit();
                    return said;
                  },
                }}
                stackBusy={stackBusy}
                onWork={workOnPullRequest ? () => workOnPullRequest(selectedPullRequest) : undefined}
                onSelectLayer={(number) => {
                  const listed = pullRequests?.find((item) => item.number === number);
                  if (listed) {
                    openPullRequest(listed);
                    return;
                  }
                  const url = selectedPullRequest.url.replace(/\/pull\/\d+/, `/pull/${number}`);
                  openPullRequest({
                    number,
                    url,
                    title: `Pull request #${number}`,
                    isDraft: false,
                    state: "OPEN",
                  });
                }}
                onMergeStack={(action) => {
                  const stack = pullRequestDetail?.stackDetail;
                  if (!stack) return;
                  runStackAction(
                    "Merge this stack?",
                    mergePrompt(stack, action.number),
                    "Merge stack",
                    false,
                    gitMergePullRequestStack,
                    action,
                  );
                }}
                onRebaseStack={(action) => {
                  const stack = pullRequestDetail?.stackDetail;
                  if (!stack) return;
                  runStackAction(
                    "Rebase this stack?",
                    rebasePrompt(stack),
                    "Rebase stack",
                    true,
                    gitRebasePullRequestStack,
                    action,
                  );
                }}
              />
            ) : (
              <>
            {git && !git.isRepo ? <div className="panel-empty">
              <p>{git.available === false ? "Git is not installed" : "This folder does not use Git yet"}</p>
              <span>{git.available === false ? "Install Git to see what changed here." : "Start Git here to see what each turn changes, and to undo it."}</span>
              {git.available && desktop && !readOnlyPeer ? <button type="button" className="chip" onClick={() => void initializeGit()}>Start Git in this folder</button> : null}
            </div> : <ReviewScopeBar
              selection={diffScope}
              turns={reviewTurnList.turns}
              loadingTurns={reviewTurnList.loading}
              targets={git?.isRepo ? reviewTargets : undefined}
              onBase={(base) => { if (projectId) setReviewBase(projectId, base); }}
              hasThread={Boolean(session)}
              onChoose={(value) => { if (projectId) chooseReview(projectId, reviewThread, value); }}
            />}
            {diffScope.kind === "turn" ? (
              <>
                <div className="review-turn-banner" role="note">
                  <span>
                    Read-only. What {diffTurn ? `turn ${diffTurn.number}` : "this turn"} changed, from its saved checkpoint.
                  </span>
                  <button type="button" className="chip" onClick={() => { if (projectId) chooseReview(projectId, reviewThread, "uncommitted"); }}>
                    Back to uncommitted changes
                  </button>
                </div>
                {projectId ? (
                  <ReviewDiff key={`${projectId}/${session?.id ?? ""}`} projectId={projectId} sessionId={session?.id} thread={reviewThread}
                    selection={diffScope} ignoreWhitespace={ignoreWhitespace} onShowAll={() => setReviewPath(undefined)} />
                ) : null}
              </>
            ) : (
              <>
            {/*
              * The full panel stays while git status loads (it can be slow); only a
              * definite "not a repository" collapses it. Nothing here invents a branch.
              */}
            {git && !git.isRepo ? null : <>
            {/* The diff lists every file under its own header, so this list stays folded until someone wants the short view. */}
            {git?.files?.length ? <details className="panel-review-files review-files-fold">
              <summary>Changed files</summary>
              {git.files.map((entry) => (
                  <div className="change-row" key={entry.path}>
                    <button className="list-item" onClick={() => showFileDiff(entry.path)}>
                      <DiffIcon size={12} />
                      <span className="truncate">{entry.path}</span>
                      {entry.added !== undefined || entry.removed !== undefined ? (
                        <span className="change-row-stat">{entry.added ? <span className="review-diff-add">+{entry.added}</span> : null} {entry.removed ? <span className="review-diff-del">−{entry.removed}</span> : null}</span>
                      ) : null}
                      <span className="meta" title={changeStatus(entry.code).title}>{changeStatus(entry.code).letter}</span>
                    </button>
                    {desktop && <span className="change-row-actions">{reviewFileActions(entry)}</span>}
                  </div>
              ))}
            </details> : null}
            </>}

            {git?.isRepo && projectId ? (
              <ReviewDiff key={`${projectId}/${session?.id ?? ""}`} projectId={projectId} sessionId={session?.id} thread={reviewThread}
                selection={diffScope} ignoreWhitespace={ignoreWhitespace} path={reviewPath} onShowAll={() => setReviewPath(undefined)} onShowFile={showFileDiff}
                headerTools={!desktop || !["uncommitted", "unstaged", "staged"].includes(diffScope.kind) ? undefined : (file) => reviewFileActions(file, diffScope.kind === "staged")} />
            ) : git && !artifacts.some((item) => item.kind === "patch" && item.content) ? null : (
              <div className="panel-diff-section">
                <h4 className="sr-only">Diff</h4>
                {artifacts
                  .filter((item) => item.kind === "patch" && item.content)
                  .map((artifact) => (
                    <div key={artifact.id}>
                      <h5>{artifact.title}</h5>
                      <DiffView text={artifact.content ?? ""} />
                    </div>
                  ))}
                {artifacts.every((item) => item.kind !== "patch" || !item.content) && (
                  <p className="faint">{git ? "No diff to show." : "Reading git status…"}</p>
                )}
              </div>
            )}

            {git && !git.isRepo ? null : <PullRequestList
              key={`pulls:${projectId}/${session?.id ?? ""}`}
              items={pullRequests}
              loading={pullRequestsLoading}
              error={pullRequestsError}
              onSelect={openPullRequest}
              onWork={workOnPullRequest}
              onRefresh={() => {
                forceNextListRead.current = true;
                setListRefreshVersion((value) => value + 1);
              }}
            />}

            {/* Pinned to the pane's foot, so committing never waits for the end of a long diff. */}
            {!readOnlyPeer && git?.isRepo !== false && <div className="review-foot">
              {git?.isRepo && git.files?.length ? <ReviewCheck key={`check:${session?.id ?? ""}`} /> : null}
              {git?.isRepo ? <SecondOpinionRow key={`opinion:${session?.id ?? ""}`} /> : null}
              {git?.isRepo ? <ReviewCommitForm key={`${projectId}/${session?.id ?? ""}/${session?.workingDirectory ?? project?.workingDirectory ?? ""}`}
                files={git.files ?? []} folder={session?.workingDirectory ?? project?.workingDirectory ?? ""} onCommit={gitCommit} failure={gitFailure} operation={Boolean(git.operation)}
                footer={(commitAndPush, busy) => <div className="panel-review-header"><ReviewGitActions lead={commitAndPush} disabled={busy} /></div>} />
                : <div className="panel-review-header"><ReviewGitActions /></div>}
            </div>}
              </>
            )}
              </>
            )}
          </div>
        )}

        {(activeTool === "browser" || keptBrowser === browserKey) && (
          <InspectorHeadSlot.Provider value={activeTool === "browser" ? headSlot : null}>
          <div className="inspector-browser" data-behind={activeTool === "browser" ? undefined : ""} inert={activeTool !== "browser"}>
          <EmbeddedBrowser
            key={browserKey}
            shown={activeTool === "browser"}
            memoryKey={session?.id ?? projectId ?? "inbox"}
            address={browserUrl}
            onAddressChange={setBrowserUrl}
            localServers={localServers}
            serversLoading={serversLoading}
            serversError={serversError}
            onRetryServers={() => setServersRefresh((value) => value + 1)}
            onOpenExternal={(url) => void openPath(url)}
          />
          </div>
          </InspectorHeadSlot.Provider>
        )}

        {/* Keyed by thread: an attach that finishes after a switch must not land on the new thread. */}
        {activeTool === "simulator" && (
          <InspectorHeadSlot.Provider value={headSlot}>
            <SimulatorPane key={session?.id ?? "inbox"} />
          </InspectorHeadSlot.Provider>
        )}

        {activeTool === "side" && <SideChatPane key={session?.id} />}

        {activeTool === "agents" && <div className="panel-tool-pane"><ThreadAgents /></div>}

        {activeTool === "compare" && <div className="panel-tool-pane"><ComparePane /></div>}

        {activeTool === "team" && <div className="panel-tool-pane team-tool"><TeamPane /></div>}

      </div>
    </aside>
    </>
  );
}
