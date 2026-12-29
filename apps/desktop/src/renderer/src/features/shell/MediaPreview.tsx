import { useEffect, useState } from "react";
import { MEDIA_PARTITION, type FilePreview } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";

/*
 * The player keeps the focus on the button that was pressed, so after its
 * fullscreen button Space would leave fullscreen and the arrows do nothing.
 */
function giveKeysToVideo(video: HTMLVideoElement | null) {
  video?.addEventListener("fullscreenchange", () => { if (document.fullscreenElement === video) { video.blur(); video.focus(); } });
}

/** A project's PDF, sound or video, read from the folder as it is shown. */
export function MediaPreview({ doc, folder }: { doc: FilePreview; folder?: string }) {
  const { api, projectId } = useWorkspace();
  const [address, setAddress] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const name = doc.path.split("/").pop() ?? doc.path;
  const file = `${projectId}\n${folder}\n${doc.path}\n${doc.revision}`;

  useEffect(() => {
    let current = true;
    setAddress(undefined);
    setProblem(undefined);
    if (!projectId) return;
    // The revision starts a changed file again, rather than playing on from the old one.
    void api.mediaAddress(projectId, doc.path, folder).then(
      (found: string) => { if (current) setAddress(`${found}?${encodeURIComponent(doc.revision ?? "")}`); },
      (error: unknown) => { if (current) setProblem(formatUserError(error)); });
    return () => { current = false; };
  }, [file]);

  if (problem) return <p className="faint" role="status">{problem}</p>;
  if (!address) return null;
  const failed = () => setProblem("This file could not be played. It may be damaged, or use a format Capsule can’t play.");
  if (doc.mime === "application/pdf") return <webview key={address} className="media-preview-pdf" src={`${address}#navpanes=0`} partition={MEDIA_PARTITION} aria-label={name} />;
  if (doc.mime?.startsWith("audio/")) return <audio key={address} className="media-preview-audio" src={address} controls preload="metadata" aria-label={name} onError={failed} />;
  return <video ref={giveKeysToVideo} key={address} className="media-preview-video" src={address} controls playsInline preload="metadata" aria-label={name} onError={failed} />;
}
