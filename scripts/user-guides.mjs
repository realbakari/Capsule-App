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
/*
 * The menu in reading order. Each guide has a line for the overview, then the title and
 * description of its search result, where nobody knows yet that the page is about Capsule.
 */
const groups = {
  "Get started": {
    "quickstart": ["Install Capsule, connect an agent and commit a first change.",
      "Install Capsule and make a first change with an agent",
      "Install Capsule on a Mac or Windows, connect Claude Code, Codex or another agent, send a small task, then review and commit what it changed."],
    "getting-started": ["The choices along the way: folders, permissions and side panels.",
      "Set up projects, worktrees and permissions",
      "Choose which folders become projects, whether an agent works in your checkout or a worktree, and how much it may do before it asks you."],
    "concepts": ["The words Capsule uses, and what happens in a turn.",
      "How Capsule runs coding agents on your computer",
      "What a project, conversation, turn, run and checkpoint are in Capsule, what happens when you send a message, and what stays on your computer."],
    "asking": ["Messages that get the right work the first time, with examples.",
      "How to write prompts for coding agents, with examples",
      "Say what is wrong, what right looks like and how to check it. Clear and vague prompts side by side, for Claude Code, Codex and other agents."],
    "recipes": ["Common jobs from start to finish, each with a message to copy.",
      "Prompts for coding agents: bugs, tests and refactors",
      "Prompts to copy for common jobs: fix a bug, add tests, clean up code, review a branch or upgrade a dependency, and how to check each result."],
    "providers": ["Install and sign in to each agent, or use an API key.",
      "Set up Claude Code, Codex, Copilot and other agents",
      "Install and sign in to each coding agent, use an API key, Amazon Bedrock or Vertex AI instead, and add a second account for Claude Code or Codex."],
    "importing-sessions": ["Bring in what you ran in Claude Code or Codex and carry on.",
      "Import Claude Code and Codex sessions",
      "Open a Claude Code or Codex session that you ran in a terminal, read its prompts and replies, and carry on with it in a desktop app."],
    "windows": ["Install the preview, and what differs from a Mac.",
      "Run coding agents on Windows 10 and 11",
      "Install the Capsule preview on Windows, find out which agents and terminals work there, and see how it differs from the Mac version."],
    "updating": ["Install an update, or choose when Capsule downloads them.",
      "Update Capsule on a Mac or Windows",
      "Install a new version of Capsule with one press, choose whether updates download by themselves, and fix an update that does not install."],
  },
  "Work with an agent": {
    "composer": ["Pick the agent and model, attach files and context, and save prompts.",
      "Choose an agent and model, and attach files",
      "Pick the coding agent, model and effort for each message, attach files, diffs and web pages, use slash commands, stash prompts and dictate."],
    "permissions": ["Decide what an agent may do on its own, plan first, and answer requests.",
      "Control what a coding agent may do without asking",
      "Choose between Ask, Auto and Full for each conversation, have an agent plan before it changes files, and answer its approval requests."],
    "during-a-turn": ["Send into a running turn, stop it, recover from a failure or hand it off.",
      "Steer, queue and stop a coding agent while it works",
      "Send a message into a running turn, queue the next one, set a goal, stop an agent, and carry on after a failure or a usage limit."],
    "projects-and-previews": ["Add a project, give a conversation its own worktree and switch branches.",
      "Git worktrees for coding agents",
      "Add or clone a project, give each conversation its own Git worktree and branch, and bring finished work back into your checkout."],
    "run-and-preview": ["Actions, the browser panel, files and the terminal.",
      "Run a project, browser and terminal beside an agent",
      "Save commands as actions, open your local app in a browser panel, edit files and use a terminal, all beside the agent’s conversation."],
    "memory": ["Short notes that every agent gets when it starts in a project.",
      "Shared project memory for Claude Code, Codex and others",
      "Keep short notes about a project that every coding agent gets when it starts, add them with /remember, and decide on what agents suggest."],
  },
  "Use several agents": {
    "several-agents": ["Which way to combine agents, and what each one costs.",
      "Which way to run several coding agents",
      "Compare agents, form a team, use a board or a channel, or ask for a second opinion. How to choose, and what each way costs."],
    "best-of-n": ["Send one prompt to up to four agents and keep the best result.",
      "Run one prompt on several agents and compare",
      "Send one prompt to up to four coding agents in separate Git worktrees, compare their diffs, checks and time, and keep the best result."],
    "teams": ["Two to four agents split one goal and talk on a shared board.",
      "Agent teams: Claude Code, Codex and others on one goal",
      "Put two to four coding agents from different makers on one goal. One leads and splits the work, and they talk on a board you can write on."],
    "board": ["Queue tasks as cards, and start one when another is done.",
      "Queue tasks for coding agents on a board",
      "Turn tasks into cards that agents work through, start one when another is done, and give each card its own Git worktree."],
    "channels": ["A lasting place where you and several agents work across projects.",
      "Channels for you and several coding agents",
      "Keep up to eight coding agents in one lasting channel across projects, name one to give it a task, and follow the work under your message."],
  },
  "Review and test": {
    "review": ["Read the diff, leave notes, get a second opinion, commit and open a pull request.",
      "Review an agent’s changes, commit and open a PR",
      "Read the diff, keep or reject each change, leave notes on lines, get a second opinion from another agent, then commit and open a pull request."],
    "verification": ["Run a test or build and record whether the turn passed.",
      "Run tests after an agent’s turn",
      "Run your tests or build after a coding agent changes files, see whether that turn passed, and send a failure back for the agent to fix."],
    "checkpoints": ["Put the files, the conversation or both back to an earlier turn.",
      "Undo what a coding agent changed",
      "Every turn in a Git project saves a checkpoint. Put the files, the conversation or both back to an earlier turn, or fork from there."],
    "simulator": ["Run an iOS app beside the conversation.",
      "iOS Simulator beside a coding agent",
      "Watch an agent’s change to your iOS app in a live Simulator beside the conversation, try it yourself, and let the agent tap and look."],
  },
  "Keep track of work": {
    "organizing-conversations": ["Group, filter, tag, archive and delete.",
      "Group, tag, archive and delete conversations",
      "Filter the sidebar by project, group conversations by status or tag, start one from a GitHub issue, and see what archiving cleans up."],
    "staying-on-top": ["Unread turns, snoozing, notifications and the menu bar.",
      "Know which coding agent needs you",
      "See which agents finished, failed or wait for an answer, with unread marks, notifications and the menu bar. Settle, snooze or mute the rest."],
    "mac": ["A shortcut for any app, Send to Capsule, the Dock, Shortcuts and Siri.",
      "Start a coding task from any Mac app",
      "Press a shortcut in any app to hand over a task, send selected text or Finder files to Capsule, and use the Dock, Shortcuts and Siri."],
    "automations": ["Send a prompt or a command on a schedule.",
      "Schedule prompts for coding agents",
      "Send a prompt or a command to Claude Code, Codex or another agent on a schedule, in a new conversation or the same one each time."],
    "usage": ["What your agents last reported about their limits, and tokens by project.",
      "Claude Code and Codex usage limits and tokens",
      "See how much of your Claude Code and Codex limits you have used, when they reset, and how many tokens each project took."],
    "exporting-conversations": ["Save a conversation as Markdown.",
      "Export a coding agent conversation as Markdown",
      "Save a conversation with a coding agent as a Markdown file or copy it, with or without its tool activity and the files it changed."],
  },
  "Customize": {
    "customizing": ["Which file or setting to use for what, with an example of each.",
      "AGENTS.md, skills, hooks or settings: which to use",
      "Choose between AGENTS.md, skills, commands, hooks and permission rules, with an example of each, and tell advice from a guarantee."],
    "skills": ["Instructions you attach to a message.",
      "Skills for Claude Code, Codex and other agents",
      "Use the skills that come with Capsule with any coding agent, attach one to a message, write your own SKILL.md, or install more."],
    "commands": ["Save a prompt as a command that takes arguments.",
      "Custom slash commands for any coding agent",
      "Save a prompt as a Markdown file and run it as a slash command with arguments, file contents and shell output, in any coding agent."],
    "profiles": ["An agent, model, permissions and instructions in one pick.",
      "Agent profiles: a model, permissions and instructions",
      "Save a coding agent, its model, permissions, workspace and instructions as one profile, and start a conversation from it in one pick."],
    "plugins": ["Add commands, skills, themes and hooks together.",
      "Install and write Capsule plugins",
      "Add commands, profiles, skills, hooks, themes and MCP servers together as one plugin, read what it runs first, and write your own."],
    "hooks": ["Run your own command when something happens in a conversation.",
      "Hooks for Claude Code, Codex and other agents",
      "Run your own command when a prompt is sent, a tool finishes, an agent asks permission or a turn ends. The same hook works with every agent."],
    "themes": ["Colors, light and dark, and backdrops.",
      "Themes, colors and backdrops",
      "Choose a light and a dark theme, change its colors with contrast checked, put a backdrop behind the conversation, and write a theme file."],
  },
  "Other devices": {
    "mobile-app": ["Pair a phone to follow work and answer approvals.",
      "Answer coding agents from an iPhone or iPad",
      "Pair a phone with your computer to follow coding agents, answer approvals, send messages, and commit changes away from your desk."],
    "another-computer": ["Take a conversation and its unfinished work with you.",
      "Move a coding agent conversation to another computer",
      "Save a conversation with its unpushed commits and uncommitted files, and continue it in Capsule on another computer."],
    "reading-from-another-device": ["Open your workspace in a browser, or share one conversation.",
      "Follow coding agents from another browser",
      "Open your Capsule workspace in a browser on another device, choose what it may do, and share one conversation as a page to read."],
    "terminal": ["Open projects and conversations from a terminal.",
      "The capsule command: agents in your terminal",
      "Start, follow and answer coding agent conversations from a Mac terminal, share them with the desktop app, and use them in scripts."],
  },
  "Reference": {
    "compatibility": ["What works with each agent and platform, and current limits.",
      "Which coding agents and platforms Capsule supports",
      "What works with Claude Code, Codex, Cursor, Copilot, Antigravity, OpenCode and others, on macOS and Windows, and the current limits."],
    "keyboard-shortcuts": ["Every shortcut, and how to change one.",
      "Capsule keyboard shortcuts for Mac and Windows",
      "Every keyboard shortcut in Capsule for conversations, panels, the terminal and the command palette, and how to change one."],
    "settings-files": ["Every setting, permission rule and MCP server as a file.",
      "Settings files, permission rules and MCP servers",
      "Every setting in Capsule as a file you can edit and share, with permission rules and MCP servers that apply to each coding agent."],
    "project-file": ["Share a project's actions and prompts in capsule.json.",
      "capsule.json: share a project’s actions and prompts",
      "Put a capsule.json at the root of a repository so that everyone who opens it gets the same actions, prompts, icon and workspace."],
    "usage-reports": ["What optional reports contain, and how to turn them on.",
      "What Capsule’s usage reports contain",
      "Usage reports are off until you turn them on. See what they contain, what they never contain, and how to turn them off."],
    "diagnostics": ["Find what went wrong and what to put in a bug report.",
      "Fix a coding agent that fails, hangs or won’t open",
      "Find out why a turn failed, an agent does not stop or Capsule does not open, and what to put in a bug report without private data."],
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
    for (const [slug, [description, ...result]] of Object.entries(entries)) {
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
      const markdown = raw.replace(/^<!-- figure: .* -->\n\n?/gm, "").replace("](../../PRIVACY.md)", "](https://www.cpcl.dev/privacy)").replaceAll("](#", `](https://www.cpcl.dev${hrefFor(slug)}#`).replace(/\]\((?:\.\/)?([\w-]+)\.md(#[^)]*)?\)/g, (_, guide, id = "") => `](https://www.cpcl.dev${hrefFor(guide)}${id})`);
      guides.push({ title, group, href: hrefFor(slug), html, parts, markdown, sections, description, result: { title: result[0], description: result[1] }, search });
    }
  }
  const files = (await readdir(directory)).filter(file => file.endsWith(".md"));
  if (new Set(guides.map(guide => guide.href)).size !== files.length || files.length !== guides.length) throw new Error("Update the user guide navigation to include each Markdown file once.");
  return guides;
}
