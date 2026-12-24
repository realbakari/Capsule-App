import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWorkspace } from "../../lib/workspace";
import { cloneTargetName, normalizeCloneUrl } from "../../lib/clone-url";
import { formatProjectRoot } from "../../lib/paths";
import { formatUserError } from "../../lib/errors";
import { useModalFocus } from "../../lib/modal-focus";
import { XIcon } from "./icons";

const DESTINATION_KEY = "capsule.cloneDestination";
function lastDestination(): string {
  try { return localStorage.getItem(DESTINATION_KEY) ?? ""; } catch { return ""; }
}

export function CloneRepositoryDialog({
  onClose,
  source = "git-url",
}: {
  onClose: () => void;
  /** Which row of the source picker opened it, for the copy and the example. */
  source?: "git-url" | "github";
}) {
  const { api, cloneRepository } = useWorkspace();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [parentDirectory, setParentDirectory] = useState(lastDestination);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLFormElement>(null);
  /* A stalled network must not hold the window: the clone goes on without the dialog, and the workspace reports how it ends. */
  useModalFocus(dialog, true, onClose, "input");
  const remote = normalizeCloneUrl(url);
  const folder = remote ? cloneTargetName(remote, name) : undefined;
  const shownParent = formatProjectRoot(parentDirectory, { home: window.capsule?.homeDir });
  const creates = folder && parentDirectory ? `${shownParent.replace(/[\\/]+$/u, "")}${shownParent.includes("\\") ? "\\" : "/"}${folder}` : undefined;

  const modal = (
    <div className="palette-backdrop center" onClick={onClose}>
      <form
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Clone Git repository"
        tabIndex={-1}
        className="dialog clone-repository-dialog"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (!remote || !parentDirectory || busy) return;
          setBusy(true);
          setError(undefined);
          void cloneRepository({
            url: remote,
            parentDirectory,
            ...(name.trim() ? { name: name.trim() } : {}),
          })
            .then(() => {
              try { localStorage.setItem(DESTINATION_KEY, parentDirectory); } catch { /* Only a convenience. */ }
              onClose();
            })
            .catch((caught) => setError(formatUserError(caught)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="dialog-header">
          <div>
            <h3>Clone Git repository</h3>
            <p>Add a project from an HTTPS or SSH remote.</p>
          </div>
          <button
            type="button"
            className="dialog-close"
            onClick={close}
            disabled={busy}
            aria-label="Close dialog"
          >
            <XIcon size={14} />
          </button>
        </div>
        <label>
          <span>{source === "github" ? "Repository" : "Repository URL"}</span>
          <input
            type="text"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={source === "github" ? "owner/repository" : "https://github.com/owner/repository.git"}
          />
        </label>
        <label>
          <span>Folder name <small>optional</small></span>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Derived from the repository URL"
          />
        </label>
        <label className="clone-destination-field">
          <span>Destination folder</span>
          <div className="clone-destination">
            <span className={parentDirectory ? "path" : "placeholder"}>
              {parentDirectory
                ? shownParent
                : "Select destination folder…"}
            </span>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                void api.pickDirectory().then((directory) => {
                  if (directory) setParentDirectory(directory);
                }).catch((caught: unknown) => setError(formatUserError(caught)));
              }}
            >
              Browse…
            </button>
          </div>
        </label>
        {creates ? <p className="clone-result faint">Creates {creates}</p> : null}
        {error ? <p className="notice" role="alert">{error}</p> : null}
        <div className="actions">
          <button className="ghost" type="button" onClick={onClose}>
            {busy ? "Continue in background" : "Cancel"}
          </button>
          <button className="send" type="submit" disabled={!remote || !parentDirectory || busy}>
            {busy ? "Cloning…" : "Clone and open"}
          </button>
        </div>
      </form>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}

