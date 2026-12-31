/** What a tool call did, as ACP names it. Anything else is "other". */
export type ToolKind = "read" | "edit" | "delete" | "move" | "switch_mode" | "search" | "execute" | "think" | "fetch" | "todo" | "delegate" | "browse" | "channel" | "other";

/** The part of a tool call a run summary needs. A transcript's own observations fit this shape. */
export interface ToolRunStep {
  kind: ToolKind;
  status: string;
  details?: { locations?: readonly string[]; changes?: readonly { status?: string }[] };
}

/*
 * One phrase per kind. File kinds count distinct paths when the agent reported
 * them, and fall back to one per call when it did not, so a read of the same
 * file twice is one file read and an unlabelled read still counts.
 */
const PHRASES: Record<ToolKind | "create", { counts: "files" | "calls"; say: (count: number) => string }> = {
  read: { counts: "files", say: (n) => `read ${n} file${n === 1 ? "" : "s"}` },
  edit: { counts: "files", say: (n) => `edited ${n} file${n === 1 ? "" : "s"}` },
  create: { counts: "files", say: (n) => `created ${n} file${n === 1 ? "" : "s"}` },
  delete: { counts: "files", say: (n) => `deleted ${n} file${n === 1 ? "" : "s"}` },
  move: { counts: "files", say: (n) => `moved ${n} file${n === 1 ? "" : "s"}` },
  search: { counts: "calls", say: (n) => n === 1 ? "searched once" : `searched ${n} times` },
  execute: { counts: "calls", say: (n) => `ran ${n} command${n === 1 ? "" : "s"}` },
  fetch: { counts: "calls", say: (n) => `fetched ${n} page${n === 1 ? "" : "s"}` },
  browse: { counts: "calls", say: (n) => `took ${n} step${n === 1 ? "" : "s"} in the browser` },
  channel: { counts: "calls", say: (n) => n === 1 ? "used the channel" : `used the channel ${n} times` },
  think: { counts: "calls", say: (n) => n === 1 ? "thought it through" : `thought ${n} times` },
  todo: { counts: "calls", say: (n) => n === 1 ? "updated the plan" : `updated the plan ${n} times` },
  delegate: { counts: "calls", say: (n) => `handed ${n === 1 ? "a task to a subagent" : `${n} tasks to subagents`}` },
  switch_mode: { counts: "calls", say: (n) => n === 1 ? "switched mode" : `switched mode ${n} times` },
  other: { counts: "calls", say: (n) => `used ${n} tool${n === 1 ? "" : "s"}` },
};

/**
 * "Read 6 files, ran 2 commands (1 failed), edited 3 files": a run of tool
 * calls said the way a person would, in the order the work happened. A
 * failure is named beside the kind of work that failed, never dropped.
 */
export function summarizeToolRun(steps: readonly ToolRunStep[]): string {
  const groups = new Map<ToolKind | "create", { calls: number; failed: number; denied: number; paths: Set<string>; unlabelled: number }>();
  for (const step of steps) {
    const kind = step.kind === "edit" && step.details?.changes?.length && step.details.changes.every((change) => change.status === "added") ? "create" : step.kind;
    const group = groups.get(kind) ?? { calls: 0, failed: 0, denied: 0, paths: new Set<string>(), unlabelled: 0 };
    groups.set(kind, group);
    group.calls += 1;
    if (step.status === "failed") group.failed += 1;
    if (step.status === "denied") group.denied += 1;
    const paths = step.details?.locations ?? [];
    if (paths.length) for (const path of paths) group.paths.add(path);
    else group.unlabelled += 1;
  }
  const text = [...groups].map(([kind, group]) => {
    const phrase = PHRASES[kind];
    const count = phrase.counts === "files" ? group.paths.size + group.unlabelled : group.calls;
    const wrong = [group.failed && `${group.failed} failed`, group.denied && `${group.denied} not allowed`].filter(Boolean).join(", ");
    // Nothing ran if every call was refused, so "ran 1 command" would be untrue.
    if (group.denied === group.calls) return `${group.denied} not allowed`;
    return `${phrase.say(count)}${wrong ? ` (${wrong})` : ""}`;
  }).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The kinds ACP itself names; the rest are Capsule's own readings of a title. */
const REPORTED_KINDS = new Set(["read", "edit", "delete", "move", "switch_mode", "search", "execute", "think", "fetch"]);

/** What a step did: the kind the agent reported, or one read from its title when it did not say. */
export function toolKindFrom(kind: unknown, title: string, command: boolean): ToolKind {
  const reported = typeof kind === "string" ? kind.toLowerCase() : "";
  if (REPORTED_KINDS.has(reported)) return reported as ToolKind;
  if (command) return "execute";
  const text = title.toLowerCase();
  // A file called plan.md or todo.ts is not the agent's plan. A tool's own name comes first and can have a dot.
  const unfiled = text.replace(/\s\S*[/\\.]\S+/g, " ");
  if (/todo|update_steps/u.test(unfiled) || /^task(create|update|list|get)$/.test(text) || /\bplan\b/.test(unfiled)) return "todo";
  if (/^read\b|\bread_file\b|\bfileread\b/.test(text)) return "read";
  if (/\b(edit|write|patch|strreplace|apply_patch)\b/.test(text)) return "edit";
  if (/\b(grep|glob|search|find|websearch)\b/.test(text)) return "search";
  if (/\b(web|fetch|webfetch|http|browse)\b/.test(text)) return "fetch";
  if (/\b(bash|powershell|shell|exec|command|terminal)\b/.test(text)) return "execute";
  if (/\bthink\b/.test(text)) return "think";
  if (/\b(delete|unlink)\b/.test(text)) return "delete";
  if (/\b(move|rename)\b/.test(text)) return "move";
  return "other";
}
