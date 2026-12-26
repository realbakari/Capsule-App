/*
 * Opens and closes its content's height, so what comes after moves with it.
 *
 * Adapted from Stageshow's Collapse (MIT, Copyright (c) 2026 Benji Taylor; see
 * LICENSE in this folder).
 */
import type { ReactNode } from "react";

export function Reveal({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
  return <div className={`stage-reveal${className ? ` ${className}` : ""}`} data-open={open || undefined}><div>{children}</div></div>;
}

/** Words that change on one control: all are laid out in one place, and one is showing. */
export function Swap({ show, items, className }: { show: number; items: readonly ReactNode[]; className?: string }) {
  return <span className={`stage-swap${className ? ` ${className}` : ""}`}>{items.map((item, index) => <span key={index} data-on={index === show || undefined}>{item}</span>)}</span>;
}
