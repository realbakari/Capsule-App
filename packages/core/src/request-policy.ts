import path from "node:path";
import {
  decidePermission,
  describeDecision,
  type PermissionDecision,
  type EffectiveExtendedConfig,
  type PermissionSubject,
  type SourcedPermissionRule,
} from "@capsule/shared";
import { hookSource, permissionVerdict, type HookPayload, type HookRunner } from "./hooks.js";

/*
 * One place decides an agent's permission request, whichever route it came
 * by: the rules first, then PermissionRequest hooks, then the person. Every
 * automatic answer comes back with the sentence the run's work log shows.
 */

export type PermissionAnswer =
  | { decision: "allow" | "deny"; audit: string }
  /**
   * The person decides. `audit` says why when a rule or hook had a say;
   * `note` is a hook's reason for asking, shown on the approval card.
   */
  | { decision: "ask"; audit?: string; note?: string };

export interface RequestContext {
  /** Where relative path rules resolve: the project folder, or home for a thread without one. */
  root: string;
  /** The project whose files hold hooks; absent for a thread without a folder. */
  projectRoot?: string;
  /** The conversation's own copy of the project, when it works in one. Its files are also read as the project's. */
  worktree?: string;
  /** Only a person may allow this one, whatever an allow rule or a hook says. */
  personOnly?: boolean;
  /** Rules the person gave this conversation alone. */
  allowedHere?: readonly string[];
  home: string;
  /** The file system ignores case, so deny and ask path rules do too. */
  caseInsensitivePaths: boolean;
  /** Everything a PermissionRequest hook receives except the request itself. */
  payload: Omit<HookPayload, "event" | "permission">;
}

export function sourcedRules(permissions: EffectiveExtendedConfig["permissions"]): SourcedPermissionRule[] {
  return (["deny", "ask", "allow"] as const).flatMap((list) =>
    permissions[list].map((entry) => ({ list, rule: entry.value, source: entry.source.path ?? entry.source.scope })));
}

const STRICTEST = ["deny", "ask", "allow", "none"] as const;
const first = (rulings: readonly PermissionDecision[], order: readonly PermissionDecision["decision"][]) =>
  rulings.reduce((best, next) => order.indexOf(next.decision) < order.indexOf(best.decision) ? next : best);

/** One ruling by the rules alone: any part can deny it or put it to the person, and every part has to be allowed. */
export function rulingFor(parts: readonly PermissionSubject[], config: EffectiveExtendedConfig, context: RequestContext): PermissionDecision {
  const rules = [...sourcedRules(config.permissions), ...(context.allowedHere ?? []).map((rule) => ({ list: "allow" as const, rule, source: "this conversation" }))].filter(({ list }) => list !== "allow" || !context.personOnly);
  const each = parts.map((part) => first(
    // Rules are written for the project's folder, and a worktree is a copy of it somewhere else.
    [part, ...(context.worktree ? [{ ...part, paths: part.paths.map((file) => inProject(file, context)) }] : [])]
      .map((read) => decidePermission(rules, read, context)), STRICTEST));
  return first(each, ["deny", "ask", "none", "allow"]);
}

function inProject(file: string, { root, worktree }: RequestContext): string {
  if (file.startsWith("~")) return file;
  const relative = path.relative(worktree!, path.resolve(worktree!, file));
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? file : path.join(root, relative);
}

/**
 * Deny and allow rules answer at once. An ask rule, or no rule, passes the
 * request to hooks; a hook may deny it, and may allow it only when no ask
 * rule matched, because an ask rule is a person saying they want to decide.
 * The answer is synchronous unless a hook has to run, so a request no hook
 * looks at reaches the person without waiting a tick.
 */
export function decideRequest(
  request: PermissionSubject | readonly PermissionSubject[],
  config: EffectiveExtendedConfig,
  hooks: HookRunner,
  context: RequestContext,
): PermissionAnswer | Promise<PermissionAnswer> {
  const parts = "kind" in request ? [request] : request;
  const ruling = rulingFor(parts, config, context);
  if (ruling.decision === "deny" || ruling.decision === "allow") {
    return { decision: ruling.decision, audit: describeDecision(ruling, context.home) };
  }
  const asked: PermissionAnswer = ruling.decision === "ask" ? { decision: "ask", audit: describeDecision(ruling, context.home) } : { decision: "ask" };
  const targets = ({ kind, title }: PermissionSubject) => [kind, title];
  const heard = parts.filter((part) => hooks.handlers("PermissionRequest", context.projectRoot, targets(part)).length > 0);
  if (!heard.length) return asked;
  return askHooks(heard, hooks, context).then((verdicts): PermissionAnswer => {
    const verdict = verdicts.find((one) => one?.decision === "deny") ?? verdicts.find((one) => one?.decision === "ask")
      // Its yes to one part is not a yes to the rest.
      ?? (heard.length === parts.length && verdicts.every(Boolean) ? verdicts[0] : undefined);
    if (!verdict) return asked;
    const where = `a PermissionRequest hook in ${hookSource(verdict.source, context.home)}`;
    // Nor may it allow what could not be read, since it was shown the agent's own words for it.
    if (verdict.decision === "ask" || (verdict.decision === "allow" && (asked.audit || context.personOnly || parts.some((part) => part.unread)))) {
      return { ...asked, ...(verdict.reason ? { note: `${verdict.reason.replace(/\.?$/, ".")} (${where})` } : {}) };
    }
    const verb = verdict.decision === "deny" ? "Denied" : "Allowed";
    return { decision: verdict.decision, audit: `${verb} by ${where}${verdict.reason ? `: ${verdict.reason}` : ""}` };
  });
}

/** What the hooks say to each part. One after another, since a request can have many and each hook is a program. */
async function askHooks(parts: readonly PermissionSubject[], hooks: HookRunner, context: RequestContext) {
  const verdicts: Array<ReturnType<typeof permissionVerdict>> = [];
  for (const { kind, title, command, paths, url } of parts) {
    const results = await hooks.run("PermissionRequest", {
      ...context.payload,
      event: "PermissionRequest",
      permission: { kind, title, ...(command !== undefined ? { command } : {}), paths, ...(url ? { url } : {}) },
    }, { root: context.projectRoot, targets: [kind, title] });
    const verdict = permissionVerdict(results, (source) => hooks.mayAllow(source));
    verdicts.push(verdict);
    if (verdict?.decision === "deny") break;
  }
  return verdicts;
}
