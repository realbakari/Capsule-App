import { useEffect, useMemo, useRef, useState } from "react";
import { promptIndex, type ChatMessage } from "@capsule/shared";
import "./prompt-jump.css";

/** Enough matches to choose from; with fewer, earlier messages are searched too. */
const ENOUGH = 8;

/**
 * A searchable list of this thread's prompts, opened from the shortcut or the
 * palette; Enter scrolls to the chosen turn. The turn minimap is the visible
 * way to move between prompts, so this has no button of its own.
 */
export function PromptJump({ messages, open, hasOlder, loadingOlder, onLoadOlder, onOpenChange, onLocate }: {
  messages: readonly ChatMessage[];
  open: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onOpenChange: (open: boolean) => void;
  onLocate: (messageId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const entries = useMemo(() => promptIndex(messages, query), [messages, query]);
  useEffect(() => { setActive(0); }, [query]);
  /* Closing puts the keyboard back where it was, unless the person has clicked somewhere else. Runs before the filter takes focus. */
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    return () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const back = before instanceof HTMLElement && before !== document.body && before.isConnected ? before : document.querySelector<HTMLElement>("textarea.composer-field");
      back?.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (!open) { setQuery(""); return; }
    input.current?.focus();
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) onOpenChange(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open, onOpenChange]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  /* A page at a time, each once: a page that did not load leaves the messages as they were, so it is not asked for again until the words change. */
  const wanting = open && hasOlder && query.trim() !== "" && entries.length < ENOUGH;
  const more = useRef(onLoadOlder);
  more.current = onLoadOlder;
  useEffect(() => { if (wanting) more.current(); }, [wanting, messages, query]);
  if (!open) return null;
  const choose = (messageId: string | undefined) => {
    if (!messageId) return;
    onOpenChange(false);
    onLocate(messageId);
  };
  return <div className="prompt-jump" ref={root}>
    <div className="prompt-jump-panel" role="dialog" aria-label="Jump to a prompt"
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) { event.preventDefault(); onOpenChange(false); } }}>
      <input ref={input} type="search" value={query} placeholder="Filter prompts" aria-label="Filter prompts" role="combobox" aria-expanded={entries.length > 0} aria-autocomplete="list"
        aria-controls="prompt-jump-list" aria-activedescendant={entries[active] ? `prompt-jump-${entries[active].messageId}` : undefined}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (entries.length) setActive((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length);
          }
          if (event.key === "Enter") { event.preventDefault(); choose(entries[active]?.messageId); }
        }} />
      {entries.length === 0
        ? <p className="prompt-jump-empty" role="status">{wanting && loadingOlder ? "Looking through earlier messages…" : query.trim() ? "No prompt matches." : "No prompts loaded yet."}</p>
        : <ul id="prompt-jump-list" ref={list} role="listbox" aria-label="Prompts">{entries.map((entry, index) =>
          <li key={entry.messageId} id={`prompt-jump-${entry.messageId}`} role="option" aria-selected={index === active} data-index={index}
            onPointerMove={() => setActive(index)} onClick={() => choose(entry.messageId)}>
            {!hasOlder && <span className="prompt-jump-number">{entry.number}</span>}
            <span className="prompt-jump-text" dir="auto" title={entry.text}>{entry.text}</span>
          </li>)}</ul>}
      {hasOlder && <button type="button" className="ghost prompt-jump-older" disabled={loadingOlder} onClick={onLoadOlder}>
        {loadingOlder ? "Loading…" : "Load earlier prompts"}
      </button>}
    </div>
  </div>;
}
