import type { ApprovalToolDetails } from "./agent-reports.js";
import { outgrowsRule } from "./drastic-commands.js";
import { onlyLooks } from "./everyday-commands.js";
import { normalizePath } from "./paths.js";
import { ADMIN, collapseSpaces, commandReadings, programName, SHELLS, splitCommand, unwrapOnce } from "./shell-words.js";

export const PERMISSION_KINDS = [
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "think",
  "fetch",
  "other",
  "mcp",
] as const;

export type PermissionKind = (typeof PERMISSION_KINDS)[number];

export type PermissionList = "allow" | "ask" | "deny";

/** What a rule's specifier selects, once parsed. */
export type PermissionTarget =
  | { type: "any" }
  | { type: "command"; pattern: string }
  | { type: "path"; pattern: string }
  | { type: "domain"; host: string; subdomains: boolean }
  | { type: "url"; pattern: string }
  | { type: "mcp"; server: string; tool: string }
  | { type: "title"; pattern: string };

export interface PermissionRule {
  /** Canonical text, `kind` or `kind(specifier)`. */
  text: string;
  kind: PermissionKind;
  target: PermissionTarget;
}

/** One permission request an agent sent, in Capsule's terms. */
export interface PermissionSubject {
  kind: PermissionKind;
  title: string;
  command?: string;
  paths: string[];
  url?: string;
  mcp?: { server: string; tool: string };
  /** The agent asked for something here that could not be read for certain. A rule that denies or asks may cover it, and one that allows only part does not. */
  unread?: boolean;
}

export interface PermissionContext {
  root: string;
  home: string;
  /**
   * Match deny and ask path rules without regard to case, for a file system
   * that ignores it. Allow rules stay exact, so `.ENV` cannot slip past
   * `deny edit(.env)` and `Src/` is not allowed by `allow edit(src/**)`.
   */
  caseInsensitivePaths?: boolean;
  /** The conversation's own copy of the project, where a command may also look around. */
  worktree?: string;
}

export interface SourcedPermissionRule {
  list: PermissionList;
  rule: string;
  /** The file the rule came from. */
  source: string;
}

export interface PermissionDecision {
  decision: PermissionList | "none";
  rule?: string;
  source?: string;
}

export type ParsedPermissionRule = { ok: true; rule: PermissionRule } | { ok: false; message: string };

const PATH_KINDS = new Set<PermissionKind>(["read", "edit", "delete", "move", "search"]);

export function parsePermissionRule(text: string): ParsedPermissionRule {
  const trimmed = text.trim();
  const open = trimmed.indexOf("(");
  const rawKind = (open === -1 ? trimmed : trimmed.slice(0, open)).trim().toLowerCase();
  if (!rawKind) return { ok: false, message: "A rule needs a kind, such as execute or edit." };
  if (!(PERMISSION_KINDS as readonly string[]).includes(rawKind)) {
    return { ok: false, message: `Unknown kind "${rawKind}". Use one of ${PERMISSION_KINDS.join(", ")}.` };
  }
  const kind = rawKind as PermissionKind;
  if (open === -1) return { ok: true, rule: { text: kind, kind, target: { type: "any" } } };
  if (!trimmed.endsWith(")")) return { ok: false, message: `"${trimmed}" is missing its closing parenthesis.` };
  const written = trimmed.slice(open + 1, -1).trim();
  const specifier = kind === "execute" ? collapseSpaces(written) : written;
  if (!specifier) return { ok: false, message: `"${trimmed}" has an empty specifier. Write the bare kind to match everything.` };
  const target = parseTarget(kind, specifier);
  if (typeof target === "string") return { ok: false, message: target };
  return { ok: true, rule: { text: `${kind}(${specifier})`, kind, target } };
}

