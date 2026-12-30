/** What a person pressed, from the bytes a terminal sends. */
export type Key =
  | { name: "text"; text: string }
  | { name: "paste"; text: string }
  /** Counted from the window's top left corner, from 0. */
  | { name: "mouse"; does: "wheel-up" | "wheel-down" | "press" | "drag" | "release"; row: number; column: number }
  | { name: "enter" | "newline" | "tab" | "back-tab" | "escape" | "backspace" | "delete" | "up" | "down" | "page-up" | "page-down" | "left" | "right" | "home" | "end" | "previous" | "next" | "word-left" | "word-right" | "delete-word" | "delete-to-start" | "delete-to-end" | "interrupt" | "end-of-input" | "redraw" | "details" | "suspend" | "edit" | "focus" | "blur" };

type Named = Exclude<Key["name"], "text" | "paste" | "mouse">;
const CONTROL: Record<string, Named> = {
  "\r": "enter", "\n": "newline", "\t": "tab", "\u007f": "backspace", "\b": "backspace", "\u0003": "interrupt", "\u0004": "end-of-input", "\f": "redraw", "\u000f": "details", "\u001a": "suspend", "\u0007": "edit",
  "\u0001": "home", "\u0005": "end", "\u0002": "left", "\u0006": "right", "\u0010": "up", "\u000e": "down", "\u0017": "delete-word", "\u0015": "delete-to-start", "\u000b": "delete-to-end",
};
const SEQUENCE: Record<string, Named> = {
  "[A": "up", "[B": "down", "[C": "right", "[D": "left", "OA": "up", "OB": "down", "OC": "right", "OD": "left",
  "[H": "home", "[F": "end", "OH": "home", "OF": "end", "[1~": "home", "[4~": "end", "[7~": "home", "[8~": "end", "[3~": "delete", "[Z": "back-tab", "[I": "focus", "[O": "blur", "[5~": "page-up", "[6~": "page-down",
  "[1;2A": "previous", "[1;2B": "next",
  "[1;3D": "word-left", "[1;5D": "word-left", "[1;3C": "word-right", "[1;5C": "word-right", "b": "word-left", "f": "word-right",
  "[1;9D": "home", "[1;9C": "end", "\u007f": "delete-word", "\b": "delete-word", "\r": "newline", "\n": "newline", "[13;2u": "newline", "[13;3u": "newline", "[13;5u": "newline", "[27;2;13~": "newline", "[27;5;13~": "newline",
};
/** The rest of a mouse report whose Escape came long before it. Nobody types this. */
const MOUSE_REST = /^\[<\d+;\d+;\d+[Mm]/u;
const PASTE_END = "\u001b[201~";
/** A paste larger than this is not something typed at a prompt. */
const PASTE_LIMIT = 1024 * 1024;
const ESCAPE_MS = 40;

function mouseKey(button: number, row: number, column: number, up: boolean): Key | undefined {
  // Shift, Option and Control add 4, 8 and 16. They change nothing here.
  const plain = button & ~28;
  const does = plain === 64 ? "wheel-up" : plain === 65 ? "wheel-down" : plain === 32 ? "drag" : plain === 0 ? up ? "release" : "press" : undefined;
  return does && { name: "mouse", does, row, column };
}

/** Turns input into keys. A sequence split between two reads is held; a lone Escape is one after a short wait. */
export class KeyReader {
  private rest = "";
  private paste: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onKey: (key: Key) => void) {}

  push(chunk: string): void {
    clearTimeout(this.timer);
    if (!this.rest && this.paste === undefined) chunk = chunk.replace(MOUSE_REST, "");
    this.rest += chunk;
    while (this.rest) {
      if (this.paste !== undefined) {
        const end = this.rest.indexOf(PASTE_END);
        // The end marker itself may still be arriving.
        const take = end < 0 ? Math.max(0, this.rest.length - PASTE_END.length) : end;
        if (this.paste.length < PASTE_LIMIT) this.paste += this.rest.slice(0, take);
        this.rest = this.rest.slice(take);
        if (end < 0) return;
        this.rest = this.rest.slice(PASTE_END.length);
        const text = this.paste;
        this.paste = undefined;
        this.onKey({ name: "paste", text });
        continue;
      }
      if (this.rest[0] === "\u001b") {
        if (this.rest.startsWith("\u001b[200~")) { this.rest = this.rest.slice(6); this.paste = ""; continue; }
        // eslint-disable-next-line no-control-regex -- The bytes a key sends.
        const whole = /^\u001b(?:\[[0-?]*[ -/]*[@-~]|O[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[^[O\]])/u.exec(this.rest);
        if (!whole) {
          // On a slow connection a sequence comes in pieces. Its start is never text, so a piece is waited for longer and then dropped.
          if (this.rest.startsWith("\u001b[")) this.timer = setTimeout(() => { this.rest = ""; }, ESCAPE_MS * 25);
          else this.timer = setTimeout(() => { const more = this.rest.slice(1); this.rest = ""; this.onKey({ name: "escape" }); if (more) this.push(more); }, ESCAPE_MS);
          return;
        }
        if (whole[0] === "\u001b\u001b") { this.rest = this.rest.slice(1); this.onKey({ name: "escape" }); continue; }
        this.rest = this.rest.slice(whole[0].length);
        const mouse = /\[<(\d+);(\d+);(\d+)([Mm])$/u.exec(whole[0]);
        if (mouse) { const key = mouseKey(Number(mouse[1]), Number(mouse[3]) - 1, Number(mouse[2]) - 1, mouse[4] === "m"); if (key) this.onKey(key); continue; }
        const name = SEQUENCE[whole[0].slice(1)];
        if (name) this.onKey({ name });
        continue;
      }
      const control = CONTROL[this.rest[0]!];
      if (control) { this.rest = this.rest.slice(1); this.onKey({ name: control }); continue; }
      // eslint-disable-next-line no-control-regex -- Text runs up to the next control byte.
      const text = /^[^\u0000-\u001f\u007f]+/u.exec(this.rest)?.[0];
      if (text) { this.rest = this.rest.slice(text.length); this.onKey({ name: "text", text }); }
      else this.rest = this.rest.slice(1);
    }
  }

  stop(): void { clearTimeout(this.timer); }
}
