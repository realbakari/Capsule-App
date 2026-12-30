const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Frontmatter as the settings it holds. Read as Markdown it is a rule and a heading. */
export function frontmatterAsCode(markdown: string): string {
  return markdown.replace(FRONTMATTER, (_, fields: string) => `\`\`\`\`yaml\n${fields}\n\`\`\`\`\n`);
}

/** Frontmatter is loader metadata, not part of the readable skill guide. */
export function skillMarkdownBody(markdown: string): string {
  return markdown.replace(FRONTMATTER, "").trim();
}
