import { useEffect, useRef, type RefObject } from "react";
import { captureOpener, floatingLayerAbove, returnFocus } from "./focus-return";

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

interface Modal {
  /** Closes it for ⌘W. A dialog waiting for an answer has none: the key does nothing there. */
  close?: () => void;
  /** The shortcut that opened it, which closes it again. */
  toggle?: string;
  node?: HTMLElement | null;
}

/** Open modals, the topmost last. Only that one answers the keyboard. */
const stack: Modal[] = [];

/** Puts a modal on top, for one that handles its own keys. Call the result when it closes. */
export function enterModal(modal: Modal): () => void {
  stack.push(modal);
  return () => { stack.splice(stack.indexOf(modal), 1); };
}

export const topModal = (): Modal | undefined => stack.at(-1);

/** Whether a dialog is open, so keys meant for the workspace behind it do nothing. */
export const modalOpen = () => stack.length > 0;

/**
 * A modal owns the keyboard while it is open: focus moves into it, Tab stays
 * inside it, Escape closes it, and focus goes back to whatever opened it. A
 * menu opened inside it, or a modal opened over it, gets Escape and Tab first.
 */
export function useModalFocus(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, initial?: string): void {
  /* Held in a ref so an inline onClose does not re-run the effect and bounce focus. */
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    const opener = captureOpener(node);
    const entry: Modal = { node };
    const leave = enterModal(entry);
    const first = (initial && node?.querySelector<HTMLElement>(initial)) || node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      /* Escape and Tab during composition belong to the input method. */
      if (event.isComposing || event.keyCode === 229) return;
      if (stack.at(-1) !== entry || floatingLayerAbove(ref.current)) return;
      /* A terminal inside the modal needs Tab and Escape for the program it runs. */
      if (event.target instanceof Element && event.target.closest("[data-keyboard-passthrough]")) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close.current(); return; }
      if (!ref.current) return;
      const controls = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!controls.length) { event.preventDefault(); return; }
      const inside = ref.current.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === controls[0])) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && (!inside || document.activeElement === controls.at(-1))) { event.preventDefault(); controls[0]?.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      leave();
      returnFocus(opener, node);
      // What opened it can be gone, such as Install once it has installed. The dialog underneath takes the keyboard, not the page.
      if (document.activeElement === document.body) topModal()?.node?.focus();
    };
  }, [open, ref, initial]);
}
