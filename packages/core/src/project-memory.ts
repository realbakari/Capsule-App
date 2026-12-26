import {
  createId, NOTE_LIMIT, NOTE_SUGGESTION_LIMIT, readNoteText, sameNote,
  type ProjectNote, type ProjectNoteOp, type Session,
} from "@capsule/shared";

export interface ProjectMemoryHost {
  list(projectId: string): ProjectNote[];
  save(note: ProjectNote): void;
  remove(id: string): void;
  session(id: string): Session | undefined;
  changed(projectId: string): void;
  now(): string;
}

type ToolResult = { ok: boolean; detail: string; data?: unknown };

/**
 * One set of notes per project, read by every agent that works there. The
 * person writes and keeps them; an agent can only suggest one.
 */
export class ProjectMemory {
  constructor(private readonly host: ProjectMemoryHost) {}

  list(projectId: string): ProjectNote[] {
    return this.host.list(projectId);
  }

  apply(projectId: string, op: ProjectNoteOp): ProjectNote[] {
    const notes = this.host.list(projectId);
    const now = this.host.now();
    if (op.type === "add") {
      const text = textOf(op.text);
      if (notes.some((note) => note.state === "kept" && sameNote(note.text, text))) throw new Error("There is already a note that says this.");
      this.roomFor(notes);
      this.host.save({ id: createId("note"), projectId, text, state: "kept", createdAt: now, updatedAt: now });
      // A suggestion that says the same has been answered.
      for (const note of notes) if (note.state === "suggested" && sameNote(note.text, text)) this.host.remove(note.id);
    } else {
      const note = notes.find((item) => item.id === op.id);
      if (!note) throw new Error("That note is no longer here.");
      if (op.type === "remove") this.host.remove(note.id);
      else {
        // Editing a suggestion is a decision about it, so it is kept as edited.
        if (note.state === "suggested") this.roomFor(notes);
        this.host.save({ ...note, state: "kept", text: op.type === "edit" ? textOf(op.text) : note.text, updatedAt: now });
      }
    }
    this.host.changed(projectId);
    return this.host.list(projectId);
  }

  /** `remember`, from an agent: a suggestion in the project of the conversation it runs in. */
  suggest(sessionId: string, value: unknown): ToolResult {
    const session = this.host.session(sessionId);
    if (!session) return { ok: false, detail: "This conversation no longer exists." };
    if (session.temporary) return { ok: false, detail: "This conversation is temporary, so nothing from it is saved. Mention it in your reply instead." };
    const read = readNoteText(value);
    if ("error" in read) return { ok: false, detail: read.error };
    const notes = this.host.list(session.projectId);
    const same = notes.find((note) => sameNote(note.text, read.text));
    if (same) return { ok: true, detail: same.state === "kept" ? "The project already has this note." : "This is already suggested and waits for the person." };
    if (notes.filter((note) => note.state === "suggested").length >= NOTE_SUGGESTION_LIMIT) {
      return { ok: false, detail: "Too many suggestions are waiting for the person already. Mention it in your reply instead." };
    }
    const now = this.host.now();
    this.host.save({
      id: createId("note"), projectId: session.projectId, text: read.text, state: "suggested",
      from: { sessionId, ...(session.harnessId ? { harnessId: session.harnessId } : {}) }, createdAt: now, updatedAt: now,
    });
    this.host.changed(session.projectId);
    return { ok: true, detail: "Suggested. The person decides whether later conversations get it." };
  }

  /** `read_notes`, from an agent: what the person has kept. */
  read(sessionId: string): ToolResult {
    const session = this.host.session(sessionId);
    if (!session) return { ok: false, detail: "This conversation no longer exists." };
    const kept = this.host.list(session.projectId).filter((note) => note.state === "kept");
    return kept.length ? { ok: true, detail: `${kept.length} ${kept.length === 1 ? "note" : "notes"} about this project.`, data: kept.map((note) => note.text) } : { ok: true, detail: "This project has no notes yet." };
  }

  private roomFor(notes: readonly ProjectNote[]): void {
    if (notes.filter((note) => note.state === "kept").length >= NOTE_LIMIT) throw new Error(`A project can keep ${NOTE_LIMIT} notes. Remove one that no longer matters first.`);
  }
}

function textOf(value: string): string {
  const read = readNoteText(value);
  if ("error" in read) throw new Error(read.error);
  return read.text;
}
