import { useState } from "react";
import type { TouchedFile } from "../../lib/activity";
import { ChevronRightIcon, DiffIcon, TerminalIcon } from "../shell/icons";
import { runActivityLabel, type Run } from "@capsule/shared";
import { useOpened } from "../../lib/opened";

interface RunSummaryProps {
  /** Pre-computed by summariseWork, which owns the counting rules. */
  label: string;
  duration?: string;
  run?: Run;
  stopping?: boolean;
  /** The pending request on this run is a question for the person. */
  asking?: boolean;
  /** What went wrong is said above this row already. */
  told?: boolean;
  /** The row is about files, not a log. */
  files?: boolean;
  touchedFiles?: TouchedFile[];
  onOpenFile?: (path: string) => void;
  children?: React.ReactNode;
}

export function RunSummary({
  label,
  duration,
  run,
  stopping,
  asking,
  told,
  files,
  touchedFiles,
  onOpenFile,
  children,
}: RunSummaryProps) {
  // Kept once the turn is over: what is opened while it runs shows other things.
  const [expanded, setExpanded] = useOpened(run?.completedAt ? `summary:${run.id}` : undefined);
  const [visited, setVisited] = useState(expanded);
  const activity = runActivityLabel(run, stopping, asking);
  // The live clock already labels work in progress. Keep results and failures.
  const showActivity = run && !told && ["failed", "blocked", "cancelled", "completed"].includes(run.status)
    && activity !== "Completed · not verified";

  if (!run && !label && !duration && (!touchedFiles || touchedFiles.length === 0)) return null;

  return (
    <div className={`run-summary-card ${expanded ? "expanded" : ""}`} data-run-summary={run?.id}>
      <button
        type="button"
        className="run-summary-header"
        onClick={() => { setVisited(true); setExpanded((prev) => !prev); }}
        aria-expanded={expanded}
        title={activity}
      >
        <span className="run-summary-lead">
          {files ? <DiffIcon size={14} className="run-summary-icon" /> : <TerminalIcon size={14} className="run-summary-icon" />}
          <span className="run-summary-label">{label || "Turn details"}</span>
          {duration && <span className="run-summary-duration">· {duration}</span>}
          {showActivity && <span className="run-summary-state" data-state={run?.status} title={run?.verification?.summary}>{activity}</span>}
        </span>
        <span className={`run-summary-chevron ${expanded ? "open" : ""}`}>
          <ChevronRightIcon size={13} />
        </span>
      </button>
          {!expanded && touchedFiles && touchedFiles.length > 0 && (
            <div className="run-summary-chips-inline" aria-label="Files touched in this turn">
              {touchedFiles.slice(0, 3).map((file) => {
                const symbol = file.action === "created" ? "+" : file.action === "deleted" ? "−" : "~";
                const name = file.path.split(/[/\\]/).pop() ?? file.path;
                return (
                  <button
                    type="button"
                    key={file.path}
                    className={`run-summary-file-chip ${file.action}`}
                    disabled={!onOpenFile}
                    onClick={() => onOpenFile?.(file.path)}
                    title={`${file.path} (${file.action})`}
                    aria-label={`Open ${file.path}`}
                  >
                    <span className={`file-chip-action ${file.action}`}>{symbol}</span>
                    <span className="file-chip-name">{name}</span>
                    {typeof file.added === "number" && (
                      <span className="file-chip-stat">+{file.added}</span>
                    )}
                    {typeof file.removed === "number" && file.removed > 0 && (
                      <span className="file-chip-stat-del">−{file.removed}</span>
                    )}
                  </button>
                );
              })}
              {touchedFiles.length > 3 && (
                <span className="run-summary-more-chip">+{touchedFiles.length - 3} more</span>
              )}
            </div>
          )}

      {visited && children && (
        <div className="run-summary-body" hidden={!expanded}>
          {children}
        </div>
      )}
    </div>
  );
}
