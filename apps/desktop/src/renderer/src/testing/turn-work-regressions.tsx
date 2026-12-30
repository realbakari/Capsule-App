import { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Run, RunEvent, RunEventPage } from "@capsule/shared";
import { TurnTranscript } from "../features/conversation/TurnTranscript";
import { ReviewCheck } from "../features/shell/ReviewCheck";
import { VirtualTurns } from "../features/conversation/VirtualTurns";
import { openedRows, useOpened } from "../lib/opened";
import { useTurnEvents } from "../lib/turn-events";
import { turnTranscript } from "../lib/turn-timeline";
import { turnsFromMessages } from "../lib/turns";
import { assert, button, settle, until, workspace } from "./control-harness";

const run = (id: string): Run => ({ id, sessionId: "s", projectId: "p", agentId: "a", status: "completed", prompt: "Fix it",
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:01:00Z", completedAt: "2026-01-01T00:01:00Z" });
const step = (runId: string, index = 0): RunEvent => ({ id: `${runId}-${index}`, runId, sessionId: "s", timestamp: `2026-01-01T00:00:0${index}Z`, type: "tool.completed",
  message: "Read notes.md", data: { streamKind: "tool", toolCallId: `${runId}-${index}`, title: "Read notes.md", status: "completed", kind: "read" } });
const messages = (id: string) => [
  { id: `${id}-ask`, sessionId: "s", runId: id, role: "user" as const, content: "Fix it", createdAt: "2026-01-01T00:00:00Z" },
  { id: `${id}-answer`, sessionId: "s", runId: id, role: "assistant" as const, content: "Fixed", createdAt: "2026-01-01T00:01:00Z" },
];

/** What a turn did, once it is no longer the latest: still there to open, and open where it was left. */
export async function runTurnWorkRegressions(host: HTMLElement) {
  await readsAnEarlierTurn(host);
  await keepsTheLastTurnsSteps(host);
  await opensOneStepOnly(host);
  await followsAfterClosing(host);
  await saysHowItWasChecked(host);
  await keepsTheAnswerInView(host);
}

/** A turn that ends keeps its rows where they are, and an answer that only "Done." follows stays out of the fold. */
async function keepsTheAnswerInView(host: HTMLElement) {
  const root = createRoot(host), long = `The cart loses items because ${"the total is read twice ".repeat(40)}`;
  const say = (id: string, role: "user" | "assistant", content: string, second: number) => ({ id, sessionId: "s", runId: "long", role, content, createdAt: `2026-01-01T00:00:0${second}Z` });
  const said = [say("ask", "user", "Why?", 0), say("look", "assistant", "Looking.", 1), say("found", "assistant", long, 3), say("done", "assistant", "Done.", 5)];
  const show = async (status: Run["status"]) => {
    const now = { ...run("long"), status, ...(status === "running" ? { completedAt: undefined } : {}) };
    const { rows } = turnTranscript(said, [step("long", 2), step("long", 4)], now);
    root.render(<TurnTranscript rows={rows} run={now}>{(message, aside) => <p id={message.id} data-aside={aside}>{message.content}</p>}</TurnTranscript>); await settle();
  };
  const row = (id: string) => host.querySelector(`#${id}`);
  try {
    await show("running");
    const before = ["ask", "found", "done"].map(row);
    await show("completed");
    assert(!row("look") && row("found")?.getAttribute("data-aside") === "false", "the answer went into the fold");
    assert(before.every((node, index) => node && node === row(["ask", "found", "done"][index]!)), "the end of the turn made its rows again");
  } finally { root.unmount(); }
}

/** Beside Commit: what the project's check found, and a way to run it. */
async function saysHowItWasChecked(host: HTMLElement) {
  const root = createRoot(host);
  const calls: string[] = [];
  const action = { id: "test", name: "Tests", command: "pnpm test", check: true };
  let answer = "failed";
  const show = async (runs: unknown[], actions: unknown[] = [action], api = {}) => {
    window.testWorkspace = workspace({ project: { id: "p", actions }, session: { id: "s" }, runs, settings: {}, runProjectAction: () => calls.push("terminal") },
      { isDesktop: true, verifyRun: async (id: string, check: string) => { calls.push(`${id}:${check}`); return { status: answer, createdAt: "2026-01-02T00:00:00Z" }; }, ...api });
    root.render(<ReviewCheck key={Math.random()} />); await settle();
  };
  const done = { ...run("last"), revision: { cwd: "/tmp/p", tree: "a" } };
  const text = () => host.textContent ?? "";
  try {
    await show([done], [{ ...action, check: false }]); assert(text() === "", "a project with no check is told about one");
    await show([]); assert(text() === "", "a conversation with no finished turn talks about its last turn");
    await show([{ ...run("older"), createdAt: "2025-01-01T00:00:00Z", verification: { status: "passed", createdAt: "2025-01-01T00:00:00Z" } }, done]);
    assert(/has not run/.test(text()), `an older turn's pass stands for the last one: ${text()}`);
    button(host, "Run Tests")!.click();
    await until(() => /Tests failed after the last turn/.test(text()), "the result is shown");
    assert(calls.join() === "last:test", `it ran ${calls.join()}`);
    answer = "stale"; button(host, "Run again")!.click();
    await until(() => /Files changed since the last turn/.test(text()), "a changed folder says so");
    button(host, "Run Tests")!.click(); await settle();
    assert(calls.at(-1) === "terminal", "files changed by hand could not be checked");
    await show([done], [action], { isDesktop: false }); assert(!host.querySelector("button"), "a paired device is offered a command it cannot run");
  } finally { root.unmount(); }
}

function Turn({ id, latest, live, read }: { id: string; latest: string; live: RunEvent[]; read: (id: string) => Promise<RunEventPage> }) {
  const events = useTurnEvents("s", live, read);
  const { rows, partial } = turnTranscript(messages(id), events.byRun.get(id) ?? [], run(id));
  return <TurnTranscript rows={rows} run={run(id)} partial={partial} unread={events.unread(run(id), latest)} details={<p>Verification</p>}>{(message) => <p>{message.content}</p>}</TurnTranscript>;
}

async function readsAnEarlierTurn(host: HTMLElement) {
  const root = createRoot(host);
  const none: RunEvent[] = [];
  const reads: string[] = [];
  let fail = true;
  const read = async (id: string) => {
    reads.push(id);
    if (fail) { fail = false; throw new Error("The computer is not answering."); }
    return { events: id === "empty" ? [] : [step(id)], hasMore: false };
  };
  try {
    openedRows.enter("reads");
    root.render(<Turn id="old" latest="new" live={none} read={read} />); await settle();
    assert(!reads.length, "an earlier turn's steps were read before anyone asked");
    const toggle = await until(() => host.querySelector<HTMLButtonElement>(".turn-work-toggle"), "an earlier turn offers what it did");
    toggle.click();
    await until(() => /not answering/.test(host.textContent ?? ""), "a failed read says so");
    button(host, "Retry")!.click();
    await until(() => /notes\.md/.test(host.textContent ?? ""), "its steps are shown");
    assert(reads.join() === "old,old", `its steps were read ${reads.length} times`);
    assert(/Verification/.test(host.textContent ?? ""), "its checks are gone");
    openedRows.enter("empty");
    root.render(<Turn key="empty" id="empty" latest="new" live={none} read={read} />); await settle();
    host.querySelector<HTMLButtonElement>(".turn-work-toggle")!.click();
    await until(() => /No steps were recorded/.test(host.textContent ?? ""), "a turn with no steps says so");
    assert(/Verification/.test(host.textContent ?? ""), "a turn with no steps cannot be checked");
  } finally { root.unmount(); }
}

async function keepsTheLastTurnsSteps(host: HTMLElement) {
  const root = createRoot(host);
  let next!: () => void;
  const reads: string[] = [];
  const read = async (id: string) => { reads.push(id); return { events: [], hasMore: false }; };
  function Thread() {
    const [moved, setMoved] = useState(false);
    next = () => setMoved(true);
    const live = useMemo(() => [step(moved ? "second" : "first")], [moved]);
    return <Turn id="first" latest={moved ? "second" : "first"} live={live} read={read} />;
  }
  try {
    openedRows.enter("keeps");
    root.render(<Thread />); await settle();
    host.querySelector<HTMLButtonElement>(".turn-work-toggle")!.click(); await settle();
    next(); await settle();
    assert(/notes\.md/.test(host.textContent ?? "") && !reads.length, "a turn lost its steps when the next one began");
  } finally { root.unmount(); }
}

/** The live line shows each step in turn; opening one must not open those after it. */
async function opensOneStepOnly(host: HTMLElement) {
  const root = createRoot(host);
  let show!: (key: string) => void;
  function Line() {
    const [key, setKey] = useState("one");
    show = setKey;
    const [open, setOpen] = useOpened(key);
    return <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{key}</button>;
  }
  const state = () => host.querySelector("button")!.getAttribute("aria-expanded");
  try {
    openedRows.enter("steps");
    root.render(<Line />); await settle();
    host.querySelector("button")!.click(); await settle();
    show("two"); await settle();
    assert(state() === "false" && openedRows.get("two") === undefined, "opening one step opened the next");
    show("one"); await settle();
    assert(state() === "true", "the opened step was forgotten");
  } finally { root.unmount(); }
}

/** Closing something in a conversation that fits its window leaves nowhere to scroll back to. */
async function followsAfterClosing(host: HTMLElement) {
  const root = createRoot(host);
  let following = true;
  function Thread() {
    const scroller = useRef<HTMLDivElement>(null);
    const [stick, setStick] = useState(true);
    following = stick;
    return <div ref={scroller} style={{ height: 300, overflow: "auto" }}><VirtualTurns turns={turnsFromMessages(messages("only"))} scroller={scroller} stick={stick}
      onDisclosure={() => setStick(false)} onDisclosureAtEnd={() => setStick(true)}>{() => <Fold />}</VirtualTurns></div>;
  }
  function Fold() {
    const [open, setOpen] = useState(false);
    return <><button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Work</button><div hidden={!open} style={{ height: 900 }} /></>;
  }
  try {
    root.render(<Thread />); await settle();
    const fold = host.querySelector("button")!;
    fold.click(); await new Promise((resolve) => setTimeout(resolve, 400));
    assert(!following, "opening something long went on following the end");
    fold.click(); await until(() => following, "closing it again follows the latest");
  } finally { root.unmount(); }
}
