type Listener = (channel: string, payload: unknown) => void;

/**
 * Where an event goes. News about conversations goes to the window and every
 * paired device. A command somebody gave on this computer (a menu, the tray, a
 * notification, a link) goes to the window alone: a paired browser runs the
 * same renderer and would act on it too, moving a person who is reading
 * elsewhere or creating a second conversation.
 */
export class EventFanout {
  private readonly listeners = new Set<Listener>();

  constructor(private readonly window: { send(channel: string, payload: unknown): void }) {}

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  toWindow(channel: string, payload: unknown): void {
    this.window.send(channel, payload);
  }

  broadcast(channel: string, payload: unknown): void {
    this.window.send(channel, payload);
    for (const listener of this.listeners) {
      try {
        listener(channel, payload);
      } catch {
        // A dead socket must not stop the window from being updated.
      }
    }
  }
}
