/*
 * One suggested follow-up for a finished turn, offered in an empty message box
 * and taken with Tab. It is worked out here from what the turn recorded: no
 * request is made, and nothing is sent until the person sends it. When the
 * record gives no clear next step, there is no suggestion.
 */
import { unwrapShell, type RunTask } from "@capsule/shared";
import type { ToolObservation } from "./turn-timeline";

export interface TurnFacts {
  /** The reply's text; a reply that ends by asking gets the person's own answer. */
  reply?: string;
  /** Steps of the agent's plan that it did not finish. */
  unfinished: readonly string[];
  /** The last command of the turn, and whether it failed. */
  lastCommand?: { command: string; failed: boolean };
  changedFiles: number;
  /** Whether the turn ran something that looks like a check, and whether it passed. */
  checked?: "passed" | "failed";
}

/** Commands whose failure is worth fixing. A search that finds nothing also exits non-zero, and that is an answer. */
const LOOKING = /^\s*(?:rg|grep|ls|find|cat|head|tail|which|git (?:diff|status|log|show|grep)|test -|\[)/i;

/** What the turn recorded, as facts to suggest from. */
export function turnFacts({ reply, tools: observed, tasks }: { reply?: string; tools: readonly ToolObservation[]; tasks: readonly RunTask[] }): TurnFacts {
  // What a person refused never ran, so it neither failed nor changed anything.
  const tools = observed.filter((tool) => tool.status !== "denied");
  const failed = (tool: ToolObservation) => tool.status === "failed" || Boolean(tool.details?.exitCode);
  const commands = tools.filter((tool) => tool.command).map((tool) => {
    const input = tool.details?.input?.trim();
    const raw = (input && !input.includes("\n") && !input.startsWith("{") ? input : tool.title).replace(/^(?:run|ran)\s+/i, "").replace(/`/g, "");
    return { command: unwrapShell(raw), failed: failed(tool) };
  }).filter((item) => !LOOKING.test(item.command));
  const check = commands.findLast((item) => isCheckCommand(item.command));
  const last = commands.at(-1);
  return {
    ...(reply ? { reply } : {}),
    unfinished: tasks.filter((task) => task.status !== "completed").map((task) => task.content),
    ...(last ? { lastCommand: last } : {}),
    changedFiles: tools.filter((tool) => ["edit", "delete", "move"].includes(tool.kind) && !failed(tool)).length,
    ...(check ? { checked: check.failed ? "failed" as const : "passed" as const } : {}),
  };
}

export const clip = (text: string, max: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

export function endsWithQuestion(reply: string | undefined): boolean {
  const last = reply?.replace(/```[\s\S]*?(?:```|$)/g, "").trim().split(/\n+/).at(-1) ?? "";
  return /\?["')*_\]]*$/.test(last.trim());
}

const CHECK = /\b(test|tests|vitest|jest|pytest|rspec|typecheck|tsc|lint|eslint|check|clippy|mypy|build)\b/i;
export const isCheckCommand = (command: string) => CHECK.test(command);

export function suggestNextStep(facts: TurnFacts): string | undefined {
  if (endsWithQuestion(facts.reply)) return undefined;
  if (facts.unfinished.length) {
    return facts.unfinished.length === 1 ? `Finish the last step: ${clip(facts.unfinished[0]!, 60)}` : `Finish the ${facts.unfinished.length} remaining steps`;
  }
  if (facts.lastCommand?.failed) return `Fix what made \`${clip(facts.lastCommand.command, 44)}\` fail, then run it again`;
  if (facts.changedFiles > 0) {
    if (facts.checked === "failed") return "Fix the failing check, then run it again";
    return facts.checked === "passed" ? "Review these changes for mistakes and missed cases" : "Run the tests and fix anything that fails";
  }
  return undefined;
}
