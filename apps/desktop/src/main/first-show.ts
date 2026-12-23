interface ShowableWindow {
  isDestroyed(): boolean;
  maximize(): void;
  show(): void;
}

/**
 * `maximize()` shows a hidden window at once and without focus, before it has
 * painted. A window saved maximized is therefore maximized as it is first shown.
 */
export class FirstShow<T extends ShowableWindow> {
  private readonly maximizing = new WeakSet<T>();

  maximizeWhenShown(window: T): void { this.maximizing.add(window); }

  /** Still to be maximized: its bounds so far say nothing about how it was left. */
  isPending(window: T): boolean { return this.maximizing.has(window); }

  show(window: T): void {
    if (window.isDestroyed()) return;
    if (this.maximizing.delete(window)) window.maximize();
    window.show();
  }
}
