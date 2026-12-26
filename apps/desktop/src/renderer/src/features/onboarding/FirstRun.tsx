import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { HarnessStatus, SuggestedProject } from "@capsule/shared";
import { harnessReadinessLabel, isFeaturedHarness } from "../../lib/harness";
import { useModalFocus } from "../../lib/modal-focus";
import { formatUserError } from "../../lib/errors";
import { formatProjectRoot, projectForFolder } from "../../lib/paths";
import { useWorkspace } from "../../lib/workspace";
import { AgentStoreControls } from "../harness/AgentStoreControls";
import { useAgentStore } from "../harness/agent-store";
import { SignInDialog } from "../harness/SignInDialog";
import { AgentGlyph } from "../shell/AgentGlyph";
import { CloneRepositoryDialog } from "../shell/CloneRepositoryDialog";
import { CheckIcon, FolderIcon, FolderOpenIcon, GitBranchIcon, RefreshIcon } from "../shell/icons";
import { agentIsReady, firstRunAgent, onFirstRunRequest, ownProjects, projectsWithFolder, shouldOpenFirstRun, updateSetupMarks } from "./setup-progress";
import "./onboarding.css";

/** Opens first run for a new profile, and whenever the palette or the checklist asks. */
export function FirstRunHost() {
  const { api, settings, projects } = useWorkspace();
  const desktop = api.isDesktop !== false;
  const projectCount = ownProjects(projects).length;
  const [open, setOpen] = useState(false);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !shouldOpenFirstRun({ desktop, settings, projectCount })) return;
    opened.current = true;
    setOpen(true);
  }, [desktop, settings, projectCount]);
  useEffect(() => onFirstRunRequest(() => { if (desktop) setOpen(true); }), [desktop]);
  useEffect(() => { if (open) updateSetupMarks({ pending: true }); }, [open]);
  return open ? <FirstRun onClose={() => setOpen(false)} /> : null;
}

