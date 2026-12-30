import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { DictationContext, DictationOutcome } from "@capsule/shared";
import { Composer } from "../features/conversation/Composer";
import { TOGGLE_DICTATION_EVENT } from "../lib/dictation";
import { assert, settle, until } from "./control-harness";

function Fixture({ base, api }: { base: Record<string, unknown>; api: Record<string, unknown> }) {
  const [draft, setDraft] = useState("Fix the bug");
  window.testWorkspace = { ...base, api, draft, setDraft, activeRun: undefined, sendBlockReason: undefined, attachments: [], skillId: undefined, session: undefined };
  return <Composer />;
}

/** Composer dictation against a scripted bridge: caret insertion, refinement, Escape, remote and other systems. */
export async function runDictationRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const baseApi = base.api as Record<string, unknown> & { on?: (event: string, handler: (payload: unknown) => void) => () => void };
  let emit: ((payload: unknown) => void) | undefined;
  let resolveStart: ((outcome: DictationOutcome) => void) | undefined;
  const contexts: DictationContext[] = [];
  let cancels = 0, finishes = 0;
  const api = { ...baseApi, isDesktop: true, platform: "darwin",
    startDictation: (context: DictationContext) => { contexts.push(context); return new Promise<DictationOutcome>((resolve) => { resolveStart = resolve; }); },
    finishDictation: async () => { finishes++; },
    cancelDictation: async () => { cancels++; },
    openDictationSettings: async () => {},
    on: (event: string, handler: (payload: unknown) => void) => { if (event === "dictation") { emit = handler; return () => {}; } return baseApi.on?.(event, handler) ?? (() => {}); },
  };
  const savedApi = window.capsule;
  window.capsule = api as unknown as typeof window.capsule;
  const root = createRoot(host);
  try {
    root.render(<Fixture base={base} api={api} />);
    const field = () => host.querySelector<HTMLTextAreaElement>("textarea")!;
    await until(() => field()?.value === "Fix the bug", "fixture draft missing");
    field().focus(); field().setSelectionRange(7, 7);
    host.querySelector<HTMLButtonElement>(".dictation-btn")!.click();
    await until(() => emit && host.querySelector(".dictation-row")?.textContent?.includes("Starting"), "no starting state");
    assert(document.activeElement === field(), "the message lost focus, so Enter and Escape would miss it");
    emit!({ phase: "listening", limitMs: 120_000 });
    await until(() => host.querySelector<HTMLButtonElement>('[aria-label="Finish dictation"]')?.disabled === false, "listening offers no way to finish");
    const lit = () => { const trace = host.querySelector<HTMLCanvasElement>(".voice-trace")!; return trace.getContext("2d")!.getImageData(0, 0, trace.width, 1).data.some((value) => value > 0); };
    assert(!lit(), "silence was drawn as a voice");
    emit!({ phase: "level", value: 0.6 });
    await until(lit, "a voice left no mark on the trace");
    emit!({ phase: "partial", text: "login" });
    await until(() => field().value === "Fix the login bug", "partial was not inserted at the caret");
    emit!({ phase: "partial", text: "sign in page" });
    await until(() => field().value === "Fix the sign in page bug", "refinement did not replace the partial");
    assert(field().readOnly, "prompt stayed editable while dictating");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => field().value === "Fix the bug" && !host.querySelector(".dictation-row"), "Escape did not restore the draft");
    assert(cancels === 1, "Escape did not cancel the helper");
    resolveStart!({ kind: "cancelled" });
    resolveStart = undefined;

    field().setSelectionRange(11, 11);
    window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
    await until(() => host.querySelector(".dictation-row"), "chord did not start dictation");
    emit!({ phase: "listening", limitMs: 120_000 });
    emit!({ phase: "partial", text: "in the header" });
    await until(() => field().value === "Fix the bug in the header", "partial missing at end of draft");
    window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
    await until(() => finishes === 1 && host.querySelector(".dictation-row")?.textContent?.includes("Finishing"), "chord did not finish");
    resolveStart!({ kind: "text", text: "in the header." });
    await until(() => field().value === "Fix the bug in the header." && !field().readOnly, "final text was not kept");

    /* A restored draft has its caret before the first word until someone clicks into it. */
    field().setSelectionRange(0, 0); field().blur();
    window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
    emit!({ phase: "listening", limitMs: 120_000 });
    emit!({ phase: "partial", text: "Then test it" });
    await until(() => field().value === "Fix the bug in the header. Then test it", `speech did not follow a draft nobody had clicked into: ${field().value}`);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => field().value === "Fix the bug in the header.", "Escape kept the words");

    /* Held, the microphone finishes when it is let go. Tapped, it keeps listening. */
    const press = () => host.querySelector<HTMLButtonElement>(".dictation-btn")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    const release = () => window.dispatchEvent(new PointerEvent("pointerup"));
    const clock = Date.now;
    try {
      for (const [held, ends] of [[200, false], [900, true]] as const) {
        const before = finishes;
        press();
        emit!({ phase: "listening", limitMs: 120_000 });
        await until(() => host.querySelector(".dictation-clock"), "a press did not start dictation");
        Date.now = () => clock() + held;
        release();
        Date.now = clock;
        assert(finishes === before + (ends ? 1 : 0), `letting go after ${held}ms ${ends ? "kept listening" : "finished"}`);
        resolveStart!({ kind: "cancelled" });
        await until(() => !host.querySelector(".dictation-row"), "dictation did not end");
      }
    } finally { Date.now = clock; }

    /* A mention or a quote lands in the draft while someone speaks. */
    const setDraft = (text: string) => (window.testWorkspace.setDraft as (text: string) => void)(text);
    field().setSelectionRange(7, 7);
    window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
    await until(() => host.querySelector(".dictation-row")?.textContent?.includes("Starting"), "dictation did not start again");
    emit!({ phase: "listening", limitMs: 120_000 });
    emit!({ phase: "partial", text: "same" });
    await until(() => field().value === "Fix the same bug in the header.", "partial missing");
    setDraft("Fix the same bug in the header. @src/app.ts");
    await until(() => field().value.endsWith("@src/app.ts"), "mention missing");
    emit!({ phase: "partial", text: "same old" });
    await until(() => field().value === "Fix the same old bug in the header. @src/app.ts", `a refinement removed the mention: ${field().value}`);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => field().value === "Fix the bug in the header. @src/app.ts", `Escape removed the mention: ${field().value}`);
    window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    setDraft("Fix the bug in the header.");
    await until(() => field().value === "Fix the bug in the header.", "draft reset");

    resolveStart = undefined;
    host.querySelector<HTMLButtonElement>(".dictation-btn")!.click();
    await until(() => resolveStart, "third start missing");
    resolveStart!({ kind: "error", message: "Allow Microphone access for Capsule in macOS Privacy & Security settings.", settings: "microphone" });
    await until(() => host.querySelector('.dictation-note[role="alert"] button[aria-label="Open Microphone settings"]'), "permission error had no way to the setting");
    assert(field().value === "Fix the bug in the header.", "a failed start changed the draft");

    /* Recognition that breaks partway keeps what it heard, and a long dictation can come back after Escape. */
    host.querySelector<HTMLButtonElement>('[aria-label="Dismiss dictation message"]')!.click();
    const speak = async (text: string) => {
      field().setSelectionRange(field().value.length, field().value.length);
      window.dispatchEvent(new CustomEvent(TOGGLE_DICTATION_EVENT));
      emit!({ phase: "listening", limitMs: 120_000 });
      emit!({ phase: "partial", text });
      await until(() => field().value.endsWith(text), "partial missing");
    };
    await speak("Then add a test");
    resolveStart!({ kind: "error", message: "Speech recognition stopped." });
    await until(() => host.querySelector(".dictation-note")?.textContent?.includes("stopped"), "the failure went unsaid");
    assert(field().value === "Fix the bug in the header. Then add a test", `a failure threw away what was said: ${field().value}`);
    assert(contexts.at(-1)?.words.includes("app.ts") === false && contexts.some((context) => context.words.includes("app.ts")), "a file named in the draft was not sent to the recognizer");
    const started = Date.now;
    await speak("and run it");
    Date.now = () => started() + 6000;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    Date.now = started;
    const putBack = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".dictation-note button")).find((button) => button.textContent === "Put back");
    await until(putBack, "a long dictation was discarded for good");
    assert(field().value.endsWith("add a test"), "Escape kept the words in the message");
    putBack()!.click();
    await until(() => field().value.endsWith("Then add a test and run it") && !putBack(), `the words did not come back: ${field().value}`);

    for (const [variant, expected] of [[{ isDesktop: false }, "runs on the Mac"], [{ isDesktop: true, platform: "win32" }, "unavailable"]] as const) {
      root.render(<Fixture key={expected} base={base} api={{ ...api, ...variant, startDictation: () => { throw new Error("must not start"); } }} />);
      await until(() => host.querySelector<HTMLButtonElement>(".dictation-btn")?.title.includes(expected), `${expected}: button is unexplained`);
      await settle();
      const button = host.querySelector<HTMLButtonElement>(".dictation-btn")!;
      assert(!button.disabled, `${expected}: button is dead`);
      button.click();
      await until(() => host.querySelector(".dictation-note")?.textContent?.includes(expected), `${expected}: click gave no explanation`);
    }
  } finally {
    root.unmount();
    window.capsule = savedApi;
  }
}
