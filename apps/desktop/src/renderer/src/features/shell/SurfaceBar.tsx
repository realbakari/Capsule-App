import { useEffect, useRef, useState } from "react";
import "./surface-bar.css";
import { ThreadDetailsRows } from "../threads/ThreadDetails";
import { applyBranchPrefix, favoriteOpenInApp, folderBasename, harnessCapabilities } from "@capsule/shared";
import { OpenInControl } from "../open-in/OpenInPicker";
import { useOpenIn } from "../open-in/useOpenIn";
import { OPEN_IN_EVENT } from "../../lib/shortcuts-event";
import { OPEN_BRANCH_MENU_EVENT } from "../../lib/git-palette";
import { gitStanding } from "../../lib/git-plan";
import { formatUserError } from "../../lib/errors";
import { formatProjectRoot, sameFolder } from "../../lib/paths";
import { useWorkspace } from "../../lib/workspace";
import { revealLabel } from "./file-row-actions";
import { withShortcut } from "../../lib/keybindings";
import { BackgroundTasks } from "./BackgroundTasks";
import { ApplyToLocalRow } from "../apply/ApplyToLocal";
import { ProjectActionsControl } from "./ProjectActionsControl";
import { HeaderPopover } from "./HeaderPopover";
import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, DiffSquareIcon, FolderIcon, FolderOpenIcon, GitBranchIcon, ListIcon, LaptopIcon, PanelRightIcon, PlusIcon, TerminalIcon } from "./icons";

/**
 * Three controls in the titlebar, the same everywhere: what this conversation
 * is working with, the terminal under it, and the panel beside it. The panel's
 * own title picks what it shows.
 */
export function SurfaceBar() {
  const { api, project, session, gitError, inspectorOpen, openInspector, toggleInspector, terminalOpen, setTerminalOpen, setNotice, keyBindings } = useWorkspace();
  const [details, setDetails] = useState(false);
  /* Bumped by the Open in shortcut when there is no favorite: details opens with the app list showing. */
  const [pickApp, setPickApp] = useState(0);
  /* Bumped by the palette's Switch branch… row: details opens with the branch menu showing. */
  const [pickBranch, setPickBranch] = useState(0);
  const detailsAnchor = useRef<HTMLDivElement>(null);
  const openIn = useOpenIn();
  const desktop = api.isDesktop !== false;
  const terminalCwd = session?.workingDirectory ?? project?.workingDirectory;

  useEffect(() => {
    const onOpenIn = () => {
      if (api.isDesktop === false || typeof api.listOpenInApps !== "function") return;
      if (!project || !terminalCwd) { setNotice("Open a folder first, then open it in another app."); return; }
      const target = { projectId: project.id, sessionId: session?.id };
      void api.listOpenInApps(target.projectId, target.sessionId).then((catalog) => {
        const favorite = favoriteOpenInApp(catalog);
        if (favorite) { void openIn(favorite.id, target); return; }
        setPickApp((value) => value + 1);
        setPickBranch(0);
        setDetails(true);
      }, (error: unknown) => setNotice(formatUserError(error)));
    };
    window.addEventListener(OPEN_IN_EVENT, onOpenIn);
    return () => window.removeEventListener(OPEN_IN_EVENT, onOpenIn);
  }, [api, project, session?.id, terminalCwd, openIn, setNotice]);

  useEffect(() => {
    const onBranchMenu = () => {
      setPickBranch((value) => value + 1);
      setPickApp(0);
      setDetails(true);
    };
    window.addEventListener(OPEN_BRANCH_MENU_EVENT, onBranchMenu);
    return () => window.removeEventListener(OPEN_BRANCH_MENU_EVENT, onBranchMenu);
  }, []);

  return (
    <div className="surface-bar" role="toolbar" aria-label="Panels">
      <div ref={detailsAnchor} className="surface-bar-details">
        <button type="button" className={`icon-btn${details ? " active" : ""}${gitError ? " has-notice" : ""}`} title={gitError ? "Conversation details · Git status could not be read" : "Conversation details"} aria-label={gitError ? "Conversation details, Git status could not be read" : "Conversation details"} aria-expanded={details} onClick={() => { setPickApp(0); setPickBranch(0); setDetails((open) => !open); }}>
          <ListIcon size={16} /><span>Details</span>
        </button>
        {details && (
          <HeaderPopover anchor={detailsAnchor} label="Conversation details" className="session-details" onClose={() => setDetails(false)}>
            <SessionDetails key={`${pickApp}/${pickBranch}`} pickApp={pickApp > 0} pickBranch={pickBranch > 0} onReview={() => { setDetails(false); openInspector("changes"); }} onClose={() => setDetails(false)} />
          </HeaderPopover>
        )}
      </div>
      {/* The real terminal under the conversation: a shell needs a folder, and a paired viewer has no machine to run one on. */}
      {desktop ? (
        <button
          type="button"
          className={`icon-btn${terminalOpen ? " active" : ""}`}
          disabled={!terminalCwd}
          title={terminalCwd ? withShortcut("Toggle terminal", "toggle-terminal", keyBindings) : "Open a folder to use the terminal"}
          aria-label="Toggle terminal"
          aria-pressed={terminalOpen}
          onClick={() => setTerminalOpen(!terminalOpen)}
        >
          <TerminalIcon size={16} /><span>Terminal</span>
        </button>
      ) : null}
      <button
        type="button"
        className={`icon-btn${inspectorOpen ? " active" : ""}`}
        title={withShortcut("Toggle panel", "toggle-inspector", keyBindings)}
        aria-label="Toggle panel"
        aria-pressed={inspectorOpen}
        onClick={toggleInspector}
      >
        <PanelRightIcon size={16} /><span>Panel</span>
      </button>
    </div>
  );
}

