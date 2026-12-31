import { useEffect, useRef, useState } from "react";
import "./surface-bar.css";
import { ThreadDetailsRows } from "../threads/ThreadDetails";
import { applyBranchPrefix, favoriteOpenInApp, harnessCapabilities } from "@capsule/shared";
import { OpenInControl } from "../open-in/OpenInPicker";
import { useOpenIn } from "../open-in/useOpenIn";
import { OPEN_IN_EVENT } from "../../lib/shortcuts-event";
import { OPEN_BRANCH_MENU_EVENT } from "../../lib/git-palette";
import { changedNames, changesHeadline, gitStanding } from "../../lib/git-plan";
import { formatUserError } from "../../lib/errors";
import { usePanelCovers } from "../../lib/narrow";
import { formatProjectRoot, sameFolder } from "../../lib/paths";
import { matchesSearch, namedBy } from "../../lib/menu-search";
import { useWorkspace } from "../../lib/workspace";
import { revealLabel } from "./file-row-actions";
import { withShortcut } from "../../lib/keybindings";
import { BackgroundTasks } from "./BackgroundTasks";
import { ApplyToLocalRow } from "../apply/ApplyToLocal";
import { ProjectActionsControl } from "./ProjectActionsControl";
import { DetailRow } from "./DetailRow";
import { HeaderPopover } from "./HeaderPopover";
import { LineCounts } from "./LineCounts";
import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, FolderOpenIcon, ListIcon, PanelRightIcon, PlusIcon, TerminalIcon } from "./icons";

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
  const covered = usePanelCovers() && inspectorOpen;
  const terminalShown = terminalOpen && !covered;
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
          className={`icon-btn${terminalShown ? " active" : ""}`}
          disabled={!terminalCwd}
          title={terminalCwd ? withShortcut("Toggle terminal", "toggle-terminal", keyBindings) : "Open a folder to use the terminal"}
          aria-label="Toggle terminal"
          aria-pressed={terminalShown}
          onClick={() => setTerminalOpen(!terminalShown)}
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

/** What changed, then where this conversation works and what is running. */
function SessionDetails({ onReview, onClose, pickApp, pickBranch }: { onReview: () => void; onClose: () => void; pickApp: boolean; pickBranch: boolean }) {
  const { api, project, session, openTerminal, setNotice, harnesses } = useWorkspace();
  /* What it ran on, even once its session is closed. A closed one that recorded none cannot say. */
  const route = session?.openclawSessionKey ? session.openclawSessionKey.startsWith("direct:") ? "direct" : "openclaw"
    : !session || session.harnessState === "closed" ? undefined : harnessCapabilities({ harness: harnesses?.find((item) => item.id === session.harnessId), session }).route;
  const desktop = api.isDesktop !== false;
  const runs = !desktop ? api.remoteMode === "control" ? "Paired device, with conversation control" : "Paired device, reading this computer"
    : route ? route === "direct" ? "On this computer" : "Through the Gateway" : undefined;
  const folder = session?.workingDirectory ?? project?.workingDirectory;
  const reveal = async () => {
    if (!folder) return;
    try { await api.openPath(folder); } catch (error) { setNotice(formatUserError(error)); }
  };
  return (
    <div className="session-details-body">
      <ChangesLead onReview={onReview} />
      <div className="detail-rows">
        {runs ? <DetailRow label="Runs"><span className="detail-text">{runs}</span></DetailRow> : null}
        {folder && (
          <DetailRow label="Folder">
            {/* Capsule named a worktree's folder itself, so the project says more than the path does. */}
            {session?.workspaceMode === "worktree" && project
              ? <span className="detail-text" title={folder}>Worktree of {project.name}</span>
              : <FolderPath path={formatProjectRoot(folder, { home: window.capsule?.homeDir })} title={folder} />}
            {desktop ? <button type="button" className="icon-btn" title={revealLabel(api.platform)} aria-label={revealLabel(api.platform)} onClick={() => void reveal()}><FolderOpenIcon size={14} /></button> : null}
          </DetailRow>
        )}
        {folder && project && desktop ? (
          <DetailRow label="Open in">
            <OpenInControl target={{ projectId: project.id, sessionId: session?.id }} what="folder" variant="row" startOpen={pickApp} onTerminal={() => void openTerminal()} />
          </DetailRow>
        ) : null}
        <BranchRow startOpen={pickBranch} />
        <ApplyToLocalRow onApply={onClose} />
        {folder && desktop ? <ProjectActionsControl onRun={onClose} /> : null}
        <BackgroundTasks />
        <ThreadDetailsRows />
      </div>
    </div>
  );
}

