import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BEST_OF_N_MAX, BEST_OF_N_MIN, PRIMARY_HARNESS_IDS, harnessCanStart, isFeaturedHarness, outgoing, type BestOfNCandidate, type HarnessReadiness, type HarnessStatus, TEAM_ROLE_LIMIT } from "@capsule/shared";
import { useAnchoredPopover } from "../../lib/anchored-popover";
import { RUN_ON_EVENT, takeRunOnRequest } from "../../lib/best-of-n";
import { useComposerDraft, useWorkspace } from "../../lib/workspace";
import { AgentGlyph } from "../shell/AgentGlyph";
import { CompareIcon, PlusIcon, XIcon } from "../shell/icons";
import { useBestOfN } from "./BestOfN";
import { canJoin } from "../teams/TeamPane";
import { useTeams } from "../teams/Teams";
import "./best-of-n.css";

const NOT_READY: Partial<Record<HarnessReadiness, string>> = {
  missing_cli: "Not installed",
  needs_login: "Needs sign-in",
  missing_acpx: "Not set up on the Gateway",
  gateway_offline: "Not connected to the Gateway",
};

export type RunOnPick = BestOfNCandidate & { /** What it looks after, on a team. */ role?: string };

export interface RunOnState {
  /** Shown only for a new conversation in a project, on the desktop. */
  offered: boolean;
  /** Compare gives each agent the same prompt apart; a team works on one goal together. */
  mode: "compare" | "team";
  setMode: (mode: "compare" | "team") => void;
  /** Comparing needs a worktree each, which needs Git. */
  canCompare: boolean;
  picks: RunOnPick[];
  setPicks: (picks: RunOnPick[]) => void;
  /** Two or more picked: the composer's send starts them. */
  active: boolean;
  starting: boolean;
  start: () => Promise<void>;
}

/** The composer's "Run on…" selection, cleared when the conversation changes. */
export function useRunOn(): RunOnState {
  const { api, projectId, session, messages, runs, git, skillId, workspaceMode, setNotice } = useWorkspace();
  const { draft, attachments } = useComposerDraft();
  const { start: startComparison } = useBestOfN();
  const { start: startTeam } = useTeams();
  const canCompare = git?.isRepo === true;
  const [picks, setPicks] = useState<RunOnPick[]>([]);
  const [chosen, setMode] = useState<"compare" | "team">("compare");
  const mode = canCompare ? chosen : "team";
  const [starting, setStarting] = useState(false);
  const offered = api.isDesktop !== false && Boolean(projectId) && messages.length === 0
    // The conversations it starts are saved ones.
    && !session?.temporary
    && !(session?.harnessState && session.harnessState !== "closed");
  useEffect(() => { setPicks([]); }, [projectId, session?.id]);
  const active = offered && picks.length >= BEST_OF_N_MIN;
  return {
    offered, mode, setMode, canCompare, picks, setPicks, active, starting,
    start: async () => {
      if (!active || !projectId || starting || (!draft.trim() && attachments.length === 0)) return;
      if (skillId) { setNotice(`A ${mode === "team" ? "team" : "comparison"} can’t carry a selected skill yet. Remove it, or name it in the message.`); return; }
      if (mode === "team" && attachments.length) { setNotice("A team starts from text. Remove the attachments, or name the files in the message."); return; }
      setStarting(true);
      try {
        const untouched = session && session.projectId === projectId && !session.pinned && !runs.some((run) => run.sessionId === session.id);
        const replace = untouched ? { replaceSessionId: session.id } : {};
        const started = mode === "team"
          ? await startTeam({ projectId, goal: outgoing(draft), members: picks.map(({ harnessId, model, role }) => ({ harnessId, ...(model?.trim() ? { model } : {}), ...(role?.trim() ? { role } : {}) })), worktree: canCompare && workspaceMode === "worktree", ...replace })
          : await startComparison({ projectId, prompt: outgoing(draft), candidates: picks.map(({ harnessId, model }) => ({ harnessId, ...(model ? { model } : {}) })), ...replace });
        if (started) setPicks([]);
      } finally { setStarting(false); }
    },
  };
}

