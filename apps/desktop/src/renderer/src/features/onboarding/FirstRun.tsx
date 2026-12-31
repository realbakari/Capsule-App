import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { harnessCanStart, isFeaturedHarness, type HarnessStatus, type SuggestedProject } from "@capsule/shared";
import { harnessReadinessLabel } from "../../lib/harness";
import { useModalFocus } from "../../lib/modal-focus";
import { formatUserError } from "../../lib/errors";
import { formatProjectRoot, projectForFolder } from "../../lib/paths";
import { useWorkspace } from "../../lib/workspace";
import { AgentStoreControls } from "../harness/AgentStoreControls";
import { useAgentStore } from "../harness/agent-store";
import { SignInDialog } from "../harness/SignInDialog";
import { AgentGlyph } from "../shell/AgentGlyph";
import { CloneRepositoryDialog } from "../shell/CloneRepositoryDialog";
import { CheckIcon, FolderIcon, FolderOpenIcon, FolderPlusIcon, GitBranchIcon, RefreshIcon } from "../shell/icons";
import { focusComposer } from "./focus-composer";
import { NewProjectDialog } from "./NewProjectDialog";
import { firstRunAgent, onFirstRunRequest, ownProjects, projectsWithFolder, shouldOpenFirstRun, signInWanted, updateSetupMarks } from "./setup-progress";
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

/*
 * One page, not a wizard: the agent and the folder are independent, and
 * notifications already default to on, so asking about them first only
 * delayed the first message. Start needs a folder; an agent that is not ready
 * yet is finished from the conversation, where the composer says how.
 */
