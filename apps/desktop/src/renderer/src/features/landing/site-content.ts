/** Where the public site is served. index.html carries the same origin for the home page. */
export const SITE = "https://cpcl.dev";
export const REPO = "https://github.com/realbakari/Capsule-App";
export const guidePath = (file: string) => "/docs/" + file.replace(/\.md$/, "");
export const RELEASE = "0.16.0";
export const RELEASE_DATE = "2026-12-21";
export const RELEASE_URL = `${REPO}/releases/tag/v${RELEASE}`;
export const ASSETS = `${REPO}/releases/download/v${RELEASE}`;
export const MAC_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-arm64.dmg`;
export const WINDOWS_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-x64-setup.exe`;

/*
 * Page titles are plain names, the way a reader looks for them in a tab or a
 * search result. The description says what is on the page, not how to feel.
 */
export const PUBLIC_PAGES = [
  { slug: "features", title: "Features", description: "Plan a release, divide the work among agents, and follow each change through testing and code review." },
  { slug: "about", title: "About Capsule", description: "Capsule brings your projects, conversations, and coding agents together on your computer." },
  { slug: "updates", title: "Changelog", description: "Release notes, downloads, and checksums for Capsule." },
  { slug: "roadmap", title: "Roadmap", description: "Follow Capsule across macOS, Windows, iPhone, and iPad." },
  { slug: "pricing", title: "Pricing", description: "Capsule is free. You pay your agent provider directly for any subscription or API usage." },
  { slug: "resources", title: "Guides", description: "Get started with Capsule, set up your agents, and bring your workflow to other devices." },
  { slug: "faq", title: "Questions", description: "Find answers about agent accounts, local storage, and working across devices." },
  { slug: "support", title: "Support", description: "Get help with setup, report a bug, or share a security issue privately." },
] as const;
export type PublicPageSlug = (typeof PUBLIC_PAGES)[number]["slug"];
export function publicPageForPath(pathname: string) {
  const slug = pathname.replace(/^\/+|\/+$/g, "");
  return PUBLIC_PAGES.find((page) => page.slug === slug);
}

/** Agents with a preset in Capsule. Any other ACP agent can be added by command. */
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
  { category: "Workflow", title: "Plan a project", description: "Turn a release plan into tasks and decide which ones can start together.", file: "board.md" },
  { category: "Workflow", title: "Review and ship", description: "Check the diff, leave feedback, and open a pull request.", file: "review.md" },
  { category: "Workflow", title: "The composer", description: "Give your agent context with files, skills, and instructions.", file: "composer.md" },
  { category: "Workflow", title: "Restore, redo and fork turns", description: "Compare versions of your project or explore a new direction from an earlier message.", file: "checkpoints.md" },
  { category: "Workflow", title: "Terminal, browser and files", description: "Run a project, inspect its files, and check the result in the browser.", file: "projects-and-previews.md" },
  { category: "Connections", title: "Open your workspace in a browser", description: "Follow work from another device and choose who can reply.", file: "reading-from-another-device.md" },
  { category: "Connections", title: "Shared channels", description: "Work with teammates and agents in a shared conversation.", file: "channels.md" },
  { category: "Workflow", title: "The desktop companion", description: "Track tasks and respond to requests while working in another app.", file: "companion.md" },
  { category: "Getting started", title: "Supported behavior and limits", description: "Check which platforms and features your agent supports.", file: "compatibility.md" },
] as const;
