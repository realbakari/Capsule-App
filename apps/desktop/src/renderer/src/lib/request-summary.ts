import type { ApprovalRequest, Project, Session } from "@capsule/shared";
import { reportsTarget, requestOperation } from "./thread-waiting";

/** What a request would do, as the first word of a sentence that ends with its command or file. */
const verbs: Record<string, string> = {
  execute: "Run", edit: "Edit", read: "Read", delete: "Delete", move: "Move", search: "Search", fetch: "Open", mcp: "Use",
};
const kindOf = ({ details }: Pick<ApprovalRequest, "details">) => details?.subject?.kind ?? details?.kind ?? "";
function requestVerb(request: Pick<ApprovalRequest, "details">): string {
  const kind = kindOf(request);
  return Object.hasOwn(verbs, kind) ? verbs[kind]! : "Allow";
}

/* Where a command can start: the line, after an operator, or behind a word that runs another. */
const START = String.raw`(?:^|[;&|(\n\x60]|\$\(|\b(?:sudo|doas|env|exec|time|nohup|xargs|command)\s+(?:-\S+\s+)*|-exec\s+)\s*(?:[\w.~/-]*\/)?`;
const runs = (command: string) => new RegExp(START + command, "m");
const commands: Array<[RegExp, string]> = [
  [runs(String.raw`(?:rm|rmdir|unlink|shred|trash)\b|\bfind\b[^\n]*\s-delete\b|\bgit\s+(?:-\S+\s+)*clean\b`), "Deletes files"],
  [runs(String.raw`(?:sudo|doas)\b`), "Runs as administrator"],
  [/\b(?:curl|wget)\b[^\n;]*\|\s*(?:sudo\s+)?(?:\S*\/)?(?:sh|bash|zsh|python3?|node|ruby|perl)\b/, "Downloads and runs code"],
  [/\bgit\b[^\n;&|]*\s(?:reset\s[^\n;&|]*--hard|push\s[^\n;&|]*(?:--force\S*|-f)(?=\s|$)|branch\s[^\n;&|]*-D\b|filter-branch|restore\b|checkout\s[^\n;&|]*--(?=\s))/, "Discards Git work"],
  [/\bgit\b[^\n;&|]*\spush\b|\b(?:npm|pnpm|yarn|cargo)\s+publish\b|\bgh\s+(?:pr|release|repo|issue)\s+(?:create|merge|delete|edit|close|comment)\b|\bdocker\s+push\b/, "Sends work out"],
  [runs(String.raw`(?:chmod|chown)\s[^\n;&|]*-\w*R`), "Changes many permissions"],
  [runs(String.raw`(?:dd|mkfs\S*|diskutil)\b`), "Writes to a disk"],
  [runs(String.raw`(?:kill|pkill|killall)\b`), "Stops other programs"],
];

