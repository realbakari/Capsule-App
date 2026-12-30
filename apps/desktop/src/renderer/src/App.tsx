import { useEffect, type CSSProperties } from "react";
import { Conversation } from "./features/conversation/Conversation";
import { ChannelsProvider } from "./features/channels/Channels";
import { ChannelsView } from "./features/channels/ChannelsView";
import { ProjectView } from "./features/project/ProjectView";
import { SkillsDirectory } from "./features/library/SkillsDirectory";
import { UsageView } from "./features/library/UsageView";
import { BoardView } from "./features/board/BoardView";
import { SettingsView } from "./features/settings/SettingsView";
import { NewPullRequest } from "./features/git-writing/NewPullRequest";
import { ConfirmDialog } from "./features/shell/ConfirmDialog";
import { TooltipLayer } from "./features/shell/TooltipLayer";
import { ContentSearch } from "./features/shell/ContentSearch";
import { FilePicker } from "./features/shell/FilePicker";
import { Inspector } from "./features/shell/Inspector";
import { savedSimulator } from "./features/shell/SimulatorPane";
import { Palette } from "./features/shell/Palette";
import { Sidebar } from "./features/shell/Sidebar";
import { Titlebar } from "./features/shell/Titlebar";
import { RemoteSessionBanner } from "./features/shell/RemoteSessionBanner";
import { Toasts } from "./features/toasts/Toasts";
import { TriageHost } from "./features/triage/TriageHost";
import { ToastProvider } from "./lib/toasts";
import { CustomizationNotices } from "./features/customization/CustomizationNotices";
import { ShortcutsSheet } from "./features/shell/ShortcutsSheet";
import { ChordHint } from "./features/settings/ChordHint";
import { AboutModal } from "./features/settings/AboutModal";
import { ViewErrorBoundary } from "./features/shell/ErrorBoundary";
import { useSidebarSwipe } from "./lib/useSidebarSwipe";
import { WorkspaceProvider, useWorkspace } from "./lib/workspace";
import { ApplyToLocalProvider } from "./features/apply/ApplyToLocal";
import { ThreadShareProvider } from "./features/share/ThreadShare";
import { ImportSessionsProvider } from "./features/import/ImportSessions";
import { HandoffProvider } from "./features/handoff/Handoff";
import { ThreadActionsProvider } from "./features/threads/ThreadActions";
import { BestOfNProvider } from "./features/best-of-n/BestOfN";
import { TeamsProvider } from "./features/teams/Teams";
import { reopenWorkspace, StartupScreen, useAppClosing } from "./features/shell/StartupScreen";

/** Hands a conversation's attached simulator to main as it opens. The panel does so too, but it may never be opened. */
function useSavedSimulator(): void {
  const { api, sessionId } = useWorkspace();
  useEffect(() => {
    const saved = sessionId && api.isDesktop !== false ? savedSimulator(sessionId) : undefined;
    if (sessionId && saved) void api.attachSimulator(sessionId, saved).catch(() => undefined);
  }, [api, sessionId]);
}

function Shell() {
  const {
    view,
    inspectorOpen,
    ready,
    startupError,
    refresh,
    sidebarCollapsed,
    sidebarWidth,
    setSidebarCollapsed,
    aboutOpen,
    setAboutOpen,
  } = useWorkspace();
  const closing = useAppClosing(startupError);
  useSidebarSwipe(sidebarCollapsed, setSidebarCollapsed);
  const style = { "--sidebar-width": `${sidebarWidth}px` } as CSSProperties;

  /*
   * The window is hidden until this fires. Waiting for the first paint alone
   * revealed the workspace before it had any projects or conversations in it,
   * so the app appeared with an empty sidebar and a blank thread and filled in
   * afterwards. Two frames after the first render that has data: React has
   * committed and the browser has drawn it.
   */
  useEffect(() => {
    if (!ready || closing) return;
    let paintedFrame: number | undefined;
    const frame = requestAnimationFrame(() => {
      paintedFrame = requestAnimationFrame(() => void window.capsule.rendererReady?.());
    });
    return () => {
      cancelAnimationFrame(frame);
      if (paintedFrame !== undefined) cancelAnimationFrame(paintedFrame);
    };
  }, [ready, closing]);
  useSavedSimulator();
  if (!ready || closing) {
    return <StartupScreen error={startupError} closing={closing} retry={() => reopenWorkspace().then(refresh)} />;
  }
  return (
    <div
      className={`app ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      style={style}
    >
      <Sidebar />
      <div className="sidebar-swipe-edge" aria-hidden />
      {!sidebarCollapsed && <button type="button" className="sidebar-scrim" aria-label="Close sidebar" tabIndex={-1} onClick={() => setSidebarCollapsed(true)} />}
      <div className="workspace">
        <Titlebar />
        <RemoteSessionBanner />
        <CustomizationNotices />
        <div className="workspace-body">
          <div className="conversation-host" hidden={view !== "chat"}>
            <ViewErrorBoundary label="Conversation"><Conversation /></ViewErrorBoundary>
          </div>
          <ViewErrorBoundary key={view} label="This view">
            {view === "channels" && <ChannelsView />}
            {view === "project" && <ProjectView />}
            {view === "skills" && <section className="panel skills-panel"><div className="panel-inner"><SkillsDirectory /></div></section>}
            {view === "usage" && <UsageView />}
            {view === "settings" && <SettingsView />}
            {view === "board" && <BoardView />}
          </ViewErrorBoundary>
        </div>
      </div>
      {/* The panel runs the full height of the window, its header in the titlebar's row, so a surface like the simulator gets that row back. */}
      {view === "chat" && inspectorOpen && (
        <ViewErrorBoundary label="Inspector">
          <Inspector />
        </ViewErrorBoundary>
      )}
      <ViewErrorBoundary compact label="Command palette">
        <Palette />
      </ViewErrorBoundary>
      <ViewErrorBoundary compact label="File picker">
        <FilePicker />
      </ViewErrorBoundary>
      <ViewErrorBoundary compact label="Search">
        <ContentSearch />
      </ViewErrorBoundary>
      <NewPullRequest />
      <ConfirmDialog />
      <TriageHost />
      <ShortcutsSheet />
      <ChordHint />
      <TooltipLayer />
      <Toasts />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <WorkspaceProvider>
        <ApplyToLocalProvider>
          <ThreadShareProvider>
            <BestOfNProvider>
              <TeamsProvider>
              <ChannelsProvider>
              <ImportSessionsProvider>
                <HandoffProvider>
                  <ThreadActionsProvider>
                    <Shell />
                  </ThreadActionsProvider>
                </HandoffProvider>
              </ImportSessionsProvider>
              </ChannelsProvider>
              </TeamsProvider>
            </BestOfNProvider>
          </ThreadShareProvider>
        </ApplyToLocalProvider>
      </WorkspaceProvider>
    </ToastProvider>
  );
}
