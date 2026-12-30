import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatUserError } from "../../lib/errors";
import { useModalFocus } from "../../lib/modal-focus";
import { useWorkspace } from "../../lib/workspace";
import { XIcon } from "../shell/icons";

/** Starts a project from only a name. Capsule makes the folder, so nobody has to have one first. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const { startProject } = useWorkspace();
  const [name, setName] = useState("");
  const [state, setState] = useState<"idle" | "creating" | { error: string }>("idle");
  const dialog = useRef<HTMLFormElement>(null);
  const creating = state === "creating";
  useModalFocus(dialog, true, onClose, "input");
  const create = async () => {
    setState("creating");
    try {
      await startProject(name.trim());
      onClose();
    } catch (error) {
      setState({ error: formatUserError(error) });
    }
  };
  return createPortal(
    <div className="palette-backdrop center" onClick={onClose}>
      <form ref={dialog} role="dialog" aria-modal="true" aria-labelledby="new-project-title" tabIndex={-1} className="dialog project-action-dialog"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => { event.preventDefault(); if (name.trim() && !creating) void create(); }}>
        <div className="dialog-header">
          <div>
            <h3 id="new-project-title">New project</h3>
            <p>Capsule makes an empty folder for it.</p>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close dialog"><XIcon size={14} /></button>
        </div>
        <label>
          <span>Name</span>
          <input type="text" value={name} maxLength={60} placeholder="Recipe book" onChange={(event) => setName(event.target.value)} />
        </label>
        {typeof state === "object" ? <p className="notice" role="alert">{state.error}</p> : null}
        <div className="actions">
          <button className="ghost" type="button" onClick={onClose}>Cancel</button>
          <button className="send" type="submit" disabled={!name.trim() || creating}>{creating ? "Creating…" : "Create project"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
