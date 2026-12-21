import { useLayoutEffect, useState } from "react";
import { CheckIcon, CopyIcon } from "../shell/icons";
import { Arrow, SiteShell } from "./SiteShell";
import { CompareSample } from "./CompareSample";
import { Workflow } from "./Workflow";
import { WorkspaceTour } from "./WorkspaceTour";
import { AgentStrip, UseCases, ReleaseHighlights } from "./HomeSections";
import { MAC_DOWNLOAD, RELEASE, RELEASE_URL, REPO, WINDOWS_DOWNLOAD } from "./site-content";
import "./landing.css";

const CLONE_COMMAND = "git clone https://github.com/realbakari/Capsule-App.git && cd Capsule-App && pnpm install && pnpm dev";

export function LandingPage({ demo = true }: { demo?: boolean }) {
  const [copyState, setCopyState] = useState<"ready" | "copied" | "failed">("ready");
  // A download link from another page can arrive before React creates its target.
  useLayoutEffect(() => {
    if (window.location.hash === "#download") {
      document.getElementById("download")?.scrollIntoView({ behavior: "instant" });
    }
  }, []);

  async function copyCommand() {
    try { await navigator.clipboard.writeText(CLONE_COMMAND); setCopyState("copied"); }
    catch { setCopyState("failed"); }
  }
  return <SiteShell current="/">
    <section className="site-hero" aria-labelledby="site-title">
      <h1 id="site-title">One workspace for<br /> you and your agents.</h1>
      <div className="site-hero-detail">
        <p><strong>Build software from idea to pull request.</strong> Plan with your team, run coding agents on your machine, and review changes from your desk or phone.</p>
        <a className="site-text-link" href="/updates">What’s new in {RELEASE}<Arrow /></a>
      </div>
      <div className="site-cta">
        <a className="site-btn site-btn-primary" href="#download"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M8 1v10m-4-4 4 4 4-4M2 12v2h12v-2"/></svg>Download Capsule</a>
        <a className="site-btn site-btn-secondary" href="/docs">Quickstart<Arrow /></a>
      </div>
    </section>

    <WorkspaceTour wide={demo} />
    <AgentStrip />
    <CompareSample />
    <Workflow />
    <UseCases />
    <ReleaseHighlights />

    <section id="download" className="site-section site-download" aria-labelledby="download-title">
      <div className="site-section-head"><h2 id="download-title">Download Capsule {RELEASE}</h2><p>Free and open source. Agent usage is billed separately. <a href={RELEASE_URL}>Release notes and checksums</a></p></div>
      <div className="site-download-grid">
        <article>
          <div><h3>macOS</h3><p>Apple Silicon. Signed and notarized.</p></div>
          <a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a>
          <p className="site-fine">Open the disk image and drag Capsule to Applications.</p>
        </article>
        <article>
          <div><h3>Windows <span className="site-tag">Preview</span></h3><p>Windows 10 and 11, x64. Unsigned preview.</p></div>
          <a className="site-btn site-btn-secondary" href={WINDOWS_DOWNLOAD}>Download for Windows</a>
          <p className="site-fine">Windows may warn about an unknown publisher. <a href="/docs/windows">Installing the preview</a></p>
        </article>
      </div>
      <details className="site-source">
        <summary className="site-summary"><span>Build from source</span><svg className="site-chevron" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg></summary>
        <div className="site-source-body">
          <p>Needs Node.js 22 or newer and pnpm 10 or newer.</p>
          <div className="site-clone"><code>{CLONE_COMMAND}</code><button type="button" className="site-copy" onClick={() => void copyCommand()} aria-label="Copy the build command">
            <span className="site-icon-swap" data-state={copyState === "copied" ? "done" : "idle"}><CopyIcon size={15} /><CheckIcon size={15} /></span>
          </button></div>
          <p className="site-fine" role="status">{copyState === "copied" ? "Command copied." : copyState === "failed" ? "Couldn’t reach the clipboard. Select and copy the command above." : "Installs dependencies and launches Capsule."}</p>
          <a className="site-text-link" href={`${REPO}/blob/main/CONTRIBUTING.md`}>Contributor setup<Arrow external /></a>
        </div>
      </details>
    </section>
  </SiteShell>;
}
