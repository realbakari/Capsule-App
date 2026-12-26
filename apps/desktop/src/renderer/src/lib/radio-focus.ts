import type { KeyboardEvent } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Arrow keys, Home and End for a row of `role="radio"` buttons. The group is
 * one Tab stop: give only the chosen button `tabIndex={0}`. Moving does not
 * choose, because choosing here writes a setting; Enter or Space does.
 */
export function moveRadioFocus(event: KeyboardEvent<HTMLElement>): void {
  const step = STEP[event.key];
  if (!step && event.key !== "Home" && event.key !== "End") return;
  const radios = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'));
  const at = radios.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  event.preventDefault();
  event.stopPropagation();
  radios[event.key === "Home" ? 0 : event.key === "End" ? radios.length - 1 : (at + step! + radios.length) % radios.length]?.focus();
}
