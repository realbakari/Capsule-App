import { useState, type KeyboardEvent, type ReactNode } from "react";
import type { OmittedDiffFile } from "@capsule/shared";
import {
  draftReviewEdit,
  dropReviewDraft,
  editReviewComment,
  removeReviewComment,
  saveReviewDraft,
  typeReviewDraft,
  type ReviewComment,
} from "../../lib/review-comments";

/** One note being written or edited. ⌘Return saves, Escape cancels. The words are the caller's to keep. */
function NoteEditor({ text, lines, onText, saved = false, focus, label, placeholder = "Leave a note for the agent", onSave, onCancel }: {
  placeholder?: string;
  text: string;
  lines?: ReactNode;
  onText: (text: string) => void;
  /** Editing a note that already exists. */
  saved?: boolean;
  /** Take the keyboard on arrival; not when an editor merely comes back into view. */
  focus: boolean;
  label: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const save = () => { if (text.trim()) onSave(text.trim()); };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
    else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); save(); }
  };
  return (
    <div className="review-note-editor">
      {lines}
      <textarea className="field" rows={2} autoFocus={focus} value={text} aria-label={label} placeholder={placeholder}
        onChange={(event) => onText(event.target.value)} onKeyDown={onKeyDown} />
      <span className="review-note-actions">
        <button type="button" className="chip" onClick={onCancel}>Cancel</button>
        <button type="button" className="send" disabled={!text.trim()} onClick={save}>{saved ? "Save" : "Add note"}</button>
      </span>
    </div>
  );
}

function where(comment: ReviewComment): string {
  return `${comment.path}:${comment.from ? `${comment.from}–` : ""}${comment.line}${comment.side === "left" ? " (removed)" : ""}`;
}

/** Said only when a note covers more than the line it is under. */
function NoteLines({ comment }: { comment: ReviewComment }) {
  return comment.from ? <span className="review-note-lines">Lines {comment.from}–{comment.line}</span> : null;
}

/** A note not yet added: under its line, or in the tray when that line is not on screen. */
export function DraftNote({ thread, draft, placeholder }: { thread: string; draft: ReviewComment; placeholder?: string }) {
  return <NoteEditor lines={<NoteLines comment={draft} />} placeholder={placeholder} text={draft.text} onText={(text) => typeReviewDraft(thread, draft.id, text)} focus={!draft.text}
    label={`Note on ${draft.path} ${draft.from ? `lines ${draft.from} to` : "line"} ${draft.line}`}
    onSave={(text) => saveReviewDraft(thread, draft.id, text)} onCancel={() => dropReviewDraft(thread, draft.id)} />;
}

/** A saved note under its diff line. */
export function SavedNote({ thread, comment, placeholder }: { thread: string; comment: ReviewComment; placeholder?: string }) {
  // Only the copy whose Edit was pressed takes the keyboard; the tray and the line can both show the note.
  const [asked, setAsked] = useState(false);
  if (comment.editing !== undefined) {
    return <NoteEditor lines={<NoteLines comment={comment} />} saved placeholder={placeholder} text={comment.editing} onText={(text) => draftReviewEdit(thread, comment.id, text)} focus={asked} label={`Edit note on ${where(comment)}`}
      onSave={(text) => { setAsked(false); editReviewComment(thread, comment.id, text); }}
      onCancel={() => { setAsked(false); draftReviewEdit(thread, comment.id, undefined); }} />;
  }
  return (
    <div className="review-note">
      <NoteLines comment={comment} />
      <p>{comment.text}</p>
      <span className="review-note-actions">
        <button type="button" className="chip" onClick={() => { setAsked(true); draftReviewEdit(thread, comment.id, comment.text); }}>Edit</button>
        <button type="button" className="chip" onClick={() => removeReviewComment(thread, comment.id)}>Remove</button>
      </span>
    </div>
  );
}

/**
 * The notes waiting to go to the agent: how many, each one to edit or
 * remove, and the step that puts them in the composer. An unfinished note
 * whose line left the diff stays open here, so its words are never out of sight.
 */
export function NotesTray({ thread, comments, drafts, inDiff, onSend, onDiscard }: {
  thread: string;
  comments: readonly ReviewComment[];
  drafts: readonly ReviewComment[];
  /** Whether a note's line is in the diff on screen. */
  inDiff: (comment: ReviewComment) => boolean;
  onSend: () => void;
  onDiscard: () => void;
}) {
  const [open, setOpen] = useState(false);
  const count = [
    ...(comments.length || !drafts.length ? [`${comments.length} ${comments.length === 1 ? "note" : "notes"}`] : []),
    ...(drafts.length ? [`${drafts.length} unfinished`] : []),
  ].join(", ");
  const listed = open ? drafts : drafts.filter((draft) => !inDiff(draft));
  const place = (note: ReviewComment) => <span className="review-notes-where" title={where(note)}>
    <span className="mono">{where(note)}</span>{inDiff(note) ? null : " · Not in this diff"}
  </span>;
  return (
    <div className="review-notes-tray" role="region" aria-label="Review notes">
      <div className="review-notes-head">
        <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {count}
        </button>
        <span className="review-notes-spacer" />
        <button type="button" className="chip" onClick={onDiscard}>Discard</button>
        <button type="button" className="send" disabled={!comments.length} onClick={onSend} title="Adds every note to the message you are writing, as one block">Add to message</button>
      </div>
      {(open && comments.length) || listed.length ? (
        <ul className="review-notes-list">
          {open ? comments.map((comment) => (
            <li key={comment.id}>
              {place(comment)}
              <SavedNote thread={thread} comment={comment} />
            </li>
          )) : null}
          {listed.map((draft) => <li key={draft.id}>{place(draft)}<DraftNote thread={thread} draft={draft} /></li>)}
        </ul>
      ) : null}
    </div>
  );
}

const SHOWN_OMITTED = 20;

function size(bytes: number | undefined): string {
  if (bytes === undefined) return "";
  return bytes >= 1024 * 1024 ? ` (${(bytes / 1024 / 1024).toFixed(1)} MB)` : ` (${Math.round(bytes / 1024)} KB)`;
}

/**
 * Changed files the read left out. A file past the limit shows on its own;
 * one too large to show opens in the editor instead.
 */
export function OmittedFiles({ omitted, path, onShow, onOpen }: {
  omitted: readonly OmittedDiffFile[];
  /** The one file Review is showing, which needs no Show of its own. */
  path?: string;
  onShow?: (path: string) => void;
  onOpen?: (path: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? omitted : omitted.slice(0, SHOWN_OMITTED);
  const rest = omitted.length - shown.length;
  return (
    <div className="review-omitted" role="group" aria-label="Files not shown">
      <p className="review-omitted-head">{omitted.length} {omitted.length === 1 ? "file" : "files"} not shown</p>
      <ul>
        {shown.map((item) => (
          <li key={item.path}>
            <span className="mono truncate" title={item.path}>{item.path}</span>
            <span className="faint review-omitted-why">{item.reason === "too-large" ? `Too large to show${size(item.bytes)}` : "Over the limit for one read"}</span>
            {item.reason === "limit" && onShow && item.path !== path ? <button type="button" className="chip" onClick={() => onShow(item.path)}>Show</button> : null}
            {onOpen ? <button type="button" className="chip" onClick={() => onOpen(item.path)}>Open in editor</button> : null}
          </li>
        ))}
      </ul>
      {rest > 0 ? <button type="button" className="chip" onClick={() => setAll(true)}>{rest} more {rest === 1 ? "file" : "files"} not shown</button> : null}
    </div>
  );
}
