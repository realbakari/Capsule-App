import type { ReactNode } from "react";

/** One line of Conversation details: what it is on the left, its value on the right. Together they read as one phrase. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="detail-row" role="group" aria-label={label}>
      <span className="detail-label" aria-hidden>{label}</span>
      <div className="detail-value">{children}</div>
    </div>
  );
}
