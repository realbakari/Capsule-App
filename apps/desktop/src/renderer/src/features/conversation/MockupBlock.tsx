import { memo, useMemo, useState } from "react";
import { HTML_PREVIEW_SANDBOX, htmlPreviewDocument, mockupTheme } from "../../lib/markdown-media";
import { useSurfaceTheme } from "../../lib/surface-theme";
import { MaximizeIcon } from "../shell/icons";
import { CodeBlock } from "./CodeBlock";
import { CopyButton } from "./CopyButton";
import { HtmlPreviewDialog } from "./HtmlPreview";
import "./markdown-media.css";
import "./mockup.css";

/**
 * A mockup drawn in the reply: a still page in a frame of its own, with no
 * scripts, network or reach into Capsule. Scripts run only in the larger
 * view, where the reader turns them on.
 */
export const MockupBlock = memo(function MockupBlock({ html, height, title = "Mockup" }: { html: string; height: number; title?: string }) {
  const surface = useSurfaceTheme();
  const [source, setSource] = useState(false);
  const [open, setOpen] = useState(false);
  const theme = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    return mockupTheme(html, surface === "dark", (name) => style.getPropertyValue(name));
  }, [html, surface]);
  const page = useMemo(() => htmlPreviewDocument(html, false, theme), [html, theme]);
  return <figure className="md-mockup" aria-label={title}>
    <div className="md-mockup-bar">
      <figcaption>{title}</figcaption>
      <span className="md-diagram-tools">
        <button type="button" className="md-media-button" onClick={() => setSource((value) => !value)}>{source ? "Mockup" : "Source"}</button>
        <button type="button" className="icon-btn" aria-label={`Expand ${title}`} title="Expand" onClick={() => setOpen(true)}><MaximizeIcon size={13} /></button>
        <CopyButton text={html} label="Copy the HTML" />
      </span>
    </div>
    {source
      ? <div className="md-mockup-source"><CodeBlock code={html} language="html" /></div>
      : <iframe className="md-mockup-frame" data-themed={theme ? surface : undefined} style={{ height }} aria-label={title} srcDoc={page} sandbox={HTML_PREVIEW_SANDBOX.off} referrerPolicy="no-referrer" />}
    {open && <HtmlPreviewDialog html={html} title={title} theme={theme} onClose={() => setOpen(false)} />}
  </figure>;
});
