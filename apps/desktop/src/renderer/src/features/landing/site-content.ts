/** Where the public site is served. cpcl.dev redirects here, so every address the site writes uses this one. */
export const SITE = "https://www.cpcl.dev";
export const REPO = "https://github.com/realbakari/Capsule-App";
/** The changelog as RSS. */
export const FEED = "/updates.xml";
export const guidePath = (file: string) => "/docs/" + file.replace(/\.md$/, "");
export const RELEASE = "0.28.0";
export const releaseUrl = (version: string) => `${REPO}/releases/tag/v${version}`;
export const ASSETS = `${REPO}/releases/download/v${RELEASE}`;
export const MAC_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-arm64.dmg`;
export const WINDOWS_DOWNLOAD = `${ASSETS}/Capsule-${RELEASE}-x64-setup.exe`;

/** The changelog, newest first. A release that only repairs is left to its own notes. */
export const RELEASES: ReadonlyArray<{ version: string; date: string; title: string; points: readonly string[] }> = [
  { version: RELEASE, date: "2027-01-01", title: "Show your agents what you mean", points: [
    "Add up to eight pictures and files to a message in a channel. Every agent you name can open them.",
    "A finished task in a channel shows what each agent changed, which checks ran and what was not checked.",
    "Save a conversation with its files and uncommitted changes, and continue on another computer. The file is not encrypted, so keep it private.",
    "A green outline and the agent’s name show when an agent uses a simulator.",
    "Pick an element on the simulator’s screen to add it to your message.",
    "Queued messages continue after a restart, once the interrupted turn finishes.",
  ] },
  { version: "0.27.0", date: "2027-01-01", title: "Channels for you and your agents", points: [
    "Put up to eight agents in one channel, from different makers and projects. Name one with @ to start it, and get asked when they need you.",
    "Write in a channel from a paired browser, and stop or continue the work from there.",
    "Allow a kind of request once for the whole conversation. It ends when you quit Capsule.",
    "34 built-in skills, and a .capsule/skills folder for your own that every agent can read.",
    "An agent’s steps fold into one line that says what was done and whether anything failed.",
    "See the newest usage limits of every agent that reports them.",
    "A project whose own Git settings start programs now waits for your yes, and lists each program. Projects you trusted before may ask once.",
  ] },
  { version: "0.26.0", date: "2026-12-31", title: "Agents that check each other", points: [
    "Pick an agent to read every turn that changes files. What it finds goes back to be fixed.",
    "28 built-in skills cover design, planning, testing, security, releases and more, for any agent.",
    "Sign in to a tool server once in Settings, and every agent Capsule starts on this computer can use it.",
    "A command that deletes files says how many, and how many are not committed.",
    "Pull requests that wait for your review come first, and Quick Look opens files Capsule cannot show.",
    "Restarting for the next update takes one click, and the log says in plain words what happened.",
    "A repository’s own Claude Code settings that can run commands now wait until you trust the project. An older Claude Code may need an update first.",
  ] },
  { version: "0.25.1", date: "2026-12-30", title: "Start a task from any Mac app", points: [
    "Press ⌥⇧Space in any app to hand over a task, or right-click selected text or files and choose Send to Capsule.",
    "Work with several agents in one channel, across projects.",
    "Capsule can install Claude Code, Codex, Grok Build and Copilot for you.",
    "The menu bar shows what needs you, what is working and how much of each limit is left.",
  ] },
  { version: "0.24.0", date: "2026-12-30", title: "Compact before you carry on", points: [
    "Compact a Claude Code or Codex conversation that you reopened or imported before you send anything.",
    "Find a file by its name and line, such as src/index.ts:3.",
    "Pictures and links work inside Markdown files.",
    "A restore writes only the files that changed.",
  ] },
  { version: "0.23.0", date: "2026-12-28", title: "Switch agents in the same conversation", points: [
    "Between turns, pick another agent or model. It gets the conversation so far.",
    "Conversations from newer Codex versions can be imported.",
  ] },
  { version: "0.22.0", date: "2026-12-27", title: "Agents that ask less", points: [
    "Auto asks less often. Claude Code reviews its own actions, and Codex works in a sandbox.",
    "Replies appear as they are written.",
    "PDFs, sound and video open in the panel.",
  ] },
  { version: "0.21.0", date: "2026-12-26", title: "Teams and second opinions", points: [
    "Two to four agents from different makers work on one goal and talk on a shared board.",
    "Ask another agent to check a change, and send back what it finds.",
    "Type /remember to give every agent in a project the same note.",
  ] },
  { version: "0.20.0", date: "2026-12-26", title: "Capsule in your terminal and browser", points: [
    "Type capsule in a project’s folder on a Mac to use the same conversations in a terminal.",
    "Connect a browser straight to the Capsule on your computer from cpcl.dev/app.",
    "Run your project’s check after each turn, and send a failure back to the agent.",
  ] },
  { version: "0.19.0", date: "2026-12-26", title: "Pull requests from start to finish", points: [
    "Merge, close or mark a pull request ready, and run failed checks again.",
    "Settle, snooze, tag or archive several conversations at once.",
    "Your computer stays awake while agents work.",
  ] },
  { version: "0.18.0", date: "2026-12-25", title: "Steps that explain themselves", points: [
    "Each step says what it was for, with the lines it added and removed.",
    "A message you send while Claude Code or Codex works reaches it at its next step.",
    "Your permission rules cover Claude Code, Codex and Muse Code on this computer.",
  ] },
  { version: "0.17.0", date: "2026-12-24", title: "Goals and side chats", points: [
    "Type /goal and what must be true at the end. Claude Code and Codex work until it is.",
    "Type /side to ask a question beside a conversation, even while the agent works.",
    "Comment on the lines of a pull request and post it all as one review.",
  ] },
];

/** Where the reader's choice of light or dark is kept. */
export const THEME_KEY = "capsule.site-theme";

/*
 * `title` heads the page. `search` is the title in a tab or a search result,
 * where it has to say on its own what the page answers.
 */
export const HOME = {
  search: "Capsule: run Claude Code, Codex and Antigravity in one app",
  description: "A free, open source desktop app where Claude Code, Codex and other coding agents work in one channel, hand each other tasks and ask you to decide.",
};
export const PUBLIC_PAGES = [
  { slug: "features", title: "Features", search: "Features: channels, switching, comparing and review · Capsule", description: "Put agents in a channel, switch between them halfway through a task, compare two on the same one, and review what they wrote before you merge it." },
  { slug: "updates", title: "Changelog", search: "Changelog · Capsule", description: "What changed in each release of Capsule, with downloads and checksums." },
  { slug: "faq", title: "Questions", search: "Questions about accounts, cost, privacy and platforms · Capsule", description: "What Capsule costs, which agent accounts it uses, where your code and conversations go, and what it runs on." },
  { slug: "support", title: "Support", search: "Support · Capsule", description: "Get help, report a bug, or report a security issue in private." },
] as const;
/** The pages in `UsePage.tsx`, by the name the footer gives them. */
export const USE_LINKS = [
  { slug: "claude-code-app", label: "Claude Code app" },
  { slug: "codex-app", label: "Codex app" },
  { slug: "agents-talk-to-each-other", label: "Agents that talk" },
  { slug: "claude-code-and-codex", label: "Claude and Codex" },
  { slug: "parallel-coding-agents", label: "Agents in parallel" },
  { slug: "compare-coding-agents", label: "Compare agents" },
  { slug: "review-ai-code", label: "Review agent code" },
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
