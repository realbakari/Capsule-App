import { losesGitWork, normalizePath, reportsTarget, requestOperation, type ApprovalRequest, type CommandReach, type Project, type Session } from "@capsule/shared";
import { formatBytes } from "./process-metrics";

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
const commands: Array<[RegExp | { test(command: string): boolean }, string]> = [
  [runs(String.raw`(?:rm|rmdir|unlink|shred|trash)\b|\bfind\b[^\n]*\s-delete\b|\bgit\s+(?:-\S+\s+)*clean\b`), "Deletes files"],
  [runs(String.raw`(?:sudo|doas)\b`), "Runs as administrator"],
  [/\b(?:curl|wget)\b[^\n;]*\|\s*(?:sudo\s+)?(?:\S*\/)?(?:sh|bash|zsh|python3?|node|ruby|perl)\b/, "Downloads and runs code"],
  [{ test: losesGitWork }, "Discards Git work"],
  [/\bgit\b[^\n;&|]*\spush\b|\b(?:npm|pnpm|yarn|cargo)\s+publish\b|\bgh\s+(?:pr|release|repo|issue)\s+(?:create|merge|delete|edit|close|comment)\b|\bdocker\s+push\b/, "Sends work out"],
  [runs(String.raw`(?:chmod|chown)\s[^\n;&|]*-\w*R`), "Changes many permissions"],
  [runs(String.raw`(?:dd|mkfs\S*|diskutil)\b`), "Writes to a disk"],
  [runs(String.raw`(?:kill|pkill|killall)\b`), "Stops other programs"],
];

export interface RequestRow {
  text: string;
  /** What joins it to the next row, when that is more than a new line. */
  then?: string;
  /** One of the things to look twice at is here. */
  risky?: boolean;
  /** A line of a proposed change: added, removed, or as it is now. */
  change?: "+" | "-" | " ";
}

/* Quoted text, substitutions and escapes stay whole; what is left is where one command ends and the next starts. */
const PIECES = /\\\n|\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|`[^`]*`|&&|\|\||;;?|\n|[\s\S]/gu;

/** A command with each of its steps on a row of its own. Only spacing is left out, so what is read is what runs. */
export function commandRows(command: string): RequestRow[] {
  const rows: RequestRow[] = [];
  let text = "", depth = 0, startsLine = true;
  const end = (then?: string) => {
    // A line keeps its indentation, because a script is read by it.
    const row = startsLine ? text.trimEnd() : text.trim();
    startsLine = !then;
    if (row) rows.push({ text: row, ...(then ? { then } : {}), ...(commands.some(([pattern]) => pattern.test(text)) ? { risky: true } : {}) });
    else if (then && rows.length) rows.at(-1)!.then = `${rows.at(-1)!.then ?? ""}${then}`;
    else if (then) rows.push({ text: then });
    text = "";
  };
  // What is handed to a program as text is not a list of steps, only lines.
  const lines = /<<-?\s*['"]?\w/u.test(command);
  for (const piece of command.match(PIECES) ?? []) {
    if (piece === "\n") end();
    else if (piece === "\\\n") end("\\");
    else if (!lines && depth === 0 && /^(?:&&|\|\||;;?)$/u.test(piece)) end(piece);
    else { depth = Math.max(0, depth + (piece === "(" ? 1 : piece === ")" ? -1 : 0)); text += piece; }
  }
  end();
  return rows;
}

/** An absolute path with "~", "." and ".." worked out; undefined for one relative to a folder we were not told. */
function absolute(path: string, home?: string, root?: string): string | undefined {
  const full = path === "~" || path.startsWith("~/") ? home && home + path.slice(1) : path.startsWith("/") ? path : root && `${root}/${path}`;
  return full ? normalizePath(full) : undefined;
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
  /** `body` as it is read: a step, a file or a line of the change on each row. */
  rows?: RequestRow[];
  /** Folders and targets the agent named that nothing above says. */
  places: string[];
}

const PATHS = ["edit", "read", "delete", "move"];

/** What speaks for a request where there is room for one line: the step to look twice at, else the first. Files are counted by the sentence. */
export function requestLead({ verb, code, rows = [] }: RequestSummary): { code?: string; more: number } {
  if (code || PATHS.some((kind) => verbs[kind] === verb)) return { code, more: 0 };
  return { code: (rows.find((row) => row.risky) ?? rows[0])?.text, more: Math.max(0, rows.length - 1) };
}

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
    const listed = !preview && !one && paths.length > 0 ? paths : body?.split("\n");
    return {
      rows: listed?.map((text): RequestRow => {
        const change = preview ? /^[-+ ]/u.exec(text)?.[0] as RequestRow["change"] : undefined;
        return change ? { text: text.replace(/\r$/u, ""), change } : { text: preview && given.includes(text) ? shownPath(text, place) : text };
      }),
      verb, code: one, noun: paths.length > 1 ? `${paths.length} files` : paths.length ? "this file" : "files", body,
      where: paths.length && paths.every((path) => !path.startsWith("/") && !path.startsWith("~") && !path.split("/").includes("..")) ? place.name : undefined,
      places: preview && !one ? paths.filter((path) => !preview.split("\n").some((line) => shownPath(line, place) === path)) : [],
    };
  }
  const tool = kind === "mcp" ? details?.subject?.mcp : undefined;
  const code = tool ? `${tool.server} ${tool.tool}` : Object.hasOwn(nouns, kind) ? operation : "";
  const inline = fits(code) ? code : undefined;
  const others = [...new Set([...locations, ...reportsTarget(request) && target !== locations.join("\n") ? [target] : []])]
    .filter((path) => path !== operation && !isProjectFolder(path, place));
  const body = inline === operation ? undefined : operation;
  const rows = body ? kind === "execute" ? commandRows(body) : body.split("\n").map((text) => ({ text })) : undefined;
  return {
    verb, code: inline, noun: kind === "execute" && rows && rows.length > 1 ? "these commands" : Object.hasOwn(nouns, kind) ? nouns[kind]! : "this action",
    body, rows,
    where: kind === "execute" && !others.length ? place.name : undefined,
    places: others,
  };
}

const number = new Intl.NumberFormat("en-US");
/** What a command would take away: "Deletes 9 files, 1.1 MB. 3 are not committed." */
export function reachText({ kind, files, bytes, over, uncommitted }: CommandReach): string {
  // Cut short, so only its first figure is worth reading.
  const step = 10 ** (String(files).length - 1);
  const amount = `${over ? `over ${number.format(Math.floor(files / step) * step)}` : number.format(files)} ${files === 1 ? "file" : "files"}`;
  if (kind === "discard") return files ? `Discards uncommitted changes in ${amount}.` : "There are no uncommitted changes to lose.";
  const kept = !uncommitted ? "" : files === 1 ? " It is not committed." : uncommitted === files && !over ? " None are committed." : ` ${number.format(uncommitted)} ${uncommitted === 1 ? "is" : "are"} not committed.`;
  return `Deletes ${amount}${bytes && !over ? `, ${formatBytes(bytes)}` : ""}.${kept}`;
}
