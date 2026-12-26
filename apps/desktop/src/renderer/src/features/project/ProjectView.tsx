import { useEffect, useMemo, useState } from "react";
import type { ProjectAction, WorkspaceMode } from "@capsule/shared";
import { ProjectInstructions } from "./ProjectInstructions";
import { ProjectMemory } from "../memory/ProjectMemory";
import { isSharedAction, PROJECT_FILE_NAME } from "@capsule/shared";

import { useWorkspace } from "../../lib/workspace";
import { formatUserError } from "../../lib/errors";
import { revealLabel } from "../shell/file-row-actions";
import { formatProjectRoot } from "../../lib/paths";
import { useScopedState } from "../../lib/scoped-state";
import { AgentGlyph } from "../shell/AgentGlyph";
import { ProjectMark } from "../shell/ProjectMark";
import { MenuSelect } from "../shell/MenuSelect";
import { WorktreeBasePicker } from "../worktree-base/WorktreeBasePicker";
import { SettingRow } from "../settings/controls";
import { ProjectActionDialog } from "../shell/ProjectActionDialog";
import { CopyIcon, FolderIcon, PlusIcon, TerminalIcon, TrashIcon } from "../shell/icons";
import { fromProjectFile } from "../../lib/config-view";

/**
 * Everything that belongs to one project, in one place.
 *
 * These settings existed already and were spread across five surfaces: the
 * name in a context menu, the icon in a global list of every project, the
 * folder on the Harnesses screen, the actions in a top-bar dropdown. Nothing
 * told you a project had settings at all.
 */
