import { useCallback, useEffect, useState } from "react";
import { NOTE_TEXT_LIMIT, sanitizeUntrusted, type ProjectNote, type ProjectNoteOp } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";
import { BookmarkIcon } from "../shell/icons";
import "./memory.css";

/** A project's notes, kept current, and the one way to change them. */
export function useProjectNotes(projectId: string | undefined): { notes: ProjectNote[] | undefined; apply: (op: ProjectNoteOp) => Promise<boolean> } {
  const { api, setNotice } = useWorkspace();
  const [read, setRead] = useState<{ projectId: string; notes: ProjectNote[] }>();
  useEffect(() => {
    if (!projectId) return undefined;
    let current = true;
    const load = () => void api.listProjectNotes?.(projectId).then((notes) => { if (current) setRead({ projectId, notes }); }, () => undefined);
    load();
    const off = api.on("state", (payload) => { if ((payload as { command?: string }).command === "notes-updated") load(); });
    return () => { current = false; off(); };
  }, [api, projectId]);
  const apply = useCallback(async (op: ProjectNoteOp) => {
    if (!projectId) return false;
    try {
      const notes = await api.updateProjectNotes(projectId, op);
      setRead({ projectId, notes });
      return true;
    } catch (error) {
      setNotice(formatUserError(error));
      return false;
    }
  }, [api, projectId, setNotice]);
  return { notes: read && read.projectId === projectId ? read.notes : undefined, apply };
}

const plain = (text: string) => sanitizeUntrusted(text, { singleLine: true, maxChars: NOTE_TEXT_LIMIT });

/** What every agent here is told first. An agent can add to it only by asking. */
export function ProjectMemory({ projectId }: { projectId: string }) {
  const { api, harnesses } = useWorkspace();
  const { notes, apply } = useProjectNotes(projectId);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string }>();
  const writable = api.isDesktop !== false;
  const suggested = notes?.filter((note) => note.state === "suggested") ?? [];
  const kept = notes?.filter((note) => note.state === "kept") ?? [];
  const row = (note: ProjectNote) => editing?.id === note.id ? (
    <li className="memory-row" key={note.id}>
      <form className="memory-form" onSubmit={(event) => { event.preventDefault(); void apply({ type: "edit", id: note.id, text: editing.text }).then((saved) => { if (saved) setEditing(undefined); }); }}>
        <input type="text" autoFocus aria-label="Note" value={editing.text} maxLength={NOTE_TEXT_LIMIT} onChange={(event) => setEditing({ id: note.id, text: event.target.value })}
          onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setEditing(undefined); } }} />
        <button type="submit" className="chip" disabled={!editing.text.trim()}>Save</button>
        <button type="button" className="chip" onClick={() => setEditing(undefined)}>Cancel</button>
      </form>
    </li>
  ) : (
    <li className="memory-row" key={note.id}>
      <div className="memory-text">
        <span>{plain(note.text)}</span>
        {note.from ? <small>{note.state === "suggested" ? "Suggested by" : "From"} {harnessDisplayName(harnesses, note.from.harnessId, "an agent")}</small> : null}
      </div>
      {writable ? <div className="memory-actions">
        {note.state === "suggested" ? <button type="button" className="chip" onClick={() => void apply({ type: "keep", id: note.id })}>Keep</button> : null}
        <button type="button" className="chip" onClick={() => setEditing({ id: note.id, text: note.text })}>Edit</button>
        <button type="button" className="chip" onClick={() => void apply({ type: "remove", id: note.id })}>{note.state === "suggested" ? "Dismiss" : "Remove"}</button>
      </div> : null}
    </li>
  );
  return (
    <div className="card project-memory">
      <div className="row"><h3>Memory</h3></div>
      <p className="muted">Short notes every agent gets at the start of a conversation here, whoever makes it. An agent can suggest one, and it is used once you keep it.</p>
      {suggested.length ? <ul className="setting-list memory-suggested" aria-label="Suggested notes">{suggested.map(row)}</ul> : null}
      {kept.length ? <ul className="setting-list" aria-label="Kept notes">{kept.map(row)}</ul> : notes && !suggested.length ? <p className="faint">Nothing kept yet.</p> : null}
      {writable ? <form className="memory-form" onSubmit={(event) => { event.preventDefault(); void apply({ type: "add", text }).then((saved) => { if (saved) setText(""); }); }}>
        <input type="text" aria-label="New note" placeholder="Run the tests with make check" value={text} maxLength={NOTE_TEXT_LIMIT} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className="chip" disabled={!text.trim()}>Add</button>
      </form> : null}
    </div>
  );
}

/** A note this conversation's agent wants kept, over the message field, where the person already is. */
export function NoteSuggestion() {
  const { api, project, session } = useWorkspace();
  const { notes, apply } = useProjectNotes(session ? project?.id : undefined);
  const waiting = notes?.filter((note) => note.state === "suggested" && note.from?.sessionId === session?.id) ?? [];
  const note = waiting[0];
  if (!note || api.isDesktop === false) return null;
  return (
    <div className="note-suggestion" role="group" aria-label="Suggested note">
      <BookmarkIcon size={13} />
      <span className="note-suggestion-text"><strong>Remember for this project?</strong> {plain(note.text)}</span>
      {waiting.length > 1 ? <span className="faint">1 of {waiting.length}</span> : null}
      <button type="button" className="chip" onClick={() => void apply({ type: "keep", id: note.id })}>Keep</button>
      <button type="button" className="chip" onClick={() => void apply({ type: "remove", id: note.id })}>Dismiss</button>
    </div>
  );
}