function FirstRun({ onClose }: { onClose: () => void }) {
  const { harnesses, projects, project, settings, updateSettings, createTask, agentId, setAgentId, openAgents } = useWorkspace();
  const [signInId, setSignInId] = useState<string>();
  const [adder, setAdder] = useState<"new" | "clone">();
  const panel = useRef<HTMLDivElement>(null);
  const leadButton = useRef<HTMLButtonElement>(null);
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
  const start = firstRunAgent(harnesses, agentId);
  const suggested = useSuggestedProjects(!target, {
    onProgress: setProgress,
    onAdded: (ids) => { setAdded(ids); setPickedFrom(undefined); setStartIn(ids[0]); },
    onProblems: setAddProblems,
  });
  /* Folders already ticked are the next step, so the one leading button adds them before it starts anything. */
  const adds = target ? 0 : suggested.chosen.size;

  /* The composer's agent follows the ready one, so the first message reaches an agent that can answer it. */
  useEffect(() => {
    if (start && start.id !== agentId) setAgentId(start.id);
  }, [start?.id, agentId, setAgentId]);

  /* A folder picked here is the last thing asked for; Enter now starts. */
  const hadTarget = useRef(Boolean(target));
  useEffect(() => {
    if (adding) return;
    if (target && !hadTarget.current) leadButton.current?.focus();
    hadTarget.current = Boolean(target);
  }, [target, adding]);

  /* Closing while projects are being added would hide any that fail. */
  const later = () => {
    if (adding) return;
    void updateSettings({ firstRunDone: true }).catch(() => undefined);
    onClose();
  };
  /* A dialog opened from here owns the keyboard until it closes. */
  useModalFocus(panel, !signInId && !adder, later);

  const finish = async () => {
    updateSetupMarks({ pending: false });
    const keepAgent = start && settings?.defaultAgentId !== start.id ? { defaultAgentId: start.id } : {};
    void updateSettings({ firstRunDone: true, ...keepAgent }).catch(() => undefined);
    onClose();
    if (!target) return;
    await createTask(target.id);
    focusComposer();
  };

  const signInHarness = harnesses.find((item) => item.id === signInId);
  const status = progress
    ? `Adding ${progress.at} of ${progress.total}…`
    : !target
    ? adds ? "" : "Choose a folder to start."
    : start
      ? `Starts with ${start.name}.${signInWanted(start) ? " Sign in above if you haven’t yet." : ""}`
      : "No agent is ready yet. The conversation shows how to finish setting one up.";

  return createPortal(
    <div className="first-run-backdrop">
      <div className="first-run" ref={panel} role="dialog" aria-modal="true" aria-labelledby="first-run-title" aria-describedby="first-run-detail" tabIndex={-1}>
        <div className="first-run-body">
          <p className="first-run-eyebrow">Welcome to Capsule</p>
          <h2 id="first-run-title">Choose an agent and a folder</h2>
          <p id="first-run-detail" className="first-run-detail">An agent writes and runs code for you on this computer. Pick one you have an account for, and a folder for it to work in.</p>

          <section className="first-run-section" aria-labelledby="first-run-agents-title">
            <h3 id="first-run-agents-title">Agent</h3>
            <AgentsSection chosenId={start?.id} onChoose={setAgentId} onSignIn={setSignInId} busy={Boolean(signInId || adder)} onOpenAgents={adding ? undefined : () => { onClose(); openAgents(); }} />
          </section>
          <section className="first-run-section" aria-labelledby="first-run-folder-title">
            <h3 id="first-run-folder-title">Folder</h3>
            {/* Suggestions stay until every one is added; the first to arrive is already a target. */}
            <FolderSection busy={adding} target={adding ? undefined : target} suggested={suggested} others={added.flatMap((id) => usable.find((item) => item.id === id) ?? [])} onStartIn={(id) => { setPickedFrom(undefined); setStartIn(id); }} onPick={() => setPickedFrom({ id: project?.id })} onAdd={setAdder} />
            {addProblems.length > 0 && <div role="alert">{addProblems.map((problem) => <p key={problem} className="first-run-hint first-run-error">{problem}</p>)}</div>}
          </section>
        </div>
        <div className="first-run-footer">
          <button type="button" className="ghost first-run-later" disabled={adding} onClick={later}>Set up later</button>
          <span className="first-run-hint first-run-status" role="status">{status}</span>
          <button type="button" ref={leadButton} className="send" disabled={adding || (!target && !adds)} onClick={() => void (adds ? suggested.add() : finish())}>
            {adds ? `Add ${adds} ${adds === 1 ? "project" : "projects"}` : "Start a conversation"}
          </button>
        </div>
      </div>
      {signInHarness ? <SignInDialog harness={signInHarness} onClose={() => setSignInId(undefined)} /> : null}
      {adder === "new" ? <NewProjectDialog onClose={() => setAdder(undefined)} /> : adder ? <CloneRepositoryDialog onClose={() => setAdder(undefined)} /> : null}
    </div>,
    document.body,
  );
}

function AgentsSection({ chosenId, onChoose, onSignIn, busy, onOpenAgents }: { chosenId?: string; onChoose: (harnessId: string) => void; onSignIn: (harnessId: string) => void; busy: boolean; onOpenAgents?: () => void }) {
  const { api, harnesses, refresh } = useWorkspace();
  const { reload } = useAgentStore();
  const [checking, setChecking] = useState(false);
  /* An agent someone installed here needs its account next, so its sign-in opens by itself. */
  const [installed, setInstalled] = useState<string>();
  const next = harnesses.find((item) => item.id === installed);
  useEffect(() => {
    if (!next || busy) return;
    setInstalled(undefined);
    if (signInWanted(next)) onSignIn(next.id);
  }, [next, busy, onSignIn]);
  const featured = harnesses.filter(isFeaturedHarness);
  const known = featured.length ? featured : harnesses.slice(0, 4);
  /* One ready agent is enough to start, so the rest wait behind a button. Setting one up keeps them all in place. */
  const [all, setAll] = useState(false);
  const ready = known.filter(agentReady);
  const folded = !all && ready.length > 0 && ready.length < known.length;
  const shown = folded ? ready : known;
  /* An agent installed in a terminal outside Capsule shows up only after a fresh look. */
  const checkAgain = async () => {
    setAll(true);
    setChecking(true);
    try {
      await Promise.all([reload(), ...known.filter((item) => !harnessCanStart(item)).map((item) => api.doctorHarness(item.id).catch(() => undefined))]);
      await refresh();
    } finally {
      setChecking(false);
    }
  };
  if (!known.length) return <p className="first-run-hint">Looking for agents…</p>;
  return <>
    <ul className="first-run-agents">
      {shown.map((harness) => <FirstRunAgent key={harness.id} harness={harness} choice={ready.length > 1 ? { chosen: harness.id === chosenId, choose: () => onChoose(harness.id) } : undefined}
        onSignIn={() => { setAll(true); onSignIn(harness.id); }} onInstalled={() => { setAll(true); setInstalled(harness.id); }} onOpenAgents={onOpenAgents} />)}
    </ul>
    {folded
      ? <button type="button" className="chip first-run-more" onClick={() => setAll(true)}>Set up another agent</button>
      : ready.length < known.length ? <button type="button" className="chip first-run-more" disabled={checking} onClick={() => void checkAgain()}>
        <RefreshIcon size={12} aria-hidden className={checking ? "spinning" : undefined} />{checking ? "Checking…" : "Check again"}
      </button> : null}
  </>;
}

