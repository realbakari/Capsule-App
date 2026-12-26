import { useEffect, useMemo, useRef, useState } from "react";
import { createChordMatcher, SEQUENCE_TIMEOUT_MS, type ChordMatcher, type EffectiveBinding, type KeyChord, type KeymapContext } from "@capsule/shared";
import { contextStack, inShell, isMac, reachesShell } from "./keybindings";
import { topModal } from "./modal-focus";

/*
 * Three matchers: one for every binding, one without what belongs to a shell
 * while typing in a terminal, and one without the global context
 * for a key pressed in a text field with neither ⌘ nor Control. Typing a
 * letter must stay typing, even when the same letter is a global shortcut,
 * while a binding someone put in the composer context is meant for typing.
 * A dialog covers the workspace the same way, except that the shortcut which
 * opened it still closes it, so each such shortcut has a matcher that adds it.
 */
interface Matchers {
  all: ChordMatcher;
  shell: ChordMatcher;
  field: ChordMatcher;
  dialogs: Map<string, ChordMatcher>;
  contexts: Map<ChordMatcher, string>;
}

/** Actions that move by one, which holding the keys down goes on doing. */
const STEPS = /^(?:next|previous|history)-/;

/**
 * Listens for the effective bindings and runs each matched action. Returns
 * the first chord of a sequence while it waits for the second, for the hint.
 */
export function useKeymap(bindings: readonly EffectiveBinding[], run: (action: string) => void): KeyChord | undefined {
  const [pending, setPending] = useState<KeyChord>();
  const latest = useRef(run);
  latest.current = run;
  const matchers = useMemo<Matchers>(() => {
    const mac = isMac();
    return {
      all: createChordMatcher(bindings, { mac }),
      shell: createChordMatcher(bindings.filter((binding) => reachesShell(binding, mac)), { mac }),
      field: createChordMatcher(bindings.filter((binding) => binding.context !== "global"), { mac }),
      dialogs: new Map(),
      contexts: new Map(),
    };
  }, [bindings]);

  useEffect(() => {
    const over = (toggle: string | undefined) => {
      if (!toggle) return matchers.field;
      const known = matchers.dialogs.get(toggle);
      if (known) return known;
      const matcher = createChordMatcher(bindings.filter((binding) => binding.context !== "global" || binding.action === toggle), { mac: isMac() });
      matchers.dialogs.set(toggle, matcher);
      return matcher;
    };
    let timer: number | undefined;
    const clear = () => {
      window.clearTimeout(timer);
      setPending(undefined);
    };
    const onKey = (event: KeyboardEvent) => {
      // A field recording keys for a binding, or searching by them, gets every key itself.
      if (event.isComposing || (event.target instanceof Element && event.target.closest("[data-keymap-capture]"))) return;
      const typing = event.target instanceof HTMLElement && Boolean(event.target.closest("input, textarea, select, [contenteditable]"));
      const modal = topModal();
      const matcher = typing && !event.metaKey && !event.ctrlKey ? matchers.field : modal ? over(modal.toggle) : inShell(event.target) ? matchers.shell : matchers.all;
      const stack: KeymapContext[] = contextStack(event.target);
      const key = stack.join(" ");
      if (matchers.contexts.get(matcher) !== key) {
        matcher.setContexts(stack);
        matchers.contexts.set(matcher, key);
      }
      const result = matcher.feed({ key: event.key, code: event.code, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, time: event.timeStamp });
      if (result.kind === "none") {
        if (!["Meta", "Control", "Shift", "Alt"].includes(event.key)) clear();
        return;
      }
      event.preventDefault();
      if (result.kind === "pending") {
        window.clearTimeout(timer);
        setPending(result.prefix);
        timer = window.setTimeout(() => {
          matcher.reset();
          setPending(undefined);
        }, SEQUENCE_TIMEOUT_MS);
        return;
      }
      clear();
      // Held down, only a step repeats. Anything else would flicker, or settle one conversation after another.
      if (!event.repeat || STEPS.test(result.action)) latest.current(result.action);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.clearTimeout(timer);
    };
  }, [bindings, matchers]);

  return pending;
}
