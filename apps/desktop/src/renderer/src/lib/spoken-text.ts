import { readMockup } from "@capsule/shared";
import { splitFences } from "./fences";

function fenceName(info: string): string {
  const language = info.trim().split(/\s+/)[0]?.toLowerCase();
  if (language === "chart") return "Chart.";
  if (language === "mermaid") return "Diagram.";
  return readMockup(info) ? "Mockup." : "Code block.";
}

/** A reply as it should be read out: prose only, with code named rather than spelled. */
export function spokenText(markdown: string): string {
  return markdown
    .replace(/^\s*(```|~~~)([^\n]*)\n[\s\S]*?(?:^\s*\1\s*$|(?![\s\S]))/gm, (_, _marks: string, info: string) => `\n${fenceName(info)}\n`)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gm, "")
    .replace(/^\s{0,3}(?:#{1,6}|>)\s?/gm, "")
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/[*`|]+|~~|\b_|_\b/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Speech engines drop very long passages, so a reply is read a sentence or a line at a time. */
export function spokenParts(markdown: string, limit = 220): string[] {
  const parts: string[] = [];
  for (const line of spokenText(markdown).split("\n")) {
    for (const sentence of line.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)/g) ?? []) {
      const last = parts.at(-1);
      if (last && last.length + sentence.length < limit && !last.endsWith("\n")) parts[parts.length - 1] = last + sentence;
      else parts.push(sentence.trimStart());
    }
    if (parts.length) parts[parts.length - 1] += "\n";
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** A reply without its Markdown: code, list marks and link addresses stay, since they carry meaning. */
export function plainText(markdown: string): string {
  return splitFences(markdown).map((segment) => segment.kind === "code" ? segment.text : segment.text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)\s]*)[^)]*\)/g, (_, label: string, href: string) => /^https?:/.test(href) && href !== label ? `${label} (${href})` : label)
    .replace(/^[ \t]{0,3}(?:#{1,6}[ \t]+|>[ \t]?)/gm, "")
    .replace(/\*\*(.+?)\*\*|~~(.+?)~~/g, (_, bold?: string, struck?: string) => bold ?? struck ?? "")
    .replace(/(^|[\s(])[*_]([^\s*_](?:[^*_\n]*[^\s*_])?)[*_](?=[\s).,;:!?]|$)/gm, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")).join("").replace(/\n{3,}/g, "\n\n").trim();
}
