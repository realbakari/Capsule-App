import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { DICTATION_SETTINGS_PANES, type DictationAvailability, type DictationEvent, type DictationOutcome, type DictationSettingsPane } from "@capsule/shared";

type Launch = (file: string, args: string[]) => ChildProcessWithoutNullStreams;
const launch: Launch = (file, args) => spawn(file, args, { stdio: "pipe" });
type Operation = { child: ChildProcessWithoutNullStreams; cancel: () => void };
type Mode = "--check" | "--dictate";

class VoiceError extends Error {
  constructor(message: string, readonly settings?: DictationSettingsPane) { super(message); }
}

const DICTATION_TEXT_LIMIT = 8000;

/** Owns the short-lived OS speech processes behind composer dictation. */
export class DictationHelper {
  private input?: Operation;
  /** Asking what is available takes no microphone, so it neither waits for a capture nor blocks one. */
  private check?: Operation & { result: Promise<string | undefined> };
  constructor(private readonly helper: string, private readonly platform = process.platform, private readonly start: Launch = launch) {}

  async status(): Promise<DictationAvailability> {
    if (this.platform !== "darwin") return { available: false, detail: "Dictation runs on macOS." };
    if (!existsSync(this.helper)) return { available: false, detail: "The speech helper is missing. Rebuild or reinstall Capsule." };
    try {
      const result = await (this.check?.result ?? this.capture("--check"));
      if (result === undefined) throw new Error("The check was stopped.");
      return result === "available" ? { available: true }
        : { available: false, detail: "On-device speech recognition is unavailable. Check Dictation languages in macOS Keyboard settings." };
    } catch {
      return { available: false, detail: "Could not check on-device speech recognition." };
    }
  }

  /** Free-text dictation for the composer. Partial text streams through `onEvent`; nothing is kept here. */
  async dictate(words: Promise<string[]>, onEvent: (event: DictationEvent) => void): Promise<DictationOutcome> {
    if (this.platform !== "darwin") return { kind: "error", message: "Dictation runs on macOS." };
    if (!existsSync(this.helper)) return { kind: "error", message: "The speech helper is missing. Rebuild or reinstall Capsule." };
    if (this.input) return { kind: "error", message: "Dictation is already running." };
    try {
      const text = await this.capture("--dictate", onEvent, words);
      return text === undefined ? { kind: "cancelled" } : { kind: "text", text };
    } catch (error) {
      return { kind: "error", message: error instanceof Error ? error.message : "Dictation stopped unexpectedly.", ...(error instanceof VoiceError && error.settings ? { settings: error.settings } : {}) };
    }
  }

  finish(): void { this.input?.child.stdin.write("finish\n"); }
  /** Stops the capture, and any availability check with it when the app is quitting or the Mac sleeps. */
  cancel(): void { this.input?.cancel(); }
  stopAll(): void { this.cancel(); this.check?.cancel(); }

  private capture(mode: Mode, onEvent?: (event: DictationEvent) => void, words?: Promise<string[]>): Promise<string | undefined> {
    const checking = mode === "--check";
    let started: Operation | undefined;
    const outcome = new Promise<string | undefined>((resolve, reject) => {
      const child = this.start(this.helper, [mode]);
      let buffer = "", bytes = 0, listening = false, result: string | undefined, error: Error | undefined, completed = false, cancelled = false;
      const operation = { child, cancel: () => { cancelled = true; stop(child); } };
      started = operation;
      if (!checking) this.input = operation;
      // The microphone opens meanwhile. Nothing is read from it until the names arrive, so they always do.
      void words?.catch(() => []).then((names) => { if (child.stdin.writable) child.stdin.write(`${JSON.stringify(names)}\n`); });
      const fail = (message: string) => { error = new Error(message); stop(child); };
      // The helper ends dictation itself at its five-minute cap; this only catches a stuck helper.
      const timer = setTimeout(() => fail("Voice input timed out. Try again."), checking ? 5000 : 335_000);
      child.stdin.on("error", () => { /* The helper can finish before the release event. */ });
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        bytes += Buffer.byteLength(chunk);
        if (checking && bytes > 4096) { fail("Invalid voice helper response."); return; }
        buffer += chunk;
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          try {
            const value: unknown = JSON.parse(line);
            if (!value || typeof value !== "object" || !("type" in value)) throw new Error();
            if (value.type === "listening" && !checking) {
              listening = true;
              onEvent?.({ phase: "listening", limitMs: "limitMs" in value && typeof value.limitMs === "number" ? value.limitMs : 300_000 });
            }
            else if (value.type === "partial" && !checking && "text" in value && typeof value.text === "string" && value.text.length <= DICTATION_TEXT_LIMIT) onEvent?.({ phase: "partial", text: value.text });
            else if (value.type === "level" && !checking && "value" in value && typeof value.value === "number") onEvent?.({ phase: "level", value: Math.min(1, Math.max(0, value.value)) });
            else if (value.type === "capability" && checking && "available" in value && typeof value.available === "boolean") { result = value.available ? "available" : "unavailable"; completed = true; }
            else if (value.type === "result" && !checking && "text" in value && typeof value.text === "string" && value.text.length <= DICTATION_TEXT_LIMIT) { result = value.text; completed = true; }
            else if (value.type === "cancelled") { cancelled = true; completed = true; }
            else if (value.type === "error" && "message" in value && typeof value.message === "string" && value.message.length <= 256) {
              const settings = "settings" in value ? DICTATION_SETTINGS_PANES.find(pane => pane === value.settings) : undefined;
              error = new VoiceError(value.message, settings); completed = true;
            }
            else throw new Error();
          } catch { fail("Invalid voice helper response."); }
        }
        // Dictation repeats the whole transcript on every refinement, so bound a line, not the stream.
        if (!checking && buffer.length > 4 * DICTATION_TEXT_LIMIT) fail("Invalid voice helper response.");
      });
      child.stderr.resume(); // Never persist microphone output or transcripts.
      child.on("error", () => { error = new Error("Could not start dictation."); });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (this.input === operation) this.input = undefined;
        if (this.check?.child === child) this.check = undefined;
        if (cancelled) resolve(undefined);
        else if (error) reject(error);
        // macOS aborts only a build without the speech usage description; a privacy setting cannot fix that, so none is offered.
        else if (!checking && signal === "SIGABRT" && !listening) reject(new VoiceError("Dictation works in the installed Capsule app. This build can't use macOS speech recognition."));
        else if (code !== 0 || !completed) reject(new Error("Dictation stopped unexpectedly."));
        else resolve(result);
      });
    });
    if (checking && started) this.check = { ...(started as Operation), result: outcome };
    return outcome;
  }
}

function stop(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  const timer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); }, 1000);
  timer.unref();
  child.once("close", () => clearTimeout(timer));
}
