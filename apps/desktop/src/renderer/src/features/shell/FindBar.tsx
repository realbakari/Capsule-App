import { keysText } from "../../lib/keybindings";
import { useEffect, useRef } from "react";
import { ChevronDownIcon, XIcon } from "./icons";
import "./browser-find.css";

/** Enter goes to the next match, ⇧Enter to the previous; Escape closes. */
export function FindBar({ label, query, summary, asked, onQuery, onStep, onClose }: {
  label: string;
  query: string;
  /** "3 of 12", or nothing yet. */
  summary: string;
  /** Goes up each time ⌘F is pressed, which returns to the field. */
  asked?: number;
  onQuery: (query: string) => void;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, [asked]);
  return (
    <div className="browser-find" role="search" aria-label={label}>
      <input
        ref={input}
        type="text"
        placeholder={label}
        aria-label={label}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") { event.preventDefault(); onStep(event.shiftKey ? -1 : 1); }
          if (event.key.toLowerCase() === "g" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); event.stopPropagation(); onStep(event.shiftKey ? -1 : 1); }
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
        }}
      />
      <span className="browser-find-count" aria-live="polite">{summary}</span>
      <button type="button" className="icon-btn" aria-label="Previous match" title={`Previous match (${keysText("shift+enter")})`} disabled={!query.trim()} onClick={() => onStep(-1)}>
        <span className="rotate-180" aria-hidden><ChevronDownIcon size={14} /></span>
      </button>
      <button type="button" className="icon-btn" aria-label="Next match" title="Next match (↵)" disabled={!query.trim()} onClick={() => onStep(1)}>
        <ChevronDownIcon size={14} />
      </button>
      <button type="button" className="icon-btn" aria-label="Close find" title="Close (Esc)" onClick={onClose}><XIcon size={12} /></button>
    </div>
  );
}
