import { ownWords } from "@capsule/shared";
import type { PromptStashEntry } from "../../lib/prompt-stash";

type Named = { id: string; name: string };

/** Only the visible file names are searchable. Never inspect attachment contents. */
export function findStashes(entries: readonly PromptStashEntry[], query: string, projects: Named[], skills: Named[]) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return entries.flatMap(entry => {
    const project = projects.find(item => item.id === entry.projectId)?.name;
    const skill = skills.find(item => item.id === entry.skillId)?.name;
    const files = entry.attachments.map(file => file.name).join(", ");
    const title = ownWords(entry.prompt).trim().replace(/\s+/g, " ") || files || skill || "Saved skill";
    const detail = [project, skill && skill !== title && skill, files && files !== title && files,
      entry.temporary && "Until the app closes"].filter(Boolean).join(" · ");
    const text = (entry.prompt + " " + title + " " + detail).toLowerCase();
    return terms.every(term => text.includes(term)) ? [{ entry, title, detail }] : [];
  });
}
