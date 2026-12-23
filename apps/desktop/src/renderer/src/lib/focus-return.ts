/**
 * Where focus goes when a menu or dialog closes.
 *
 * A dialog is often opened from something that is itself about to go: a menu
 * row, or a row of the command palette. Each layer therefore remembers its
 * opener and, behind it, the opener of the layer it was opened from, and focus
 * goes to the first of them still on screen.
 */
const openers = new WeakMap<Element, readonly HTMLElement[]>();

/** Call before the layer takes focus. Pass the layer once it is mounted, so what opens from it can find its way back. */
export function captureOpener(layer?: Element | null): readonly HTMLElement[] {
  const active = document.activeElement;
  const chain: HTMLElement[] = [];
  if (active instanceof HTMLElement && active !== document.body && active !== layer) chain.push(active);
  for (let node: Element | null = active; node; node = node.parentElement) {
    const behind = node === layer ? undefined : openers.get(node);
    if (behind) { chain.push(...behind); break; }
  }
  if (layer) openers.set(layer, chain);
  return chain;
}

/** Leaves focus alone when something other than the closing layer already has it. */
export function returnFocus(chain: readonly HTMLElement[], layer?: Element | null): void {
  const active = document.activeElement;
  if (active && active !== document.body && !layer?.contains(active)) return;
  chain.find((node) => node.isConnected && !layer?.contains(node) && !node.closest("[inert]"))?.focus({ preventScroll: true });
}

/** Menus and popovers drawn at the end of the page, over whatever opened them. */
const FLOATING = ".menu-select-pop, .action-menu, .header-popover, .project-pulls-popover";

/** Whether a menu or popover is open over `layer`; its keys are its own until it closes. */
export function floatingLayerAbove(layer: Element | null | undefined): boolean {
  if (!layer) return false;
  return Array.from(document.querySelectorAll(FLOATING)).some((node) =>
    !layer.contains(node) && Boolean(layer.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    // A popover waiting under the dialog it opened is hidden, not above it.
    && getComputedStyle(node).visibility !== "hidden");
}
