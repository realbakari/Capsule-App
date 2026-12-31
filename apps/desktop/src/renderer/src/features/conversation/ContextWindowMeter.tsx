import { useState, useRef, useEffect } from "react";
import type { ContextBreakdown } from "@capsule/shared";
import { formatProjectRoot } from "../../lib/paths";
import { formatTokens } from "../../lib/context-window";

interface ContextWindowMeterProps {
  used: number;
  limit: number;
  fraction: number;
  tone?: "normal" | "warn" | "critical";
  /** What fills it, asked for when the card opens. Nothing from an agent that cannot say. */
  onBreakdown?: () => Promise<ContextBreakdown | undefined>;
  /** Ask the agent to compact its context; absent when the agent offers no such command. */
  onCompact?: () => void;
  /** Why compacting is unavailable, said instead of hiding the control. */
  compactUnavailable?: string;
  /** Start a new conversation in this project. */
  onFresh?: () => void;
  /** Continue this thread in a new one with a summary; absent where that is unavailable. */
  onHandoff?: () => void;
}

/** Its name stays whole; only the folders give way. */
function FilePath({ path }: { path: string }) {
  const at = path.lastIndexOf("/");
  return <><span>{path.slice(0, at)}</span><span>{path.slice(at)}</span></>;
}

export function ContextWindowMeter({
  used,
  limit,
  fraction,
  tone = "normal",
  onBreakdown,
  onCompact,
  compactUnavailable,
  onFresh,
  onHandoff,
}: ContextWindowMeterProps) {
  const [open, setOpen] = useState(false);
  const [filled, setFilled] = useState<ContextBreakdown>();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLButtonElement>(null);

  const size = 22;
  const strokeWidth = 2.5;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, fraction));
  const offset = circumference - clamped * circumference;
  const pct = (clamped * 100).toFixed(1);

  // The caller decides the tone; deriving it here from `fraction` could contradict it.
  const stroke =
    tone === "critical" ? "var(--red)" : tone === "warn" ? "var(--yellow)" : "var(--text-muted)";

  useEffect(() => {
    if (!open) return undefined;
    function onDown(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Used here, before the message box can take it as Stop.
      event.preventDefault();
      setOpen(false);
      if (document.activeElement === document.body || wrapperRef.current?.contains(document.activeElement)) ring.current?.focus();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const usedLabel = formatTokens(used).toLowerCase();
  const limitLabel = formatTokens(limit).toLowerCase();

  return (
    <div className="context-meter-wrapper" ref={wrapperRef}>
      <button
        ref={ring}
        type="button"
        className={`context-meter-ring${open ? " active" : ""}`}
        onClick={() => {
          setOpen((v) => !v);
          // The last answer stays until the new one is in, so the card does not jump. One that cannot say adds nothing.
          if (!open) void onBreakdown?.().then(setFilled, () => setFilled(undefined));
        }}
        title={`Context: ${pct}% · ${usedLabel}/${limitLabel}`}
        aria-expanded={open}
        aria-label="Context window"
        style={{ width: size + 4, height: size + 4 }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--border-color)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={stroke}
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: "stroke-dashoffset var(--motion-standard) var(--motion-ease), stroke var(--motion-standard) var(--motion-ease)" }}
          />
        </svg>
      </button>

      {open && (
        <div className="context-card" role="dialog" aria-label="Context window">
          <div className="context-card-row">
            <span className="context-card-title">Context window</span>
            <span className="context-card-stat mono">{pct}% · {usedLabel}/{limitLabel}</span>
          </div>

          <div className="context-card-track" aria-hidden>
            <div
              className="context-card-fill"
              style={{ transform: `scaleX(${Math.max(0.02, clamped)})`, background: stroke }}
            />
          </div>
          {filled && filled.parts.length > 0 && <dl className="context-card-parts">
            {filled.parts.map((part) => <div key={part.name}><dt><span>{part.name}</span></dt><dd className="mono">{formatTokens(part.tokens).toLowerCase()}</dd></div>)}
          </dl>}
          {filled && filled.files.length > 0 && <details className="context-card-files">
            <summary>{filled.files.length} instruction {filled.files.length === 1 ? "file" : "files"} loaded</summary>
            <dl className="context-card-parts">
              {filled.files.map((file) => <div key={file.path}><dt title={file.path}><FilePath path={formatProjectRoot(file.path, { home: window.capsule?.homeDir })} /></dt><dd className="mono">{formatTokens(file.tokens).toLowerCase()}</dd></div>)}
            </dl>
          </details>}
          {tone !== "normal" && (
            <p className="context-card-hint">
              {tone === "critical" ? "Almost full." : "Filling up."} Compact to keep going on this task. For something unrelated, a new conversation starts with a clean context and does better.
            </p>
          )}
          <div className="context-card-actions">
            {onFresh && tone !== "normal" ? <button type="button" className="chip" onClick={() => { setOpen(false); onFresh(); }}>New conversation</button> : null}
            <button type="button" className="chip" disabled={!onCompact} title={onCompact ? "Ask the agent to summarize its context into less" : compactUnavailable} onClick={() => { onCompact?.(); setOpen(false); }}>Compact conversation</button>
            {onHandoff && <button type="button" className="chip" title="Start a new conversation from a summary of this one, on this agent or another" onClick={() => { setOpen(false); onHandoff(); }}>Hand off to a new conversation…</button>}
            {!onCompact && compactUnavailable && <span className="faint">{compactUnavailable}</span>}
          </div>

        </div>
      )}
    </div>
  );
}
