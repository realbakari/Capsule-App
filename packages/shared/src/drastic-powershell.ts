import { deletesOutside, drastic, type Reading } from "./drastic-commands.js";

/*
 * The same floor as `drasticCommand`, for commands written in PowerShell. It
 * quotes with backticks, separates paths with backslashes, ignores case, and
 * deletes through cmdlets and their aliases, so a shell's reader sees none of it.
 */

const UNREAD = "Capsule could not read all of it.";
const OUTSIDE = "It deletes something outside this folder.";
const DELETE = new Set(["remove-item", "ri", "rm", "rmdir", "rd", "del", "erase"]);
const DISK = new Set(["format-volume", "clear-disk", "initialize-disk", "remove-partition", "stop-computer", "restart-computer", "format", "diskpart", "bcdedit"]);
const ADMIN = new Set(["runas", "gsudo"]);
const MOVE = new Set(["cd", "sl", "chdir", "set-location", "push-location", "pushd", "pop-location", "popd"]);
const START = new Set(["start-process", "saps", "start"]);

/** A word, and whether a variable or a nested command decides what it says. */
interface Word { text: string; open: boolean; quoted: boolean }
/** A command, whether another feeds it, and whether `&` or `.` runs whatever its first word names. */
interface Command { words: Word[]; piped: boolean; called: boolean }

/** Where a nested `$(` or `(` closes, or the end of the text. */
function closing(text: string, from: number): number {
  let depth = 1;
  let quote = "";
  for (let at = from; at < text.length; at++) {
    const ch = text[at]!;
    if (ch === "`" && quote !== "'") { at++; continue; }
    if (quote) { if (ch === quote) quote = ""; continue; }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) return at;
  }
  return text.length;
}

