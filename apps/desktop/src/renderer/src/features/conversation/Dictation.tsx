import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DictationContext, DictationEvent, DictationOutcome, DictationSettingsPane } from "@capsule/shared";
import { anchorAt, dictationUnavailableReason, isDictating, keepCaret, moveAnchor, recordingClock, spliceDictation, TOGGLE_DICTATION_EVENT, VOICE_FLOOR, type ActiveDictation, type DictationAnchor, type DictationState } from "../../lib/dictation";
import { formatUserError } from "../../lib/errors";
import { CheckIcon, MicIcon, XIcon } from "../shell/icons";
import { VoiceTrace } from "./VoiceTrace";
import "./dictation.css";

interface DictationApi {
  isDesktop?: boolean;
  platform?: string;
  startDictation?: (context: DictationContext) => Promise<DictationOutcome>;
  finishDictation?: () => Promise<void>;
  cancelDictation?: () => Promise<void>;
  openDictationSettings?: (pane: DictationSettingsPane) => Promise<void>;
  on: (event: "dictation", handler: (payload: unknown) => void) => () => void;
}

/** Held this long, the microphone or its keys are being held to talk, so letting go finishes. */
const HOLD_MS = 600;
/** Longer than this, cancelling may have been a slip, so the words can be put back. */
const LONG_MS = 5000;
/** This long without a sound says the microphone may be the wrong one. */
const SILENCE_MS = 4000;

/* The button stays short so the message keeps its line; the pane it opens is in the tooltip. */
const SETTINGS_PANE: Record<DictationSettingsPane, string> = {
  microphone: "Microphone",
  speech: "Speech Recognition",
  dictation: "Keyboard",
};

function parseEvent(payload: unknown): DictationEvent | undefined {
  if (!payload || typeof payload !== "object" || !("phase" in payload)) return undefined;
  return payload as DictationEvent;
}

/**
 * Composer dictation: spoken text replaces itself at the caret as it refines,
 * Escape puts the draft back, and the chord or the button keeps it. A
 * mention, quote or drop added meanwhile stays either way; replacing the spoken
 * words ends it.
 */
