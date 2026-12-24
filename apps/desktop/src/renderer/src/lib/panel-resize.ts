import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/** Own one pointer until release, cancellation, focus loss, or unmount. */
export function beginPanelResize(
  target: HTMLElement,
  event: Pick<PointerEvent, "pointerId" | "clientX">,
  onDelta: (delta: number) => void,
  onEnd: () => void,
): () => void {
  const { pointerId, clientX: origin } = event;
  const host = target.ownerDocument.defaultView!;
  let active = true;

  const cleanup = () => {
    if (!active) return;
    active = false;
    host.removeEventListener("pointermove", move);
    host.removeEventListener("pointerup", up);
    host.removeEventListener("pointercancel", cancel);
    host.removeEventListener("blur", finish);
    target.removeEventListener("lostpointercapture", cancel);
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
  };
  const finish = () => { cleanup(); onEnd(); };
  const move = (next: PointerEvent) => {
    if (next.pointerId === pointerId) onDelta(next.clientX - origin);
  };
  const up = (next: PointerEvent) => {
    if (next.pointerId !== pointerId) return;
    // A release may arrive after the last move, or with no move at all.
    try { onDelta(next.clientX - origin); } finally { finish(); }
  };
  const cancel = (next: PointerEvent) => {
    if (next.pointerId === pointerId) finish();
  };

  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", up);
  host.addEventListener("pointercancel", cancel);
  host.addEventListener("blur", finish);
  target.addEventListener("lostpointercapture", cancel);
  try { target.setPointerCapture(pointerId); } catch {
    // Synthetic events and a pointer already released cannot be captured.
    // Window listeners still provide a fully cancellable interaction.
  }
  return cleanup;
}

/** The sidebar's allowed width, in whole pixels. */
export const SIDEBAR_MIN_WIDTH = 220;
export const SIDEBAR_MAX_WIDTH = 352;
export const DEFAULT_SIDEBAR_WIDTH = 264;
export function clampSidebarWidth(value: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));
}

export function usePanelResize(enabled = true) {
  const cleanup = useRef<(() => void) | undefined>(undefined);
  const [resizing, setResizing] = useState(false);
  useEffect(() => () => cleanup.current?.(), []);
  useEffect(() => {
    if (!enabled) { cleanup.current?.(); setResizing(false); }
  }, [enabled]);

  /** `onSettled` runs once when the drag is over, however it ends, for work too heavy to repeat on every move. */
  function startResize(event: ReactPointerEvent<HTMLElement>, onDelta: (delta: number) => void, onSettled?: () => void) {
    if (!enabled || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    cleanup.current?.();
    setResizing(true);
    const stop = beginPanelResize(event.currentTarget, event, onDelta, () => { cleanup.current = undefined; setResizing(false); onSettled?.(); });
    cleanup.current = () => { cleanup.current = undefined; stop(); onSettled?.(); };
  }
  return { resizing, startResize };
}
