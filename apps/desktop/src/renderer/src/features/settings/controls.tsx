import { useState, type ReactNode } from "react";
import type { FileSettingKey } from "@capsule/shared";
import { SettingSource, useUserOnlyHint } from "../customization/SettingSource";
import "./folded-section.css";

export function SettingRow({
  label,
  hint,
  children,
  stacked,
  setting,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  stacked?: boolean;
  /** The settings-file key this row edits, so the row can show which file set it. */
  setting?: FileSettingKey;
}) {
  return (
    <div className={`setting ${stacked ? "setting-stacked" : ""}`} title={useUserOnlyHint(setting)}>
      <div className="setting-copy">
        <div><span className="setting-label">{label}</span>{setting ? <SettingSource setting={setting} /> : null}</div>
        {hint ? <p>{hint}</p> : null}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

/**
 * Rows most people never change, folded at the foot of their section. A
 * search result inside one opens it (see reveal.ts).
 */
export function AdvancedRows({ children, label = "Advanced", summary }: { children: ReactNode; label?: string; /** What is on inside, for rows that act without asking. */ summary?: string }) {
  return (
    <details className="settings-advanced">
      <summary><span className="settings-fold-label">{label}</span>{summary ? <span className="settings-fold-summary">{summary}</span> : null}</summary>
      {children}
    </details>
  );
}

/**
 * A whole section few people open, as one row: its name and what it holds now.
 * A search result inside one opens it (see reveal.ts). Children given as a
 * function learn whether it is open, for content that costs something to show.
 */
export function FoldedSection({ title, summary, sections, children }: {
  title: string;
  /** Holds sections with headings of their own. */
  sections?: boolean;
  summary: string;
  children: ReactNode | ((open: boolean) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className={`settings-fold ${sections ? "has-sections" : ""}`} onToggle={(event) => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
      <summary><span className="settings-fold-title">{title}</span><span className="settings-fold-summary">{summary}</span></summary>
      {typeof children === "function" ? children(open) : children}
    </details>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  title,
  id,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
  /** Why it is off, said on hover. */
  title?: string;
  /** For a visible label elsewhere that points here. */
  id?: string;
}) {
  return (
    <label className="switch" title={title}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span />
    </label>
  );
}
