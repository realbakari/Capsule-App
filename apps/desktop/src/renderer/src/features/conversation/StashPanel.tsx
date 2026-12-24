import { useEffect, useRef, useState } from "react";
import { isMac } from "../../lib/keybindings";
import { MAX_PROMPT_STASH_ENTRIES, type PromptStashEntry } from "../../lib/prompt-stash";
import { useWorkspace } from "../../lib/workspace";
import { SearchIcon, TrashIcon, XIcon } from "../shell/icons";
import { findStashes } from "./stash-search";
import "./stash-panel.css";

export function StashPanel({ hasDraft, onDismiss, onRestore }: {
  hasDraft: boolean;
  onDismiss: (focusComposer: boolean) => void;
  onRestore: (entry: PromptStashEntry) => void;
}) {
  const { promptStashes = [], projects = [], skills = [], stashCurrentPrompt, deletePromptStash } = useWorkspace();
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = findStashes(promptStashes, query, projects, skills);
  const full = promptStashes.length >= MAX_PROMPT_STASH_ENTRIES;

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const outside = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest(".composer-stash, .stash-trigger")) onDismiss(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [onDismiss]);

  return <div className="composer-stash stash-panel" ref={root} role="dialog" aria-label="Stashed prompts"
    onPaste={event => event.stopPropagation()}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s")) {
        event.preventDefault();
        if (deleting) { setDeleting(undefined); input.current?.focus(); }
        else onDismiss(true);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const buttons = Array.from(root.current!.querySelectorAll<HTMLButtonElement>(".composer-stash-restore:enabled"));
      if (!buttons.length) return;
      const index = buttons.findIndex(button => button === event.target);
      if (index === -1 && event.target !== input.current) return;
      event.preventDefault();
      if (event.key === "ArrowDown") buttons[Math.min(buttons.length - 1, index + 1)]?.focus();
      else if (index > 0) buttons[index - 1]?.focus();
      else if (index === 0) input.current?.focus();
      else buttons.at(-1)?.focus();
    }}>
    <div className="composer-stash-head">
      <span>Stashed prompts <small aria-live="polite">{matches.length}</small></span>
      <button type="button" className="icon-btn" aria-label="Close stash" onClick={() => onDismiss(true)}><XIcon size={14} /></button>
    </div>
    <label className="stash-search">
      <SearchIcon size={14} />
      <input ref={input} type="text" aria-label="Search stashed prompts" placeholder="Search prompts, projects, or files"
        value={query} onChange={event => { setQuery(event.target.value); setDeleting(undefined); }}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (!hasDraft && matches[0] && !event.repeat) onRestore(matches[0].entry);
        }} />
    </label>
    {hasDraft && <div className="stash-protect">
      <span>{full ? "Stash full. Free a slot before saving your draft." : "Save your draft before restoring another."}</span>
      {!full && <button type="button" className="ghost" onClick={() => {
        stashCurrentPrompt();
        input.current?.focus();
      }}>Stash draft</button>}
    </div>}
    {matches.length === 0 && <p role="status">{promptStashes.length ? "No matching prompts." : `Save a draft with ${isMac() ? "⌘S" : "Ctrl+S"}.`}</p>}
    {matches.map(({ entry, title, detail }) =>
      <div key={entry.id} className="composer-stash-entry">
        <button type="button" className="composer-stash-restore" title={entry.prompt || title}
          disabled={hasDraft || deleting === entry.id} onClick={() => onRestore(entry)}>
          <span>{title}</span>
          {detail && <small title={detail}>{detail}</small>}
        </button>
        {deleting === entry.id ? <>
          {/* Takes the focus of the button it replaced; the safe choice comes first. */}
          <button type="button" className="ghost" autoFocus onClick={() => { setDeleting(undefined); input.current?.focus(); }}>Cancel</button>
          <button type="button" className="ghost" onClick={() => {
            deletePromptStash(entry.id);
            setDeleting(undefined);
            input.current?.focus();
          }}>Delete</button>
        </> : <button type="button" className="icon-btn" title="Delete stashed prompt" aria-label={`Delete ${title.slice(0, 60)}`}
          onClick={() => setDeleting(entry.id)}><TrashIcon size={14} /></button>}
      </div>)}
  </div>;
}
