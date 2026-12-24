import { statSync, watch, type FSWatcher, type Stats } from "node:fs";
import { stat } from "node:fs/promises";

export type WatchKind = "dir" | "file";

export interface ConfigWatcherOptions {
  /** Quiet period before a burst of changes is reported once. */
  debounceMs?: number;
  /**
   * How often a path that does not exist yet is checked for, and how long
   * after a watch starts the files are read once more.
   */
  pollMs?: number;
}

interface Watched {
  kind: WatchKind;
  /** Identity of the path the live watcher is attached to. */
  ino?: number;
  /** Unset while the path does not exist; it is polled for until then. */
  watcher?: FSWatcher;
}

/**
 * Watches the folders and files settings come from and reports each burst of
 * changes once.
 *
 * A path that exists gets an `fs.watch` (recursive for folders). A path that
 * does not exist yet is polled, so a `.capsule` folder created later is found
 * without watching its parent: on macOS a folder watch streams events for the
 * whole tree beneath it, and a project root's tree includes its dependencies.
 * After every quiet period each watch is re-attached if its path was
 * replaced, which is how editors that save by rename are followed.
 *
 * Two starts are easy to miss a change in. A missing path is looked for
 * itself rather than through `fs.watchFile`, whose first look runs late on a
 * busy machine and takes a folder made before it for one that was always
 * there. And a new watch reports nothing until the system has set it up, so
 * `onSettle` also runs once a little after each one starts. It must cost
 * little when nothing changed.
 */
export class ConfigWatcher {
  private readonly watched = new Map<string, Watched>();
  private timer?: ReturnType<typeof setTimeout>;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private startedTimer?: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(
    private readonly onSettle: () => void,
    private readonly options: ConfigWatcherOptions = {},
  ) {}

  add(target: string, kind: WatchKind): void {
    if (this.closed || this.watched.has(target)) return;
    this.watched.set(target, { kind });
    this.attach(target);
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.pollTimer);
    clearTimeout(this.startedTimer);
    for (const target of this.watched.keys()) this.detach(target);
    this.watched.clear();
  }

  private schedule(): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.closed) return;
      for (const target of this.watched.keys()) this.attach(target);
      this.onSettle();
    }, this.options.debounceMs ?? 150);
    this.timer.unref?.();
  }

  /** Look for the missing paths until one appears; settling attaches it and resumes. */
  private pollMissing(): void {
    if (this.closed || this.pollTimer) return;
    this.pollTimer = setTimeout(async () => {
      const missing = [...this.watched].filter(([, entry]) => !entry.watcher);
      const found = await Promise.all(missing.map(([target, entry]) =>
        stat(target).then((stats) => isKind(stats, entry.kind), () => false)));
      this.pollTimer = undefined;
      if (found.includes(true)) this.schedule();
      else if (missing.length > 0) this.pollMissing();
    }, this.options.pollMs ?? 1000);
    this.pollTimer.unref?.();
  }

  /** Read once more after a watch starts, for a change made before it was live. */
  private confirmStart(): void {
    clearTimeout(this.startedTimer);
    this.startedTimer = setTimeout(() => {
      if (!this.closed) this.onSettle();
    }, this.options.pollMs ?? 1000);
    this.startedTimer.unref?.();
  }

  private attach(target: string): void {
    const entry = this.watched.get(target);
    if (!entry) return;
    const ino = identity(target, entry.kind);
    if (ino !== undefined && entry.watcher && entry.ino === ino) return;
    this.detach(target);
    if (ino === undefined) {
      this.pollMissing();
      return;
    }
    try {
      entry.watcher = this.open(target, entry.kind === "dir");
      entry.ino = ino;
      entry.watcher.on("error", () => {
        this.detach(target);
        this.schedule();
      });
      this.confirmStart();
    } catch {
      // Gone between the stat and the watch: the next settle will poll it.
      this.schedule();
    }
  }

  private open(target: string, recursive: boolean): FSWatcher {
    const listener = () => this.schedule();
    try {
      return watch(target, { recursive, persistent: false }, listener);
    } catch (error) {
      if (!recursive) throw error;
      return watch(target, { persistent: false }, listener);
    }
  }

  private detach(target: string): void {
    const entry = this.watched.get(target);
    if (!entry) return;
    entry.watcher?.close();
    entry.watcher = undefined;
    entry.ino = undefined;
  }
}

function identity(target: string, kind: WatchKind): number | undefined {
  try {
    const stats = statSync(target);
    return isKind(stats, kind) ? stats.ino : undefined;
  } catch {
    return undefined;
  }
}

function isKind(stats: Stats, kind: WatchKind): boolean {
  return kind === "dir" ? stats.isDirectory() : stats.isFile();
}
