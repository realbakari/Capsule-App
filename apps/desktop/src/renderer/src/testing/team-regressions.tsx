import { createRoot } from "react-dom/client";
import type { ProjectNote, ProjectNoteOp, Run, Session, TeamOp, TeamView } from "@capsule/shared";
import { BestOfNProvider } from "../features/best-of-n/BestOfN";
import { useRunOn } from "../features/best-of-n/RunOnPicker";
import { NoteSuggestion, ProjectMemory } from "../features/memory/ProjectMemory";
import { LongPrompt } from "../features/conversation/LongPrompt";
import { PlanHandoff } from "../features/conversation/PlanHandoff";
import { SecondOpinionRow } from "../features/review/SecondOpinionRow";
import { TurnReviewLine } from "../features/review/TurnReviewLine";
import { TeamPane } from "../features/teams/TeamPane";
import { TeamsProvider } from "../features/teams/Teams";
import { assert, fill, until } from "./control-harness";

const at = "2026-11-01T00:00:00Z";
const thread = (id: string, harnessId: "claude" | "codex", more: Partial<Session> = {}): Session => ({
  id, title: `Berths ${id}`, workspaceId: "w", projectId: "p", agentId: harnessId, harnessId, mode: "code", state: "active", createdAt: at, updatedAt: at, ...more,
});
const note = (id: string, text: string, state: ProjectNote["state"]): ProjectNote => ({
  id, projectId: "p", text, state, ...(state === "suggested" ? { from: { sessionId: "a", harnessId: "codex" as const } } : {}), createdAt: at, updatedAt: at,
});

function RunOnProbe() { return <>{useRunOn().offered ? "offered" : "not offered"}</>; }

