import type { KeyboardEvent } from "react";

/** Return leaves a one-line field, which saves it. One that only accepts text from an input method does not. */
export function saveOnEnter(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) event.currentTarget.blur();
}

/**
 * A setting saves when focus leaves it, but React says nothing when a page goes
 * away with the field still focused, as it does on a shortcut. So the field is
 * left first. The message box keeps its own draft and stays as it is.
 */
export function leaveSavedField(): void {
  const field = document.activeElement;
  if (field instanceof HTMLElement && field.matches("input, textarea") && field.closest(".workspace-body") && !field.closest(".conversation-host")) field.blur();
}