/** An absolute path with "~", "." and ".." worked out; undefined for one relative to a folder we were not told. */
function absolute(path: string, home?: string, root?: string): string | undefined {
  const full = path === "~" || path.startsWith("~/") ? home && home + path.slice(1) : path.startsWith("/") ? path : root && `${root}/${path}`;
  if (!full) return undefined;
  const parts: string[] = [];
  for (const part of full.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

export interface RequestPlace { name?: string; root?: string; extra?: readonly string[]; home?: string }

/** Where a conversation works. A worktree's folder is not known here, so nothing is said about what lies outside it. */
export function requestPlace(session: Pick<Session, "workspaceMode"> | undefined, project: Pick<Project, "name" | "workingDirectory" | "extraFolders"> | undefined, home?: string): RequestPlace {
  return { name: project?.name, root: session?.workspaceMode === "worktree" ? undefined : project?.workingDirectory, extra: project?.extraFolders, home };
}

/** A path inside the project without the project's own folder in front; any other path exactly as it was given. */
function shownPath(path: string, { root, home }: RequestPlace): string {
  const folder = root && absolute(root, home);
  const full = absolute(path, home, root);
  return folder && full?.startsWith(`${folder}/`) ? full.slice(folder.length + 1) : path;
}

/** Whether a path is the project's own folder, so its name can stand in for it. */
const isProjectFolder = (path: string, { root, home }: RequestPlace) => Boolean(root) && absolute(path, home) === absolute(root!, home);

/**
 * What to look twice at. It only ever warns: an empty list means nothing here
 * was recognised, never that the request is safe, and nothing may say so.
 */
export function requestRisks({ details, target }: Pick<ApprovalRequest, "details" | "target">, place: RequestPlace = {}): string[] {
  const kind = kindOf({ details });
  const found: string[] = [];
  if (kind === "delete") found.push("Deletes files");
  const command = details?.subject?.command ?? (kind === "execute" ? details?.preview ?? target : undefined);
  if (command) for (const [pattern, label] of commands) if (pattern.test(command) && !found.includes(label)) found.push(label);
  if (place.root && ["edit", "delete", "move"].includes(kind)) {
    const folders = [place.root, ...place.extra ?? []].map((folder) => absolute(folder, place.home)).filter((folder) => folder !== undefined);
    const paths = details?.subject?.paths?.length ? details.subject.paths : details?.locations ?? [];
    const outside = paths.some((path) => {
      const full = absolute(path, place.home, place.root);
      return full !== undefined && !folders.some((folder) => full === folder || full.startsWith(`${folder}/`));
    });
    if (outside) found.push("Outside this project");
  }
  return found;
}

export interface RequestSummary {
  /** "Run", "Edit" and so on. */
  verb: string;
  /** The command, file or address itself, when it fits in the sentence. */
  code?: string;
  /** Said in its place when it does not: "this command", "3 files". */
  noun: string;
  /** The project's name, when the request is known to stay in it. */
  where?: string;
  /** What did not fit, in full: a long command, a list of files or the proposed change. */
  body?: string;
  /** Folders and targets the agent named that nothing above says. */
  places: string[];
}

const PATHS = ["edit", "read", "delete", "move"];
const nouns: Record<string, string> = { execute: "this command", search: "for this", fetch: "this address", mcp: "this tool" };
const fits = (text: string) => text.length > 0 && text.length <= 80 && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(text);

/** A request as one sentence that says what will happen, and the rest of what it would do. */
export function summarizeRequest(request: Pick<ApprovalRequest, "details" | "action" | "target">, place: RequestPlace = {}): RequestSummary {
  const { details, target } = request;
  const kind = kindOf(request);
  const verb = requestVerb(request);
  const operation = requestOperation(request);
  const locations = details?.locations ?? [];
  if (PATHS.includes(kind)) {
    const given = details?.subject?.paths?.length ? details.subject.paths : locations.length ? locations : reportsTarget(request) ? [target] : [];
    const paths = [...new Set(given.map((path) => shownPath(path, place)))];
    const all = paths.join("\n");
    const one = paths.length === 1 && fits(all) ? all : undefined;
    const preview = details?.preview && details.preview !== given.join("\n") ? details.preview : undefined;
    const body = preview ?? (one ? undefined : all || operation);
    return {
      verb, code: one, noun: paths.length > 1 ? `${paths.length} files` : paths.length ? "this file" : "files", body,
      where: paths.length && paths.every((path) => !path.startsWith("/") && !path.startsWith("~") && !path.split("/").includes("..")) ? place.name : undefined,
      places: preview && !one ? paths : [],
    };
  }
  const tool = details?.subject?.mcp;
  const code = tool ? `${tool.server} ${tool.tool}` : Object.hasOwn(nouns, kind) ? operation : "";
  const inline = fits(code) ? code : undefined;
  const others = [...new Set([...locations, ...reportsTarget(request) && target !== locations.join("\n") ? [target] : []])]
    .filter((path) => path !== operation && !isProjectFolder(path, place));
  return {
    verb, code: inline, noun: Object.hasOwn(nouns, kind) ? nouns[kind]! : "this action",
    body: inline === operation ? undefined : operation,
    where: kind === "execute" && !others.length ? place.name : undefined,
    places: others,
  };
}