/** Where this conversation runs, what changed, and what is running. */
function SessionDetails({ onReview, onClose, pickApp, pickBranch }: { onReview: () => void; onClose: () => void; pickApp: boolean; pickBranch: boolean }) {
  const { api, project, session, git, gitError, openTerminal, initializeGit, setNotice, harnesses } = useWorkspace();
  /* What it ran on, even once its session is closed. A closed one that recorded none cannot say. */
  const route = session?.openclawSessionKey ? session.openclawSessionKey.startsWith("direct:") ? "direct" : "openclaw"
    : !session || session.harnessState === "closed" ? undefined : harnessCapabilities({ harness: harnesses?.find((item) => item.id === session.harnessId), session }).route;
  const folder = session?.workingDirectory ?? project?.workingDirectory;
  const reveal = async () => {
    if (!folder) return;
    try { await api.openPath(folder); } catch (error) { setNotice(formatUserError(error)); }
  };
  return (
    <div className="session-details-body">
      <section aria-label="Environment">
        {api.isDesktop === false ? <p className="session-details-row"><LaptopIcon size={14} /><span>{api.remoteMode === "control" ? "Paired device, with conversation control" : "Paired device, reading this computer"}</span></p>
          : route ? <p className="session-details-row"><LaptopIcon size={14} /><span>{route === "direct" ? "Runs on this computer" : "Runs through the Gateway"}</span></p> : null}
        {folder && (
          <div className="session-details-row" title={folder}>
            <FolderIcon size={14} />
            <span className="truncate">{project?.name ?? folderBasename(folder)} <span className="faint">· {formatProjectRoot(folder, { home: window.capsule?.homeDir })}</span></span>
            {/* Open the folder where you work on it, from the row that names it. */}
            {api.isDesktop !== false ? <span className="session-details-row-actions">
              <button type="button" className="icon-btn" title={revealLabel(api.platform)} aria-label={revealLabel(api.platform)} onClick={() => void reveal()}><FolderOpenIcon size={14} /></button>
            </span> : null}
          </div>
        )}
        {folder && project && api.isDesktop !== false ? (
          <OpenInControl target={{ projectId: project.id, sessionId: session?.id }} what="folder" variant="row" startOpen={pickApp} onTerminal={() => void openTerminal()} />
        ) : null}
        <BranchRow startOpen={pickBranch} />
        <ApplyToLocalRow onApply={onClose} />
      </section>
      {gitError ? (
        <section aria-label="Changes">
          <p className="session-details-note" role="status"><AlertTriangleIcon size={14} /><span>{gitError}</span></p>
        </section>
      ) : git?.isRepo && (
        <section className="session-details-changes-row" aria-label="Changes">
          {/* One row to Review, where committing, pushing and pulling are. */}
          <button type="button" className="session-details-action" title="Open Review" onClick={onReview}>
            <DiffSquareIcon size={14} />
            <span>Changes</span>
            <span className="session-details-changes">
              {git.dirty ? <span><span className="sr-only">{git.added ?? 0} lines added, {git.removed ?? 0} removed</span><span aria-hidden><span className="added">+{git.added ?? 0}</span> <span className="removed">−{git.removed ?? 0}</span></span></span> : null}
              {gitStanding(git) ? <span className="faint">{gitStanding(git)}</span> : git.dirty ? null : <span className="faint">None</span>}
            </span>
          </button>
        </section>
      )}
      {folder && api.isDesktop !== false && (
        <section className="session-details-actions" aria-label="Workspace actions">
          <ProjectActionsControl onRun={onClose} />
          {git?.available && !git.isRepo ? (
            <button type="button" className="session-details-action" onClick={() => void initializeGit()}>
              <GitBranchIcon size={14} /><span>Initialize Git in this folder</span>
            </button>
          ) : null}
        </section>
      )}
      <ThreadDetailsRows />
      <BackgroundTasks />
    </div>
  );
}

