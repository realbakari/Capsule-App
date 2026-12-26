import { useRef, useState } from "react";
import { useModalFocus } from "../../lib/modal-focus";
import { useUpdates } from "../../lib/updates";
import { XIcon } from "../shell/icons";
import { copyText } from "../share/copy-text";
import { UpdateControl } from "./UpdateControl";

function AboutContents() {
  const update = useUpdates();
  const [copyState, setCopyState] = useState("Copy version info");
  const version = update.status?.current;
  async function copy() {
    try {
      await copyText(`Capsule: ${version ?? "Unknown"}\nGateway protocol: 4\nOS: ${navigator.userAgent}`);
      setCopyState("Copied");
    } catch { setCopyState("Could not copy — try again"); }
  }
  return <>
    <div className="about-icon-squircle"><img src="./icon.png" alt="Capsule" className="about-app-icon" /></div>
    <h2 className="about-app-name">Capsule</h2>
    <div className="about-app-version">{version ? `Version ${version}` : update.error ? "Version unavailable" : "Reading version…"}</div>
    <div className="about-app-copyright">Copyright © 2026 Capsule</div>
    <UpdateControl update={update}>
      <button type="button" className="chip" disabled={!version} onClick={() => void copy()}>{copyState}</button>
    </UpdateControl>
  </>;
}

export function AboutModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  useModalFocus(card, open, onClose);
  if (!open) return null;
  return <div className="about-modal-overlay" onClick={onClose}>
    <div className="about-modal-card" ref={card} role="dialog" aria-modal="true" aria-label="About Capsule" onClick={(event) => event.stopPropagation()}>
      <button type="button" className="about-modal-close" onClick={onClose} aria-label="Close About"><XIcon size={18} /></button>
      <AboutContents />
    </div>
  </div>;
}

export function AboutCard() {
  return <div className="about-embed-card"><AboutContents /></div>;
}