/** Every simple command in the text, those inside blocks, groups and strings included; nothing when a quote never closes. */
function commands(text: string): Command[] | undefined {
  const found: Command[] = [];
  let current: Command = { words: [], piped: false, called: false };
  let word: Word | undefined;
  /** The next word names where output goes, so it is no argument. */
  let redirect = false;
  const grow = (more: string, open = false, quoted = false) => { word ??= { text: "", open: false, quoted: false }; word.text += more; word.open ||= open; word.quoted ||= quoted; };
  const endWord = () => { if (word && !redirect) current.words.push(word); if (word) redirect = false; word = undefined; };
  const end = (piped = false, called = false) => { endWord(); redirect = false; if (current.words.length) found.push(current); current = { words: [], piped, called }; };
  for (let at = 0; at < text.length; at++) {
    const ch = text[at]!;
    if (ch === "`") { const next = text[++at]; if (next === "\r" && text[at + 1] === "\n") at++; else if (next !== undefined && next !== "\n") grow(next, false, true); else endWord(); continue; }
    const here = /^@(['"])[ \t]*\r?\n/u.exec(text.slice(at, at + 40));
    if (here) {
      const close = text.indexOf(`\n${here[1]}@`, at + here[0].length - 1);
      if (close < 0) return undefined;
      const body = text.slice(at, close);
      // Text is only text, but a double-quoted one still runs what is in `$(…)`.
      if (here[1] === '"') for (const nested of body.matchAll(/\$\(/gu)) found.push(...commands(body.slice(nested.index + 2, closing(body, nested.index + 2))) ?? []);
      grow(body, here[1] === '"' && body.includes("$"), true);
      at = close + 2;
      continue;
    }
    if (ch === "'") {
      let close = at;
      do close = text.indexOf("'", close + (close === at ? 1 : 2)); while (close >= 0 && text[close + 1] === "'");
      if (close < 0) return undefined;
      grow(text.slice(at + 1, close).replaceAll("''", "'"), false, true); at = close;
      continue;
    }
    if (ch === '"') {
      grow("", false, true);
      for (at++; ; at++) {
        const inner = text[at];
        if (inner === undefined) return undefined;
        if (inner === '"') { if (text[at + 1] !== '"') break; grow('"'); at++; continue; }
        if (inner === "`") { grow(text[++at] ?? ""); continue; }
        if (inner === "$" && text[at + 1] === "(") {
          const close = closing(text, at + 2);
          const nested = commands(text.slice(at + 2, close));
          if (!nested) return undefined;
          found.push(...nested); grow("$()", true); at = close;
          continue;
        }
        grow(inner, inner === "$");
      }
      continue;
    }
    if (ch === "<" && text[at + 1] === "#") { const close = text.indexOf("#>", at); if (close < 0) return found; at = close + 1; continue; }
    if (ch === "#" && !word) { const line = text.indexOf("\n", at); at = (line < 0 ? text.length : line) - 1; continue; }
    if (ch === ">") { if (word && !/^[\d*]$/u.test(word.text)) endWord(); word = undefined; redirect = true; while (text[at + 1] === ">" || text[at + 1] === "&") at++; continue; }
    if (/[;\n(){}]/u.test(ch)) { if ((ch === "(" || ch === "{") && (word || current.words.length)) grow("()", true); end(); continue; }
    if (ch === "|" || ch === "&") {
      const twice = text[at + 1] === ch;
      if (twice) at++;
      end(ch === "|" && !twice, ch === "&" && !twice);
      continue;
    }
    if (/[\s,]/u.test(ch)) { endWord(); continue; }
    grow(ch, ch === "$");
  }
  end();
  return found;
}

/** A path as the shared check reads one, or nothing when it is on another drive or not a file at all. */
function plainPath(target: string, root: string): string | undefined {
  const slashed = target.replaceAll("\\", "/");
  const drive = /^([A-Za-z]):\//u.exec(root.replaceAll("\\", "/"))?.[1]?.toLowerCase();
  const named = /^([^/]*):(.*)$/u.exec(slashed);
  if (named && (named[1]!.toLowerCase() !== drive || !named[2]!.startsWith("/"))) return undefined;
  // Windows ignores case, so the folder and the target are both read in lower case.
  return drive ? (named ? named[2]! : slashed).toLowerCase() : slashed;
}

const deletes = (word: Word, reading: Reading, root: string): boolean => {
  const text = word.text.replace(/^-\w+:/u, "");
  if (word.open) return !/^\$env:(?:TEMP|TMP|TMPDIR)[\\/][^$`]+$/iu.test(text) || text.includes("..");
  // `del` and `rd` of the older prompt take their options after a slash.
  if (/^\/[A-Za-z]$/u.test(text)) return false;
  const path = plainPath(text, root);
  return path === undefined || path.startsWith("//") || deletesOutside(path, reading);
};

function read(command: string, start: Reading, root: string): string | undefined {
  if (start.depth > 3) return UNREAD;
  const all = commands(command);
  if (!all) return UNREAD;
  let { folder } = start;
  for (const { words: every, piped, called } of all) {
    const sourced = every[0]?.text === "." && every.length > 1;
    // `$x = command` runs the command.
    const words = every[0]?.open && every[1]?.text === "=" ? every.slice(2) : sourced ? every.slice(1) : every;
    const [first, ...rest] = words;
    if (!first) continue;
    if (/\]::Delete\w*$/iu.test(first.text.replace(/\(\)$/u, "")) || words.some((word) => !word.quoted && /^(?:\$[\w:]+)?\.Delete(?:\(\))?$/iu.test(word.text))) return OUTSIDE;
    const name = first.text.split(/[\\/]/u).at(-1)!.toLowerCase().replace(/\.(?:exe|cmd|bat)$/u, "");
    const texts = rest.map((word) => word.text);
    const has = (option: string) => texts.some((text) => text.toLowerCase() === option);
    const nested = (words: readonly Word[]) => words.some((word) => word.open) || !words.length ? UNREAD : read(words.map((word) => word.text).join(" "), { ...start, folder, depth: start.depth + 1 }, root);
    let why: string | undefined;
    if (DELETE.has(name)) {
      if (has("-whatif")) continue;
      const targets = rest.filter((word) => !word.text.startsWith("-") || /^-(?!whatif|confirm|force|recurse)\w+:./iu.test(word.text));
      if (piped || !targets.length || targets.some((word) => deletes(word, { ...start, folder }, root))) why = OUTSIDE;
    } else if (name === "clear-recyclebin") why = OUTSIDE;
    else if (DISK.has(name)) why = "It acts on a disk or the whole computer.";
    else if (ADMIN.has(name)) why = "It runs as administrator.";
    else if (name === "publish-module" || name === "publish-script") why = has("-whatif") ? undefined : "It publishes something.";
    else if (name === "invoke-expression" || name === "iex") why = piped ? UNREAD : nested(rest.filter((word) => !/^-command$/iu.test(word.text)));
    else if (name === "powershell" || name === "pwsh") {
      const at = texts.findIndex((text) => /^-(?:c|co|com\w*|e|ec|en\w*)$/iu.test(text));
      // A `{ block }` is read as a command of its own.
      if (at >= 0) why = /^-e/iu.test(texts[at]!) ? UNREAD : rest[at + 1]?.text === "()" ? undefined : nested(rest.slice(at + 1));
    } else if (name === "cmd") {
      const at = texts.findIndex((text) => /^\/[ck]$/iu.test(text));
      if (at >= 0) why = nested(rest.slice(at + 1));
    } else if (START.has(name)) {
      if (texts.some((text) => /^runas$/iu.test(text) || /^-verb:runas$/iu.test(text))) why = "It runs as administrator.";
      else why = nested(rest.filter((word) => !word.text.startsWith("-") || /^-[a-z]$|^--/u.test(word.text)));
    } else if (MOVE.has(name)) {
      const to = rest.find((word) => !word.text.startsWith("-") || word.text === "-");
      const path = to && !to.open ? plainPath(to.text, root) : undefined;
      // Unknown once the command has gone somewhere this cannot follow.
      folder = path && folder && !/[~*?]|^-$/u.test(path) && !deletesOutside(`${path}/x`, { ...start, folder }) ? folder : undefined;
    } else if (first.open && first.text !== "()" && (called || sourced)) why = UNREAD;
    else why = drastic([name, ...texts], { ...start, folder });
    if (why) return why;
  }
  return undefined;
}

/** Why a person has to answer for this PowerShell command, or undefined when the agent's own review is enough. */
export function drasticPowerShell(command: string, root: string): string | undefined {
  return read(command, { folder: plainPath(root, root), scratch: new Set(), depth: 0 }, root);
}
