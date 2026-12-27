import { useEffect, useRef, useState } from "react";
import type { ToolPicture } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { ImageZoomDialog } from "./ImageZoomDialog";

function Picture({ runId, picture, name }: { runId: string; picture: ToolPicture; name: string }) {
  const { api } = useWorkspace();
  const control = useRef<HTMLButtonElement>(null);
  const [thumbnail, setThumbnail] = useState<string>();
  const [unavailable, setUnavailable] = useState(false);
  const [zoomed, setZoomed] = useState<string>();
  useEffect(() => {
    if (!control.current) return;
    let disposed = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void api.toolPicture(runId, picture.id).then((value) => {
        if (!disposed) { setThumbnail(value); setUnavailable(!value); }
      }, () => { if (!disposed) setUnavailable(true); });
    }, { rootMargin: "160px" });
    observer.observe(control.current);
    return () => { disposed = true; observer.disconnect(); };
  }, [api, runId, picture.id]);
  const open = () => {
    setZoomed(thumbnail);
    void api.toolPicture(runId, picture.id, true).then((full) => { if (full) setZoomed((shown) => shown && full); }, () => { /* The preview stays up. */ });
  };
  return <><button ref={control} type="button" className="message-attachment message-attachment-image" disabled={!thumbnail} aria-label={`Open ${name}`} onClick={open}>
    <div className="message-image-preview">{thumbnail && !unavailable
      ? <img src={thumbnail} alt={name} onError={() => setUnavailable(true)} />
      : <span role={unavailable ? "status" : undefined}>{unavailable ? "Preview unavailable" : "Loading image…"}</span>}</div>
  </button>{zoomed && <ImageZoomDialog src={zoomed} alt={name} onClose={() => setZoomed(undefined)} />}</>;
}

/** Pictures a step returned, or that the turn made. */
export function TurnPictures({ runId, pictures, made }: { runId: string; pictures: readonly ToolPicture[]; made?: boolean }) {
  return <div className="message-attachments" role="group" aria-label={made ? "Pictures made in this turn" : "Pictures this step returned"}>
    {pictures.map((picture, index) => <Picture key={picture.id} runId={runId} picture={picture}
      name={`${made ? "the picture made" : "the picture returned"}${pictures.length > 1 ? `, ${index + 1} of ${pictures.length}` : ""}`} />)}
  </div>;
}