/** A path that gives up its beginning before the folder's own name, slash and all. */
function FolderPath({ path, title }: { path: string; title: string }) {
  const cut = Math.max(path.lastIndexOf("/"), 0);
  return (
    <span className="detail-text detail-path" title={title}>
      {cut > 0 ? <span className="detail-path-start">{path.slice(0, cut)}</span> : null}
      <span className="detail-path-end">{path[cut] === "/" ? <><span className="detail-path-slash">/</span>{path.slice(cut + 1)}</> : path}</span>
    </span>
  );
}

/** Details opens on the state of the work, and leads to Review, where committing, pushing and pulling are. */
function ChangesLead({ onReview }: { onReview: () => void }) {
  const { api, git, gitError, project, session, initializeGit } = useWorkspace();
  if (gitError) {
    return (
      <section className="details-lead" aria-label="Changes">
        <p className="details-lead-error" role="status"><AlertTriangleIcon size={14} /><span>{gitError}</span></p>
      </section>
    );
  }
  if (!git) return null;
  if (!git.isRepo) {
    const folder = session?.workingDirectory ?? project?.workingDirectory;
    if (!folder) return null;
    return (
      <section className="details-lead" aria-label="Changes">
        <p className="details-lead-title">{git.available ? "This folder does not use Git yet" : "Git is not installed"}</p>
        {git.available && api.isDesktop !== false
          ? <button type="button" className="details-lead-start" onClick={() => void initializeGit()}>Start Git in this folder</button>
          : <p className="details-lead-note">Without it, Capsule can’t show or undo what a turn changed.</p>}
      </section>
    );
  }
  const standing = gitStanding(git);
  const names = git.dirty ? changedNames(git.files) : "";
  return (
    <button type="button" className="details-lead" onClick={onReview}>
      <span className="details-lead-line">
        <span className="details-lead-title">{changesHeadline(git)}</span>
        {git.dirty ? <LineCounts added={git.added} removed={git.removed} /> : null}
        <span className="details-lead-go">Review<ChevronRightIcon size={12} /></span>
      </span>
      {standing || names ? (
        <span className="details-lead-note">
          {standing ? <span className="details-lead-standing">{standing}</span> : null}
          {names ? <span className="truncate">{names}</span> : null}
        </span>
      ) : null}
    </button>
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
    return <DetailRow label="Branch"><span className="detail-text">{git.branch}</span></DetailRow>;
  }
  const matches = (branch: string) => matchesSearch(branch, query);
  const local = git.branches.filter(matches);
  const remote = (git.remoteBranches ?? []).filter(matches);
  const created = query.trim() ? applyBranchPrefix(settings?.branchPrefix, query.trim()) : "";
  const canCreate = Boolean(created) && !git.branches.includes(created);
  const elsewhere = git.checkedOutElsewhere ?? {};
  const missing = git.missingWorktrees ?? {};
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
    <DetailRow label="Branch"><div className="session-details-anchor" ref={anchor}>
      <button type="button" className="session-details-action" aria-haspopup="dialog" aria-expanded={open} title="Switch or create a branch" onClick={() => setOpen((value) => !value)}>
        <span className="detail-text">{git.branch}</span><ChevronDownIcon size={12} />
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
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              // The name as typed wins over a longer branch that contains it.
              const exact = namedBy([...local, ...remote], query);
              const working = exact && elsewhere[exact] ? threadAt(elsewhere[exact]) : undefined;
              if (exact && elsewhere[exact]) {
                if (!working) return;
                close();
                setSessionId(working.id);
                return;
              }
              const first = exact ?? local.find((branch) => !elsewhere[branch] && !missing[branch]) ?? remote[0];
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
              <button key={branch} type="button" aria-current={branch === git.branch ? "true" : undefined} onClick={() => choose(branch)}
                title={missing[branch] ? `Its worktree folder no longer exists: ${missing[branch]}` : undefined}>
                {branch === git.branch ? <CheckIcon size={14} /> : <span className="branch-menu-spacer" aria-hidden />}
                <span className="mono">{branch}</span>
                {missing[branch] ? <span className="branch-menu-where">folder missing</span> : null}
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
    </div></DetailRow>
  );
}
