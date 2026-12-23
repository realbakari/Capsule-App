interface FlashingWindow {
  isDestroyed(): boolean;
  flashFrame(flag: boolean): void;
  once(event: "focus", listener: () => void): unknown;
}

const flashing = new WeakSet<object>();

/** Flash the taskbar button until the window is focused, with one listener however many notices arrive. */
export function flashUntilFocused(window: FlashingWindow): void {
  if (window.isDestroyed()) return;
  window.flashFrame(true);
  if (flashing.has(window)) return;
  flashing.add(window);
  window.once("focus", () => {
    flashing.delete(window);
    if (!window.isDestroyed()) window.flashFrame(false);
  });
}
