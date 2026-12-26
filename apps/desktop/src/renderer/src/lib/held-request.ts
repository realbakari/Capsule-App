/** A palette request, kept until the screen that answers it takes it. */
export function heldRequest<T>(event: string) {
  let pending: T | undefined;
  return {
    request(value: T): void {
      pending = value;
      window.dispatchEvent(new CustomEvent(event));
    },
    take(): T | undefined {
      const taken = pending;
      pending = undefined;
      return taken;
    },
  };
}
