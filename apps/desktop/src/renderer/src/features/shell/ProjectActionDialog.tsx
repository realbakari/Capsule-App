import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProjectAction } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useModalFocus } from "../../lib/modal-focus";
import { useWorkspace } from "../../lib/workspace";
import { Switch } from "../settings/controls";
import { XIcon } from "./icons";
import "./project-actions.css";

function withScheme(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const hasScheme = /^[a-z][a-z\d+.-]*:/iu.test(trimmed);
  const hostAndPort = /^[^/:?#]+:\d+(?:[/?#]|$)/u.test(trimmed);
  return hasScheme && !hostAndPort ? trimmed : `http://${trimmed}`;
}

/** Saves one of the open project's `actions`, or deletes it once that is confirmed. */
export function useProjectActionEdits(actions: readonly ProjectAction[]) {
  const { saveProjectActions, setConfirm } = useWorkspace();
  return {
    save: (next: ProjectAction) => saveProjectActions(actions.some((item) => item.id === next.id)
      ? actions.map((item) => (item.id === next.id ? next : item))
      : [...actions, next]),
    remove: (action: ProjectAction) => setConfirm({
      title: `Delete “${action.name}”?`,
      detail: "The saved command is removed from this project. Files are not changed.",
      confirmLabel: "Delete action",
      danger: true,
      onConfirm: () => {
        setConfirm(undefined);
        void saveProjectActions(actions.filter((item) => item.id !== action.id));
      },
    }),
  };
}

/**
 * The editor for one project action, used by Conversation details and the project
 * screen. A modal rather than a panel inside the menu: the form is a task of
 * its own, and a menu that reflows into a form loses the list behind it.
 */
export function ProjectActionDialog({
  action,
  onSave,
  onDelete,
  onClose,
}: {
  action: ProjectAction;
  onSave: (next: ProjectAction) => Promise<{ saved: true } | { saved: false; error: string }>;
  /** Absent for a new action, and where the list has its own Delete. */
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(action.name);
  const [command, setCommand] = useState(action.command);
  const [url, setUrl] = useState(action.previewUrl ?? "");
  const [runOnWorktreeCreate, setRunOnWorktreeCreate] = useState(
    Boolean(action.runOnWorktreeCreate),
  );
  const [waitBeforeFirstTurn, setWaitBeforeFirstTurn] = useState(Boolean(action.waitBeforeFirstTurn));
  // An action with a preview URL opened it before this was a choice, so an
  // action that has never been told otherwise keeps doing that.
  const [openPreview, setOpenPreview] = useState(action.openPreview !== false);
  const [check, setCheck] = useState(Boolean(action.check));
  const [checkAfterTurn, setCheckAfterTurn] = useState(Boolean(action.checkAfterTurn));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const pending = useRef(false);
  const savedId = useRef(action.id);

  const dialog = useRef<HTMLFormElement>(null);
  const close = () => { if (!pending.current) onClose(); };
  useModalFocus(dialog, true, close, "input");

  const previewUrl = withScheme(url);

  async function save() {
    if (pending.current || !name.trim() || !command.trim()) return;
    if (previewUrl) {
      try {
        const parsed = new URL(previewUrl);
        if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) throw new Error();
      } catch {
        setError("Enter a valid HTTP or HTTPS preview URL without a username or password.");
        return;
      }
    }
    pending.current = true; setSaving(true); setError(undefined);
    try {
      savedId.current ||= `action-${crypto.randomUUID()}`;
      const result = await onSave({
        id: savedId.current,
        name: name.trim(), command: command.trim(),
        ...(previewUrl ? { previewUrl } : {}),
        ...(runOnWorktreeCreate ? { runOnWorktreeCreate: true, ...(waitBeforeFirstTurn ? { waitBeforeFirstTurn: true } : {}) } : {}),
        ...(previewUrl && !openPreview ? { openPreview: false } : {}),
        ...(check ? { check: true, ...(checkAfterTurn ? { checkAfterTurn: true } : {}) } : {}),
      });
      if (result.saved) onClose();
      else setError(result.error);
    } catch (cause) {
      setError(formatUserError(cause));
    } finally {
      pending.current = false; setSaving(false);
    }
  }

  return createPortal(
    <div className="palette-backdrop center" onClick={close}>
      <form
        ref={dialog}
        tabIndex={-1}
        className="dialog project-action-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={action.id ? "Edit action" : "Add action"}
        aria-busy={saving}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="dialog-header">
          <div>
            <h3>{action.id ? "Edit Action" : "Add Action"}</h3>
            <p>A command this project can run from Conversation details, the command palette or a shortcut.</p>
          </div>
          <button type="button" className="dialog-close" aria-label="Close" disabled={saving} onClick={onClose}>
            <XIcon size={14} />
          </button>
        </div>
        <fieldset className="project-action-fields" disabled={saving}>
        <label>
          <span>Name</span>
          <input
            type="text"
            value={name}
            maxLength={60}
            required
            onChange={(event) => setName(event.target.value)}
            placeholder="Test or Dev server"
          />
        </label>
        <label>
          <span>Command</span>
          {/* A textarea: a build command with flags does not fit one line, and
              a single-line input hides its own end. */}
          <textarea
            className="field"
            rows={2}
            value={command}
            maxLength={2000}
            required
            onChange={(event) => setCommand(event.target.value)}
            placeholder="bun test or pnpm dev"
          />
        </label>
        <label>
          <span>
            Preview URL <small>optional</small>
          </span>
          <input
            type="text"
            value={url}
            maxLength={500}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="http://localhost:5173"
          />
          <span className="field-hint">Open this URL in the in-app preview when this action runs.</span>
        </label>
        <div className="setting">
          <div className="setting-copy">
            <div>Run automatically on worktree creation</div>
            <p>A fresh checkout has no dependencies installed. Runs once when created.</p>
          </div>
          <div className="setting-control">
            <Switch
              checked={runOnWorktreeCreate}
              onChange={setRunOnWorktreeCreate}
              label="Run automatically on worktree creation"
            />
          </div>
        </div>
        {runOnWorktreeCreate ? (
          <div className="setting">
            <div className="setting-copy">
              <div>Wait for this before the first message</div>
              <p>The agent starts once this has finished. Leave it off for a command that keeps running, such as a server.</p>
            </div>
            <div className="setting-control">
              <Switch checked={waitBeforeFirstTurn} onChange={setWaitBeforeFirstTurn} label="Wait for this before the first message" />
            </div>
          </div>
        ) : null}
        <div className="setting">
          <div className="setting-copy">
            <div>Use as the project's check</div>
            <p>Review and each turn offer to run it, and @diagnostics attaches what fails.</p>
          </div>
          <div className="setting-control">
            <Switch checked={check} onChange={setCheck} label="Use as the project's check" />
          </div>
        </div>
        {check ? (
          <div className="setting">
            <div className="setting-copy">
              <div>Run it after each turn that changes files</div>
              <p>If it fails, the agent gets the output and tries again, up to three times. Then it is left to you.</p>
            </div>
            <div className="setting-control">
              <Switch checked={checkAfterTurn} onChange={setCheckAfterTurn} label="Run it after each turn that changes files" />
            </div>
          </div>
        ) : null}
        {previewUrl ? (
          <div className="setting">
            <div className="setting-copy">
              <div>Open preview automatically when this action runs</div>
              <p>Shows {previewUrl} in Capsule&rsquo;s browser panel when the action runs.</p>
            </div>
            <div className="setting-control">
              <Switch
                checked={openPreview}
                onChange={setOpenPreview}
                label="Open preview automatically when this action runs"
              />
            </div>
          </div>
        ) : null}
        </fieldset>
        {error && <p className="project-action-error" role="alert">{error}</p>}
        <div className="actions">
          {onDelete ? <button className="danger project-action-delete" type="button" disabled={saving} onClick={onDelete}>Delete action…</button> : null}
          <button className="ghost" type="button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button className="send" type="submit" disabled={saving || !name.trim() || !command.trim()}>
            {saving ? "Saving…" : action.id ? "Save changes" : "Save action"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
