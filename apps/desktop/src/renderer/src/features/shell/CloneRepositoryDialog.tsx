import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CloneProgress } from "@capsule/shared";
import { useToasts } from "../../lib/toasts";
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

const STEPS: Record<CloneProgress["step"], string> = { downloading: "Downloading", unpacking: "Unpacking", writing: "Writing files" };
const stepText = (progress?: CloneProgress) => progress ? `${STEPS[progress.step]} ${progress.percent}%` : "Connecting…";

export function CloneRepositoryDialog({
  onClose,
  source = "git-url",
  address = "",
}: {
  onClose: () => void;
  /** Which row of the source picker opened it, for the copy and the example. */
  source?: "git-url" | "github";
  /** Typed already, where the dialog was asked for. */
  address?: string;
}) {
  const { api, cloneRepository, setProjectId } = useWorkspace();
  const toasts = useToasts();
  const [url, setUrl] = useState(address);
  const [name, setName] = useState("");
  const [parentDirectory, setParentDirectory] = useState(lastDestination);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<CloneProgress>();
  const [stopping, setStopping] = useState(false);
  const running = useRef<{ id: string; behind: () => void } | undefined>(undefined);
  const open = useRef(true);
  /* Closing the dialog leaves the clone running, so a notice takes over what it showed. */
  useEffect(() => { open.current = true; return () => { open.current = false; running.current?.behind(); }; }, []);
  const [error, setError] = useState<string>();
  const dialog = useRef<HTMLFormElement>(null);
  /* A stalled network must not hold the window: the clone goes on without the dialog, and the workspace reports how it ends. */
  useModalFocus(dialog, true, onClose, "input");
  const remote = normalizeCloneUrl(url);
  const folder = remote ? cloneTargetName(remote, name) : undefined;
  const shownParent = formatProjectRoot(parentDirectory, { home: window.capsule?.homeDir });
  const creates = folder && parentDirectory ? `${shownParent.replace(/[\\/]+$/u, "")}${shownParent.includes("\\") ? "\\" : "/"}${folder}` : undefined;

  const cancel = (id: string) => api.cancelClone(id).catch((caught: unknown) => setError(formatUserError(caught)));
  async function start(address: string, target: string) {
    const id = crypto.randomUUID();
    let latest: CloneProgress | undefined, cancelled = false;
    const stop = () => { cancelled = true; void cancel(id); };
    const behind = () => toasts.show({ key: `clone:${id}`, tone: "info", timeoutMs: 0, title: `Cloning ${target}`, detail: stepText(latest), action: { label: "Cancel", run: stop } });
    running.current = { id, behind };
    const off = api.on("state", (payload) => {
      const event = payload as { command?: string; id?: string } & CloneProgress;
      if (event.command !== "clone-progress" || event.id !== id) return;
      latest = { step: event.step, percent: event.percent };
      if (open.current) setProgress(latest); else if (!cancelled) behind();
    });
    setBusy(true); setError(undefined); setProgress(undefined); setStopping(false);
    try {
      const created = await cloneRepository({ id, url: address, parentDirectory, ...(name.trim() ? { name: name.trim() } : {}) }, () => open.current);
      try { localStorage.setItem(DESTINATION_KEY, parentDirectory); } catch { /* Only a convenience. */ }
      running.current = undefined;
      if (open.current) onClose();
      else toasts.show({ key: `clone:${id}`, tone: "success", title: `Cloned ${target}`, action: { label: "Open", run: () => setProjectId(created.id) } });
    } catch (caught) {
      running.current = undefined;
      if (open.current) setError(formatUserError(caught));
      else toasts.show({ key: `clone:${id}`, tone: cancelled ? "info" : "error", title: cancelled ? `Stopped cloning ${target}` : `Could not clone ${target}`, detail: formatUserError(caught) });
    } finally { off(); setBusy(false); }
  }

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
          void start(remote, folder ?? remote);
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
            onClick={onClose}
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
        {busy ? <p className="clone-progress faint" role="status">
          <progress max={100} value={progress?.percent} aria-label="Clone progress" />
          <span>{stopping ? "Stopping…" : stepText(progress)}</span>
        </p> : null}
        <div className="actions">
          {busy ? <button className="ghost" type="button" disabled={stopping} onClick={() => { setStopping(true); if (running.current) void cancel(running.current.id); }}>Cancel clone</button> : null}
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

