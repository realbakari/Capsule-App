/**
 * ⇧⌘P, ⇧⌘M and ⇧⌘E open the composer's own permissions, model and effort
 * controls, found by the names they already carry, so a shortcut does exactly
 * what a click would on either runtime route. The model picker and Permissions
 * are drawn in the composer and pressed directly; effort sits inside the
 * picker, whose trigger lists it so the answer is known before it opens.
 */
export const COMPOSER_CONTROLS = {
  mode: { label: "Permissions", name: "permissions" },
  model: { label: "Agent and model", name: "model" },
  effort: { label: "Reasoning effort", name: "reasoning effort" },
} as const;

export type ComposerControl = keyof typeof COMPOSER_CONTROLS;

const PICKER = '.composer button[aria-label="Agent and model"]';

/** Open the control, or say why it cannot be opened. */
export function openComposerControl(kind: ComposerControl): string | undefined {
  const { label, name } = COMPOSER_CONTROLS[kind];
  const trigger = document.querySelector<HTMLButtonElement>(`.composer button[aria-label="${label}"], .composer button[data-setting="${label}"]`);
  if (trigger?.getClientRects().length) return press(trigger, name);
  const picker = document.querySelector<HTMLButtonElement>(PICKER);
  const offered = picker?.dataset.settings?.split("|") ?? [];
  if (!picker || !offered.includes(label)) return `This agent does not offer a ${name} choice here.`;
  if (picker.getAttribute("aria-expanded") !== "true") {
    const reason = press(picker, name);
    if (reason) return reason;
  }
  /* The picker renders its settings once it opens; reach in after that frame, to the current row. */
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`.agent-model-picker [data-setting="${label}"] [tabindex="0"]`)?.focus();
  }));
  return undefined;
}

function press(trigger: HTMLButtonElement, name: string): string | undefined {
  if (!trigger.getClientRects().length) return `Return to the latest message to change the ${name}.`;
  trigger.focus();
  trigger.click();
  return undefined;
}