export function useDictation({ api, context, draft, setDraft, field, scope }: {
  api: DictationApi;
  /** What the person may name, read when dictation starts. */
  context: () => DictationContext;
  draft: string;
  setDraft: (value: string) => void;
  field: RefObject<HTMLTextAreaElement | null>;
  /** Changing thread ends dictation; its text must not land in another thread's draft. */
  scope: string;
}) {
  const [state, setState] = useState<DictationState>({ phase: "idle" });
  const generation = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const contextRef = useRef(context);
  contextRef.current = context;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const caret = useRef<number | undefined>(undefined);
  /** How loud the voice is now, from 0 to 1. A ref: it changes many times a second, and only the trace shows it. */
  const level = useRef(0);

  /* The anchor as the draft is now, and the draft as dictation last left it. */
  const live = useRef<{ anchor: DictationAnchor; shown: string; typed: boolean }>(undefined);

  const place = useCallback((value: { draft: string; caret: number }) => {
    const current = live.current;
    caret.current = current?.typed && field.current ? keepCaret(current.anchor, current.shown, field.current.selectionStart, value) : value.caret;
    if (current) current.shown = value.draft;
    draftRef.current = value.draft;
    setDraft(value.draft);
  }, [field, setDraft]);
  const restore = useCallback(() => {
    if (live.current) place({ draft: live.current.anchor.original, caret: live.current.anchor.before.length });
    live.current = undefined;
  }, [place]);

  useLayoutEffect(() => {
    if (caret.current === undefined || !field.current) return;
    field.current.setSelectionRange(caret.current, caret.current);
    caret.current = undefined;
  });

  const cancel = useCallback(() => {
    const current = stateRef.current;
    if (!isDictating(current)) return;
    generation.current++;
    void api.cancelDictation?.().catch(() => {});
    restore();
    setState(current.phase === "listening" && current.text && Date.now() - current.startedAt > LONG_MS
      ? { phase: "discarded", text: current.text, where: current.anchor } : { phase: "idle" });
    field.current?.focus();
  }, [api, field, restore]);

  const putBack = useCallback(() => {
    const current = stateRef.current;
    if (current.phase !== "discarded") return;
    const now = draftRef.current;
    place(spliceDictation(now === current.where.original ? current.where : anchorAt(now, now.length, now.length), current.text));
    setState({ phase: "idle" });
    field.current?.focus();
  }, [field, place]);

  /* What is added while speaking, such as a mention or a quote, is the person's: it moves the anchor, or ends dictation when it was the spoken words. */
  useLayoutEffect(() => {
    const current = live.current;
    if (!current || draft === current.shown || draft !== draftRef.current) return;
    const anchor = moveAnchor(current.anchor, current.shown, draft);
    if (anchor) { live.current = { anchor, shown: draft, typed: true }; return; }
    live.current = undefined;
    generation.current++;
    void api.cancelDictation?.().catch(() => {});
    setState({ phase: "idle" });
  }, [api, draft]);

  const finish = useCallback(() => {
    const current = stateRef.current;
    if (current.phase === "starting") { cancel(); return; }
    if (current.phase !== "listening") return;
    setState({ phase: "finishing", anchor: current.anchor, text: current.text });
    void api.finishDictation?.().catch(() => {});
  }, [api, cancel]);

  const start = useCallback(() => {
    const unavailable = dictationUnavailableReason(api);
    if (unavailable || !api.startDictation) { setState({ phase: "error", message: unavailable ?? "Dictation is unavailable in this window." }); return; }
    const element = field.current;
    const value = draftRef.current;
    // A saved draft nobody has clicked into has its caret before the first word; speech goes on after the last.
    const untouched = !element || (document.activeElement !== element && element.selectionEnd === 0);
    const anchor = untouched ? anchorAt(value, value.length, value.length) : anchorAt(value, element.selectionStart, element.selectionEnd);
    const run = ++generation.current;
    live.current = { anchor, shown: value, typed: false };
    level.current = 0;
    // Known at once, so an Escape right behind the key that started it is not missed.
    stateRef.current = { phase: "starting", anchor };
    setState(stateRef.current);
    // Enter and Escape act on the message, wherever dictation was started from.
    element?.focus();
    const began = Date.now();
    const hold = new AbortController();
    for (const type of ["pointerup", "keyup"]) window.addEventListener(type, () => {
      hold.abort();
      if (run === generation.current && Date.now() - began >= HOLD_MS) finish();
    }, { signal: hold.signal });
    // Letting go elsewhere, as when macOS asks for permission, is not seen here.
    window.addEventListener("blur", () => hold.abort(), { signal: hold.signal });
    const off = api.on("dictation", (payload) => {
      const event = parseEvent(payload);
      if (!event || run !== generation.current) return;
      if (event.phase === "listening") setState({ phase: "listening", anchor, text: "", startedAt: Date.now(), limitMs: event.limitMs });
      else if (event.phase === "partial") {
        if (live.current) place(spliceDictation(live.current.anchor, event.text));
        setState((current) => current.phase === "listening" || current.phase === "finishing" ? { ...current, text: event.text } : current);
      } else if (event.phase === "level") level.current = event.value;
    });
    void api.startDictation(contextRef.current()).catch((error: unknown): DictationOutcome => ({
      kind: "error", message: error instanceof Error ? formatUserError(error) : "Dictation stopped unexpectedly.",
    })).then((outcome) => {
      off();
      if (run !== generation.current) return;
      generation.current++;
      if (outcome.kind === "text") {
        if (live.current) place(spliceDictation(live.current.anchor, outcome.text));
        live.current = undefined;
      } else if (outcome.kind === "error" && "text" in stateRef.current && stateRef.current.text) {
        // Recognition stopped partway. What it had heard is the person's.
        live.current = undefined;
      } else restore();
      setState(outcome.kind === "error" ? { phase: "error", message: outcome.message, ...(outcome.settings ? { settings: outcome.settings } : {}) } : { phase: "idle" });
      field.current?.focus();
    });
  }, [api, field, finish, place, restore]);

  const toggle = useCallback(() => {
    const phase = stateRef.current.phase;
    if (phase === "idle" || phase === "error" || phase === "discarded") start();
    else if (phase === "starting" || phase === "listening") finish();
  }, [finish, start]);

  useEffect(() => {
    // The shortcut goes to the message, unless a field with dictation of its own is being typed in.
    const beside = (element: Element | null) => element?.hasAttribute("data-dictates") ? element : undefined;
    const onToggle = () => { if (beside(document.activeElement) === beside(field.current)) toggle(); };
    window.addEventListener(TOGGLE_DICTATION_EVENT, onToggle);
    return () => window.removeEventListener(TOGGLE_DICTATION_EVENT, onToggle);
  }, [field, toggle]);

  const active = isDictating(state);
  useEffect(() => {
    // Capture phase, so Escape cancels dictation rather than stopping a running turn,
    // and Enter keeps the text rather than sending a half-heard prompt.
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || !isDictating(stateRef.current)) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
      else if (event.key === "Enter" && !event.shiftKey && event.target === field.current) { event.preventDefault(); event.stopPropagation(); finish(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [cancel, finish, field]);

  useEffect(() => () => {
    live.current = undefined;
    if (!isDictating(stateRef.current)) return;
    generation.current++;
    void api.cancelDictation?.().catch(() => {});
  }, [api, scope]);
  useEffect(() => { setState((current) => current.phase === "idle" ? current : { phase: "idle" }); }, [scope]);

  return { state, active, level, toggle, cancel, finish, putBack, dismiss: () => setState({ phase: "idle" }) };
}

export function DictationButton({ unavailable, keys, onStart }: { unavailable?: string; keys?: string; onStart: () => void }) {
  return <button type="button" className={`icon-btn dictation-btn${unavailable ? " is-unavailable" : ""}`} aria-label="Dictate"
    title={unavailable ?? ["Dictate", keys, "Hold to talk, let go to finish"].filter(Boolean).join(" · ")}
    onMouseDown={(event) => event.preventDefault()}
    // Pressed rather than clicked, so holding it records from the first word. A click with no press is a keyboard's.
    onPointerDown={(event) => { if (event.button === 0) onStart(); }} onClick={(event) => { if (event.detail === 0) onStart(); }}>
    <MicIcon size={15} />
  </button>;
}

/** Takes the place of the composer's controls while someone speaks. */
export function DictationRow({ state, level, onCancel, onFinish }: {
  state: ActiveDictation;
  level: RefObject<number>;
  onCancel: () => void;
  onFinish: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const heard = useRef(false);
  const listening = state.phase === "listening";
  useEffect(() => {
    if (!listening) return;
    const timer = window.setInterval(() => {
      heard.current ||= level.current > VOICE_FLOOR;
      setNow(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [level, listening]);
  const elapsed = listening ? now - state.startedAt : 0;
  const clock = listening ? recordingClock(elapsed, state.limitMs) : undefined;
  const silent = listening && !state.text && !heard.current && elapsed > SILENCE_MS;
  const note = state.phase === "starting" ? "Starting…" : state.phase === "finishing" ? "Finishing…" : silent ? "No sound yet" : undefined;
  return <div className="dictation-row">
    <button type="button" className="icon-btn" aria-label="Cancel dictation" title="Cancel and put the message back · Esc" disabled={state.phase === "finishing"}
      onMouseDown={(event) => event.preventDefault()} onClick={onCancel}><XIcon size={14} /></button>
    <VoiceTrace level={level} phase={state.phase} />
    <span className={note ? "dictation-phase" : "sr-only"} role="status" title={silent ? "Check the microphone under Sound in System Settings." : undefined}>{note ?? "Listening"}</span>
    {clock && <span className={`dictation-clock${clock.ending ? " is-ending" : ""}`} aria-label={clock.ending ? clock.label : `Recording for ${clock.label}`}>{clock.label}</span>}
    <button type="button" className="send-btn" aria-label="Finish dictation" title="Keep the words · Enter" disabled={!listening}
      onMouseDown={(event) => event.preventDefault()} onClick={onFinish}><CheckIcon size={14} /></button>
  </div>;
}

/** What is left to say once dictation has ended: why it stopped, or that its words can come back. */
export function DictationNote({ state, api, onPutBack, onDismiss }: {
  state: Extract<DictationState, { phase: "error" | "discarded" }>;
  api: DictationApi;
  onPutBack: () => void;
  onDismiss: () => void;
}) {
  const failed = state.phase === "error";
  const settings = failed ? state.settings : undefined;
  const open = settings && `Open ${SETTINGS_PANE[settings]} settings`;
  return <div className="composer-note dictation-note" data-tone={failed ? "error" : undefined} role={failed ? "alert" : "status"}>
    <span>{failed ? state.message : "Dictation discarded."}</span>
    {!failed && <button type="button" className="ghost" onClick={onPutBack}>Put back</button>}
    {settings && api.openDictationSettings && <button type="button" className="ghost" title={open}
      aria-label={open} onClick={() => void api.openDictationSettings?.(settings).catch(() => {})}>Open Settings</button>}
    <button type="button" className="icon-btn dictation-dismiss" aria-label="Dismiss dictation message" onClick={onDismiss}><XIcon size={12} /></button>
  </div>;
}
