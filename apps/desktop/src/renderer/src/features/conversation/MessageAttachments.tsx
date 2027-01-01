import { useEffect, useRef, useState } from "react";
import type { ChatMessage, MessageAttachment } from "@capsule/shared";
import { formatBytes } from "../../lib/process-metrics";
import { useWorkspace } from "../../lib/workspace";
import { FileIcon } from "../shell/icons";
import { ImageZoomDialog } from "./ImageZoomDialog";

/** A file's picture by its place in the message, small or whole. Undefined when it is gone. */
type ReadPicture = (index: number, full?: boolean) => Promise<string | undefined>;

function Attachment({ read, attachment, index, onOpen }: { read: ReadPicture; attachment: MessageAttachment; index: number; onOpen: (path: string) => void }) {
  const latest = useRef(read);
  latest.current = read;
  const control = useRef<HTMLButtonElement>(null);
  const [thumbnail, setThumbnail] = useState(attachment.thumbnail);
  const [unavailable, setUnavailable] = useState(false);
  const [zoomed, setZoomed] = useState<string>();
  const image = attachment.mimeType?.startsWith("image/");
  useEffect(() => {
    if (!image || attachment.thumbnail || !control.current) return;
    let disposed = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void latest.current(index).then((value) => {
        if (!disposed) { setThumbnail(value); setUnavailable(!value); }
      }, () => { if (!disposed) setUnavailable(true); });
    }, { rootMargin: "160px" });
    observer.observe(control.current);
    return () => { disposed = true; observer.disconnect(); };
  }, [index, attachment.thumbnail, image]);
  /* An image whose file is gone (a temporary screenshot, say) becomes a plain file row, not an empty frame. */
  const preview = image && !unavailable;
  /* A picture opens here at full size; anything else opens in its own app. */
  const open = () => {
    if (!preview || !thumbnail) { onOpen(attachment.path); return; }
    setZoomed(thumbnail);
    void read(index, true).then((full) => { if (full) setZoomed((shown) => shown && full); }, () => { /* The preview stays up. */ });
  };
  return <><button ref={control} type="button" className={`message-attachment${preview ? " message-attachment-image" : ""}`}
    title={unavailable ? `${attachment.path}\nPreview unavailable: the file may have been moved or deleted.` : attachment.path}
    aria-label={`Open attachment ${attachment.name}`} onClick={open}>
    {preview && <div className="message-image-preview">{thumbnail
      ? <img src={thumbnail} alt={attachment.name} onLoad={({ currentTarget: picture }) => picture.toggleAttribute("data-small", picture.naturalWidth < 80 && picture.naturalHeight < 48)} onError={() => setUnavailable(true)} />
      : <span>Loading image…</span>}</div>}
    {!preview && <span className="message-attachment-caption"><FileIcon size={13} /><span>{shortName(attachment.name)}</span><small>{unavailable ? "Preview unavailable" : formatBytes(attachment.size)}</small></span>}
  </button>{zoomed && <ImageZoomDialog src={zoomed} alt={attachment.name} onClose={() => setZoomed(undefined)} />}</>;
}

/** A long name without its middle. Its ending says what the file is, and often which version. */
const shortName = (name: string) => name.length > 30 ? `${name.slice(0, 18).trimEnd()}…${name.slice(-10).trimStart()}` : name;

/** Files that were sent. `id` names the message they are in, so another one is read anew. */
export function SentFiles({ id, files, read, onOpen }: { id: string; files: readonly MessageAttachment[]; read: ReadPicture; onOpen: (path: string) => void }) {
  return <div className="message-attachments">{files.map((attachment, index) =>
    <Attachment key={`${id}:${attachment.path}:${index}`} read={read} attachment={attachment} index={index} onOpen={onOpen} />)}</div>;
}

export function MessageAttachments({ message, onOpen }: { message: ChatMessage; onOpen: (path: string) => void }) {
  const { api } = useWorkspace();
  if (!message.attachments?.length) return null;
  return <SentFiles id={message.id} files={message.attachments} read={(index, full) => api.messageImage(message.id, index, full)} onOpen={onOpen} />;
}