/*
 * The checked-out branch, and switching it. The composer offers this only
 * before the first message, so a started conversation switches here. Remote
 * branches check out as local branches that track them; a name nobody has
 * yet can be created. A paired device sees the name without the menu: every
 * branch change is a write it cannot make.
 */
function BranchRow({ startOpen = false }: { startOpen?: boolean }) {
  const { api, git, project, sessions, settings, checkoutBranch, gitCreateBranch, setSessionId } = useWorkspace();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => { if (startOpen) setOpen(true); }, [startOpen]);
  if (!git?.branch) return null;
  if (api.isDesktop === false) {
    return <p className="session-details-row"><GitBranchIcon size={14} /><span className="mono">{git.branch}</span></p>;
  }
  const needle = query.trim().toLowerCase();
  const matches = (branch: string) => !needle || branch.toLowerCase().includes(needle);
  const local = git.branches.filter(matches);
  const remote = (git.remoteBranches ?? []).filter(matches);
  const created = query.trim() ? applyBranchPrefix(settings?.branchPrefix, query.trim()) : "";
  const canCreate = Boolean(created) && !git.branches.includes(created);
  const elsewhere = git.checkedOutElsewhere ?? {};
  const threadAt = (folder: string) => sessions.find((item) => item.projectId === project?.id && item.workingDirectory && sameFolder(item.workingDirectory, folder));
  const close = () => { setOpen(false); setQuery(""); };
  const choose = (branch: string) => {
    close();
    if (branch !== git.branch) void checkoutBranch(branch);
  };
  const create = () => {
    close();
    void gitCreateBranch(query.trim());
  };
  return (
    <div className="session-details-anchor" ref={anchor}>
      <button type="button" className="session-details-action" aria-haspopup="dialog" aria-expanded={open} title="Switch or create a branch" onClick={() => setOpen((value) => !value)}>
        <GitBranchIcon size={14} /><span className="mono">{git.branch}</span><ChevronDownIcon size={12} />
      </button>
      {open && (
        <HeaderPopover anchor={anchor} label="Switch branch" className="branch-menu" onClose={close}>
          <input
            className="branch-menu-search"
            type="search"
            aria-label="Find or create a branch"
            placeholder="Find or create a branch"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              // The name as typed wins over a longer branch that contains it.
              const exact = [...local, ...remote].find((branch) => branch.toLowerCase() === needle);
              const working = exact && elsewhere[exact] ? threadAt(elsewhere[exact]) : undefined;
              if (exact && elsewhere[exact]) {
                if (!working) return;
                close();
                setSessionId(working.id);
                return;
              }
              const first = exact ?? local.find((branch) => !elsewhere[branch]) ?? remote[0];
              if (first) choose(first);
              else if (canCreate) create();
            }}
          />
          {local.map((branch) => {
            const folder = elsewhere[branch];
            const thread = folder ? threadAt(folder) : undefined;
            if (folder) {
              return (
                <button key={branch} type="button" disabled={!thread}
                  title={thread ? `Open the conversation working on ${branch}` : `Checked out in another worktree, at ${folder}`}
                  onClick={() => { close(); if (thread) setSessionId(thread.id); }}>
                  <span className="branch-menu-spacer" aria-hidden />
                  <span className="mono">{branch}</span>
                  <span className="branch-menu-where">{thread ? "open thread" : "other worktree"}</span>
                </button>
              );
            }
            return (
              <button key={branch} type="button" aria-current={branch === git.branch ? "true" : undefined} onClick={() => choose(branch)}>
                {branch === git.branch ? <CheckIcon size={14} /> : <span className="branch-menu-spacer" aria-hidden />}
                <span className="mono">{branch}</span>
              </button>
            );
          })}
          {remote.length ? <h5 className="branch-menu-heading">Remote</h5> : null}
          {remote.map((branch) => (
            <button key={branch} type="button" title={`Check out ${branch.slice(branch.indexOf("/") + 1)}, tracking ${branch}`} onClick={() => choose(branch)}>
              <span className="branch-menu-spacer" aria-hidden />
              <span className="mono">{branch}</span>
            </button>
          ))}
          {canCreate ? (
            <button type="button" onClick={create}>
              <PlusIcon size={14} />
              <span>Create branch <span className="mono">{created}</span></span>
            </button>
          ) : null}
          {!local.length && !remote.length && !canCreate ? <p className="branch-menu-empty">No branch matches.</p> : null}
        </HeaderPopover>
      )}
    </div>
  );
}