function rowOrder(a: HarnessStatus, b: HarnessStatus): number {
  return Number(harnessCanStart(b)) - Number(harnessCanStart(a))
    || Number(isFeaturedHarness(b)) - Number(isFeaturedHarness(a))
    || Number(PRIMARY_HARNESS_IDS.includes(b.id)) - Number(PRIMARY_HARNESS_IDS.includes(a.id))
    || a.name.localeCompare(b.name);
}

/**
 * Pick two to four agents, each with an optional model, to receive the same
 * prompt. The same agent can be picked twice to compare two of its models.
 * An agent that cannot start says why and cannot be picked.
 */
export function RunOnControl({ runOn }: { runOn: RunOnState }) {
  const { harnesses, status } = useWorkspace();
  /* The test runtime answers for every agent, as the composer's own Gateway check assumes. */
  const mock = status?.kind === "mock";
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const position = useAnchoredPopover(open, anchor, panel, "start");
  const { offered, mode, setMode, canCompare, picks, setPicks } = runOn;
  const team = mode === "team";

  /* The palette's "Run on several agents…" lands here once a new conversation is on screen. */
  useEffect(() => {
    if (!offered) return undefined;
    if (takeRunOnRequest()) setOpen(true);
    const request = () => { if (takeRunOnRequest()) setOpen(true); };
    window.addEventListener(RUN_ON_EVENT, request);
    return () => window.removeEventListener(RUN_ON_EVENT, request);
  }, [offered]);

  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); close(); }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>("[data-run-on-choice]:not(:disabled), button")?.focus());
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [open]);

  if (!offered) return null;
  function close() { setOpen(false); anchor.current?.querySelector<HTMLButtonElement>("button")?.focus(); }
  const agents = [...(harnesses ?? [])].filter((harness) => harness.id !== "muse").sort(rowOrder);
  const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;
  const full = picks.length >= BEST_OF_N_MAX;
  const update = (index: number, change: Partial<RunOnPick>) => setPicks(picks.map((pick, at) => at === index ? { ...pick, ...change } : pick));
  const label = picks.length >= BEST_OF_N_MIN ? team ? `Team of ${picks.length}` : `Run on ${picks.length} agents` : "Run on…";

  return (
    <div className="run-on" ref={anchor}>
      <button type="button" className={`run-on-trigger${picks.length >= BEST_OF_N_MIN ? " active" : ""}`} aria-haspopup="dialog" aria-expanded={open}
        title="Give this to several agents: compare their answers, or have them work as a team" onClick={() => setOpen((value) => !value)}>
        <CompareIcon size={13} /><span>{label}</span>
      </button>
      {picks.length >= BEST_OF_N_MIN ? (
        <button type="button" className="run-on-clear" aria-label="Run on one agent instead" title="Run on one agent instead" onClick={() => setPicks([])}><XIcon size={11} /></button>
      ) : null}
      {open && createPortal(
        <div className="run-on-picker" ref={panel} style={position} role="dialog" aria-label="Run on several agents"
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            const choices = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("[data-run-on-choice]:not(:disabled)") ?? []);
            const index = choices.findIndex((choice) => choice === document.activeElement);
            if (index < 0) return;
            event.preventDefault();
            choices[(index + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length]?.focus();
          }}>
          <header>
            {canCompare ? <div className="compare-mode" role="group" aria-label="How they work">
              <button type="button" className={team ? "" : "active"} aria-pressed={!team} onClick={() => setMode("compare")}>Compare</button>
              <button type="button" className={team ? "active" : ""} aria-pressed={team} onClick={() => setMode("team")}>Team</button>
            </div> : <strong>Team</strong>}
            <span className="faint">{picks.length} of {BEST_OF_N_MAX}</span>
            <button type="button" className="icon-btn" aria-label="Close" onClick={close}><XIcon size={13} /></button>
          </header>
          <section className="run-on-picks" aria-label="Chosen agents">
            {picks.length === 0 ? <p className="run-on-empty">{team
              ? `Pick ${BEST_OF_N_MIN} to ${BEST_OF_N_MAX} agents below. They work toward one goal in one folder and talk on a shared board. The first one leads.`
              : `Pick ${BEST_OF_N_MIN} to ${BEST_OF_N_MAX} agents below. Each gets the same prompt in its own worktree. Pick one agent twice to compare its models.`}</p>
              : picks.map((pick, index) => (
                <div className="run-on-pick" key={`${pick.harnessId}-${index}`}>
                  <AgentGlyph id={pick.harnessId} name={nameOf(pick.harnessId)} size={14} />
                  <span className="run-on-pick-name">{nameOf(pick.harnessId)}{team && index === 0 ? <small>Leads</small> : null}</span>
                  {team ? <input aria-label={`What ${nameOf(pick.harnessId)} looks after`} placeholder={index === 0 ? "Plans and checks" : "Looks after…"} value={pick.role ?? ""} maxLength={TEAM_ROLE_LIMIT}
                    onChange={(event) => update(index, { role: event.target.value || undefined })} /> : <input aria-label={`Model for ${nameOf(pick.harnessId)}`} placeholder="Default model" value={pick.model ?? ""}
                    spellCheck={false} onChange={(event) => update(index, { model: event.target.value || undefined })} />}
                  <button type="button" className="icon-btn" aria-label={`Remove ${nameOf(pick.harnessId)}`} onClick={() => setPicks(picks.filter((_, at) => at !== index))}><XIcon size={12} /></button>
                </div>
              ))}
            {picks.length === 1 ? <p className="run-on-empty">{team ? "Pick one more for a team." : "Pick one more to compare."}</p> : null}
          </section>
          <section className="run-on-agents" aria-label="Agents">
            {agents.map((agent) => {
              const ready = harnessCanStart(agent) || (mock && agent.readiness === "gateway_offline");
              const alone = team && !mock && ready && !(canJoin(agent.id) && agent.runtimeRoute === "direct");
              const reason = alone ? "Can’t use the team board" : !ready ? NOT_READY[agent.readiness] ?? agent.detail : full ? `At most ${BEST_OF_N_MAX} agents` : undefined;
              return (
                <button type="button" key={agent.id} className="run-on-agent" data-run-on-choice disabled={Boolean(reason)}
                  title={!ready ? agent.loginHint ?? agent.detail : undefined}
                  onClick={() => setPicks([...picks, { harnessId: agent.id }])}>
                  <AgentGlyph id={agent.id} name={agent.name} size={14} />
                  <span className="run-on-agent-name">{agent.name}<small>{reason ?? (mock ? "Test runtime" : agent.runtimeRoute === "direct" ? "Runs on this computer" : "Runs through the Gateway")}</small></span>
                  {!reason ? <PlusIcon size={13} /> : null}
                </button>
              );
            })}
          </section>
          <footer>
            <button type="button" className="send" disabled={picks.length < BEST_OF_N_MIN} onClick={close}>
              {picks.length < BEST_OF_N_MIN ? `Pick ${BEST_OF_N_MIN - picks.length} more` : "Done"}
            </button>
          </footer>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Where the agent picker sits, while Run on… is on: the picked agents' marks, in order. */
export function RunOnSummary({ runOn }: { runOn: RunOnState }) {
  const { harnesses } = useWorkspace();
  const names = runOn.picks.map((pick) => `${harnesses?.find((item) => item.id === pick.harnessId)?.name ?? pick.harnessId}${pick.model ? ` (${pick.model})` : ""}`);
  return (
    <span className="run-on-summary" aria-label={`Runs on ${names.join(", ")}`} title={names.join(", ")}>
      {runOn.picks.map((pick, index) => <AgentGlyph key={`${pick.harnessId}-${index}`} id={pick.harnessId} name={names[index]!} size={14} />)}
      <span>{runOn.mode === "team" ? "Team" : `${runOn.picks.length} agents`}</span>
    </span>
  );
}