const agentReady = (harness: HarnessStatus) => harnessCanStart(harness) && !signInWanted(harness);

function FirstRunAgent({ harness, choice, onSignIn, onInstalled, onOpenAgents }: {
  harness: HarnessStatus;
  /** Only where more than one agent is ready. */
  choice?: { chosen: boolean; choose: () => void };
  onSignIn: () => void; onInstalled: () => void; onOpenAgents?: () => void;
}) {
  const store = useAgentStore();
  const row = store.row(harness.id);
  const signIn = signInWanted(harness);
  const ready = agentReady(harness);
  const missing = harness.readiness === "missing_cli";
  const storeCanHelp = row.kind === "offer" || row.kind === "busy" || row.kind === "failed";
  const Row = ready && choice ? "label" : "div";
  return <li><Row className="first-run-agent">
    <AgentGlyph id={harness.id} name={harness.name} size={22} />
    <span className="first-run-agent-copy">
      <b>{harness.name}</b>
      <small>{ready ? harness.loginState === "logged_in" ? "Signed in" : "Installed" : (signIn || missing) && harness.account ? harness.account : harnessReadinessLabel(harness.readiness)}</small>
    </span>
    <span className="first-run-agent-action">
      {ready
        ? choice
          ? <input type="radio" name="first-run-agent" checked={choice.chosen} onChange={choice.choose} />
          : <span className="first-run-ready"><CheckIcon size={12} aria-hidden />Ready</span>
        : signIn
          ? <button type="button" className="chip" aria-label={`Sign in to ${harness.name}`} onClick={onSignIn}>Sign in</button>
          : missing && storeCanHelp
            ? <AgentStoreControls harnessId={harness.id} name={harness.name} inline onInstalled={onInstalled} />
            : missing
              ? <>
                {row.kind === "unavailable" ? <span className="first-run-agent-note" title={row.reason}>{row.reason}</span> : null}
                <a className="chip" href={harness.installUrl} target="_blank" rel="noreferrer">How to install</a>
              </>
              /* A setting it cannot read, or a Gateway problem. Its page in Agents says what is wrong and checks it. */
              : <button type="button" className="chip" disabled={!onOpenAgents} onClick={onOpenAgents}>Open Agents</button>}
    </span>
  </Row></li>;
}

interface AddingProgress { at: number; total: number }

interface AddingProjects {
  onProgress: (progress: AddingProgress | undefined) => void;
  /** Ids of what was added, the most recently active first. */
  onAdded: (ids: string[]) => void;
  onProblems: (problems: string[]) => void;
}

