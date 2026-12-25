import { useEffect, useRef, useState } from "react";
import type { ChatMessage, MessageAttachment } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { FileIcon } from "../shell/icons";
import { ImageZoomDialog } from "./ImageZoomDialog";

function Attachment({ messageId, attachment, index, onOpen }: { messageId: string; attachment: MessageAttachment; index: number; onOpen: (path: string) => void }) {
  const { api } = useWorkspace();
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
      void api.messageImage(messageId, index).then((value) => {
        if (!disposed) { setThumbnail(value); setUnavailable(!value); }
      }, () => { if (!disposed) setUnavailable(true); });
    }, { rootMargin: "160px" });
    observer.observe(control.current);
    return () => { disposed = true; observer.disconnect(); };
  }, [api, messageId, index, attachment.thumbnail, image]);
  /* An image whose file is gone (a temporary screenshot, say) becomes a plain file row, not an empty frame. */
  const preview = image && !unavailable;
  /* A picture opens here at full size; anything else opens in its own app. */
  const open = () => {
    if (!preview || !thumbnail) { onOpen(attachment.path); return; }
    setZoomed(thumbnail);
    void api.messageImage(messageId, index, true).then((full) => { if (full) setZoomed((shown) => shown && full); }, () => { /* The preview stays up. */ });
  };
  return <><button ref={control} type="button" className={`message-attachment${preview ? " message-attachment-image" : ""}`}
    title={unavailable ? `${attachment.path}\nPreview unavailable: the file may have been moved or deleted.` : attachment.path}
    aria-label={`Open attachment ${attachment.name}`} onClick={open}>
    {preview && <div className="message-image-preview">{thumbnail
      ? <img src={thumbnail} alt={attachment.name} onError={() => setUnavailable(true)} />
      : <span>Loading image…</span>}</div>}
    <span className="message-attachment-caption"><FileIcon size={13} /><span>{attachment.name}</span><small>{unavailable ? "Preview unavailable" : `${Math.max(1, Math.ceil(attachment.size / 1024))} KB`}</small></span>
  </button>{zoomed && <ImageZoomDialog src={zoomed} alt={attachment.name} onClose={() => setZoomed(undefined)} />}</>;
}

export function MessageAttachments({ message, onOpen }: { message: ChatMessage; onOpen: (path: string) => void }) {
  if (!message.attachments?.length) return null;
  return <div className="message-attachments">{message.attachments.map((attachment, index) =>
    <Attachment key={`${message.id}:${attachment.path}:${index}`} messageId={message.id} attachment={attachment} index={index} onOpen={onOpen} />)}</div>;
}
