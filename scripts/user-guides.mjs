import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";

const MarkdownIt = createRequire(new URL("../apps/desktop/package.json", import.meta.url))("markdown-it");
/** The menu in reading order. Each guide says in one line what it is for, on the overview and in a search result. */
const groups = {
  "Get started": {
    "quickstart": "Install Capsule, connect an agent and commit a first change.",
    "getting-started": "The choices along the way: folders, permissions and side panels.",
    "concepts": "The words Capsule uses, and what happens in a turn.",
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
      guides.push({ title, group, href: hrefFor(slug), html, sections, description, search });
    }
  }
  const files = (await readdir(directory)).filter(file => file.endsWith(".md"));
  if (new Set(guides.map(guide => guide.href)).size !== files.length || files.length !== guides.length) throw new Error("Update the user guide navigation to include each Markdown file once.");
  return guides;
}
