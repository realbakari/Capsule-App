import { useCallback, useMemo, useState } from "react";
import { useWorkspace } from "../../lib/workspace";
import { showNativeContextMenu } from "../../lib/bridge";
import { ActionMenu } from "../shell/ActionMenu";
import { MarkdownBody } from "./MarkdownBody";
import type { LoadImage } from "./MarkdownImage";
import { linkMenuItems, openInSystemBrowser, runLinkAction } from "./link-actions";
import { requestTerminalCommand } from "../../lib/terminal-requests";
import type { ActionMenuItem } from "../../lib/action-menu";
import { useFileRowActions } from "../shell/useFileRowActions";
import { isFileRowAction, type FileRow } from "../shell/file-row-actions";
import { splitPathAndPosition, toWorkspaceRelative } from "../../lib/paths";

/**
 * Workspace actions stay outside the pure renderer used by review and
 * previews. `threadImages` reads a reply's local images from the thread's folder.
 *
 * A web link opens in the browser panel; Option-click and the link's menu
 * reach the system browser. A paired device has no browser panel, so there a
 * link opens in a new tab of that device's browser.
 */
export function MessageBody({ content, githubBaseUrl, threadImages = false, asTyped, streaming, onChoose }: { content: string; githubBaseUrl?: string; threadImages?: boolean; /** The person's own message. */ asTyped?: boolean; /** The agent is still writing it. */ streaming?: boolean; /** Answer with one of the options in it. */ onChoose?: (name: string) => void }) {
  const { api, projectId, project, session, openFile, setBrowserUrl, setInspectorOpen, setInspectorTab, setNotice, setTerminalOpen } = useWorkspace();
  const root = session?.workingDirectory ?? project?.workingDirectory;
  const loadImage = useMemo<LoadImage | undefined>(() => threadImages && projectId && root ? async (path) => {
    const preview = await api.previewFile(projectId, path, root);
    if (preview.kind !== "image" || !preview.dataUrl) throw new Error(preview.detail ?? "Not an image Capsule can show.");
    return preview.dataUrl;
  } : undefined, [api, projectId, root, threadImages]);
  /* The browser panel is the desktop app's; whether there is one is read when a link is used. */
  const openLink = useCallback((href: string) => {
    if (api.isDesktop === false) { openInSystemBrowser(href); return; }
    setBrowserUrl(href);
    setInspectorTab("browser");
    setInspectorOpen(true);
  }, [api, setBrowserUrl, setInspectorOpen, setInspectorTab]);
  const run = useCallback((action: string, href: string) => {
    void runLinkAction(action, href, openLink).catch(() => setNotice("Couldn’t copy the link."));
  }, [openLink, setNotice]);
  /* Terminal input is a write channel no paired device holds, so the control is drawn only on the computer. */
  const typeCommand = useCallback((command: string) => { requestTerminalCommand({ kind: "type", command }); setTerminalOpen(true); }, [setTerminalOpen]);
  const fileActions = useFileRowActions(openFile);
  const [fileMenu, setFileMenu] = useState<{ row: FileRow; point: { x: number; y: number }; items: ActionMenuItem[] }>();
  const onFileMenu = useMemo(() => root ? (path: string, point: { x: number; y: number }) => {
    const relative = toWorkspaceRelative(path, root);
    // A file outside the conversation's folder is only named by the reply; none of these reach it.
    const row: FileRow | undefined = /^(\/|[A-Za-z]:|~|\.\.)/.test(splitPathAndPosition(path).path) && !path.replaceAll("\\", "/").startsWith(`${root.replaceAll("\\", "/").replace(/\/$/, "")}/`)
      ? undefined : { root, path: relative, kind: "file" };
    if (!row) return;
    const items = fileActions.items(row.kind);
    void showNativeContextMenu(items, point).then((picked) => {
      if (picked === "unavailable") setFileMenu({ row, point, items });
      else if (picked && isFileRowAction(picked)) fileActions.run(picked, row);
    });
  } : undefined, [fileActions, root]);
  const [menu, setMenu] = useState<{ href: string; point: { x: number; y: number }; items: ActionMenuItem[] }>();
  const onLinkMenu = useCallback((href: string, point: { x: number; y: number }) => {
    const items = linkMenuItems(api.isDesktop !== false);
    void showNativeContextMenu(items, point).then((picked) => {
      if (picked === "unavailable") setMenu({ href, point, items });
      else if (picked) run(picked, href);
    });
  }, [api, run]);
  return <>
    <MarkdownBody
      content={content}
      githubBaseUrl={githubBaseUrl}
      asTyped={asTyped}
      streaming={streaming}
      onOpenFile={openFile}
      loadImage={loadImage}
      onOpenLink={openLink}
      onLinkMenu={onLinkMenu}
      onFileMenu={onFileMenu}
      onChoose={onChoose}
      onTypeCommand={api.isDesktop === true ? typeCommand : undefined}
    />
    {menu && <ActionMenu items={menu.items} point={menu.point} onClose={() => setMenu(undefined)}
      onSelect={(action) => { setMenu(undefined); run(action, menu.href); }} />}
    {fileMenu && <ActionMenu items={fileMenu.items} point={fileMenu.point} onClose={() => setFileMenu(undefined)}
      onSelect={(action) => { setFileMenu(undefined); if (isFileRowAction(action)) fileActions.run(action, fileMenu.row); }} />}
  </>;
}