export function ProjectView() {
  const {
    project,
    projects,
    projectId,
    agents,
    harnesses,
    sessions,
    config,
    projectSettings,
    api,
    refresh,
    setNotice,
    renameProject,
    deleteProject,
    saveProjectActions,
    addProjectFolder,
    removeProjectFolder,
    makePrimaryFolder,
    pickProjectDirectory,
    openPath,
    setConfirm,
  } = useWorkspace();
  const [name, setName] = useState(project?.name ?? "");
  const projectScope = useMemo(() => ({}), [projectId]);
  const [editing, setEditing] = useScopedState<ProjectAction | undefined>(projectScope, undefined);

  useEffect(() => {
    setName(project?.name ?? "");
  }, [project?.id, project?.name]);

  if (!project) {
    return (
      <section className="panel">
        <div className="panel-inner">
          <p className="muted">Select a project to see its settings.</p>
        </div>
      </section>
    );
  }

  const isInbox = project.name === "Inbox";
  const actions = project.actions ?? [];
  const extras = project.extraFolders ?? [];
  const threadCount = sessions.filter((item) => item.projectId === project.id).length;
  const agentName = agents.find((item) => item.id === project.defaultAgentId)?.name;

  async function patch(input: Parameters<typeof api.updateProject>[1]) {
    try {
      await api.updateProject(project!.id, input);
    } catch (error) {
      setNotice(`Could not change this project. ${formatUserError(error)}`);
      return;
    }
    await refresh();
  }

  /* The field shows the saved name again whenever the new one was empty or refused. */
  async function commitName() {
    if (name.trim() === project!.name || !(await renameProject(project!.id, name))) setName(project!.name);
  }

  async function saveAction(next: ProjectAction) {
    const updated = actions.some((item) => item.id === next.id)
      ? actions.map((item) => (item.id === next.id ? next : item))
      : [...actions, next];
    return saveProjectActions(updated);
  }

  return (
    <section className="panel">
      <div className="panel-inner settings-page">
        <div className="settings-body">
        <div className="panel-header project-page-header">
          <h2>{project.name}</h2>
          <p>
            {formatProjectRoot(project.workingDirectory, {
              home: window.capsule.homeDir,
              fallback: "No folder attached",
            })}
            {threadCount > 0 ? ` · ${threadCount} conversation${threadCount === 1 ? "" : "s"}` : ""}
          </p>
        </div>

        <div className="card">
          <h3>Project</h3>
          <SettingRow label="Name" hint="What this project is called in the sidebar and in search.">
            <input
              type="text"
              aria-label="Project name"
              value={name}
              disabled={isInbox}
              onChange={(event) => setName(event.target.value)}
              onBlur={() => void commitName()}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
          </SettingRow>
          <SettingRow
            label="Icon"
            hint={project.iconPath ? project.iconPath : "Taken from the folder when it has one."}
          >
            <div className="actions">
              <span className="project-settings-icon">
                <ProjectMark name={project.name} image={project.iconDataUrl} />
              </span>
              <button
                className="chip"
                type="button"
                onClick={() => {
                  void (async () => {
                    const paths = (await api.pickFiles()) as string[] | undefined;
                    const iconPath = paths?.[0];
                    if (iconPath) await patch({ iconPath });
                  })();
                }}
              >
                Choose image
              </button>
              {project.iconPath ? (
                <button className="ghost" type="button" onClick={() => void patch({ iconPath: null })}>
                  Automatic
                </button>
              ) : null}
            </div>
          </SettingRow>
        </div>

        <div className="card">
          <h3>New conversations</h3>
          <SettingRow
            label="Agent"
            hint={
              project.defaultAgentId
                ? "Conversations started here open with this agent."
                : "Following the app default. Pick one to pin it to this project."
            }
          >
            <div className="actions">
              <MenuSelect
                ariaLabel="Default agent"
                placeholder="App default"
                icon={
                  project.defaultAgentId && agentName ? (
                    <AgentGlyph id={project.defaultAgentId} name={agentName} />
                  ) : undefined
                }
                value={project.defaultAgentId ?? ""}
                options={agents.map((item) => ({
                  id: item.id,
                  label: item.name,
                  detail: harnesses.find((candidate) => candidate.id === item.id)?.description,
                  icon: <AgentGlyph id={item.id} name={item.name} />,
                }))}
                onChange={(id) => void patch({ defaultAgentId: id })}
              />
              {project.defaultAgentId ? (
                <button className="ghost" type="button" onClick={() => void patch({ defaultAgentId: null })}>
                  Reset
                </button>
              ) : null}
            </div>
          </SettingRow>

          {/* The one setting here that had nowhere to live: it was app-wide,
              so a repo you always want isolated and one you never do could not
              both be right. */}
          <SettingRow
            label="Workspace"
            hint={
              project.defaultWorkspaceMode
                ? "Overrides the app default for this project."
                : `Following ${fromProjectFile(config?.project?.provenance.defaultWorkspaceMode) ? "this project's settings file" : "the app default"} (${projectSettings?.defaultWorkspaceMode === "worktree" ? "isolated worktree" : "the project folder"}).`
            }
          >
            <select
              className="field-select"
              aria-label="Workspace"
              value={project.defaultWorkspaceMode ?? ""}
              onChange={(event) =>
                void patch({
                  defaultWorkspaceMode: (event.target.value || null) as WorkspaceMode | null,
                })
              }
            >
              <option value="">App default</option>
              <option value="local">The project folder</option>
              <option value="worktree">An isolated worktree</option>
            </select>
          </SettingRow>
          {project.workingDirectory ? (
            <SettingRow
              label="Worktree base"
              hint={
                project.defaultWorktreeBaseRef
                  ? `New worktree conversations start from ${project.defaultWorktreeBaseRef}. Each one can still pick another before its first message.`
                  : "New worktree conversations start from the remote default branch, or this folder's current commit when there is no remote."
              }
            >
              <WorktreeBasePicker
                projectId={project.id}
                value={project.defaultWorktreeBaseRef ?? ""}
                followDefault
                unavailableReason={api.isDesktop === false ? "Change this on the computer running Capsule." : undefined}
                onChange={(ref) => patch({ defaultWorktreeBaseRef: ref || null })}
              />
            </SettingRow>
          ) : null}
        </div>

        <div className="card">
          <div className="row">
            <div>
              <h3>Folders</h3>
              <p className="muted">
                The first is the working folder: git, AGENTS.md and new conversations use it. The
                rest are readable by the agent and the file tree.
              </p>
            </div>
            {project.workingDirectory ? <button className="chip" type="button" onClick={() => void addProjectFolder(project.id)}>
              <PlusIcon size={12} /> Add folder
            </button> : <button className="chip" type="button" onClick={() => void pickProjectDirectory(project.id)}>
              <PlusIcon size={12} /> Choose folder
            </button>}
          </div>
          {(project.workingDirectory || extras.length > 0) && <ul className="setting-list" aria-label="Folders">{[project.workingDirectory, ...extras].filter(Boolean).map((folder, index) => (
            <li className="project-folder-row" key={folder}>
              <span className="inline-icon mono">
                <FolderIcon size={12} />
                <span className="truncate" title={folder}>{formatProjectRoot(folder, { home: window.capsule.homeDir })}</span>
              </span>
              {index === 0 && extras.length > 0 ? <span className="chip-static">Working folder</span> : null}
              <div className="actions">
                {index === 0 ? <button className="ghost" type="button" onClick={() => void pickProjectDirectory(project.id)}>Change</button> : null}
                <button
                  className="ghost"
                  type="button"
                  title="Copy path"
                  aria-label="Copy path"
                  onClick={() => void navigator.clipboard.writeText(folder!)}
                >
                  <CopyIcon size={12} />
                </button>
                <button className="ghost" type="button" onClick={() => void openPath(folder!)}>
                  {revealLabel(window.capsule.platform)}
                </button>
                {index > 0 ? (
                  <>
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => void makePrimaryFolder(folder!, project.id)}
                    >
                      Make working folder
                    </button>
                    <button
                      className="danger"
                      type="button"
                      onClick={() => void removeProjectFolder(folder!, project.id)}
                    >
                      Remove
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}</ul>}
        </div>

        {project.workingDirectory ? <ProjectInstructions projectId={project.id} /> : null}

        <ProjectMemory projectId={project.id} />

        <div className="card">
          <div className="row">
            <div>
              <h3>Actions</h3>
              <p className="muted">
                Run these from Details. Ones declared in {PROJECT_FILE_NAME} come with the
                repository and are the same for everyone who clones it.
              </p>
            </div>
            <button
              className="chip"
              type="button"
              onClick={() => setEditing({ id: "", name: "", command: "" })}
            >
              <PlusIcon size={12} /> Add action
            </button>
          </div>
          {project.projectFile?.status === "invalid" ? (
            <p className="notice" role="alert">
              {PROJECT_FILE_NAME} is here but cannot be read, so everything it declares is being
              ignored: {project.projectFile.error}
            </p>
          ) : null}
          {actions.length === 0 ? (
            <p className="faint">No actions yet.</p>
          ) : (
            <ul className="setting-list" aria-label="Actions">{actions.map((action) => (
              <li className="project-action-listing" key={action.id}>
                <span className="inline-icon">
                  <TerminalIcon size={12} />
                  <b>{action.name}</b>
                  <code className="mono">{action.command}</code>
                </span>
                <div className="actions">
                  {action.runOnWorktreeCreate ? <span className="chip-static">setup</span> : null}
                  {action.check ? <span className="chip-static" title="@diagnostics runs this">check</span> : null}
                  {action.previewUrl ? <span className="chip-static">preview</span> : null}
                  {/* A shared action is edited by editing the file, not here:
                      saving it locally would fork it from the repository
                      without saying so. */}
                  {isSharedAction(action) ? (
                    <span className="chip-static" title={`Declared in ${PROJECT_FILE_NAME}`}>
                      shared
                    </span>
                  ) : (
                    <button className="ghost" type="button" onClick={() => setEditing(action)}>
                      Edit
                    </button>
                  )}
                  <button
                    className="danger"
                    type="button"
                    disabled={isSharedAction(action)}
                    title={
                      isSharedAction(action)
                        ? `Remove it from ${PROJECT_FILE_NAME} instead`
                        : undefined
                    }
                    onClick={() =>
                      setConfirm({
                        title: `Delete “${action.name}”?`,
                        detail: "The saved command is removed from this project. Files are not changed.",
                        confirmLabel: "Delete action",
                        danger: true,
                        onConfirm: () => {
                          setConfirm(undefined);
                          void saveProjectActions(actions.filter((item) => item.id !== action.id));
                        },
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}</ul>
          )}
        </div>

        {!isInbox && (
          <div className="card">
            <h3>Delete</h3>
            <SettingRow
              label="Delete this project"
              hint="Its conversations, memory, runs and artifacts go with it. The folder on disk is untouched."
            >
              <button
                className="danger"
                type="button"
                onClick={() => deleteProject(project.id)}
              >
                <TrashIcon size={12} /> Delete project
              </button>
            </SettingRow>
          </div>
        )}
        </div>
      </div>

      {editing ? (
        <ProjectActionDialog
          action={editing}
          onSave={saveAction}
          onClose={() => setEditing((current) => current === editing ? undefined : current)}
        />
      ) : null}
    </section>
  );
}
