import { useEffect, useRef, useState } from "react";
import type { ProjectAction } from "@capsule/shared";
import { isSharedAction, PROJECT_FILE_NAME } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { usePrimaryAction } from "../../lib/project-actions";
import { ChevronDownIcon, PencilIcon, PlayIcon, PlusIcon, TerminalIcon } from "./icons";
import { DetailRow } from "./DetailRow";
import { HeaderPopover } from "./HeaderPopover";
import { ProjectActionDialog, useProjectActionEdits } from "./ProjectActionDialog";

/**
 * A split button: the action this project ran last, one click away, and the
 * full list behind the chevron. Actions run in the terminal dock, where their
 * output is live and Control-C stops them.
 */
export function ProjectActionsControl({ onRun }: { onRun?: () => void }) {
  const { project, session, settings, runProjectAction } = useWorkspace();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectAction>();

  const actions = project?.actions ?? [];
  const primary = usePrimaryAction(project?.id, actions);
  const { save, remove } = useProjectActionEdits(actions);
  const blocked = settings?.sandbox === "strict" ? "Strict sandbox blocks terminal commands." : undefined;

  // Switching project or thread closes the menu and drops anything half-typed
  // in it, rather than carrying it into a place it does not belong.
  useEffect(() => {
    setOpen(false);
    setEditing(undefined);
  }, [project?.id, session?.id]);

  function edit(action?: ProjectAction) {
    setEditing(action ?? { id: "", name: "", command: "" });
  }

  function run(action: ProjectAction) {
    setOpen(false);
    runProjectAction(action);
    onRun?.();
  }

  if (!project?.workingDirectory) return null;

  const dialog = editing ? (
    <ProjectActionDialog
      action={editing}
      onSave={save}
      onDelete={editing.id ? () => { setEditing(undefined); remove(editing); } : undefined}
      onClose={() => setEditing((current) => current === editing ? undefined : current)}
    />
  ) : null;

  if (!primary) {
    return (
      <DetailRow label="Run"><div className="session-details-anchor project-actions-control">
        <button type="button" className="session-details-action" onClick={() => edit()}>
          <span className="detail-text">Add project action</span>
          <PlusIcon size={12} />
        </button>
        {dialog}
      </div></DetailRow>
    );
  }

  return (
    <DetailRow label="Run"><div className="session-details-anchor project-actions-control" ref={root}>
      <div className="project-action-split">
        <button type="button" className="session-details-action" aria-label={`Run ${primary.name}`} disabled={Boolean(blocked)} title={blocked ?? primary.command} onClick={() => run(primary)}>
          <span className="detail-text">{primary.name}</span>
          <PlayIcon size={12} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="All project actions"
          title="All project actions"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDownIcon size={12} />
        </button>
      </div>
      {open ? (
        <HeaderPopover
          anchor={root}
          label="Project actions"
          className="project-actions-menu"
          onClose={() => setOpen(false)}
        >
          {blocked ? <p className="faint project-actions-empty">{blocked}</p> : null}
          {actions.map((action) => (
            <div className="project-action-row" key={action.id}>
              <button type="button" className="project-action-run" disabled={Boolean(blocked)} onClick={() => run(action)}>
                <TerminalIcon size={12} />
                <span>
                  <b>{action.name}</b>
                  <small>{action.command}</small>
                </span>
              </button>
              {isSharedAction(action) ? <span className="chip-static" title={`Declared in ${PROJECT_FILE_NAME}`}>shared</span> : (
                <button type="button" className="icon-btn" aria-label={`Edit ${action.name}`} title="Edit action" onClick={() => edit(action)}>
                  <PencilIcon size={14} />
                </button>
              )}
            </div>
          ))}
          <button type="button" onClick={() => edit()}>
            <PlusIcon size={12} /> New action…
          </button>
        </HeaderPopover>
      ) : null}
      {dialog}
    </div></DetailRow>
  );
}
