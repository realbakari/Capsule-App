import type { TouchedFile } from "../../lib/activity";
import { useState } from "react";
import { ChevronRightIcon } from "../shell/icons";
import { useSavedDiffPreview, type SavedPatchReader } from "./SavedDiffPreview";

const COLLAPSED_LIMIT = 5;

/**
 * The outcome of a turn that touched the tree: which files moved and by how
 * much — not the contents. The owning turn can expand its saved diff below
 * this summary without consulting the current working tree.
 */
/*
 * A path is read basename-first: `workspace.tsx` is the answer, and the
 * directory is context. Splitting them lets the directory dim and truncate
 * while the filename stays legible.
 */
function splitPath(path: string): { dir: string; name: string } {
  const index = path.lastIndexOf("/");
  return index < 0
    ? { dir: "", name: path }
    : { dir: path.slice(0, index + 1), name: path.slice(index + 1) };
}

/*
 * A saved turn's outcome. Its owner supplies both data and actions, so this
 * card cannot silently select another run or discard today's working tree.
 */
export function ChangedFilesCard({ files, patch, loadPatch, filesTruncated, diffOpen, onOpenDiff, onRestore }: {
  files: TouchedFile[];
  patch?: string;
  loadPatch?: SavedPatchReader;
  filesTruncated?: boolean;
  diffOpen?: boolean;
  onOpenDiff?: (path?: string) => void;
  onRestore?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { triggerProps, preview, close } = useSavedDiffPreview(patch, onOpenDiff, loadPatch);
  if (files.length === 0) return null;
  const shown = expanded ? files : files.slice(0, COLLAPSED_LIMIT);
  const hidden = files.length - shown.length;
  const FileControl = onOpenDiff ? "button" : "div";

  /*
   * Totals for the files listed here, not for the working tree.
   *
   * The header read git.added and git.removed — every uncommitted change in
   * the project, including files this turn never touched — while the rows
   * below it were the turn's. The two disagreed in plain sight: a header
   * saying "+17 −0" above rows summing to −74, and an untracked file nobody
   * had mentioned contributing the 17.
   */
  const totals = files.reduce(
    (sum, file) => ({
      added: sum.added + (file.added ?? 0),
      removed: sum.removed + (file.removed ?? 0),
      counted: sum.counted || file.added !== undefined || file.removed !== undefined,
    }),
    { added: 0, removed: 0, counted: false },
  );

  return (
    <div className="changed-files">
      {/*
        * "Since", not "by".
        *
        * This is measured from the previous turn's checkpoint to this one's,
        * so it holds every change the project saw in between — including the
        * ones the person made in a terminal while the agent was idle. A turn
        * that committed two files was headed "16 files changed" because four
        * commits had been made outside the app in between. The measurement is
        * worth keeping; the claim that the agent made it was not.
        */}
      <details onToggle={event => { if (!event.currentTarget.open) close(); }}>
        <summary className="changed-files-head" title="Changes since the previous turn, including edits made outside the agent">
          <ChevronRightIcon size={14} aria-hidden />
          <span className="changed-files-count">
            {filesTruncated ? "Showing " : ""}{files.length} {files.length === 1 ? "file" : "files"} changed
            <span className="changed-files-scope"> since the previous turn</span>
          </span>
          {/* Binary files carry no line stats, so the totals can be absent even
              when files did change. Showing nothing beats showing a fake 0. */}
          {totals.counted && (
            <span className="diffstat">
              {totals.added ? <span className="added">+{totals.added}</span> : null}
              {totals.removed ? <span className="removed">−{totals.removed}</span> : null}
            </span>
          )}
        </summary>
        <ul className="changed-files-list">
          {shown.map((file) => (
            <li key={file.path}>
              <FileControl className="changed-file-row" {...triggerProps(file)} onClick={() => { close(); onOpenDiff?.(file.path); }}
                aria-label={`${file.path} — ${file.action}${onOpenDiff ? ". Preview saved changes" : ""}`} title={onOpenDiff ? undefined : `${file.path} — ${file.action}`}>
                <span className={`change-code ${file.action}`} aria-hidden>
                  {file.action === "created" ? "+" : file.action === "deleted" ? "−" : "M"}
                </span>
                <span className="change-path">
                  <span className="change-dir">{splitPath(file.path).dir}</span>
                  <span className="change-name">{splitPath(file.path).name}</span>
                </span>
                {typeof file.added === "number" && (
                  <span className="diffstat">
                    {file.added ? <span className="added">+{file.added}</span> : null}
                    {file.removed ? <span className="removed">−{file.removed}</span> : null}
                  </span>
                )}
              </FileControl>
            </li>
          ))}
        </ul>
        {preview}
        {/*
          * One footer, not two. "Show 6 more" and "Restore this turn" were
          * stacked full-width bars below the list — two rows of chrome under
          * five rows of content, and the reader's next move buried under the
          * destructive one.
          */}
        {(hidden > 0 || expanded || onRestore) && (
          <div className="changed-files-actions">
            {hidden > 0 ? (
              <button className="ghost" type="button" onClick={() => setExpanded(true)}>
                Show {hidden} more
              </button>
            ) : expanded && files.length > COLLAPSED_LIMIT ? (
              <button className="ghost" type="button" onClick={() => setExpanded(false)}>
                Show less
              </button>
            ) : (
              <span />
            )}
            {onRestore && (
              <button
                type="button"
                className="ghost"
                onClick={onRestore}
                title="Choose what to restore from this turn, and compare first"
              >
                Restore this turn…
              </button>
            )}
          </div>
        )}
      </details>
      {onOpenDiff && !diffOpen && <button type="button" className="changed-files-diff" onClick={() => { close(); onOpenDiff(); }}
        title="View the saved diff for this turn">View diff</button>}
    </div>
  );
}
