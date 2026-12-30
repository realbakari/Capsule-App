interface ShowableWindow {
  isDestroyed(): boolean;
  maximize(): void;
  setFullScreen(on: boolean): void;
  show(): void;
}

/**
 * `maximize()` shows a hidden window at once and without focus, before it has
 * painted. A window saved maximized or full screen is therefore made so as it is first shown.
 */
export class FirstShow<T extends ShowableWindow> {
  private readonly waiting = new WeakMap<T, "maximized" | "full-screen">();

  whenShown(window: T, state: "maximized" | "full-screen"): void { this.waiting.set(window, state); }

  /** What it is still to become: its bounds so far say nothing about how it was left. */
  pending(window: T): "maximized" | "full-screen" | undefined { return this.waiting.get(window); }

  show(window: T): void {
    if (window.isDestroyed()) return;
    const state = this.waiting.get(window);
    this.waiting.delete(window);
    if (state === "maximized") window.maximize();
    window.show();
    if (state === "full-screen") window.setFullScreen(true);
  }
}