/** Puts the caret in the new conversation's composer once it is on screen. */
function focusComposer(): void {
  let frames = 0;
  const attempt = () => {
    const field = document.querySelector<HTMLTextAreaElement>("textarea.composer-field");
    if (field) { field.focus(); return; }
    if (++frames < 30) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}

/*
 * One page, not a wizard: the agent and the folder are independent, and
 * notifications already default to on, so asking about them first only
 * delayed the first message. Start needs a folder; an agent that is not ready
 * yet is finished from the conversation, where the composer says how.
 */
function FirstRun({ onClose }: { onClose: () => void }) {
  const { harnesses, projects, project, settings, updateSettings, createTask, agentId, setAgentId, openAgents } = useWorkspace();
  const [signInId, setSignInId] = useState<string>();
  const [cloneOpen, setCloneOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const [progress, setProgress] = useState<AddingProgress>();
  const adding = Boolean(progress);
  /* What was added here, the most recently active first, and the one to start in. */
  const [added, setAdded] = useState<readonly string[]>([]);
  const [startIn, setStartIn] = useState<string>();
  /* The project selected when Choose another was pressed. A folder picked there selects a new one; cancelling does not. */
  const [pickedFrom, setPickedFrom] = useState<{ id?: string }>();
  const [addProblems, setAddProblems] = useState<string[]>([]);
  /* The Inbox, or a project without a folder, gives an agent nowhere to work, so it is not a start. */
  const usable = projectsWithFolder(projects);
  const picked = pickedFrom && project?.id !== pickedFrom.id ? project?.id : startIn;
  const target = usable.find((item) => item.id === picked) ?? usable.find((item) => item.id === project?.id) ?? usable[0];
  const start = firstRunAgent(harnesses ?? [], agentId);

  /* The composer's agent follows the ready one, so the first message reaches an agent that can answer it. */
  useEffect(() => {
    if (start && start.id !== agentId) setAgentId(start.id);
  }, [start?.id, agentId, setAgentId]);

  /* A folder picked here is the last thing asked for; Enter now starts. */
  const hadTarget = useRef(Boolean(target));
  useEffect(() => {
    if (adding) return;
    if (target && !hadTarget.current) startButton.current?.focus();
    hadTarget.current = Boolean(target);
  }, [target, adding]);

  /* Closing while projects are being added would hide any that fail. */
  const later = useCallback(() => {
    if (adding) return;
    void updateSettings({ firstRunDone: true }).catch(() => undefined);
    onClose();
  }, [adding, onClose, updateSettings]);
  /* A dialog opened from here owns the keyboard until it closes. */
  useModalFocus(panel, !signInId && !cloneOpen, later);

  const finish = async () => {
    updateSetupMarks({ pending: false });
    const keepAgent = start && settings?.defaultAgentId !== start.id ? { defaultAgentId: start.id } : {};
    void updateSettings({ firstRunDone: true, ...keepAgent }).catch(() => undefined);
    onClose();
    if (!target) return;
    await createTask(target.id).catch(() => undefined);
    focusComposer();
  };

  const signInHarness = (harnesses ?? []).find((item) => item.id === signInId);
  const status = progress
    ? `Adding ${progress.at} of ${progress.total}…`
    : !target
    ? "Choose a folder to start."
    : start
      ? `Starts with ${start.name}.`
      : "No agent is ready yet. The conversation shows how to finish setting one up.";

  return createPortal(
    <div className="first-run-backdrop">
      <div className="first-run" ref={panel} role="dialog" aria-modal="true" aria-labelledby="first-run-title" aria-describedby="first-run-detail" tabIndex={-1}>
        <p className="first-run-eyebrow">Welcome to Capsule</p>
        <h2 id="first-run-title">Choose an agent and a folder</h2>
        <p id="first-run-detail" className="first-run-detail">Capsule drives a coding agent that runs on this computer, inside a folder you pick.</p>

        <section className="first-run-section" aria-labelledby="first-run-agents-title">
          <h3 id="first-run-agents-title">Agent</h3>
          <AgentsSection onSignIn={setSignInId} onOpenAgents={adding ? undefined : () => { onClose(); openAgents(); }} />
        </section>
        <section className="first-run-section" aria-labelledby="first-run-folder-title">
          <h3 id="first-run-folder-title">Folder</h3>
          {/* Suggestions stay until every one is added; the first to arrive is already a target. */}
          <FolderSection target={adding ? undefined : target} others={added.flatMap((id) => usable.find((item) => item.id === id) ?? [])} busy={adding} onStartIn={(id) => { setPickedFrom(undefined); setStartIn(id); }} onPick={() => setPickedFrom({ id: project?.id })} onClone={() => setCloneOpen(true)}
            onProgress={setProgress} onAdded={(ids) => { setAdded(ids); setPickedFrom(undefined); setStartIn(ids[0]); }} onProblems={setAddProblems} />
          {addProblems.length > 0 && <div role="alert">{addProblems.map((problem) => <p key={problem} className="first-run-hint first-run-error">{problem}</p>)}</div>}
        </section>
        <p className="first-run-hint first-run-note">Capsule notifies you when a turn finishes or needs you. Change that in Settings, under General.</p>

        <div className="first-run-footer">
          <button type="button" className="ghost first-run-later" disabled={adding} onClick={later}>Set up later</button>
          <span className="first-run-hint first-run-status" role="status">{status}</span>
          <button type="button" ref={startButton} className="send" disabled={!target || adding} onClick={() => void finish()}>Start a conversation</button>
        </div>
      </div>
      {signInHarness ? <SignInDialog harness={signInHarness} onClose={() => setSignInId(undefined)} /> : null}
      {cloneOpen ? <CloneRepositoryDialog onClose={() => setCloneOpen(false)} /> : null}
    </div>,
    document.body,
  );
}

function AgentsSection({ onSignIn, onOpenAgents }: { onSignIn: (harnessId: string) => void; onOpenAgents?: () => void }) {
  const { api, harnesses, refresh } = useWorkspace();
  const { reload } = useAgentStore();
  const [checking, setChecking] = useState(false);
  const all = harnesses ?? [];
  const featured = all.filter(isFeaturedHarness);
  const shown = featured.length ? featured : all.slice(0, 4);
  /* An agent installed in a terminal outside Capsule shows up only after a fresh look. */
  const checkAgain = async () => {
    setChecking(true);
    try {
      await Promise.all([reload(), ...shown.filter((item) => !agentIsReady(item)).map((item) => api.doctorHarness(item.id).catch(() => undefined))]);
      await refresh();
    } finally {
      setChecking(false);
    }
  };
  if (!shown.length) return <p className="first-run-hint">Looking for agents…</p>;
  return <>
    <ul className="first-run-agents">
      {shown.map((harness) => <FirstRunAgent key={harness.id} harness={harness} onSignIn={() => onSignIn(harness.id)} onOpenAgents={onOpenAgents} />)}
    </ul>
    <button type="button" className="chip first-run-recheck" disabled={checking} onClick={() => void checkAgain()}>
      <RefreshIcon size={13} aria-hidden className={checking ? "spinning" : undefined} />{checking ? "Checking…" : "Check again"}
    </button>
  </>;
}

function FirstRunAgent({ harness, onSignIn, onOpenAgents }: { harness: HarnessStatus; onSignIn: () => void; onOpenAgents?: () => void }) {
  const store = useAgentStore();
  const row = store.row(harness.id);
  const ready = agentIsReady(harness);
  const signedOut = harness.readiness === "needs_login" && harness.loginState !== "config_invalid";
  const missing = harness.readiness === "missing_cli";
  const storeCanHelp = row.kind === "offer" || row.kind === "busy" || row.kind === "failed";
  return <li className="first-run-agent" data-ready={ready || undefined}>
    <AgentGlyph id={harness.id} name={harness.name} size={22} />
    <span className="first-run-agent-copy">
      <b>{harness.name}</b>
      <small>{ready ? harness.loginState === "logged_in" ? "Signed in" : "Installed" : harnessReadinessLabel(harness.readiness)}</small>
    </span>
    <span className="first-run-agent-action">
      {ready
        ? <span className="first-run-ready"><CheckIcon size={12} aria-hidden />Ready</span>
        : signedOut
          ? <button type="button" className="chip" onClick={onSignIn}>Sign in</button>
          : missing && storeCanHelp
            ? <AgentStoreControls harnessId={harness.id} name={harness.name} inline />
            : missing
              ? <>
                {row.kind === "unavailable" ? <span className="first-run-agent-note" title={row.reason}>{row.reason}</span> : null}
                <a className="chip" href={harness.installUrl} target="_blank" rel="noreferrer">How to install</a>
              </>
              /* A setting it cannot read, or a Gateway problem. Its page in Agents says what is wrong and checks it. */
              : <button type="button" className="chip" disabled={!onOpenAgents} onClick={onOpenAgents}>Open Agents</button>}
    </span>
  </li>;
}

interface AddingProgress { at: number; total: number }

interface AddingProjects {
  onProgress: (progress: AddingProgress | undefined) => void;
  /** Ids of what was added, the most recently active first. */
  onAdded: (ids: string[]) => void;
  onProblems: (problems: string[]) => void;
}

function FolderSection({ target, others, busy, onStartIn, onPick, onClone, ...adding }: AddingProjects & {
  target?: { id: string; name: string; workingDirectory?: string };
  /** The projects added here, to start in another of them. */
  others: Array<{ id: string; name: string }>;
  /** Projects are being added; where to start is settled after. */
  busy: boolean;
  onStartIn: (id: string) => void;
  /** Before the folder dialog opens. */
  onPick: () => void;
  onClone: () => void;
}) {
  const { api, createProjectFromFolder } = useWorkspace();
  if (target) {
    return <div className="first-run-folder">
      <FolderIcon size={16} aria-hidden />
      <span className="first-run-agent-copy">
        {others.length > 1
          ? <select className="field-select first-run-start-in" aria-label="Folder to start in" value={target.id} disabled={busy} onChange={(event) => onStartIn(event.target.value)}>
            {!others.some((item) => item.id === target.id) && <option value={target.id}>{target.name}</option>}
            {others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          : <b>{target.name}</b>}
        <small className="mono">{formatProjectRoot(target.workingDirectory, { home: api.homeDir })}</small>
      </span>
      <button type="button" className="chip first-run-change" disabled={busy} onClick={() => { onPick(); void createProjectFromFolder(); }}>Choose another</button>
    </div>;
  }
  return <>
    <SuggestedProjects {...adding} />
    <div className="first-run-choices">
      <button type="button" className="first-run-choice" onClick={() => void createProjectFromFolder()}>
        <FolderOpenIcon size={18} aria-hidden />
        <span><b>Open a folder</b><small>A project already on this computer</small></span>
      </button>
      <button type="button" className="first-run-choice" onClick={onClone}>
        <GitBranchIcon size={18} aria-hidden />
        <span><b>Clone a repository</b><small>From a Git URL or GitHub</small></span>
      </button>
    </div>
  </>;
}

/* What the importer brings with a project: its recent conversations, not years of them. */
const IMPORT_WINDOW_MS = 30 * 86_400_000;
const IMPORT_LIMIT = 10;

/**
 * Folders the agents' own histories show steady recent work in, offered as
 * projects. Read from this computer only; all are chosen to begin with, and
 * one press adds them, optionally with their recent conversations.
 */
function SuggestedProjects({ onProgress, onAdded, onProblems }: AddingProjects) {
  const { api, projects, refresh } = useWorkspace();
  const [suggestions, setSuggestions] = useState<SuggestedProject[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [bringConversations, setBringConversations] = useState(false);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (api.isDesktop === false || typeof api.suggestProjects !== "function") return;
    let live = true;
    void api.suggestProjects().then((list) => {
      if (!live) return;
      setSuggestions(list);
      setChosen(new Set(list.map((item) => item.path)));
    }, () => undefined);
    return () => { live = false; };
  }, [api]);
  if (!suggestions.length) return null;

  const toggle = (folder: string) => setChosen((current) => {
    const next = new Set(current);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    return next;
  });
  /* One folder that cannot be added, or one conversation that cannot be read, leaves the others alone. */
  const add = async () => {
    const problems: string[] = [];
    const items = suggestions.filter((entry) => chosen.has(entry.path));
    const done: Array<{ id: string; at: number }> = [];
    setAdding(true);
    onProblems([]);
    try {
      for (const [index, item] of items.entries()) {
        onProgress({ at: index + 1, total: items.length });
        try {
          const project = projectForFolder(projects, item.path)
            ?? await api.createProject({ name: item.name, workingDirectory: item.path }) as { id: string };
          done.push({ id: project.id, at: Date.parse(item.lastActivity) || 0 });
          if (bringConversations) await importRecent(project.id);
        } catch (error) {
          problems.push(`${item.name}: ${formatUserError(error)}`);
        }
      }
      await refresh().catch((error: unknown) => { problems.push(formatUserError(error)); });
    } finally {
      setAdding(false);
      onAdded(done.sort((a, b) => b.at - a.at).map((item) => item.id));
      onProgress(undefined);
      onProblems(problems);
    }
  };
  const importRecent = async (projectId: string) => {
    const since = Date.now() - IMPORT_WINDOW_MS;
    const listing = await api.listImportableSessions(projectId);
    let failed: unknown;
    for (const session of listing.sessions.filter((entry) => !entry.importedAs && Date.parse(entry.lastActivity) >= since).slice(0, IMPORT_LIMIT)) {
      try { await api.importSession({ projectId, agent: session.agent, nativeSessionId: session.nativeSessionId }); }
      catch (error) { failed ??= error; }
    }
    if (failed) throw new Error(`Some conversations were not brought in. ${formatUserError(failed)}`);
  };
  const count = chosen.size;
  return <div className="first-run-suggestions">
    <p className="first-run-hint">Folders with recent agent sessions on this computer</p>
    <ul>
      {suggestions.map((item) => <li key={item.path}>
        <label className="first-run-suggestion">
          <input type="checkbox" checked={chosen.has(item.path)} onChange={() => toggle(item.path)} />
          <span className="first-run-agent-copy">
            <b>{item.name}</b>
            <small className="mono" title={item.path}>{formatProjectRoot(item.path, { home: api.homeDir })} · {item.sessions} sessions in 30 days</small>
          </span>
        </label>
      </li>)}
    </ul>
    <div className="first-run-suggestions-footer">
      <label className="first-run-suggestion-option">
        <input type="checkbox" checked={bringConversations} onChange={(event) => setBringConversations(event.target.checked)} />
        Bring in their recent conversations
      </label>
      <button type="button" className="chip" disabled={!count || adding} onClick={() => void add()}>
        {adding ? "Adding…" : `Add ${count} ${count === 1 ? "project" : "projects"}`}
      </button>
    </div>
  </div>;
}
