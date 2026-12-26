import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";

const MarkdownIt = createRequire(new URL("../apps/desktop/package.json", import.meta.url))("markdown-it");
const groups = {
  "Get started": ["quickstart", "getting-started", "providers", "windows", "importing-sessions", "updating"],
  "Workspace": ["composer", "projects-and-previews", "organizing-conversations", "board", "best-of-n", "teams", "memory", "staying-on-top", "exporting-conversations"],
  "Review and test": ["review", "verification", "checkpoints", "simulator"],
  "Customize": ["skills", "profiles", "plugins", "themes", "hooks", "automations"],
  "Connect": ["mobile-app", "reading-from-another-device", "terminal", "channels"],
  "Reference": ["keyboard-shortcuts", "commands", "settings-files", "project-file", "usage", "usage-reports", "compatibility", "diagnostics"],
};
const hrefFor = slug => slug === "quickstart" ? "/docs" : "/docs/" + slug;

export async function userGuides() {
  const directory = new URL("../docs/user/", import.meta.url);
  const parser = new MarkdownIt({ html: false });
  const guides = [];
  for (const [group, slugs] of Object.entries(groups)) {
    for (const slug of slugs) {
      const raw = await readFile(new URL(slug + ".md", directory), "utf8");
      const tokens = parser.parse(raw, {});
      const title = tokens[1].content;
      const sections = [];
      const ids = new Set();
      const body = tokens.slice(3);
      const search = [{ id: "", title, text: "" }];
      for (const [index, token] of body.entries()) {
        if (token.type === "heading_open") {
          const heading = body[index + 1].content.replace(/[*`]/g, "");
          const base = heading.toLowerCase().replace(/[^\p{L}\d\s-]/gu, "").trim().replace(/\s+/g, "-");
          let id = base;
          for (let i = 2; ids.has(id); i++) id = base + "-" + i;
          ids.add(id);
          token.attrSet("id", id);
          if (token.tag === "h2") {
            sections.push({ id, heading });
            search.push({ id, title: heading, text: "" });
          }
        }
        for (const child of token.children ?? []) {
          if (child.type === "link_open") {
            const target = child.attrGet("href");
            const guide = target.match(/^(?:\.\/)?([\w-]+)\.md(#.*)?$/);
            if (guide) child.attrSet("href", hrefFor(guide[1]) + (guide[2] ?? ""));
            if (target === "../../PRIVACY.md") child.attrSet("href", "/privacy");
            if (target === "https://cpcl.dev/#download") child.attrSet("href", "/#download");
          }
          if (["text", "code_inline"].includes(child.type)) search.at(-1).text += child.content + " ";
        }
        if (token.type === "fence") search.at(-1).text += token.content + " ";
      }
      const html = parser.renderer.render(body, parser.options, {});
      const description = "Capsule documentation for " + title + " · " + group;
      guides.push({ title, group, href: hrefFor(slug), html, sections, description, search });
    }
  }
  const files = (await readdir(directory)).filter(file => file.endsWith(".md"));
  if (new Set(Object.values(groups).flat()).size !== files.length || files.length !== guides.length) throw new Error("Update the user guide navigation to include each Markdown file once.");
  return guides;
}