function parseTarget(kind: PermissionKind, specifier: string): PermissionTarget | string {
  if (kind === "execute") return { type: "command", pattern: specifier };
  if (PATH_KINDS.has(kind)) return { type: "path", pattern: specifier };
  if (kind === "fetch") {
    if (!specifier.startsWith("domain:")) return { type: "url", pattern: specifier };
    const host = specifier.slice("domain:".length).trim().toLowerCase();
    const subdomains = host.startsWith("*.");
    const bare = subdomains ? host.slice(2) : host;
    if (!bare || /[\s/*:]/.test(bare)) return `"${specifier}" is not a host. Write domain:example.com or domain:*.example.com.`;
    return { type: "domain", host: bare, subdomains };
  }
  if (kind === "mcp") {
    const colon = specifier.indexOf(":");
    const server = (colon === -1 ? specifier : specifier.slice(0, colon)).trim();
    const tool = colon === -1 ? "*" : specifier.slice(colon + 1).trim();
    if (!server || !tool) return `"${specifier}" needs a server and a tool, such as browser:navigate or browser:*.`;
    return { type: "mcp", server, tool };
  }
  return { type: "title", pattern: specifier };
}

/**
 * Deny beats ask beats allow. Within a list the first matching rule, in the
 * order given, is the one cited. Malformed rules are skipped.
 */
export function decidePermission(
  rules: readonly SourcedPermissionRule[],
  subject: PermissionSubject,
  context: PermissionContext,
): PermissionDecision {
  const parsed = rules.flatMap((entry) => {
    const result = parsePermissionRule(entry.rule);
    return result.ok ? [{ entry, rule: result.rule }] : [];
  });
  for (const list of ["deny", "ask", "allow"] as const) {
    // What a rule holds back may be in there, so the person looks.
    const held = list === "allow" && subject.unread && parsed.find(({ entry, rule }) => entry.list !== "allow" && rule.kind === subject.kind);
    if (held) return { decision: "ask", rule: held.rule.text, source: held.entry.source };
    const mode = list === "allow" ? "all" : "any";
    const hit = parsed.find(({ entry, rule }) => entry.list === list && ruleMatches(rule, subject, context, mode));
    if (hit) return { decision: list, rule: hit.rule.text, source: hit.entry.source };
  }
  return allowedTogether(parsed.filter(({ entry }) => entry.list === "allow"), subject, context) ?? { decision: "none" };
}

/** A chain is allowed when a rule covers each command in it. Moving around the project and showing output need none of their own. */
function allowedTogether(rules: ReadonlyArray<{ entry: SourcedPermissionRule; rule: PermissionRule }>, subject: PermissionSubject, context: PermissionContext): PermissionDecision | undefined {
  const split = subject.kind === "execute" && subject.command ? splitCommand(subject.command) : undefined;
  if (!split || split.opaque) return undefined;
  const used = new Set<(typeof rules)[number]>();
  for (const command of split.segments) {
    const hit = rules.find(({ rule }) => ruleMatches(rule, { ...subject, command }, context, "all"));
    if (hit) used.add(hit);
    else if (![context.root, context.worktree].some((root) => root && onlyLooks(command, root))) return undefined;
  }
  if (!used.size) return undefined;
  const sources = new Set([...used].map(({ entry }) => entry.source));
  return { decision: "allow", rule: [...new Set([...used].map(({ rule }) => rule.text))].join(" and "), ...(sources.size === 1 ? { source: [...sources][0] } : {}) };
}

const VERBS: Record<PermissionList, string> = { allow: "Allowed", ask: "Asked", deny: "Denied" };

export function describeDecision(decision: PermissionDecision, home?: string): string {
  if (decision.decision === "none" || !decision.rule) return "No permission rule matched";
  const source = decision.source ? ` in ${tildify(decision.source, home)}` : "";
  return `${VERBS[decision.decision]} by ${decision.rule}${source}`;
}

function tildify(path: string, home: string | undefined): string {
  if (!home) return path;
  const base = home.replace(/\/+$/, "");
  if (path === base) return "~";
  return path.startsWith(`${base}/`) ? `~${path.slice(base.length)}` : path;
}

/**
 * `any` is how deny and ask read a request: one matching path or command
 * segment is enough. `all` is how allow reads it: every one must match, and
 * there must be at least one.
 */
function ruleMatches(rule: PermissionRule, subject: PermissionSubject, context: PermissionContext, mode: "all" | "any"): boolean {
  const target = rule.target;
  // A request can name a tool and do something else as well.
  if (rule.kind !== subject.kind && !(mode === "any" && rule.kind === "mcp" && subject.mcp)) return false;
  if (mode === "all" && subject.unread && target.type !== "any") return false;
  switch (target.type) {
    case "any":
      return true;
    case "command": {
      if (subject.command === undefined) return false;
      const pattern = commandPattern(target.pattern);
      const split = splitCommand(subject.command);
      // A wildcard stands for more of the same, never for a form that loses work, unless the rule names that form.
      const named = /^\*+$|^[^*]*$/u.test(target.pattern) || outgrowsRule(target.pattern.replace(/[\s*]+$/u, ""));
      if (mode === "all") return !split.opaque && split.segments.length > 0 && split.segments.every((s) => pattern.test(s) && (named || !outgrowsRule(s)));
      const commands = [...split.segments, ...split.grouped];
      return [collapseSpaces(subject.command), ...commands, ...commands.flatMap((command) => commandReadings(command))].some((s) => pattern.test(s));
    }
    case "path": {
      const pattern = pathPattern(target.pattern, context, mode === "any" && context.caseInsensitivePaths === true);
      return matchList(subject.paths.map((p) => resolvePath(p, context)), (p) => pattern.test(p), mode);
    }
    case "domain": {
      const host = hostOf(subject.url);
      if (host === undefined) return false;
      return target.subdomains ? host.endsWith(`.${target.host}`) : host === target.host;
    }
    case "url":
      return subject.url !== undefined && wildcardPattern(target.pattern).test(subject.url);
    case "mcp":
      return (
        subject.mcp !== undefined &&
        wildcardPattern(target.server).test(subject.mcp.server) &&
        wildcardPattern(target.tool).test(subject.mcp.tool)
      );
    case "title":
      return wildcardPattern(target.pattern).test(subject.title);
  }
}

function matchList(values: string[], test: (value: string) => boolean, mode: "all" | "any"): boolean {
  if (values.length === 0) return false;
  return mode === "all" ? values.every(test) : values.some(test);
}

function hostOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return undefined;
  }
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

function wildcardPattern(glob: string): RegExp {
  return new RegExp(`^${glob.split("*").map(escapeRegex).join(".*")}$`);
}

/** A trailing ` *` also matches the bare command, so `pnpm test *` covers `pnpm test`. */
function commandPattern(glob: string): RegExp {
  const optionalTail = glob.endsWith(" *");
  const body = optionalTail ? glob.slice(0, -2) : glob;
  const source = body.split("*").map(escapeRegex).join(".*");
  return new RegExp(`^${source}${optionalTail ? "(?: .*)?" : ""}$`);
}

function expandHome(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? `${home.replace(/\/+$/, "")}${path.slice(1)}` : path;
}

function isAbsolute(path: string): boolean {
  return path.startsWith("/") || /^[A-Za-z]:\//.test(path);
}

/** Lexical resolution: `..` is applied before matching, so `src/../../x` cannot hide outside the root. */
function resolvePath(path: string, context: PermissionContext): string {
  const expanded = expandHome(path.replace(/\\/g, "/"), context.home);
  const joined = isAbsolute(expanded) ? expanded : `${context.root}/${expanded}`;
  const drive = /^[A-Za-z]:/.exec(joined)?.[0] ?? "";
  return drive + normalizePath(joined.slice(drive.length));
}

function pathPattern(glob: string, context: PermissionContext, ignoreCase: boolean): RegExp {
  const resolved = resolvePath(glob, context);
  let source = "";
  const segments = resolved.split("/");
  segments.forEach((segment, index) => {
    if (index === 0) {
      source += escapeRegex(segment);
      return;
    }
    if (segment === "**") {
      source += index === segments.length - 1 ? "(?:/.*)?" : "(?:/[^/]+)*";
      return;
    }
    source += "/";
    for (const ch of segment) {
      if (ch === "*") source += "[^/]*";
      else if (ch === "?") source += "[^/]";
      else source += escapeRegex(ch);
    }
  });
  return new RegExp(`^${source}$`, ignoreCase ? "i" : "");
}

/** What an ACP tool call carries that a rule can read. */
export interface PermissionToolCall {
  kind?: string;
  title?: string;
  rawInput?: unknown;
  locations?: readonly string[];
}

const MCP_TOOL = /^mcp__(.+?)__(.+)$/;
const COMMAND_FIELDS = ["command", "cmd", "CommandLine", "commands"];
const PATH_FIELDS = ["path", "file_path", "filePath", "notebook_path", "abs_path"];
/** Longer than this, a command is not matched at all, so a clipped copy can never be what an allow rule saw. */
const MAX_COMMAND_LENGTH = 4096;

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const shellWord = (word: string) => /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;

/** A command can come with its arguments beside it. Anything else beside it could change what runs, so then it is not read. */
function listedItem(item: unknown, field: string): unknown {
  if (typeof item === "string") return item;
  const { [field]: value, args, ...rest } = (item ?? {}) as Record<string, unknown>;
  if (field !== "command") return value;
  if (typeof value !== "string" || !value || Object.keys(rest).length) return undefined;
  return args === undefined ? value : isStrings(args) ? [value, ...args.map(shellWord)].join(" ") : undefined;
}

/** The strings in a list an agent hands over, as such or in a field of each item. Undefined unless every one can be read. */
export function listedInput(value: unknown, field: string): string[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 64) return undefined;
  const items = value.map((item: unknown) => listedItem(item, field));
  return items.every((item): item is string => typeof item === "string" && Boolean(item)) ? items : undefined;
}

/**
 * The request in rule terms. Agents describe a tool call differently; this
 * reads the ACP `kind`, the command from `rawInput.command` (a string or an
 * argv array), paths from `locations` and the usual `rawInput`
 * path fields, the URL from `rawInput.url`, and an MCP tool from a
 * `mcp__server__tool` title. Some agents send `commands`, `files` or `requests`
 * instead, each a list. Antigravity sends `CommandLine`, and `ServerName` with
 * `ToolName` under a title that names no server. A title without a command
 * beside it can be shortened or say anything, so it can refuse and never allow.
 */
export function permissionSubject(call: PermissionToolCall): PermissionSubject {
  const title = (call.title ?? "").trim().slice(0, MAX_COMMAND_LENGTH + 1);
  const input = call.rawInput && typeof call.rawInput === "object" && !Array.isArray(call.rawInput)
    ? call.rawInput as Record<string, unknown>
    : {};
  const written = (call.kind ?? "").toLowerCase() as PermissionKind;
  const says = written !== "mcp" && written !== "other" && PERMISSION_KINDS.includes(written);
  const { ServerName: server, ToolName: tool } = input;
  const named = written === "execute" && typeof server === "string" && typeof tool === "string" && title === `MCP Tool ${tool}` ? [server, tool] : undefined;
  const mcp = named ?? MCP_TOOL.exec(title)?.slice(1);
  // A title is the agent's own words, so it makes no tool of a request that says it does something else.
  const isTool = mcp && (named ? !hasCommand(input) : !says);
  const kind: PermissionKind = isTool ? "mcp" : says ? written : "other";
  const paths = new Set<string>();
  const addPath = (value: unknown) => { if (typeof value === "string" && value && value.length <= MAX_COMMAND_LENGTH) paths.add(value); };
  for (const location of call.locations ?? []) addPath(location);
  for (const field of PATH_FIELDS) addPath(input[field]);
  if (Array.isArray(input.paths)) for (const item of input.paths.slice(0, 64)) addPath(item);
  const files = listedInput(input.files, "path");
  for (const path of files ?? []) addPath(path);
  const commands = kind === "execute" ? commandsOf(input) : [];
  const command = commands?.length === 1 ? commands[0] : hasCommand(input) || kind !== "execute" ? undefined : readable(title.replace(/^`+|`+$/g, ""));
  const pages = listedInput(input.requests, "url");
  const page = input.url ?? (pages?.length === 1 ? pages[0] : undefined);
  const url = typeof page === "string" && page.length <= MAX_COMMAND_LENGTH ? page : undefined;
  // Said in a way, or at a length, that no rule can be held against.
  const unread = (mcp && !isTool) || (kind === "execute" ? commands?.length !== 1 : (input.files !== undefined && !files) || (input.requests !== undefined && !url));
  return {
    kind,
    title,
    ...(unread ? { unread } : {}),
    ...(command !== undefined ? { command } : {}),
    paths: [...paths],
    ...(url ? { url } : {}),
    ...(mcp ? { mcp: { server: mcp[0]!, tool: mcp[1]! } } : {}),
  };
}

/** Each command or page of a request that has several, since each one stands by itself. */
export function permissionParts(call: PermissionToolCall): PermissionSubject[] | undefined {
  const input = (call.rawInput ?? {}) as Record<string, unknown>;
  const [items, field] = call.kind === "execute" ? [commandsOf(input), "command"] : call.kind === "fetch" ? [listedInput(input.requests, "url"), "url"] : [];
  return items && items.length > 1 ? items.map((item) => permissionSubject({ ...call, rawInput: { [field!]: item } })) : undefined;
}

const hasCommand = (input: Record<string, unknown>) => COMMAND_FIELDS.some((field) => input[field] !== undefined);

/** Every command a request names, whichever field holds it, or undefined when one of them cannot be read. */
function commandsOf(input: Record<string, unknown>): string[] | undefined {
  const found = COMMAND_FIELDS.filter((field) => input[field] !== undefined).flatMap((field) => {
    const raw = input[field];
    if (field === "commands") return listedInput(raw, "command") ?? [undefined];
    return [readable(typeof raw === "string" ? raw : isStrings(raw) && raw.length ? argvCommand(raw) : "")];
  });
  return found.every((command) => command !== undefined) ? [...new Set(found)] : undefined;
}

function readable(text: string): string | undefined {
  const command = text.trim();
  return command && command.length <= MAX_COMMAND_LENGTH ? command : undefined;
}

/** The script inside `/bin/zsh -lc 'pnpm test'`, or the command as it is. One the outer shell would change first stays wrapped. */
export function unwrapShell(command: string): string {
  const words = literalWords(command.trim());
  return words?.length === 3 && /^(?:\/[\w./-]+\/)?(?:ba|z)?sh$/u.test(words[0]!) && /^-l?c$/u.test(words[1]!) && words[2] ? words[2] : command;
}

/** The words of one simple command, with their quotes taken off, or undefined when a shell would do more than split it. */
function literalWords(text: string): string[] | undefined {
  const words: string[] = [];
  let word: string | undefined;
  let quote: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote === "'") {
      if (ch === "'") quote = undefined; else word += ch;
    } else if (quote) {
      if (ch === '"') quote = undefined;
      else if (ch === "$" || ch === "`") return undefined;
      else if (ch === "\\" && /[$`"\\]/u.test(text[i + 1] ?? "")) word += text[++i]!;
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      word ??= "";
    } else if (ch === " " || ch === "\t") {
      if (word !== undefined) words.push(word);
      word = undefined;
    } else if (/[\w./:=@%+,-]/u.test(ch)) word = (word ?? "") + ch;
    else return undefined;
  }
  if (quote) return undefined;
  if (word !== undefined) words.push(word);
  return words;
}

/** `["bash", "-lc", "pnpm test"]` is the script; any other argv is its words. */
function argvCommand(argv: string[]): string {
  const [file, flag, script] = argv;
  const shell = file?.split("/").pop() ?? "";
  if (argv.length === 3 && SHELLS.has(shell) && flag && /^-l?c$/.test(flag) && script !== undefined) return script;
  return argv.map(shellWord).join(" ");
}

/** Commands whose second word only names a group, so the third says what is done. */
const GROUPS = /^(?:(?:gh|aws|gcloud|az) \S+|docker compose|(?:npm|pnpm|yarn|bun) (?:run|exec)|git (?:stash|remote|worktree|config|submodule))$/u;
/** What these do depends on every word after them, so only the whole command can be allowed. */
const DELETES = new Set(["rm", "rmdir", "unlink", "shred", "srm", "trash"]);
/** A longer list is not one a person reads before saying yes to it. */
const MAX_SUGGESTED = 4;

/**
 * The rule that covers one command: the words that say what it does and ` *`,
 * or the command exactly as it is where those words are an option, a wrapper
 * or a deletion, which would allow far more than the person saw.
 */
function commandRule(command: string): string | undefined {
  const list = command.split(" ");
  // Leaving the project changes what every command after it touches.
  if (list[0] === "cd") return undefined;
  const grouped = GROUPS.test(list.slice(0, 2).join(" "));
  const named = list.slice(0, grouped ? 3 : 2);
  const program = programName(list[0]);
  const whole = named.slice(1).some((word) => word.startsWith("-")) || (list.length === 1 && RUNS_ANYTHING.has(program)) || (grouped && list.length < 3)
    // The word after it can be a branch, or a file whose changes are thrown away.
    || named.join(" ") === "git checkout" || outgrowsRule(command) || DELETES.has(program) || ADMIN.has(program) || unwrapOnce(list) !== undefined;
  const text = whole ? command : `${named.join(" ")} *`;
  return /[*()]/u.test(whole ? command : named.join(" ")) ? undefined : `execute(${text})`;
}

/**
 * The allow rules an "always allow" choice writes for a request: one for each
 * different command in it, a single exact path, a host, or an MCP tool.
 * Empty when no rules would say what the person approved.
 */
export function suggestAllowRules(subject: PermissionSubject, root = ""): string[] {
  let rules: Array<string | undefined> = [];
  if (subject.kind === "execute" && subject.command) {
    rules = splitCommand(subject.command).segments.filter((segment, _index, all) => all.length === 1 || !root || !onlyLooks(segment, root)).map(commandRule);
  } else if (PATH_KINDS.has(subject.kind) && subject.paths.length === 1) {
    const only = subject.paths[0]!;
    if (!/[*?()]/.test(only)) rules = [`${subject.kind}(${only})`];
  } else if (subject.kind === "fetch") {
    const host = hostOf(subject.url);
    if (host) rules = [`fetch(domain:${host})`];
  } else if (subject.kind === "mcp" && subject.mcp) {
    rules = [`mcp(${subject.mcp.server}:${subject.mcp.tool})`];
  }
  const parsed = [...new Set(rules)].map((rule) => rule === undefined ? undefined : parsePermissionRule(rule));
  const texts = parsed.flatMap((rule) => rule?.ok ? [rule.rule.text] : []);
  if (!texts.length || texts.length < parsed.length || texts.length > MAX_SUGGESTED) return [];
  // Rules that leave the same request asking again say nothing.
  const decided = decidePermission(texts.map((rule) => ({ list: "allow", rule, source: "" })), subject, { root: root || "/", home: "/" });
  return decided.decision === "allow" ? texts : [];
}

/** What may answer the next request like this one, for as long as the person says. Empty when only a person may answer it, or only this once. */
export function rulesForRequest(details: ApprovalToolDetails | undefined, root?: string): string[] {
  if (!details?.subject || details.questions?.length || details.insists || details.runsHeldGit || details.unreadable || !details.canApproveOnce) return [];
  const each = (details.parts ?? [details.subject]).map((part) => suggestAllowRules(part, root));
  return each.every((rules) => rules.length) ? [...new Set(each.flat())] : [];
}

/** Whether an absolute folder matches a path glob such as `~/work/**`. Case-sensitive. */
export function folderMatchesGlob(folder: string, glob: string, home: string): boolean {
  const context: PermissionContext = { root: "/", home };
  return pathPattern(glob, context, false).test(resolvePath(folder, context));
}

/**
 * What an allow rule gives up when it covers far more than one task, in a
 * sentence for the person who wrote it, or undefined for an ordinary rule.
 */
export function broadAllowRule(rule: PermissionRule): string | undefined {
  const { kind, target } = rule;
  if (kind === "execute") {
    const pattern = target.type === "command" ? target.pattern : "*";
    if (/^\*+$/u.test(pattern)) return "Every command runs without asking.";
    // Options in front of the wildcard, such as `-c`, still leave what runs open.
    const program = programName(/^(\S+?)(?:\s+-\S+)*\s*\*+$/u.exec(pattern)?.[1]);
    const first = programName(pattern.split(/[\s*]/u)[0]);
    if (ADMIN.has(first) && pattern.includes("*")) return `${first} runs as administrator, so this allows changes to the whole computer.`;
    if (DELETES.has(program)) return "Files are deleted without asking.";
    if (RUNS_ANYTHING.has(program)) return `${program} can run anything, so this allows every command.`;
    return undefined;
  }
  const everywhere = target.type === "any" || (target.type === "path" && /^(?:\/|~\/|\*\*\/)?\*{1,2}$/u.test(target.pattern));
  if (kind === "delete" && everywhere) return "Files are deleted without asking.";
  if (kind === "mcp" && target.type === "any") return "Every tool of every connected server runs without asking.";
  return undefined;
}

/** Programs that run whatever they are given, so allowing any arguments allows any command. */
const RUNS_ANYTHING = new Set(["sh", "bash", "zsh", "fish", "sudo", "env", "xargs", "eval", "python", "python3", "node", "ruby", "perl", "osascript", "npx", "powershell", "pwsh", "cmd"]);
