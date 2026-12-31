import { useLayoutEffect, useRef, useState } from "react";
import type { Project } from "@capsule/shared";
import { picksWithEnter } from "../../lib/held-keys";
import { matchesSearch } from "../../lib/menu-search";
import { CheckIcon, ChevronDownIcon, FolderIcon, InboxIcon, SearchIcon, XIcon } from "./icons";
import "./sidebar-project-filter.css";

interface ProjectFilterProps {
  projects: readonly Project[];
  selected: ReadonlySet<string>;
  onChange: (ids: Set<string>) => void;
  onClose: (restoreFocus: boolean) => void;
}

/** Changes apply to the sidebar immediately. Nothing changes the open project or its files. */
export function SidebarProjectFilter({ projects, selected, onChange, onClose }: ProjectFilterProps) {
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const matches = projects.filter((project) => matchesSearch(project.name, query));
  useLayoutEffect(() => { search.current?.focus(); }, []);

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  }

  return <div ref={panel} role="group" aria-label="Filter projects" className="sidebar-project-filter"
    onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) onClose(false);
    }}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (query) { setQuery(""); search.current?.focus(); }
        else onClose(true);
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const controls = Array.from(panel.current!.querySelectorAll<HTMLElement>("input, button"));
      const index = controls.indexOf(document.activeElement as HTMLElement);
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + controls.length) % controls.length;
      controls[next]?.focus();
    }}>
    <label className="sidebar-search">
      <SearchIcon size={14} />
      <input ref={search} type="search" aria-label="Find a project" placeholder="Find a project"
        value={query} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (!picksWithEnter(event)) return;
          event.preventDefault();
          /* With nothing typed there is no first match to mean, so it is Done. */
          if (!query.trim()) onClose(true);
          else if (matches[0]) toggle(matches[0].id);
        }} />
    </label>
    <div className="project-filter-options">
      {matches.map((project) => {
        const Icon = project.name === "Inbox" ? InboxIcon : FolderIcon;
        return <button key={project.id} type="button" aria-pressed={selected.has(project.id)}
          onClick={() => toggle(project.id)} title={project.name}>
          {project.iconDataUrl && project.name !== "Inbox" ? <img src={project.iconDataUrl} alt="" /> : <Icon size={16} />}
          <span className="truncate">{project.name}</span>
          {selected.has(project.id) && <CheckIcon size={14} />}
        </button>;
      })}
      {!matches.length && <p role="status">No matching projects</p>}
    </div>
    <div className="project-filter-actions">
      <button type="button" onClick={() => { onChange(new Set()); onClose(true); }}>All projects</button>
      <button type="button" onClick={() => onClose(true)}>Done</button>
    </div>
  </div>;
}

export function ProjectFilterSummary({ projects, onOpen, onClear }: {
  projects: readonly Project[];
  onOpen: () => void;
  onClear: () => void;
}) {
  const names = projects.map((p) => p.name).join(", ");
  return <div className="sidebar-project-summary">
    <button type="button" onClick={onOpen} aria-label={`Filter projects, showing ${names}`} title={names}>
      <FolderIcon size={16} />
      <span className="truncate">{projects.length === 1 ? names : `${projects.length} projects`}</span>
      <ChevronDownIcon size={12} />
    </button>
    <button type="button" aria-label="Clear project filter" title="Show all projects" onClick={onClear}><XIcon size={14} /></button>
  </div>;
}
