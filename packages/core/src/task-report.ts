import { ENDED_RUN_STATUSES, insideShell, readToolStep, type Run, type RunEvent, type Session, type TaskCheck, type TaskReport, type TeamMessage, type ToolObservation, type TurnDiffResult } from "@capsule/shared";
import { ranNoTests } from "@capsule/verification";

/*
 * What came of a channel's task, for the person who decides on it: what each
 * agent changed, which checks ran and who read the work afterwards. All of it
 * is from what Capsule recorded of the turns in the task's thread. What an
 * agent says of its own work is never counted as a check.
 */
export interface TaskReportHost {
  run(id: string): Run | undefined;
  events(runId: string): RunEvent[];
  session(id: string): Session | undefined;
  /** Throws when the turn's record cannot be read. */
  changed(runId: string): Promise<TurnDiffResult>;
  /** The project's files that no commit has yet, from its repository's root. */
  uncommitted(projectId: string): Promise<string[]>;
}

interface Turn { run: Run; member: string; projectId: string; steps: ToolObservation[]; edits: ToolObservation[]; files: TurnDiffResult["files"]; /** It changed files, and which cannot be told. */ lost: boolean }

export async function readTaskReport(host: TaskReportHost, thread: readonly TeamMessage[]): Promise<TaskReport> {
  const authors = new Map(thread.flatMap((message) => message.runId ? [[message.runId, message.from] as const] : []));
  const turns = (await Promise.all([...authors].map(([runId, member]) => readTurn(host, runId, member)))).filter((turn) => turn !== undefined);

  /* When each project was last changed. A turn that changed files without an edit Capsule saw counts from its start: its own checks may have come after. */
  const lastChange = new Map<string, number>();
  const changes = new Map<string, TaskReport["changes"][number] & { paths: Set<string> }>();
  for (const turn of turns) {
    if (!turn.files.length && !turn.lost) continue;
    const at = Math.max(...(turn.edits.length ? turn.edits.map((step) => Date.parse(step.timestamp)) : [Date.parse(turn.run.createdAt)]));
    lastChange.set(turn.projectId, Math.max(lastChange.get(turn.projectId) ?? 0, at));
    const before = changes.get(turn.run.sessionId);
    const paths = new Set([...before?.paths ?? [], ...turn.files.map((file) => file.path)]);
    const count = (key: "added" | "removed") => turn.files.reduce((total, file) => total + (file[key] ?? 0), 0);
    changes.set(turn.run.sessionId, {
      member: turn.member, sessionId: turn.run.sessionId, projectId: turn.projectId, runId: turn.run.id, files: paths.size, paths, uncommitted: 0,
      // Lines of a file two turns worked on cannot be added up.
      ...(before ? { turns: before.turns + 1 } : { turns: 1, added: count("added"), removed: count("removed") }),
      ...(turn.lost || before?.lost ? { lost: true as const } : {}),
    });
  }
  for (const projectId of lastChange.keys()) {
    const open = new Set(await host.uncommitted(projectId));
    for (const change of changes.values()) if (change.projectId === projectId) change.uncommitted = [...change.paths].filter((file) => open.has(file)).length;
  }

  const checks = new Map<string, TaskCheck & { at: number }>();
  const readers = new Set<string>();
  for (const turn of turns) {
    for (const step of turn.steps) {
      const at = Date.parse(step.timestamp);
      const command = step.command ? checksIn(commandOf(step)) : undefined;
      if (command) keep(turn, { command, by: turn.member, result: resultOf(step), at });
      for (const change of changes.values()) {
        if (change.member !== turn.member && at > lastChange.get(change.projectId)! && reads(step, change.paths, change.projectId === turn.projectId)) readers.add(turn.member);
      }
    }
    const { evidence } = turn.run.verification ?? {};
    if (evidence) keep(turn, { command: evidence.command, by: "capsule", result: evidence.noTests ? "none" : evidence.exitCode === 0 ? "passed" : "failed", at: Date.parse(evidence.startedAt) });
  }
  return {
    changes: [...changes.values()].map(({ paths: _paths, ...change }) => change),
    checks: [...checks.values()].sort((a, b) => a.at - b.at).map(({ at: _at, ...check }) => check),
    readers: [...readers],
  };

  /** Only the latest run of a check says how the work stands. */
  function keep(turn: Turn, check: TaskCheck & { at: number }): void {
    const key = `${turn.projectId}\n${check.command}`, known = checks.get(key);
    if (known && known.at > check.at) return;
    checks.set(key, { ...check, ...(check.at < (lastChange.get(turn.projectId) ?? 0) ? { stale: true as const } : {}) });
  }
}

