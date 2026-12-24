/*
 * Typing or pasting while nothing is focused means the message box. A click in
 * the transcript takes focus off the composer, and the next keys used to vanish.
 */
/* A button uses only Space and Enter, so a letter typed after clicking one is still for the message box. */
const TAKES_KEYS = 'input, textarea, select, audio, video, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="menuitem"], [role="option"], [role="application"], .xterm, webview, iframe';
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], .palette-backdrop, .menu-select-pop, .permissions-pop';

/** True when no control that uses keys itself has the event, and nothing is open over the conversation. */
export function nobodyIsListening(target: EventTarget | null, root: Document = document): boolean {
  if (target instanceof Element && target.closest(TAKES_KEYS)) return false;
  return !root.querySelector(OPEN_LAYER);
}

export function typesIntoComposer(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.altKey) return false;
  // Focus moves before the paste lands, so the composer's own paste handling sees it.
  if (event.metaKey || event.ctrlKey) return !event.shiftKey && event.key.toLowerCase() === "v" && nobodyIsListening(event.target);
  // Space pages the transcript, so only a printed character counts.
  return event.key !== " " && /^\S$/u.test(event.key) && nobodyIsListening(event.target);
}
