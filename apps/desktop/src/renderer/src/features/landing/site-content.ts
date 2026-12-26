/** Where the public site is served. index.html carries the same origin for the home page. */
export const SITE = "https://cpcl.dev";
export const REPO = "https://github.com/realbakari/Capsule-App";
export const guidePath = (file: string) => "/docs/" + file.replace(/\.md$/, "");
export const RELEASE = "0.20.1";
export const RELEASE_DATE = "2026-12-26";
export const RELEASE_URL = `${REPO}/releases/tag/v${RELEASE}`;
export const ASSETS = `${REPO}/releases/download/v${RELEASE}`;
export const MAC_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-arm64.dmg`;
export const WINDOWS_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-x64-setup.exe`;

/*
 * Page titles are plain names, the way a reader looks for them in a tab or a
 * search result. The description says what is on the page, not how to feel.
 */
export const PUBLIC_PAGES = [
  { slug: "features", title: "Features", description: "What you can do in Capsule, from the first message to the commit." },
  { slug: "about", title: "About Capsule", description: "An open source desktop app for working with coding agents." },
  { slug: "updates", title: "Changelog", description: "Release notes, downloads, and checksums for Capsule." },
  { slug: "roadmap", title: "Roadmap", description: "What you can use now, and what is still being built." },
  { slug: "resources", title: "Guides", description: "Set up an agent, review its work, and use Capsule from another device." },
  { slug: "faq", title: "Questions", description: "Agent accounts, where your work is stored, and other devices." },
  { slug: "support", title: "Support", description: "Get help, report a bug, or report a security issue in private." },
] as const;
export type PublicPageSlug = (typeof PUBLIC_PAGES)[number]["slug"];
export function publicPageForPath(pathname: string) {
  const slug = pathname.replace(/^\/+|\/+$/g, "");
  return PUBLIC_PAGES.find((page) => page.slug === slug);
}

/** Agents Capsule can run. */
export const AGENTS = [
  { id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" },
  { id: "gemini", name: "Gemini CLI" }, { id: "grok", name: "Grok Build" },
  { id: "copilot", name: "GitHub Copilot" }, { id: "cursor", name: "Cursor" },
  { id: "opencode", name: "OpenCode" }, { id: "qwen", name: "Qwen Code" },
  { id: "droid", name: "Factory Droid" }, { id: "kimi", name: "Kimi" },
  { id: "kilocode", name: "Kilo Code" }, { id: "kiro", name: "Kiro" },
] as const;

export const GUIDES = [
  { category: "Getting started", title: "Your first conversation", description: "Make and review your first change in a local project.", file: "getting-started.md" },
  { category: "Getting started", title: "Connect your coding agent", description: "Install an agent, sign in, and check which models you can use.", file: "providers.md" },
  { category: "Workflow", title: "The board", description: "Queue tasks so each one starts when the work before it is done.", file: "board.md" },
  { category: "Workflow", title: "Review and commit", description: "Read the diff, leave notes, commit, and open a pull request.", file: "review.md" },
  { category: "Workflow", title: "The message box", description: "Attach files and skills, and set the model and permissions.", file: "composer.md" },
  { category: "Workflow", title: "Restore, redo and fork turns", description: "Go back to an earlier turn, or start again from one.", file: "checkpoints.md" },
  { category: "Workflow", title: "Terminal, browser and files", description: "Run your project and check it beside the conversation.", file: "projects-and-previews.md" },
  { category: "Connections", title: "Open your workspace in a browser", description: "Follow a conversation from another device, and choose whether it can reply.", file: "reading-from-another-device.md" },
  { category: "Connections", title: "Shared channels", description: "Talk with people and agents on a relay your team hosts.", file: "channels.md" },
  { category: "Getting started", title: "Supported behavior and limits", description: "What each agent and platform supports.", file: "compatibility.md" },
] as const;
