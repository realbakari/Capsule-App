/** The largest message Capsule reads from an agent. One tool result can be many megabytes; more than this is not worth the memory. */
export const MAX_FRAME_BYTES = 32 * 1024 * 1024;
const EDGE = 512;

/** What a message too large to read was, as far as its first and last characters say. */
export type OversizedFrame =
  | { kind: "response"; id: number | string }
  | { kind: "request"; id: number | string }
  | { kind: "other" };

const HEAD = /^\s*\{\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"id"\s*:\s*(\d+|"[^"\\]{0,200}")\s*,\s*(?:"jsonrpc"\s*:\s*"2\.0"\s*,\s*)?"(result|error|method)"\s*:/u;
const TAIL = /[}\]"\w]\s*,\s*"id"\s*:\s*(\d+)\s*(?:,\s*"jsonrpc"\s*:\s*"2\.0"\s*)?\}\s*$/u;

/**
 * Splits an agent's output into lines with a bound on each. A line over the
 * bound is skipped to its end without being kept, so one huge notification
 * costs that notification and not the turn. `oversized` runs once for each.
 */
export class FrameReader {
  private line = "";
  private bytes = 0;
  /** Set while skipping: whether the message has been reported, and its last characters. */
  private skipping?: { reported: boolean; tail: string };

  constructor(private readonly frame: (line: string) => void, private readonly oversized: (frame: OversizedFrame) => void,
    private readonly limit = MAX_FRAME_BYTES) {}

  push(chunk: string): void {
    let offset = 0;
    while (offset < chunk.length) {
      const newline = chunk.indexOf("\n", offset);
      this.append(chunk.slice(offset, newline < 0 ? chunk.length : newline));
      if (newline < 0) return;
      offset = newline + 1;
      this.end();
    }
  }

  clear(): void { this.line = ""; this.bytes = 0; this.skipping = undefined; }

  private append(piece: string): void {
    if (this.skipping) {
      this.skipping.tail = (this.skipping.tail + piece.slice(-EDGE)).slice(-EDGE);
      return;
    }
    this.line += piece;
    this.bytes += Buffer.byteLength(piece);
    if (this.bytes <= this.limit) return;
    const head = HEAD.exec(this.line.slice(0, EDGE));
    this.skipping = { reported: Boolean(head), tail: this.line.slice(-EDGE) };
    this.line = "";
    // Whoever waits for it hears now, not when the rest has arrived.
    if (head) this.oversized({ kind: head[2] === "method" ? "request" : "response", id: JSON.parse(head[1]!) as number | string });
  }

  private end(): void {
    const { line, skipping } = this;
    this.clear();
    if (!skipping) { this.frame(line); return; }
    if (skipping.reported) return;
    const id = TAIL.exec(skipping.tail)?.[1];
    this.oversized(id === undefined ? { kind: "other" } : { kind: "response", id: Number(id) });
  }
}
