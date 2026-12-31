import type { DesignNote } from "@capsule/shared";
import { addReviewComment } from "../../lib/review-comments";

/** What a designer would send back about the change on screen. Quiet until opened, because the person may have meant it. */
export function DesignNotes({ thread, notes, readOnly, onShow }: { thread: string; notes: readonly DesignNote[]; readOnly: boolean; onShow: (note: DesignNote) => void }) {
  if (!notes.length) return null;
  return <details className="panel-review-files review-files-fold design-notes">
    <summary>{notes.length === 1 ? "1 design note" : `${notes.length} design notes`}</summary>
    <ul>{notes.map((note) => <li key={`${note.path}:${note.line}:${note.says}`}>
      <button type="button" className="link-button mono" onClick={() => onShow(note)}>{note.path.split("/").at(-1)}:{note.line}</button>
      <span>{note.says}</span>
    </li>)}</ul>
    {readOnly ? null : <button type="button" className="chip" title="Adds each one to its line, to edit or send with your message" onClick={() => { for (const { says, ...place } of notes) addReviewComment(thread, { ...place, text: says }); }}>Add to my notes</button>}
  </details>;
}
