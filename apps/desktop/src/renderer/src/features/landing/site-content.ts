/** Where the public site is served. cpcl.dev redirects here, so every address the site writes uses this one. */
export const SITE = "https://www.cpcl.dev";
export const REPO = "https://github.com/realbakari/Capsule-App";
export const guidePath = (file: string) => "/docs/" + file.replace(/\.md$/, "");
export const RELEASE = "0.26.0";
export const RELEASE_DATE = "2026-12-31";
export const RELEASE_URL = `${REPO}/releases/tag/v${RELEASE}`;
export const ASSETS = `${REPO}/releases/download/v${RELEASE}`;
export const MAC_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-arm64.dmg`;
export const WINDOWS_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-x64-setup.exe`;

/** Where the reader's choice of light or dark is kept. */
export const THEME_KEY = "capsule.site-theme";

/*
 * `title` heads the page. `search` is the title in a tab or a search result,
 * where it has to say on its own what the page answers.
 */
export const HOME = {
  search: "Capsule: run Claude Code, Codex and Antigravity in one app",
  description: "Put every coding agent to work in one free, open source app. Start a task with Claude Code, finish it with Codex, compare their work and review each change.",
};
export const PUBLIC_PAGES = [
  { slug: "features", title: "Features", search: "Features: switch, compare and review coding agents · Capsule", description: "Switch agents halfway through a task, compare two on the same one, and review what they wrote before you merge it." },
  { slug: "updates", title: "Changelog", search: "Changelog · Capsule", description: "What changed in each release of Capsule, with downloads and checksums." },
  { slug: "faq", title: "Questions", search: "Questions about accounts, cost, privacy and platforms · Capsule", description: "What Capsule costs, which agent accounts it uses, where your code and conversations go, and what it runs on." },
  { slug: "support", title: "Support", search: "Support · Capsule", description: "Get help, report a bug, or report a security issue in private." },
] as const;
export type PublicPageSlug = (typeof PUBLIC_PAGES)[number]["slug"];

/** Agents Capsule can run. */
export const AGENTS = [
  { id: "claude", name: "Claude Code" }, { id: "codex", name: "Codex" },
  { id: "antigravity", name: "Antigravity CLI" }, { id: "grok", name: "Grok Build" },
  { id: "copilot", name: "GitHub Copilot" }, { id: "cursor", name: "Cursor" },
  { id: "opencode", name: "OpenCode" }, { id: "qwen", name: "Qwen Code" },
  { id: "droid", name: "Factory Droid" }, { id: "kimi", name: "Kimi" },
  { id: "kilocode", name: "Kilo Code" }, { id: "kiro", name: "Kiro" },
] as const;

export interface Question { question: string; answer: string; href: string; /** Asked on the home page too. */ home?: boolean }
export const QUESTIONS: ReadonlyArray<{ group: string; items: readonly Question[] }> = [
  { group: "Accounts and cost", items: [
    { question: "Is Capsule free?", answer: "Yes. It is open source under the MIT license and has no paid plan. You still pay your agent’s provider for what the agent uses.", href: "/terms", home: true },
    { question: "Which accounts do I need?", answer: "An account with at least one coding agent, such as a Claude or ChatGPT plan or an API key. Capsule itself has no account. It installs the agents it supports and takes you through each one’s own sign-in.", href: guidePath("providers.md"), home: true },
    { question: "How is it different from an agent’s own app?", answer: "An agent’s own app runs that agent. Capsule runs all of yours. One can finish what another started, two can try the same task, and a different one can review the result.", href: "/features", home: true },
  ] },
  { group: "Your code", items: [
    { question: "Where do my code and conversations go?", answer: "Conversations, runs and settings are stored on your computer. Checkpoints stay in your Git repository. An agent sends its provider the prompts, code and command output it works with, as it does when you run it yourself.", href: "/privacy", home: true },
    { question: "Can an agent change files without asking me?", answer: "That is your choice for each conversation. Ask is the most careful setting, and Full lets the agent work without stopping. Capsule is not a sandbox, so use Ask in a project you cannot afford to break.", href: guidePath("permissions.md") },
    { question: "Can I bring the sessions I already have?", answer: "Yes, from Claude Code and Codex. Import a session you ran in a terminal and carry on with it in Capsule. The original file is not changed.", href: guidePath("importing-sessions.md"), home: true },
    { question: "Can I undo what an agent did?", answer: "Yes, in a Git project. Restore the files, the conversation or both to an earlier turn. A checkpoint is not a backup, so keep one of those too.", href: guidePath("checkpoints.md") },
    { question: "Does Capsule check that a change works?", answer: "It runs the check you choose, such as your tests, and shows the result. A finished reply only means that the agent stopped.", href: guidePath("verification.md") },
  ] },
  { group: "Platforms and devices", items: [
    { question: "What does it run on?", answer: "Macs with Apple Silicon. There is also an unsigned preview for Windows 10 and 11 on x64, where agent support varies.", href: guidePath("compatibility.md"), home: true },
    { question: "Is there an iPhone app?", answer: "Not in the App Store yet. The iPhone and iPad app is in development. Today you can open your workspace in the browser on your phone.", href: guidePath("reading-from-another-device.md") },
    { question: "Do I need a Gateway?", answer: "No. Capsule runs agents on your computer directly. An OpenClaw Gateway is only for agents that run somewhere else.", href: guidePath("providers.md") },
  ] },
];
