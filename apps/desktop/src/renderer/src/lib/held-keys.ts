/** A terminal or a simulated device takes a held key as the typing it is. */
const PASSES_THROUGH = '[data-keyboard-passthrough], [data-keymap-context="terminal"] textarea';
const TEXT = "input, textarea, [contenteditable]";

/**
 * Makes one press of Enter or Escape do one thing.
 *
 * A held key repeats on whatever has focus by then. Enter on a button that
 * opens a question would also answer it, and Escape would close a menu, then
 * the dialog behind it. A repeat therefore reaches only the place the key was
 * first pressed, and there only a terminal, or for Enter a text field, which
 * may be adding lines or stepping through matches. A field that picks from a
 * list ignores the repeats itself.
 *
 * Install before the page draws, so it hears each key ahead of every other listener.
 */
export function ignoreHeldKeys(target: Window): () => void {
  let pressedIn: EventTarget | null = null;
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    if (!event.repeat) { pressedIn = event.target; return; }
    if (event.target === pressedIn && event.target instanceof Element
      && (event.target.closest(PASSES_THROUGH) || (event.key === "Enter" && event.target.matches(TEXT)))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  target.addEventListener("keydown", onKey, true);
  return () => target.removeEventListener("keydown", onKey, true);
}

/** Enter as a choice from a list: not held down, not with a modifier, and not confirming a word in an input method. */
export function picksWithEnter(event: { key: string; keyCode: number; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean; repeat: boolean; nativeEvent: { isComposing: boolean } }): boolean {
  return event.key === "Enter" && !event.repeat && !event.nativeEvent.isComposing && event.keyCode !== 229
    && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
}