function FolderSection({ busy, target, suggested, others, onStartIn, onPick, onAdd }: {
  /** Projects are being added; where to start is settled after. */
  busy: boolean;
  target?: { id: string; name: string; workingDirectory?: string };
  suggested: Suggested;
  /** The projects added here, to start in another of them. */
  others: Array<{ id: string; name: string }>;
  onStartIn: (id: string) => void;
  /** Before the folder dialog opens. */
  onPick: () => void;
  onAdd: (way: "new" | "clone") => void;
}) {
  const { api, createProjectFromFolder } = useWorkspace();
  if (target) {
    return <div className="first-run-folder">
      <FolderIcon size={16} aria-hidden />
      <span className="first-run-agent-copy">
        {others.length > 1
          ? <select className="field-select first-run-start-in" aria-label="Folder to start in" value={target.id} onChange={(event) => onStartIn(event.target.value)}>
            {!others.some((item) => item.id === target.id) && <option value={target.id}>{target.name}</option>}
            {others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          : <b>{target.name}</b>}
        <small className="mono">{formatProjectRoot(target.workingDirectory, { home: api.homeDir })}</small>
      </span>
      <button type="button" className="chip first-run-change" onClick={() => { onPick(); void createProjectFromFolder(); }}>Choose another</button>
    </div>;
  }
  return <>
    {suggested.list.length > 0 && <SuggestedProjects busy={busy} suggested={suggested} />}
    <div className="first-run-choices">
      <button type="button" className="chip first-run-choice" disabled={busy} onClick={() => onAdd("new")}>
        <FolderPlusIcon size={14} aria-hidden />New project
      </button>
      <button type="button" className="chip first-run-choice" disabled={busy} onClick={() => void createProjectFromFolder()}>
        <FolderOpenIcon size={14} aria-hidden />Open a folder
      </button>
      <button type="button" className="chip first-run-choice" disabled={busy} onClick={() => onAdd("clone")}>
        <GitBranchIcon size={14} aria-hidden />Clone a repository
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
function useSuggestedProjects(wanted: boolean, { onProgress, onAdded, onProblems }: AddingProjects) {
  const { api, projects, refresh } = useWorkspace();
  const [list, setList] = useState<SuggestedProject[]>([]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [bringConversations, setBringConversations] = useState(false);
  useEffect(() => {
    if (!wanted || api.isDesktop === false) return;
    let live = true;
    void api.suggestProjects().then((found) => {
      if (!live) return;
      setList(found);
      setChosen(new Set(found.map((item) => item.path)));
    }, () => undefined);
    return () => { live = false; };
  }, [api, wanted]);

  const toggle = (folder: string) => setChosen((current) => {
    const next = new Set(current);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    return next;
  });
  /* One folder that cannot be added, or one conversation that cannot be read, leaves the others alone. */
  const add = async () => {
    const problems: string[] = [];
    const items = list.filter((entry) => chosen.has(entry.path));
    const done: Array<{ id: string; at: number }> = [];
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
      await refresh();
    } finally {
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
  return { list, chosen, toggle, bringConversations, setBringConversations, add };
}

type Suggested = ReturnType<typeof useSuggestedProjects>;

function SuggestedProjects({ busy, suggested: { list, chosen, toggle, bringConversations, setBringConversations } }: { busy: boolean; suggested: Suggested }) {
  const { api } = useWorkspace();
  return <div className="first-run-suggestions">
    <p className="first-run-hint">Your agents worked in these lately</p>
    <ul>
      {list.map((item) => <li key={item.path}>
        <label className="first-run-suggestion">
          <input type="checkbox" checked={chosen.has(item.path)} disabled={busy} onChange={() => toggle(item.path)} />
          <span className="first-run-agent-copy">
            <b>{item.name}</b>
            <small className="mono" title={item.path}>{formatProjectRoot(item.path, { home: api.homeDir })}</small>
          </span>
        </label>
      </li>)}
    </ul>
    <label className="first-run-suggestion-option">
      <input type="checkbox" checked={bringConversations} disabled={busy} onChange={(event) => setBringConversations(event.target.checked)} />
      Bring in their recent conversations
    </label>
  </div>;
}
