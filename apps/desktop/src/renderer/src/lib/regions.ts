/**
 * F6 moves focus between the window's regions: sidebar, transcript, composer,
 * terminal, side panel, in that order, skipping any that are hidden. Each region gets
 * focus on its own first control, or on itself when it has none.
 */
export const REGIONS: Array<{ selector: string; target?: string }> = [
  { selector: ".sidebar:not([inert])", target: "[aria-current='page'], input, button" },
  { selector: ".conversation" },
  { selector: ".composer-dock", target: "textarea.composer-field" },
  { selector: ".terminal-dock", target: ".terminal-pane.active .xterm-helper-textarea" },
  { selector: ".inspector", target: "button, input, [tabindex='0']" },
  /* Only while a notification shows. Its timer waits while it holds focus. */
  { selector: ".toast-stack:has(.toast:not(.is-leaving))", target: ".toast:not(.is-leaving) .toast-action, .toast:not(.is-leaving) button" },
];

const visible = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement && element.getClientRects().length > 0 && !element.closest("[hidden]");

/** Each folder and each shell keeps its own hidden terminal, so the first match may not be the one on screen. */
const firstVisible = (root: ParentNode, selector: string) => Array.from(root.querySelectorAll(selector)).find(visible) ?? null;

/** The index of the region holding `active`, or -1. */
export function regionOf(active: Element | null, roots: ReadonlyArray<HTMLElement | null>): number {
  return roots.findIndex((root) => Boolean(root && active && root.contains(active)));
}

export function cycleRegion(step: 1 | -1): void {
  const roots = REGIONS.map((region) => firstVisible(document, region.selector));
  const current = regionOf(document.activeElement, roots);
  for (let offset = 1; offset <= REGIONS.length; offset++) {
    const index = (current + step * offset + REGIONS.length * 2) % REGIONS.length;
    const root = roots[index];
    if (!root) continue;
    const focusable = (REGIONS[index]!.target && firstVisible(root, REGIONS[index]!.target!)) || root;
    if (focusable === root && !root.hasAttribute("tabindex")) root.tabIndex = -1;
    focusable.focus({ preventScroll: focusable === root });
    return;
  }
}