async function readTurn(host: TaskReportHost, runId: string, member: string): Promise<Turn | undefined> {
  const run = host.run(runId), session = run && host.session(run.sessionId);
  // One still at work has nothing to show for it yet, and a deleted conversation took its record along.
  if (!session || !ENDED_RUN_STATUSES.has(run.status)) return undefined;
  const steps = stepsOf(host.events(runId));
  const edits = steps.filter((step) => step.status === "completed" && ["edit", "delete", "move"].includes(step.kind));
  const turn = { run, member, projectId: session.projectId, steps, edits };
  try {
    const diff = await host.changed(runId);
    // In a folder without Git there is no record of a turn, and its edits are all there is to go by.
    return diff.available === false ? { ...turn, files: [], lost: edits.length > 0 } : { ...turn, files: diff.files, lost: false };
  } catch {
    // The turn's own page says why. Here it is enough that its changes are missing.
    return { ...turn, files: [], lost: true };
  }
}

/** The tool calls that ran, each as it ended. One the person refused did not. */
function stepsOf(events: readonly RunEvent[]): ToolObservation[] {
  const calls = new Map<string, ToolObservation>(), asked = new Map<string, string>(), refused = new Set<string>();
  for (const event of events) {
    const data = event.data ?? {};
    if (event.type === "approval.requested") {
      const request = data.approval as { id: string; details?: { toolCallId?: string } } | undefined;
      if (request?.details?.toolCallId) asked.set(request.id, request.details.toolCallId);
    } else if (event.type === "approval.resolved" && data.decision === "denied") refused.add(String(data.toolCallId ?? asked.get(String(data.approvalId))));
    if (!/^(?:tool|command|patch)(?:[._-]|$)/u.test(String(data.streamKind ?? event.type)) || typeof data.toolCallId !== "string") continue;
    const id = data.toolCallId;
    calls.set(id, readToolStep(data, { id, type: event.type, timestamp: event.timestamp, message: event.message }, calls.get(id)));
  }
  return [...calls.values()].filter((step) => step.status !== "denied" && step.status !== "waiting" && !refused.has(step.id));
}

const commandOf = ({ title, details }: ToolObservation) => insideShell((details?.input ?? title).trim());

/* A check, called by its own name or through what runs a project's scripts. Installing one is not running it. */
const TOOL = "vitest|jest|mocha|pytest|rspec|phpunit|ctest|playwright|cypress|tsc|eslint|biome|oxlint|ruff|mypy|pyright|clippy|golangci-lint|swiftlint|rubocop|shellcheck";
const RUNNER = "npm|pnpm|yarn|bun|npx|bunx|deno|node|make|just|task|cargo|go|dotnet|swift|mvn|mvnw|gradle|gradlew|uv|poetry|python3?|bundle|rake|composer|xcodebuild|turbo|nx|bazel";
const CHECK = new RegExp(`^(?:\\w+=\\S*\\s+)*(?:\\S*/)?(?:(?:${TOOL})\\b|(?:${RUNNER})\\s(?!\\s*(?:i|install|add|remove|uninstall|ci)\\b).*?(?<![\\w./-])(?:test|tests|check|lint|build|typecheck|type-check|vet|verify|unittest|${TOOL})(?![\\w/.]))`, "u");

/** The checks in a command line, without what else it does. Undefined when there are none. */
export function checksIn(script: string): string | undefined {
  const found = script.split(/\n|&&|\|\||[;|]/u).map((part) => part.trim().replace(/\s*(?:\d?>&?\s*\S+|&)\s*$/u, "")).filter((part) => CHECK.test(part));
  return found.length ? [...new Set(found)].join(" && ") : undefined;
}

/** How a check ended, where its exit status says. Behind a pipe or a second command it is the other one's. */
function resultOf(step: ToolObservation): TaskCheck["result"] {
  const { details } = step;
  const script = commandOf(step);
  if (step.status === "failed") return "failed";
  const last = script.split(/\n|\|\||[;|]/u).filter((part) => part.trim()).at(-1)!;
  if (step.status !== "completed" || !/\bpipefail\b/u.test(script) && !checksIn(last) || /^Command (?:is )?running in (?:the )?background/u.test(details?.output ?? "") || script.includes("||")) return "unknown";
  return details?.output && !details.truncated && ranNoTests(details.output) ? "none" : "passed";
}

/** Whether a step opened one of the changed files, or looked at the changes of the folder it works in. */
function reads(step: ToolObservation, paths: ReadonlySet<string>, sameProject: boolean): boolean {
  if (step.status !== "completed" || ["edit", "delete", "move"].includes(step.kind)) return false;
  const said = step.command ? commandOf(step) : step.title;
  if (sameProject && step.command && /\bgit\s+(?:diff|show)\b/u.test(said)) return true;
  const words = [...said.split(/[\s"'`]+/u), ...step.details?.locations ?? []];
  return [...paths].some((file) => words.some((word) => word === file || word.endsWith(`/${file}`)));
}
