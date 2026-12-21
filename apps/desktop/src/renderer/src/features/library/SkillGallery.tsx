import { useState, type ReactNode } from "react";
import type { SkillCatalogEntry } from "@capsule/shared";
import { BookOpenIcon, CameraIcon, CheckIcon, DiffIcon, MousePointerClickIcon, WrenchIcon, ChartIcon, GitBranchIcon, GlobeIcon, GridIcon, PencilIcon, PlayIcon, ShieldIcon, SparkIcon, SquarePenIcon, TerminalIcon } from "../shell/icons";

const categories = [
  { title: "Design & media", pattern: /design|figma|canvas|image|video|creative|animation|illustrat|theme|typography/i, icon: PencilIcon, tone: "blue" },
  { title: "Documents & writing", pattern: /presentation|slides|pdf|document|docs|sheet|writing|xlsx|docx|pptx|notion/i, icon: BookOpenIcon, tone: "neutral" },
  { title: "Code review & delivery", pattern: /github|git-|review|debug|test|security|deploy|ci-|lint/i, icon: GitBranchIcon, tone: "green" },
  { title: "Web development", pattern: /web|browser|react|frontend|css|html|nextjs|accessibility/i, icon: GlobeIcon, tone: "blue" },
  { title: "Data & analysis", pattern: /data|analytics|chart|sql|research/i, icon: ChartIcon, tone: "green" },
];
function category(name: string) {
  return categories.find(({ pattern }) => pattern.test(name)) ?? { title: "Tools & workflows", icon: TerminalIcon, tone: "neutral" };
}

export function SkillGlyph({ name }: { name: string }) {
  const group = category(name);
  const Glyph = /accessibility|a11y/i.test(name) ? MousePointerClickIcon :
    /browser|web|devtools/i.test(name) ? GlobeIcon :
    /test|quality/i.test(name) ? CheckIcon :
    /review|simplification/i.test(name) ? DiffIcon :
    /automation|debug/i.test(name) ? WrenchIcon :
    /security|permissions|privacy/i.test(name) ? ShieldIcon :
    /image|photo/i.test(name) ? CameraIcon :
    /animation|video/i.test(name) ? PlayIcon :
    /canvas|illustrat/i.test(name) ? SquarePenIcon :
    /design.tokens|design.system/i.test(name) ? GridIcon :
    /creative|theme/i.test(name) ? SparkIcon : group.icon;
  const tone = /image|photo|automation|api-|theme/i.test(name) ? "gold" :
    /creative|canvas|review/i.test(name) ? "coral" :
    /animation|browser|web|tokens/i.test(name) ? "teal" : group.tone;
  return <span className="skill-glyph" data-tone={tone} aria-hidden="true"><Glyph size={22} /></span>;
}

function Collection({ title, entries, row }: { title: string; entries: SkillCatalogEntry[]; row: (entry: SkillCatalogEntry) => ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return <section className="skill-collection">
    <h3>{title}</h3>
    <div className="skill-grid">{(expanded ? entries : entries.slice(0, 6)).map(row)}</div>
    {entries.length > 6 && <button type="button" className="skill-more" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer" : `+  See ${entries.length - 6} more`}</button>}
  </section>;
}

export function SkillGallery({ entries, row, mark, actions }: {
  entries: SkillCatalogEntry[];
  row: (entry: SkillCatalogEntry) => ReactNode;
  mark: (entry: SkillCatalogEntry) => ReactNode;
  actions: (entry: SkillCatalogEntry) => ReactNode;
}) {
  const [selected, setSelected] = useState<string>();
  const picks = entries.slice(0, 6);
  const active = picks.find((entry) => entry.id === selected) ?? picks[0];
  if (!active) return null;
  const groups = new Map<string, SkillCatalogEntry[]>();
  for (const entry of entries) {
    const key = category(entry.name).title;
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  return <>
    <section className="skill-feature">
      <div className="skill-art" data-single={picks.length === 1}>
        {picks.map((entry) => <button type="button" key={entry.id} title={entry.name} aria-label={`Show ${entry.name}`}
          aria-pressed={active.id === entry.id} onClick={() => setSelected(entry.id)}>
          {mark(entry)}
        </button>)}
      </div>
      <div className="skill-feature-copy">
        <small>Featured</small>
        <h3 aria-live="polite">{active.name}</h3>
        <p>{active.description || active.source}</p>
        <div>{actions(active)}</div>
      </div>
    </section>
    {Array.from(groups, ([title, items]) => <Collection key={title} title={title} entries={items} row={row} />)}
  </>;
}
