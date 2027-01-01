import { useState } from "react";
import { shortName, type MessageAttachment } from "@capsule/shared";
import { pictureFileAsPng } from "../../lib/picture-export";
import { useWorkspace } from "../../lib/workspace";
import { FileIcon, XIcon } from "../shell/icons";

/*
 * Files put with an answer to an agent or a message in a channel: picked,
 * pasted or dropped. The conversation's own message box does more, such as
 * moving a file to a draft that was left, and keeps its own code for it.
 */

/** Takes the files once they are checked, or throws why they cannot be added. */
type Add = (files: MessageAttachment[]) => void;

export function useAttaching(failed: (error: unknown) => void) {
  const { api } = useWorkspace();
  const [preparing, setPreparing] = useState(0);
  async function attach(paths: () => Promise<string[] | undefined>, add: Add) {
    setPreparing((count) => count + 1);
    try {
      const chosen = [...new Set(await paths() ?? [])];
      if (chosen.length) add(await api.validateAttachments(chosen.map((path) => ({ name: path.split(/[\\/]/).pop() || path, path }))) as MessageAttachment[]);
    } catch (error) { failed(error); }
    finally { setPreparing((count) => count - 1); }
  }
  return {
    preparing: preparing > 0,
    pick: (add: Add) => void attach(() => api.pickFiles() as Promise<string[] | undefined>, add),
    /** Files and pictures from a paste or a drop. False when there is only text, which is left to the field. */
    take: (data: DataTransfer, pasted: boolean, add: Add): boolean => {
      const files = Array.from(data.files);
      const paths = files.map((file) => api.getPathForFile(file)).filter(Boolean);
      if (paths.length) { void attach(async () => paths, add); return true; }
      const picture = files.find((file) => file.type.startsWith("image/"));
      if (!picture || data.getData("text/plain").trim()) return false;
      // A picture with no file behind it: its own bytes, or for a paste the clipboard, which converts other formats.
      void attach(async () => {
        const saved = pasted && picture.type !== "image/png" ? await api.saveClipboardImage() as string | undefined : undefined;
        return [saved ?? await api.saveImageAttachment(await pictureFileAsPng(picture))];
      }, add);
      return true;
    },
  };
}

export function AttachedFiles({ files, label, disabled, onRemove }: { files: readonly MessageAttachment[]; label: string; disabled?: boolean; onRemove: (path: string) => void }) {
  const { openPath } = useWorkspace();
  if (!files.length) return null;
  return <div className="composer-attachments attached-files" aria-label={label}>
    {files.map((file) => <span key={file.path} title={file.path} className={`composer-attachment${file.thumbnail ? " composer-attachment--image" : ""}`}>
      {file.thumbnail
        ? <button type="button" className="composer-attachment-open" aria-label={`Open ${file.name}`} title={`Open ${file.name}`} onClick={() => void openPath(file.path)}><img className="composer-attachment-thumb" src={file.thumbnail} alt="" /></button>
        : <><FileIcon size={12} /><span>{shortName(file.name)}</span></>}
      <button type="button" aria-label={`Remove ${file.name}`} disabled={disabled} onClick={() => onRemove(file.path)}><XIcon size={10} /></button>
    </span>)}
  </div>;
}
