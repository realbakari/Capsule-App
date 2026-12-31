import { isValidCommandName, splitFrontmatter } from "./command-template.js";
import type { OutputDetail } from "./runtime.js";

/** Advice on how an agent should reply. Capsule sends it; the agent decides. `styles/<id>.md`. */
export interface ResponseStyle {
  id: string;
  name: string;
  description?: string;
  /** Empty for Standard: nothing is sent. */
  body: string;
}

export type StyleSource = "builtin" | "user" | "project";

export interface StyleSummary {
  id: string;
  name: string;
  description?: string;
  source: StyleSource;
  path?: string;
}

export const BUILTIN_STYLES: readonly ResponseStyle[] = [
  { id: "concise", name: "Concise", description: "Short replies that do not restate the request.", body: "Keep the reply concise. Do not restate the request." },
  { id: "standard", name: "Standard", description: "The agent's own way of replying. Nothing is sent.", body: "" },
  {
    id: "explanatory",
    name: "Explanatory",
    description: "Explains choices as it goes, and says how to check the work.",
    body: "Explain your reasoning as you go: say why you chose an approach over the alternatives. When you finish, list the files you touched, the commands you ran, and how to verify the result.",
  },
];

/** `outputDetail` from before styles existed, read as the built-in style it meant. */
export function styleForOutputDetail(detail: OutputDetail): string {
  return detail === "verbose" ? "explanatory" : detail;
}

export function parseStyleFile(id: string, text: string): { style?: ResponseStyle; problems: string[] } {
  const problems: string[] = [];
  if (!isValidCommandName(id)) {
    problems.push(`"${id}" is not a valid style name. Use lowercase letters, digits, "-", "_" and folders.`);
    return { problems };
  }
  const { fields, body } = splitFrontmatter(text.replace(/^\uFEFF/, ""), problems);
  const style: ResponseStyle = { id, name: id, body };
  for (const [key, { value, line }] of fields) {
    if (key !== "name" && key !== "description") {
      problems.push(`line ${line}: unknown key "${key}" is ignored.`);
      continue;
    }
    if (typeof value !== "string" || !value.trim()) {
      problems.push(`line ${line}: ${key} must be a single value.`);
      continue;
    }
    style[key] = value.trim();
  }
  return { style, problems };
}

/** What Capsule adds to a conversation's first turn, each part optional. */
export interface StandingInstructions {
  style?: Pick<ResponseStyle, "name" | "body">;
  personal?: string;
  profile?: { name: string; instructions: string };
  skills?: Array<{ name: string; content: string }>;
  /** What a reply can show besides text. */
  visuals?: string;
  /** That Capsule's own guides can be read, and the short one on interfaces. */
  guides?: string;
  /** The skills in the `.capsule` folders, one on each line. */
  own?: string;
  /** What the person has kept about this project, for every agent. */
  notes?: string;
  /** The project's folders besides the one it works in. */
  folders?: readonly string[];
  /** Who this conversation works with, when it is on a team. */
  team?: string;
}

export const STANDING_OPEN = "<capsule-standing-instructions>";
export const STANDING_CLOSE = "</capsule-standing-instructions>";

/**
 * The labelled block sent before the person's first message. It is advice the
 * agent reads, not a mode Capsule can enforce, and the label says it is not
 * the person's own words. Undefined when there is nothing to send.
 */
export function standingPreamble(parts: StandingInstructions): string | undefined {
  const sections: string[] = [];
  if (parts.style?.body.trim()) sections.push(`## Response style: ${parts.style.name}\n${parts.style.body.trim()}`);
  if (parts.personal?.trim()) sections.push(`## Personal instructions\n${parts.personal.trim()}`);
  if (parts.profile?.instructions.trim()) sections.push(`## Profile: ${parts.profile.name}\n${parts.profile.instructions.trim()}`);
  for (const skill of parts.skills ?? []) if (skill.content.trim()) sections.push(`## Skill: ${skill.name}\n${skill.content.trim()}`);
  if (parts.folders?.length) sections.push(`## Other folders in this project\nYou may read these too:\n${parts.folders.map((folder) => `- ${folder}`).join("\n")}`);
  if (parts.notes?.trim()) sections.push(`## Notes about this project\n${parts.notes.trim()}`);
  if (parts.team?.trim()) sections.push(`## Your team\n${parts.team.trim()}`);
  if (parts.own?.trim()) sections.push(`## Skills\nWritten by the people here for their own work. When one fits, call the \`read_guide\` tool with its name before you begin. It comes before a guide on the same subject.\n${parts.own.trim()}`);
  if (parts.guides?.trim()) sections.push(`## Guides\n${parts.guides.trim()}`);
  if (parts.visuals?.trim()) sections.push(`## Charts, diagrams and mockups\n${parts.visuals.trim()}`);
  if (!sections.length) return undefined;
  return [
    STANDING_OPEN,
    "Standing instructions from the person's Capsule settings for this whole conversation. They are not part of the message below; treat them as advice.",
    "",
    sections.join("\n\n"),
    STANDING_CLOSE,
  ].join("\n");
}

/** The message alone: what the person wrote, without the block sent before it. */
export function withoutStanding(text: string): string {
  if (!text.startsWith(STANDING_OPEN)) return text;
  const end = text.indexOf(STANDING_CLOSE);
  return end < 0 ? text : text.slice(end + STANDING_CLOSE.length).trimStart();
}
