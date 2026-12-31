/*
 * What a fence asks for beyond its language. A mockup is an `html` fence that
 * says `preview`; any other HTML in a reply stays code.
 */

export interface MockupRequest { height: number; title?: string }

export const MOCKUP_HEIGHT = { least: 120, usual: 360, most: 640 } as const;

/** ```html preview height=420 title="Sign in" ``` or undefined for ordinary code. */
export function readMockup(info: string | undefined): MockupRequest | undefined {
  const match = /^html?\s+preview(?=\s|$)(.*)$/i.exec(info?.trim() ?? "");
  if (!match) return undefined;
  const asked = Number(/\bheight=["']?(\d{1,5})/i.exec(match[1]!)?.[1]);
  const title = (/\btitle=(?:"([^"]*)"|'([^']*)'|(\S+))/i.exec(match[1]!)?.slice(1).find(Boolean) ?? "").trim().slice(0, 80);
  const height = Number.isFinite(asked) && asked > 0 ? Math.min(MOCKUP_HEIGHT.most, Math.max(MOCKUP_HEIGHT.least, asked)) : MOCKUP_HEIGHT.usual;
  return { height, ...(title ? { title } : {}) };
}

/** Colours a mockup may use to match the reader's theme. */
export const MOCKUP_VARIABLES = ["background", "foreground", "muted", "surface", "border", "accent", "accent-foreground"] as const;

/** Told to each agent once, so it knows a reply can hold more than text. */
export const VISUAL_REPLIES_GUIDE = [
  "Replies in Capsule can show charts, diagrams and mockups. Use one only when it says something better than a sentence or a table would.",
  "",
  "Chart: a fenced block with the language `chart`, holding JSON with real numbers you have:",
  '{"type":"line","title":"Build time","summary":"Builds got faster after the cache.","x":{"values":["2026-03-01","2026-03-02"]},"y":{"unit":"s"},"series":[{"name":"Build","values":[84,61]}]}',
  "type is bar, line, area or scatter. Add \"stacked\":true for stacked bars. Up to 6 series (3 for scatter). Use null for a missing value.",
  "",
  "Options: when the person has to choose, a fenced block with the language `options`. Two to four, each with what it gains (+) and costs (-):",
  "# Local file (recommended)",
  "Works with no account.",
  "+ Nothing to set up",
  "- Stays on one computer",
  "# Sync service",
  "+ The same on every computer",
  "",
  "Diagram: a fenced block with the language `mermaid`.",
  "",
  "Mockup of a screen or layout: a fenced block opened with ```html preview height=360 title=\"Sign in\". Plain HTML and CSS only: scripts, links and web files do not load.",
  `For colours that follow the reader's theme use ${MOCKUP_VARIABLES.map((name) => `var(--${name})`).join(", ")}.`,
].join("\n");