/** The three features that need agents of different makers: shared memory, teams and a second opinion. */
export async function runTeamRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const sessions = [thread("a", "claude"), thread("b", "codex"), thread("r", "codex", { origin: { kind: "review", sessionId: "a" }, turnMode: "plan" })];
  let notes = [note("1", "Use tabs", "kept"), note("2", "Run make check", "suggested")];
  const noteOps: ProjectNoteOp[] = [], teamOps: TeamOp[] = [], calls: string[] = [];
  let view: TeamView = {
    team: { id: "t", projectId: "p", goal: "Refuse overlapping berths", wakes: 20, paused: "The team started 20 turns on its own and now waits for the person.", createdAt: at,
      members: [{ sessionId: "a", name: "claude", harnessId: "claude", readTo: 0 }, { sessionId: "b", name: "codex", harnessId: "codex", role: "Tests", readTo: 0 }] },
    messages: [{ seq: 1, teamId: "t", from: "claude", text: "@codex please write the tests", mentions: ["codex"], createdAt: at }],
    states: { a: "working", b: "needs-you" },
  };
  const api = {
    ...(base.api as object), isDesktop: true, on: () => () => undefined,
    listProjectNotes: async () => notes,
    updateProjectNotes: async (_project: string, op: ProjectNoteOp) => {
      noteOps.push(op);
      if (op.type === "keep") notes = notes.map((item) => item.id === op.id ? { ...item, state: "kept" } : item);
      if (op.type === "remove") notes = notes.filter((item) => item.id !== op.id);
      if (op.type === "add") notes = [note("3", op.text, "kept"), ...notes];
      return notes;
    },
    listTeams: async () => [view],
    updateTeam: async (_id: string, op: TeamOp) => {
      teamOps.push(op);
      view = { ...view, team: { ...view.team, paused: undefined }, messages: op.type === "post" ? [...view.messages, { seq: 2, teamId: "t", from: "you", text: op.text, mentions: [], createdAt: at }] : view.messages };
      return view;
    },
    startSecondOpinion: async (input: { sessionId: string; harnessId: string }) => { calls.push(`ask:${input.sessionId}:${input.harnessId}`); return sessions[2]; },
    updateProject: async (id: string, patch: { checkedBy?: string | null }) => { calls.push(`check:${id}:${patch.checkedBy}`); return {}; },
    returnSecondOpinion: async (id: string) => { calls.push(`return:${id}`); return sessions[0]; },
    listThreadGroups: async () => [],
  };
  const run = (sessionId: string, turnMode?: "plan"): Run => ({ id: `run-${sessionId}`, sessionId, projectId: "p", status: "completed", prompt: "", createdAt: at, ...(turnMode ? { turnMode } : {}) } as Run);
  const harness = (id: string, name: string) => ({ id, name, installed: true, readiness: "ready", runtimeRoute: "direct", detail: "" });
  const workspace = {
    ...base, api, sessions, session: sessions[0], project: { id: "p", name: "Harbor" }, projectId: "p", activeRun: undefined, busy: false, sendBlockReason: undefined,
    runs: [run("a"), run("r", "plan")], harnesses: [harness("claude", "Claude Code"), harness("codex", "Codex")], status: undefined,
    refresh: async () => undefined, setView: () => undefined, setProjectId: (_project: string, id: string) => calls.push(`open:${id}`), openFile: () => undefined,
  };
  window.testWorkspace = workspace as never;
  const root = createRoot(host);
  const button = (label: string, scope: ParentNode = host) => Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((node) => (node.textContent || node.getAttribute("aria-label"))?.includes(label));
  try {
    root.render(<ProjectMemory projectId="p" />);
    await until(() => host.querySelector('[aria-label="Suggested notes"]'));
    assert(host.textContent?.includes("Suggested by Codex"), "A suggested note does not say which agent wrote it");
    button("Keep")!.click();
    await until(() => !host.querySelector('[aria-label="Suggested notes"]') && host.querySelectorAll('[aria-label="Kept notes"] li').length === 2);
    fill(host.querySelector<HTMLInputElement>('input[aria-label="New note"]')!, "Dates are UTC");
    await until(() => button("Add") && !button("Add")!.disabled);
    button("Add")!.click();
    await until(() => host.textContent?.includes("Dates are UTC"));
    assert(noteOps.map((op) => op.type).join() === "keep,add", `Memory sent ${JSON.stringify(noteOps)}`);

    notes = [note("4", "Run make check", "suggested")];
    root.render(<NoteSuggestion key="suggestion" />);
    await until(() => host.textContent?.includes("Remember for this project? Run make check"));
    button("Dismiss")!.click();
    await until(() => !host.querySelector(".note-suggestion"));

    // A board message and a goal have a label above their text. Once folded, the whole must still measure as long.
    root.render(<div className="msg user"><LongPrompt messageId="wake"><div className="goal-prompt"><span className="goal-prompt-label">From the team board</span><div className="body">{Array.from({ length: 24 }, (_, line) => <p key={line}>Line {line} of a report</p>)}</div></div></LongPrompt></div>);
    await until(() => host.querySelector(".long-prompt.folded"));
    let turns = 0;
    const folds = new MutationObserver((changes) => { turns += changes.length; });
    folds.observe(host.querySelector(".long-prompt")!, { attributeFilter: ["class"] });
    await new Promise((resolve) => setTimeout(resolve, 300));
    folds.disconnect();
    assert(turns === 0 && button("Show full message"), `A folded board message folded and unfolded ${turns} times on its own`);
    button("Show full message")!.click();
    await until(() => !host.querySelector(".long-prompt.folded") && button("Show less"));

    root.render(<TeamsProvider><TeamPane /></TeamsProvider>);
    await until(() => host.querySelectorAll(".team-member").length === 2);
    assert(button("codex")?.textContent?.includes("Tests") && button("codex")?.textContent?.includes("Needs you"), "The team does not show what a member does and that it needs the person");
    assert(host.querySelector(".team-board")?.textContent?.includes("please write the tests"), "The board does not show its messages");
    button("Continue")!.click();
    await until(() => !button("Continue"));
    fill(host.querySelector<HTMLTextAreaElement>(".team-say textarea")!, "@codex use port 8080");
    await until(() => host.querySelector('[aria-label="Send to codex"]'));
    host.querySelector<HTMLTextAreaElement>(".team-say textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await until(() => host.querySelector(".team-message[data-you]")?.textContent?.includes("use port 8080"));
    assert(teamOps.map((op) => op.type).join() === "continue,post", `The team was sent ${JSON.stringify(teamOps)}`);
    button("codex")!.click();
    assert(calls.includes("open:b"), "A member's row does not open its conversation");

    // Above the commit, only a finished review may say that it reviewed the changes.
    const reviewing = (status: Run["status"]) => { window.testWorkspace = { ...workspace, runs: [run("a"), { ...run("r", "plan"), status }] } as never; root.render(<SecondOpinionRow key={status} />); };
    reviewing("running");
    await until(() => button("Codex is reviewing"));
    reviewing("failed");
    await until(() => button("The review by Codex did not finish"));
    assert(!button("Reviewed by"), "A failed review says the changes were reviewed");
    window.testWorkspace = workspace as never;

    const blank = { ...workspace, runs: [], messages: [], draft: "Go", attachments: [], git: { isRepo: true } };
    const offers = (temporary: boolean) => { window.testWorkspace = { ...blank, session: thread("n", "claude", { temporary }) } as never; root.render(<BestOfNProvider key={String(temporary)}><TeamsProvider><RunOnProbe /></TeamsProvider></BestOfNProvider>); };
    offers(false);
    await until(() => host.textContent === "offered");
    offers(true);
    await until(() => host.textContent === "not offered");
    window.testWorkspace = workspace as never;

    root.render(<SecondOpinionRow />);
    // One was already asked for, so the row leads to it and offers another.
    await until(() => button("Reviewed by Codex") && button("Ask again"));
    button("Ask again")!.click();
    const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
    await until(() => rows().length === 3);
    rows()[2]!.click();
    // The same list then asks who reads every turn, and "No one" is what stands until someone is chosen.
    await until(() => rows().at(-1)?.textContent?.includes("No one"));
    assert(rows().at(-1)!.getAttribute("aria-checked") === "true", "The choice that stands is not marked");
    rows()[0]!.click();
    await until(() => calls.includes("check:p:codex"));
    button("Ask again")!.click();
    await until(() => rows().length === 3 && rows()[2]!.textContent!.includes("Check every turn"));
    const choices = rows();
    assert(choices[0]!.textContent?.includes("Codex") && choices[1]!.textContent?.includes("Wrote these changes"), "The agent that wrote the change is not offered last");
    choices[0]!.click();
    await until(() => calls.includes("ask:a:codex"));

    // Work that was here before the first message can be read too, and nobody is said to have written it.
    window.testWorkspace = { ...workspace, session: thread("n", "claude"), runs: [], git: { isRepo: true, files: [] } } as never;
    root.render(<SecondOpinionRow key="clean" />);
    await until(() => !host.querySelector(".second-opinion"));
    window.testWorkspace = { ...workspace, session: undefined, runs: [], git: { isRepo: true, files: [{ path: "a.ts" }] },
      api: { ...api, createSession: async (input: { title: string }) => { calls.push(`create:${input.title}`); return thread("fresh", "claude"); } } } as never;
    root.render(<SecondOpinionRow key="before" />);
    await until(() => button("Second opinion"));
    button("Second opinion")!.click();
    await until(() => rows().length === 3);
    assert(!rows().some((row) => row.textContent?.includes("Wrote these changes")), "An agent is said to have written changes from before the conversation");
    rows()[0]!.click();
    await until(() => calls.some((call) => call.startsWith("ask:fresh:")));
    assert(calls.includes("create:New conversation"), "The findings have no conversation to go back to");
    window.testWorkspace = workspace as never;

    // The turn itself says what the checking agent made of it, and leads to what that agent wrote.
    root.render(<TurnReviewLine review={{ by: "codex", state: "open", sessionId: "r" }} />);
    await until(() => host.textContent?.includes("Codex still finds something to fix after three tries"));
    button("Read what is left")!.click();
    assert(calls.includes("open:r"), "A turn's review does not open");
    window.testWorkspace = { ...workspace, session: sessions[2], runs: [{ ...run("a"), review: { by: "codex", state: "returned", sessionId: "r" } }, run("r", "plan")] } as never;
    root.render(<PlanHandoff key="sent" />);
    await until(() => host.textContent?.includes("Sent to Claude Code"));
    assert(!button("Send findings"), "Findings that were sent are offered again");

    window.testWorkspace = { ...workspace, session: sessions[2] } as never;
    root.render(<PlanHandoff key="review" />);
    await until(() => button("Send findings to Claude Code"));
    assert(!button("Act on this plan"), "A finished review offers to carry itself out");
    button("Send findings")!.click();
    await until(() => calls.includes("return:r"));

    window.testWorkspace = { ...workspace, api: { ...api, isDesktop: false, remoteMode: "read" } } as never;
    root.render(<TeamsProvider key="viewer"><TeamPane /><ProjectMemory projectId="p" /><SecondOpinionRow /></TeamsProvider>);
    await until(() => host.querySelectorAll(".team-member").length === 2);
    assert(!host.querySelector(".team-say") && !button("End team") && !button("Add") && !button("Ask again"), "A paired viewer is offered writes");
    console.log("Team, memory and second opinion regressions passed");
  } finally {
    root.unmount();
    window.testWorkspace = previous;
  }
}
