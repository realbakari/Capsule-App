import { useEffect, useRef, useState } from "react";
import type { BackgroundBrowserView } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { ExternalLinkIcon, GlobeIcon, XIcon } from "../shell/icons";
import { ImageZoomDialog } from "./ImageZoomDialog";
import "./agent-page.css";

const WORKING_MS = 1_100, RESTING_MS = 10_000;

/** The page an agent opened for itself, as it looks now, so that nothing it does there is out of sight. */
export function AgentPage({ sessionId, working }: { sessionId: string; working: boolean }) {
  const { api, setBrowserUrl, openInspector, setNotice } = useWorkspace();
  const [page, setPage] = useState<BackgroundBrowserView>();
  const [large, setLarge] = useState(false);
  const closing = useRef(false);
  const open = page?.own === true;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, ended = false;
    const look = async () => {
      if (document.visibilityState !== "hidden" && !closing.current) {
        const seen = await api.inspectBackgroundBrowser?.(sessionId).catch(() => undefined) as BackgroundBrowserView | undefined;
        if (ended) return;
        // A page between two addresses has no picture yet, so the last one stays up.
        if (seen && !closing.current) setPage((last) => seen.own ? { ...seen, image: seen.image ?? last?.image } : undefined);
      }
      if (working || open) timer = setTimeout(() => void look(), working ? WORKING_MS : RESTING_MS);
    };
    void look();
    return () => { ended = true; clearTimeout(timer); };
  }, [api, sessionId, working, open]);
  if (!page) return null;
  const address = (page.url ?? "").replace(/^https?:\/\//u, "").replace(/\/$/u, "") || "Opening a page…";
  const close = () => {
    closing.current = true;
    void api.controlBackgroundBrowser(sessionId, { kind: "close" })
      .then(() => { setLarge(false); setPage(undefined); }, (error: unknown) => setNotice(formatUserError(error)))
      .finally(() => { closing.current = false; });
  };
  const { pointer, image } = page;
  return <section className="agent-page" aria-label="The agent’s page">
    <header>
      <GlobeIcon size={13} />
      <span className="agent-page-address" title={page.url}>{address}</span>
      <button type="button" className="icon-btn" aria-label="Open this address in your Browser panel" title="Open in your Browser panel" disabled={!page.url}
        onClick={() => { setBrowserUrl(page.url!); openInspector("browser"); }}><ExternalLinkIcon size={13} /></button>
      <button type="button" className="icon-btn" aria-label="Close the agent’s page" title="Close the agent’s page" onClick={close}><XIcon size={13} /></button>
    </header>
    {image ? <button type="button" className="agent-page-view" aria-label={`Enlarge the agent’s page, ${address}`} title="Enlarge" onClick={() => setLarge(true)}>
      <span>
        <img src={image} alt="" draggable={false} />
        {pointer && <span className="agent-page-pointer" aria-hidden="true" style={{ left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%` }}>
          <i key={pointer.count} />
          <svg viewBox="0 0 16 18" width="16" height="18"><path d="M2 1.5v13l3.4-3.1 2.2 5 2.3-1-2.2-4.9h4.6z" /></svg>
        </span>}
      </span>
    </button> : <p role="status">{page.error ?? "Opening…"}</p>}
    {large && image && <ImageZoomDialog src={image} alt={`The agent’s page, ${address}`} onClose={() => setLarge(false)} />}
  </section>;
}
