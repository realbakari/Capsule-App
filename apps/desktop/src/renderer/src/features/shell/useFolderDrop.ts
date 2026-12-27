import { useEffect, useState, type DragEvent } from "react";
import { formatUserError } from "../../lib/errors";
import { useToasts } from "../../lib/toasts";
import { projectForFolder } from "../../lib/paths";
import { useWorkspace } from "../../lib/workspace";
import "./folder-drop.css";

const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

/** Only a drag from outside the app carrying files; a row being reordered is not one. */
function carriesFiles(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes("Files");
}

/** The conversation whose row the pointer is on. */
function threadUnder(event: DragEvent): string | undefined {
  return event.target instanceof Element ? event.target.closest<HTMLElement>("[data-thread-item]")?.dataset.threadId : undefined;
}

/**
 * Drop folders from Finder on the sidebar to add them as projects. A folder
 * that already is a project is opened instead of added twice. Files dropped on
 * a conversation open it and join its message, unsent; beside the
 * conversations they are refused with a reason, since a project is a folder. The desktop only: a
 * paired browser cannot read paths from its own disk into this Mac.
 */
export function useFolderDrop() {
  const { api, projects, sessions, sessionId, attachFiles, setProjectId, setView, refresh } = useWorkspace();
  const { show } = useToasts();
  const [over, setOver] = useState<{ threadId?: string }>();
  const enabled = api.isDesktop !== false;
  /* Files wait here until their conversation is the open one, since attaching is always to that one. */
  const [bound, setBound] = useState<{ threadId: string; paths: string[] }>();
  useEffect(() => {
    if (!bound || bound.threadId !== sessionId) return;
    setBound(undefined);
    void attachFiles(bound.paths);
  }, [bound, sessionId, attachFiles]);

  function give(threadId: string, paths: string[]) {
    const thread = sessions.find((item) => item.id === threadId);
    if (!thread) return false;
    setProjectId(thread.projectId, thread.id);
    setView("chat");
    setBound({ threadId, paths });
    return true;
  }

  async function add(paths: string[], skipped: number, open: boolean) {
    let opened: string | undefined;
    for (const directory of paths) {
      const existing = projectForFolder(projects, directory);
      if (existing) { opened = existing.id; continue; }
      try {
        const created = await api.createProject({ name: baseName(directory), workingDirectory: directory });
        opened = created.id;
        show({ key: `folder:${directory}`, tone: "success", title: `Added “${baseName(directory)}”` });
      } catch (error) {
        show({ key: `folder:${directory}`, tone: "error", title: `Could not add “${baseName(directory)}”`, detail: formatUserError(error) });
      }
    }
    if (skipped > 0) show({ key: "folder-drop", tone: "info", title: skipped === 1 ? "A file was not added" : `${skipped} files were not added`, detail: "Drop it on a conversation to attach it, or drop a folder to add a project." });
    await refresh();
    if (open && opened) { setProjectId(opened); setView("chat"); }
  }

  if (!enabled) return { over: false, threadId: undefined, handlers: {} };
  return {
    over: Boolean(over),
    threadId: over?.threadId,
    handlers: {
      onDragEnter: (event: DragEvent) => { if (carriesFiles(event)) event.preventDefault(); },
      onDragOver: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        const threadId = threadUnder(event);
        if (!over || over.threadId !== threadId) setOver({ threadId });
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(undefined);
      },
      onDrop: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setOver(undefined);
        const folders: string[] = [];
        const files: string[] = [];
        let skipped = 0;
        for (const item of Array.from(event.dataTransfer.items)) {
          const file = item.getAsFile();
          if (!file) continue;
          const path = api.getPathForFile(file);
          if (path && item.webkitGetAsEntry()?.isDirectory) folders.push(path);
          else if (path) files.push(path);
          else skipped++;
        }
        const threadId = threadUnder(event);
        const given = Boolean(threadId && files.length && give(threadId, files));
        if (folders.length || !given || skipped) void add(folders, skipped + (given ? 0 : files.length), !given);
      },
    },
  };
}
