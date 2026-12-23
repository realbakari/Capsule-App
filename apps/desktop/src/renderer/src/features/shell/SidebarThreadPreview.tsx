import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { compactRelativeTime } from "../../lib/sidebar";
import { FolderIcon } from "./icons";

export function SidebarThreadPreview({ id, title, project, updatedAt, detail, disabled, children }: {
  id: string;
  title: string;
  project?: string;
  updatedAt?: string;
  /** Facts that have no room on the row; a list gives each its own line. */
  detail?: string | readonly string[];
  disabled: boolean;
  children: ReactNode;
}) {
  const facts = typeof detail === "string" ? [detail] : detail ?? [];
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /* A press or Escape puts the preview away until the pointer comes back to the row. */
  const dismissed = useRef(false);
  const [active, setActive] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number }>();
  const close = () => {
    clearTimeout(timer.current);
    setPosition(undefined);
    setActive(false);
  };
  const dismissHere = () => { dismissed.current = true; close(); };
  const show = () => {
    if (disabled || dismissed.current) return;
    clearTimeout(timer.current);
    setActive(true);
    timer.current = setTimeout(() => {
      const row = anchor.current?.firstElementChild;
      if (!row) return;
      const rect = row.getBoundingClientRect();
      const width = Math.min(320, window.innerWidth - 16);
      setPosition({
        left: Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(rect.top, window.innerHeight - 104)),
      });
    }, 450);
  };
  useEffect(() => {
    if (disabled) { clearTimeout(timer.current); setActive(false); setPosition(undefined); }
  }, [disabled]);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node || !position) return;
    node.style.top = `${Math.max(8, Math.min(position.top, window.innerHeight - node.offsetHeight - 8))}px`;
    node.style.left = `${Math.max(8, Math.min(position.left, window.innerWidth - node.offsetWidth - 8))}px`;
  }, [position, title, project]);
  useEffect(() => {
    if (!active) return;
    const dismiss = () => { dismissed.current = true; clearTimeout(timer.current); setPosition(undefined); setActive(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    /* Only a scroll that moves this row; a reply streaming beside it does not. */
    const scroll = (event: Event) => { if (!(event.target instanceof Node) || event.target.contains(anchor.current)) dismiss(); };
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("keydown", key);
    };
  }, [active]);
  /* A control inside the row speaks for itself: its own tooltip shows there, and the preview returns with the pointer to the row. */
  const onInner = (target: EventTarget) => {
    const inner = target instanceof Element ? target.closest("button, [title], [data-tooltip-title]") : null;
    return Boolean(inner && inner !== anchor.current?.firstElementChild && anchor.current?.contains(inner));
  };
  return <div ref={anchor} className="sidebar-preview-anchor" onMouseLeave={() => { dismissed.current = false; close(); }}
    onMouseOver={(event) => { if (onInner(event.target)) close(); else if (!active) show(); }}
    onFocus={(event) => { dismissed.current = false; if (event.target === anchor.current?.firstElementChild) show(); else close(); }}
    onBlur={close} onPointerDown={dismissHere} onClickCapture={dismissHere}>
    {children}
    {position && !disabled && createPortal(<div ref={panel} id={id} role="tooltip" className="sidebar-thread-preview" style={position}>
      <div>{title}</div>
      <div className="sidebar-preview-context"><FolderIcon size={14} /><span>{project ?? "Project"}</span>
        {updatedAt && <time dateTime={updatedAt}>{compactRelativeTime(updatedAt)}</time>}</div>
      {facts.length > 0 && <div className="sidebar-preview-detail">{facts.map((fact) => <div key={fact}>{fact}</div>)}</div>}
    </div>, document.body)}
  </div>;
}
