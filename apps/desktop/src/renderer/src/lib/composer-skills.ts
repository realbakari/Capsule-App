import type { Skill } from "@capsule/shared";
import { rankMatches } from "./composer-rank";

export function skillSource(skill: Skill): string {
  if (skill.tags?.some((tag) => tag.startsWith("project-"))) return "Project";
  if (skill.managedExternally) return skill.source || "Personal";
  return skill.packName || skill.source || "Workspace";
}

/** Installed skills can run to hundreds, and a list this long is already more than anyone reads: typing on narrows it. */
const SHOWN_SKILLS = 40;

/** What `/` lists, with only the best of its skills. */
export function firstSkills<T extends { id: string }>(ranked: readonly T[]): T[] {
  let left = SHOWN_SKILLS;
  return ranked.filter((item) => !item.id.startsWith("skill-") || (left -= 1) >= 0);
}

/** The name a skill answers to after `/`. */
export function skillCommand(skill: Pick<Skill, "name">): string {
  return `/${skill.name.toLowerCase().replace(/\s+/gu, "-")}`;
}

/**
 * Installed skills, once each. An agent that syncs several accounts keeps a copy
 * for every one, and a row with the same name, source and description as another
 * gives nothing to choose by. Any difference among those keeps both.
 */
export function distinctSkills(skills: readonly Skill[]): Skill[] {
  const seen = new Set<string>();
  return skills.filter((skill) => {
    if (skill.status !== "installed") return false;
    const key = JSON.stringify([skill.name, skillSource(skill), skill.description]);
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

/** Keep source identity: equally named skills need not contain equal instructions. */
export function searchComposerSkills(skills: Skill[], query: string): Skill[] {
  const installed = distinctSkills(skills).sort((a, b) => a.name.localeCompare(b.name));
  return rankMatches(installed, query, (skill) => skill.name, (skill) => `${skill.description} ${skillSource(skill)}`).slice(0, SHOWN_SKILLS);
}
