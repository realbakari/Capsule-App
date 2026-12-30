import { appendFileSync, chmodSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const LIMIT_BYTES = 1024 * 1024;
const LINE_LIMIT = 600;

/*
 * What an agent, a provider or a pairing puts in an error can hold a secret.
 * Each rule replaces the value and leaves the words around it, so a line still
 * says what failed.
 */
const SECRETS: ReadonlyArray<[RegExp, string]> = [
  // The whole pairing link: its address and code open this Mac to whoever has them.
  [/\bcapsule:\/\/\S+/giu, "[link removed]"],
  // A web address keeps its host and path. Sign-in details, query and fragment go.
  [/\b((?:https?|wss?|ssh|git):\/\/)(?:[^\s/@]+@)?([^\s?#"']+)(?:[?#][^\s"']*)?/giu, "$1$2"],
  [/\b(bearer|basic)\s+[^\s"',;]+/giu, "$1 [removed]"],
  [/("[^"]*(?:token|secret|password|passphrase|api[-_ ]?key|authorization|cookie|code)"\s*:\s*)"(?:[^"\\]|\\.)*"/giu, '$1"[removed]"'],
  [/\b([\w-]*(?:token|secret|password|passphrase|api[-_]?key|cookie))(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"',;&]+)/giu, "$1$2[removed]"],
  [/\b(?:sk|pk|rk|gh[opsur]|github_pat|glpat|xox[abprs]|npm|AKIA|AIza|ya29)[-_.]?[\w.-]{8,}/gu, "[removed]"],
  // Any other long unbroken run of letters and digits. Folder names and ids Capsule makes are shorter or broken up.
  [/(?<![\w/.-])(?=[\w+=-]*\d)(?=[\w+=-]*[A-Za-z])[\w+=-]{32,}(?![\w/.])/gu, "[removed]"],
];

export function withoutSecrets(line: string): string {
  return SECRETS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), line);
}

/** Log lines as they may leave this computer: no secrets, and no account name in a path. */
export function shareableLines(lines: readonly string[], home = homedir()): string[] {
  return lines.map((line) => withoutSecrets(line).replaceAll(home, "~"));
}

/** What failed and where, on one line: the message, then the first few calls that led to it. */
export function describeError(error: unknown): string {
  return error instanceof Error ? describeFailure(String(error), error.stack) : describeFailure(String(error));
}

/** The same for text that already holds its stack, as a page's console sends it. */
export function describeFailure(message: string, stack = message): string {
  const frames = stack.split("\n").filter((line) => /^\s+at /u.test(line)).slice(0, 8)
    // The calls matter, not where on this computer Capsule is kept.
    .map((line) => line.trim().replace(/(?:file:\/\/)?(?:\/|[A-Z]:\\)[^\s()]*[/\\]([^/\\\s()]+)/gu, "$1"));
  const [first = ""] = message.split("\n", 1);
  return frames.length ? `${first} [${frames.join(" < ")}]` : first;
}

/** Lets a page's errors through until it repeats itself or floods. */
export class ErrorLimit {
  private seen = new Map<string, number>();

  constructor(private readonly most = 20, private readonly windowMs = 60_000, private readonly now: () => number = Date.now) {}

  allows(message: string): boolean {
    const at = this.now();
    for (const [text, time] of this.seen) if (at - time >= this.windowMs) this.seen.delete(text);
    if (this.seen.has(message) || this.seen.size >= this.most) return false;
    this.seen.set(message, at);
    return true;
  }
}

/**
 * Capsule's own notes, on disk as each is made, so a crash leaves a record.
 * Two files at most: the current one and the one before it.
 */
export class LogFile {
  private readonly file: string;
  private readonly previous: string;
  private size?: number;

  constructor(private readonly directory: string, private readonly limit = LIMIT_BYTES) {
    this.file = path.join(directory, "capsule.log");
    this.previous = path.join(directory, "capsule.1.log");
  }

  /** The last lines written, including those from before this launch. */
  tail(lines: number): string[] {
    try { return readFileSync(this.file, "utf8").trimEnd().split("\n").slice(-lines); }
    catch { return []; }
  }

  write(message: string): void {
    // The first line says what happened. What follows is a stack or whatever an agent printed.
    const [first = ""] = message.trim().split(/\r?\n/u, 1);
    const clean = withoutSecrets(first.slice(0, LINE_LIMIT * 4));
    const line = `${new Date().toISOString()} ${clean.length > LINE_LIMIT ? `${clean.slice(0, LINE_LIMIT)}…` : clean}\n`;
    const bytes = Buffer.byteLength(line);
    try {
      if (this.size === undefined) {
        mkdirSync(this.directory, { recursive: true, mode: 0o700 });
        this.size = statSync(this.file, { throwIfNoEntry: false })?.size ?? 0;
        if (this.size) chmodSync(this.file, 0o600);
      }
      if (this.size && this.size + bytes > this.limit) {
        renameSync(this.file, this.previous);
        this.size = 0;
      }
      appendFileSync(this.file, line, { mode: 0o600 });
      this.size += bytes;
    } catch {
      // A full disk or a missing folder must not stop the work being logged.
      this.size = undefined;
    }
  }
}
