import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";

const desktop = createRequire(new URL("../apps/desktop/package.json", import.meta.url));
const MarkdownIt = desktop("markdown-it");
const highlighter = desktop("highlight.js/lib/common").default ?? desktop("highlight.js/lib/common");
const LANGUAGES = { sh: "bash", jsonc: "json" };
const escape = MarkdownIt().utils.escapeHtml;

/*
 * What a guide can hold beyond Markdown. Each still reads well where the file is shown as it is:
 *   ```sh title="hooks/format.sh"   a file's name over its code
 *   ```prompt title="Clear"         a message to send, as Capsule shows one
 *   > [!NOTE], [!TIP], [!WARNING]   a note that stands out
 *   <!-- figure: approval -->       a drawing from Figures.tsx
 */
function fence({ info, content }) {
  const [language] = info.split(/\s/);
  const title = info.match(/title="([^"]*)"/)?.[1];
  const head = title ? `<figcaption>${escape(title)}</figcaption>` : "";
  if (language === "prompt") return `<figure class="guide-ask"${title ? ` data-title="${escape(title)}"` : ""}>${head}<p>${escape(content.trim())}</p></figure>\n`;
  const known = LANGUAGES[language] ?? language;
  const code = highlighter.getLanguage(known) ? highlighter.highlight(content, { language: known }).value : escape(content);
  return `<figure class="guide-code">${head}<pre tabindex="0"><code>${code}</code></pre></figure>\n`;
}
const NOTES = { NOTE: "Note", TIP: "Tip", WARNING: "Careful" };
/** Turns `> [!TIP]` into a note, and takes the marker out of its words. */
function note(tokens, at) {
  const inline = tokens[at + 2];
  const kind = inline?.content.match(/^\[!(NOTE|TIP|WARNING)\]\n/)?.[1];
  if (!kind) return;
  inline.children.splice(0, inline.children.findIndex((child) => child.type === "softbreak") + 1);
  tokens[at].attrSet("class", "guide-note");
  tokens[at].attrSet("data-kind", kind.toLowerCase());
  tokens[at].attrSet("aria-label", NOTES[kind]);
  tokens[at].attrSet("role", "note");
}
/** The apostrophe a page is set with. The search keeps the one people type. */
const curly = (text) => text.replace(/(?<=\p{L})'(?=\p{L}|\s|$)/gu, "’");
const FIGURE = /^<!-- figure: ([\w-]+) -->$/;
/** The menu in reading order. Each guide says in one line what it is for, on the overview and in a search result. */
const groups = {
  "Get started": {
    "quickstart": "Install Capsule, connect an agent and commit a first change.",
    "getting-started": "The choices along the way: folders, permissions and side panels.",
    "concepts": "The words Capsule uses, and what happens in a turn.",
    "asking": "Messages that get the right work the first time, with examples.",
    "recipes": "Common jobs from start to finish, each with a message to copy.",
    "providers": "Install and sign in to each agent, or use an API key.",
    "importing-sessions": "Bring in what you ran in Claude Code or Codex and carry on.",
    "windows": "Install the preview, and what differs from a Mac.",
    "updating": "Install an update, or choose when Capsule downloads them.",
  },
  "Work with an agent": {
    "composer": "Pick the agent and model, attach files and context, and save prompts.",
    "permissions": "Decide what an agent may do on its own, plan first, and answer requests.",
    "during-a-turn": "Send into a running turn, stop it, recover from a failure or hand it off.",
    "projects-and-previews": "Add a project, give a conversation its own worktree and switch branches.",
    "run-and-preview": "Actions, the browser panel, files and the terminal.",
    "memory": "Short notes that every agent gets when it starts in a project.",
  },
  "Use several agents": {
    "several-agents": "Which way to combine agents, and what each one costs.",
    "best-of-n": "Send one prompt to up to four agents and keep the best result.",
    "teams": "Two to four agents split one goal and talk on a shared board.",
    "board": "Queue tasks as cards, and start one when another is done.",
    "channels": "A lasting place where you and several agents work across projects.",
  },
  "Review and test": {
    "review": "Read the diff, leave notes, get a second opinion, commit and open a pull request.",
    "verification": "Run a test or build and record whether the turn passed.",
    "checkpoints": "Put the files, the conversation or both back to an earlier turn.",
    "simulator": "Run an iOS app beside the conversation.",
  },
  "Keep track of work": {
    "organizing-conversations": "Group, filter, tag, archive and delete.",
    "staying-on-top": "Unread turns, snoozing, notifications and the menu bar.",
    "mac": "A shortcut for any app, Send to Capsule, the Dock, Shortcuts and Siri.",
    "automations": "Send a prompt or a command on a schedule.",
    "usage": "What your agents last reported about their limits, and tokens by project.",
    "exporting-conversations": "Save a conversation as Markdown.",
  },
  "Customize": {
    "customizing": "Which file or setting to use for what, with an example of each.",
    "skills": "Instructions you attach to a message.",
    "commands": "Save a prompt as a command that takes arguments.",
    "profiles": "An agent, model, permissions and instructions in one pick.",
    "plugins": "Add commands, skills, themes and hooks together.",
    "hooks": "Run your own command when something happens in a conversation.",
    "themes": "Colors, light and dark, and backdrops.",
  },
  "Other devices": {
    "mobile-app": "Pair a phone to follow work and answer approvals.",
    "reading-from-another-device": "Open your workspace in a browser, or share one conversation.",
    "terminal": "Open projects and conversations from a terminal.",
  },
  "Reference": {
    "compatibility": "What works with each agent and platform, and current limits.",
    "keyboard-shortcuts": "Every shortcut, and how to change one.",
    "settings-files": "Every setting, permission rule and MCP server as a file.",
    "project-file": "Share a project's actions and prompts in capsule.json.",
    "usage-reports": "What optional reports contain, and how to turn them on.",
    "diagnostics": "Find what went wrong and what to put in a bug report.",
  },
};
const hrefFor = slug => "/docs/" + slug;

export async function userGuides() {
  const directory = new URL("../docs/user/", import.meta.url);
  const parser = new MarkdownIt({ html: false });
  parser.renderer.rules.fence = (tokens, at) => fence(tokens[at]);
  parser.renderer.rules.heading_close = (tokens, at) => {
    const id = tokens[at - 2].attrGet("id");
    return `${tokens[at].tag === "h1" ? "" : `<a class="guide-anchor" href="#${id}" aria-label="Link to this section">#</a>`}</${tokens[at].tag}>\n`;
  };
  parser.renderer.rules.table_open = () => '<div class="guide-table" tabindex="0"><table>\n';
  parser.renderer.rules.table_close = () => "</table></div>\n";
  const guides = [];
  for (const [group, entries] of Object.entries(groups)) {
    for (const [slug, description] of Object.entries(entries)) {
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
          if (token.tag === "h2" || token.tag === "h3") {
            sections.push({ id, heading: curly(heading), ...(token.tag === "h3" ? { inner: true } : {}) });
            search.push({ id, title: heading, text: "" });
          }
        }
        if (token.type === "blockquote_open") note(body, index);
        if (FIGURE.test(token.content)) continue;
        for (const child of token.children ?? []) {
          if (child.type === "link_open") {
            const target = child.attrGet("href");
            const guide = target.match(/^(?:\.\/)?([\w-]+)\.md(#.*)?$/);
            if (guide) child.attrSet("href", hrefFor(guide[1]) + (guide[2] ?? ""));
            if (target === "../../PRIVACY.md") child.attrSet("href", "/privacy");
            if (target === "https://cpcl.dev/#download") child.attrSet("href", "/#download");
          }
          if (["text", "code_inline"].includes(child.type)) search.at(-1).text += child.content + " ";
          if (child.type === "text") child.content = curly(child.content);
        }
        if (token.type === "fence") search.at(-1).text += token.content + " ";
      }
      /** The page in order: text as HTML, and the name of each drawing between it. */
      const parts = [];
      let from = 0;
      const text = (to) => { if (to > from) parts.push({ html: parser.renderer.render(body.slice(from, to), parser.options, {}) }); };
      body.forEach((token, at) => {
        const figure = token.type === "inline" && token.content.match(FIGURE)?.[1];
        if (!figure) return;
        text(at - 1);
        parts.push({ figure });
        from = at + 2;
      });
      text(body.length);
      const html = parts.map((part) => part.html ?? "").join("");
      const markdown = raw.replace(/^<!-- figure: .* -->\n\n?/gm, "").replace(/\]\((?:\.\/)?([\w-]+)\.md(#[^)]*)?\)/g, (_, guide, id = "") => `](https://www.cpcl.dev${hrefFor(guide)}${id})`);
      guides.push({ title, group, href: hrefFor(slug), html, parts, markdown, sections, description, search });
    }
  }
  const files = (await readdir(directory)).filter(file => file.endsWith(".md"));
  if (new Set(guides.map(guide => guide.href)).size !== files.length || files.length !== guides.length) throw new Error("Update the user guide navigation to include each Markdown file once.");
  return guides;
}
