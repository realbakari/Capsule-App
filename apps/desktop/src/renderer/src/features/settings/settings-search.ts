import { SETTINGS_SECTION_KEYS, type FileSettingKey } from "@capsule/shared";

/**
 * The searchable catalog of settings.
 *
 * Settings are spread over many sections; without search, finding one means
 * remembering which section it lives in. This catalog holds each setting's
 * title, as its panel shows it, and the section it sits in.
 *
 * Keeping it as data also makes it testable: a title that no longer appears in
 * any panel is a stale entry, and a search result that lands on a section that
 * does not exist is a broken one.
 */

export type SettingsSectionId =
  | "general"
  | "appearance"
  | "agents"
  | "tools"
  | "gateway"
  | "projects"
  | "sourceControl"
  | "skills"
  | "automations"
  | "plugins"
  | "shortcuts"
  | "devices"
  | "diagnostics"
  | "about";

export interface SettingsSearchItem {
  /** What the row is called in its panel. */
  title: string;
  section: SettingsSectionId;
  /** The heading over the row, where that is not its title. */
  heading?: string;
  /** Words a user might search that are not in the title. */
  keywords?: string[];
  /** The settings-file key the row edits, which its panel passes as `setting`. */
  key?: FileSettingKey;
  /** For a row saved apart from the plain settings: the settings-file key it writes, which restoring its section clears too. */
  separateKey?: "theme" | "themeOverrides" | "statusLine";
}

export const SETTINGS_SECTION_LABELS: Record<SettingsSectionId, string> = {
  general: "General",
  appearance: "Appearance",
  agents: "Agents",
  tools: "Tools (MCP)",
  gateway: "Gateway",
  projects: "Projects",
  sourceControl: "Source control",
  skills: "Skills & commands",
  automations: "Automations",
  plugins: "Plugins",
  shortcuts: "Shortcuts",
  devices: "Devices & access",
  diagnostics: "Diagnostics",
  about: "About",
};

export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  { title: "Automations", section: "automations", keywords: ["schedule", "rrule", "cron", "recurring", "nightly", "inbox"] },
  { title: "Plugins", section: "plugins", keywords: ["plugin", "install", "team setup", "git", "zip", "extension", "bundle", "validate"] },
  { title: "Status line", section: "appearance", separateKey: "statusLine", keywords: ["statusline", "status bar", "branch", "context", "script", "footer"] },
  { title: "MCP servers", section: "tools", keywords: ["mcp", "tools", "server", "model context protocol", "env"] },
  { title: "Profiles", section: "agents", keywords: ["profile", "preset", "agent", "model", "effort"] },
  { title: "Response style", section: "agents", keywords: ["style", "output detail", "verbose", "concise", "explanatory", "personal instructions", "tone"] },
  { title: "Open in", section: "projects", key: "openInFavorite", keywords: ["editor", "app", "application", "favorite", "favourite", "open with", "external"] },
  { title: "Worktree location", section: "sourceControl", heading: "Worktrees", key: "worktreesDirectory", keywords: ["storage", "folder", "drive", "directory", "worktrees"] },
  { title: "Launch at login", section: "general", heading: "System", key: "launchAtLogin", keywords: ["startup", "boot", "open"] },
  { title: "Send key", section: "general", heading: "Chat", key: "composerSendKey", keywords: ["enter", "composer", "submit"] },
  { title: "Saved prompts", section: "general", key: "composerPrompts", keywords: ["template", "snippet", "slash", "variables"] },
  { title: "Tags", section: "general", keywords: ["label", "rename tag", "delete tag", "group by tag"] },
  { title: "Share usage reports", section: "general", heading: "Help improve Capsule", key: "analyticsEnabled", keywords: ["analytics", "privacy", "telemetry", "consent"] },
  { title: "Remote access", section: "devices", key: "remoteAccess", keywords: ["browser access", "remote", "pairing", "web", "control", "phone", "qr", "network"] },
  { title: "Allow the web app at cpcl.dev", section: "devices", heading: "Remote access", key: "remoteHostedApp", keywords: ["web app", "hosted", "browser", "cpcl"] },
  { title: "Reach it from anywhere", section: "devices", heading: "Remote access", key: "remoteRelay", keywords: ["relay", "away from home", "another network", "mobile data", "vpn", "phone"] },
  { title: "HTTPS address", section: "devices", heading: "Remote access", key: "remotePublicUrl", keywords: ["proxy", "tunnel", "public url"] },
  { title: "Paired devices", section: "devices", keywords: ["revoke", "sign out", "authorized", "clients", "phone", "browser"] },
  { title: "Terminal command", section: "devices", heading: "Terminal", key: "terminalCommand", keywords: ["cli", "shell", "command line", "capsule command"] },
  { title: "Menu bar", section: "general", heading: "System", key: "showMenuBarExtra", keywords: ["tray", "status bar", "extra"] },
  { title: "Voice", section: "general", keywords: ["dictation", "dictate", "microphone", "speech", "speech recognition", "talk", "language"] },
  { title: "Resume after usage limits", section: "general", heading: "Conversations", key: "autoResumeOnLimit", keywords: ["usage limit", "rate limit", "reset", "resume", "quota", "auto-resume"] },
  { title: "Agents open any website", section: "general", heading: "System", key: "agentBrowserPage", keywords: ["browser", "web", "page", "background", "allow", "permission", "preview"] },
  { title: "Agent simulator access", section: "general", heading: "System", key: "agentSimulatorAccess", keywords: ["ios", "simulator", "device", "xcode", "touch", "attach"] },
  { title: "Process monitor", section: "diagnostics", keywords: ["cpu", "memory", "processes", "pid", "slow"] },
  { title: "Permission rules", section: "agents", keywords: ["allow", "deny", "ask", "approval", "always allow"] },
  { title: "Local performance", section: "diagnostics", keywords: ["freeze", "timings", "slow", "git", "preview"] },
  { title: "Download updates automatically", section: "general", heading: "System", key: "autoDownloadUpdates", keywords: ["update", "release", "background"] },
  { title: "Quick task", section: "general", heading: "System", keywords: ["shortcut", "hotkey", "any app", "global", "capture"] },
  { title: "Keep computer awake", section: "general", heading: "System", key: "keepAwakeWhileRunning", keywords: ["sleep", "power", "running"] },
  { title: "Notify me", section: "general", heading: "Notifications", keywords: ["notification", "preset", "everything", "needed", "only in the app", "quiet", "alert"] },
  { title: "Finished turns", section: "general", heading: "Notifications", key: "notifyRunComplete", keywords: ["notification", "alert", "run complete", "response completions", "done"] },
  { title: "Long-running commands", section: "general", heading: "Notifications", key: "notifyLongCommands", keywords: ["notification", "alert", "command", "timeout", "approval"] },
  { title: "Settle merged conversations", section: "sourceControl", heading: "Pull requests", key: "autoSettleMerged", keywords: ["pull request", "merged", "settle", "done"] },
  { title: "Continue after a restart", section: "general", heading: "Conversations", key: "continueAfterRestart", keywords: ["crash", "quit", "resume", "interrupted", "restart"] },
  { title: "Dock badge", section: "general", heading: "Notifications", key: "dockBadge", keywords: ["notification", "unread", "count", "icon"] },
  { title: "Show what was said", section: "general", heading: "Notifications", key: "notificationDetails", keywords: ["notification", "privacy", "preview", "lock screen", "reply"] },
  { title: "Notification sound", section: "general", heading: "Notifications", key: "notificationSound", keywords: ["notification", "sound", "silent", "alert"] },
  { title: "In-app notifications", section: "general", heading: "Notifications", key: "inAppNotifications", keywords: ["notification", "toast", "banner", "another conversation"] },
  { title: "Approvals and questions", section: "general", heading: "Notifications", key: "notifyApprovals", keywords: ["notification", "permission", "approval requests"] },
  { title: "Bounce the Dock icon", section: "general", heading: "Notifications", key: "bounceDockOnAttention", keywords: ["notification", "attention", "draw attention"] },
  { title: "Archive inactive conversations", section: "general", heading: "Conversations", key: "archiveInactiveAfter", keywords: ["cleanup", "old threads", "auto-archive"] },
  { title: "Follow-ups", section: "general", heading: "Chat", key: "followUpBehavior", keywords: ["queue", "steer", "send during a turn"] },
  { title: "Confirm before deleting", section: "general", heading: "Conversations", key: "confirmDelete", keywords: ["confirmation", "delete", "ask"] },
  { title: "Confirm before archiving", section: "general", heading: "Conversations", key: "confirmArchive", keywords: ["confirmation", "archive", "ask"] },

  { title: "Theme", section: "appearance", key: "appearanceTheme", keywords: ["dark", "light", "system", "dark mode", "colour scheme"] },
  { title: "Text size", section: "appearance", heading: "Text and layout", key: "transcriptSize", keywords: ["font size", "type", "transcript"] },
  { title: "Code text size", section: "appearance", heading: "Text and layout", key: "codeTextSize", keywords: ["font size", "code", "monospace", "diff", "preview"] },
  { title: "Terminal font size", section: "appearance", heading: "Text and layout", key: "terminalFontSize", keywords: ["font size", "terminal", "shell", "console"] },
  { title: "Option as Meta in the terminal", section: "appearance", heading: "Text and layout", key: "terminalOptionKey", keywords: ["alt", "option", "meta", "terminal", "shell", "emacs"] },
  { title: "Conversation width", section: "appearance", heading: "Text and layout", key: "transcriptWidth", keywords: ["column", "measure", "transcript", "chat width"] },
  { title: "Time format", section: "appearance", heading: "Text and layout", key: "timeFormat", keywords: ["clock", "12-hour", "24-hour", "timestamp"] },
  { title: "Tool calls", section: "appearance", heading: "Text and layout", key: "toolCallDisplay", keywords: ["activity", "commands", "folded", "compact"] },
  { title: "Read replies to a screen reader", section: "appearance", heading: "Text and layout", key: "announceReplies", keywords: ["voiceover", "accessibility", "announce", "speak", "blind"] },
  { title: "Accent", section: "appearance", keywords: ["colour", "color", "palette"] },
  { title: "Code font", section: "appearance", heading: "Text and layout", key: "customCodeFont", keywords: ["mono", "monospace", "custom code font", "sf mono", "menlo", "jetbrains", "terminal", "editor"] },
  { title: "Interface font", section: "appearance", heading: "Text and layout", keywords: ["ui font", "rounded", "serif", "typeface"] },
  { title: "Follow agent in Files", section: "general", heading: "Chat", key: "followAgent", keywords: ["files", "follow", "reading", "editing"] },
  { title: "Translucent sidebar", section: "appearance", keywords: ["glass", "blur"] },
  { title: "Contrast", section: "appearance", keywords: ["separation", "borders"] },

  { title: "Default agent", section: "agents", heading: "New conversations", key: "defaultAgentId", keywords: ["harness", "new thread", "model", "provider"] },
  { title: "Workspace", section: "agents", heading: "New conversations", key: "defaultWorkspaceMode", keywords: ["worktree", "isolation", "local", "checkout"] },
  { title: "Permissions", section: "agents", heading: "New conversations", key: "defaultPermission", keywords: ["permission", "approval", "approvals", "ask", "auto", "full", "access"] },
  { title: "Web search", section: "agents", heading: "New conversations", key: "webAccess", keywords: ["internet", "fetch", "web access"] },
  { title: "Sandbox", section: "agents", heading: "New conversations", key: "sandbox", keywords: ["filesystem", "safety"] },
  { title: "Start in Plan mode", section: "agents", heading: "Plan mode", key: "startInPlanMode", keywords: ["plan", "act", "read only", "new conversation"] },
  { title: "Plan and Act models", section: "agents", heading: "Plan mode", key: "modeModels", keywords: ["plan", "act", "model", "mode"] },
  { title: "Charts and mockups", section: "agents", heading: "Replies", key: "visualReplies", keywords: ["chart", "graph", "diagram", "mockup", "visual", "picture"] },
  { title: "Built-in guides", section: "agents", heading: "Replies", key: "builtInGuides", keywords: ["design guidance", "skills", "security", "tests", "interface", "ui", "design notes", "taste", "generic"] },
  { title: "Thinking", section: "agents", heading: "Replies", key: "reasoningSummary", keywords: ["reasoning", "reasoning summary", "chain of thought"] },
  { title: "Installed agents", section: "agents", key: "agentOverrides", keywords: ["harness", "providers", "doctor", "ready", "agent launch options", "binary path", "launch arguments", "args", "environment", "env", "config dir", "second account", "hide agent", "turn off", "disable", "enable"] },

  {
    title: "Where agents run",
    section: "agents", heading: "New conversations", key: "runtimeMode",
    keywords: ["runtime", "route", "direct", "standalone", "openclaw", "gateway", "acp", "offline"],
  },
  { title: "Gateway URL", section: "gateway", key: "gatewayUrl", keywords: ["openclaw", "websocket", "connect", "address"] },
  { title: "Gateway token", section: "gateway", keywords: ["auth", "credential", "keychain", "operator token"] },
  { title: "API keys", section: "gateway", keywords: ["openai", "anthropic", "environment", "credentials", "harness credentials"] },

  { title: "Inbox folder", section: "projects", heading: "Inbox", key: "projectlessFolder", keywords: ["inbox", "projectless", "default folder", "tasks without a project"] },

  { title: "Branch prefix", section: "sourceControl", heading: "Commits and branches", key: "branchPrefix", keywords: ["git", "naming"] },
  { title: "Force push with lease", section: "sourceControl", heading: "Commits and branches", key: "gitForceWithLease", keywords: ["push", "git", "force-with-lease"] },
  { title: "Create draft pull requests", section: "sourceControl", heading: "Pull requests", key: "prDraft", keywords: ["pr", "github", "draft"] },
  { title: "Pull request merge method", section: "sourceControl", heading: "Pull requests", key: "prMergeMethod", keywords: ["squash", "rebase", "pr"] },
  { title: "Diff layout", section: "sourceControl", heading: "Diffs", key: "diffLayout", keywords: ["split", "unified", "side by side"] },
  { title: "Diff files", section: "sourceControl", heading: "Diffs", key: "diffFileState", keywords: ["collapsed", "expanded", "folded"] },
  { title: "Tooling", section: "sourceControl", keywords: ["git", "gh", "github cli", "installed", "signed in"] },
  { title: "Ignore whitespace", section: "sourceControl", heading: "Diffs", key: "diffIgnoreWhitespace", keywords: ["diff", "review", "spaces", "indentation"] },
  { title: "Watch and fix pull requests", section: "sourceControl", heading: "Pull requests", key: "prWatchAndFix", keywords: ["ci", "checks", "pr"] },
  { title: "Auto-merge when ready", section: "sourceControl", heading: "Pull requests", key: "prAutoMerge", keywords: ["merge", "green", "pr"] },
  { title: "Continue watching until merged", section: "sourceControl", heading: "Pull requests", key: "prWatchUntilMerged", keywords: ["poll", "pr"] },
  { title: "Send check fixes to", section: "sourceControl", heading: "Pull requests", key: "prReviewDelivery", keywords: ["pr", "chat", "review delivery", "ci", "failing checks"] },
  { title: "Commit instructions", section: "sourceControl", heading: "Commits and branches", key: "commitInstructions", keywords: ["message", "template"] },
  { title: "Pull request instructions", section: "sourceControl", heading: "Pull requests", key: "prInstructions", keywords: ["pr", "template"] },

  { title: "skills.sh token", section: "skills", heading: "Skill catalog", keywords: ["catalog", "install counts"] },
  { title: "Commands", section: "skills", keywords: ["slash", "custom commands", "prompt", "template", "commands folder"] },
  { title: "Other tools’ folders", section: "skills", keywords: ["commands", "prompts", "import"] },

  { title: "Shortcuts", section: "shortcuts", keywords: ["keys", "bindings", "keyboard", "keybindings.json", "chord", "vim", "emacs"] },
  { title: "Themes", section: "appearance", separateKey: "theme", keywords: ["theme", "colours", "colors"] },
  { title: "Customize colours", section: "appearance", separateKey: "themeOverrides", keywords: ["customize colors", "palette", "background", "foreground"] },
  { title: "Import and share", section: "appearance", keywords: ["import theme", "share string", "themes folder", "theme file", "copy theme"] },
  { title: "Backdrop", section: "appearance", separateKey: "theme", keywords: ["background", "wallpaper", "image", "scene", "dim"] },
  { title: "Troubleshooting", section: "diagnostics", keywords: ["logs", "log", "support", "export", "bug report", "copy diagnostics", "version"] },
  { title: "Version", section: "about", keywords: ["build", "release"] },
];

export interface SettingsSearchResult extends SettingsSearchItem {
  sectionLabel: string;
}

/**
 * Rank matches so a title hit outranks its heading's, which outranks a keyword
 * hit, and a prefix outranks a mid-word match. Without that, searching "font" puts "Code font" below
 * whatever happens to mention fonts in its keywords.
 */
export function searchSettings(query: string, limit = Number.POSITIVE_INFINITY, modified?: ReadonlySet<string>): SettingsSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  if (isModifiedQuery(needle)) return modifiedSettings(needle.slice(MODIFIED.length).trim(), modified ?? new Set());

  const words = needle.split(/\s+/);
  const scored: Array<{ item: SettingsSearchItem; score: number }> = [];
  /* A section's own name finds the section: "appearance" opens Appearance. */
  for (const [section, label] of Object.entries(SETTINGS_SECTION_LABELS) as Array<[SettingsSectionId, string]>) {
    const name = label.toLowerCase();
    const score = name === needle ? 95 : name.startsWith(needle) ? 75 : 0;
    if (score && !SETTINGS_SEARCH_ITEMS.some((item) => item.title.toLowerCase() === name)) scored.push({ item: { title: label, section }, score });
  }
  for (const item of SETTINGS_SEARCH_ITEMS) {
    const title = item.title.toLowerCase();
    const heading = item.heading?.toLowerCase() ?? "";
    let score = 0;
    if (title === needle) score = 100;
    else if (title.startsWith(needle)) score = 80;
    else if (title.includes(needle)) score = 60;
    else if (heading.startsWith(needle)) score = 55;
    else if (item.keywords?.some((word) => word.toLowerCase().startsWith(needle))) score = 40;
    else if (heading.includes(needle)) score = 30;
    else if (item.keywords?.some((word) => word.toLowerCase().includes(needle))) score = 20;
    /* Several words in any order, each found somewhere: "sidebar dark" or "commit instructions". */
    else if (words.length > 1) {
      const text = [title, heading, SETTINGS_SECTION_LABELS[item.section], ...(item.keywords ?? [])].join(" ").toLowerCase();
      if (words.every((word) => text.includes(word))) score = words.every((word) => title.includes(word)) ? 50 : 10;
    }
    if (score > 0) scored.push({ item, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
    .slice(0, limit)
    .map(({ item }) => ({ ...item, sectionLabel: SETTINGS_SECTION_LABELS[item.section] }));
}

/** Sections whose settings can be reset. The others own none, so their reset control hides rather than doing nothing. */
export const SECTIONS_WITH_DEFAULTS: ReadonlySet<string> = new Set(Object.keys(SETTINGS_SECTION_KEYS).filter((section) => SETTINGS_SECTION_KEYS[section]!.length));

const MODIFIED = "@modified";

/** `@modified`, or a prefix of it typed on the way there. */
export function isModifiedQuery(query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle.startsWith(MODIFIED) || (needle.length >= 2 && MODIFIED.startsWith(needle));
}

const isModified = (item: SettingsSearchItem, modified: ReadonlySet<string>): boolean =>
  [item.key, item.separateKey].some((key) => key !== undefined && modified.has(key));

/** What restoring a section clears besides its plain settings. */
export function separateKeys(section: SettingsSectionId): string[] {
  return [...new Set(SETTINGS_SEARCH_ITEMS.flatMap((item) => item.section === section && item.separateKey ? [item.separateKey] : []))];
}

/*
 * Every row some settings file set, in panel order, optionally narrowed by
 * the words after the filter. The answer to "what did I change?".
 */
function modifiedSettings(rest: string, modified: ReadonlySet<string>): SettingsSearchResult[] {
  const sections = Object.keys(SETTINGS_SECTION_LABELS);
  return SETTINGS_SEARCH_ITEMS
    .filter((item) => isModified(item, modified))
    .filter((item) => !rest || [item.title, item.heading ?? "", ...(item.keywords ?? [])].some((word) => word.toLowerCase().includes(rest)))
    .sort((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section))
    .map((item) => ({ ...item, sectionLabel: SETTINGS_SECTION_LABELS[item.section] }));
}

/** What restoring a section will change, by the names on its rows. */
export function resetSummary(section: SettingsSectionId, modified: ReadonlySet<string>): string {
  const names = [...new Set(SETTINGS_SEARCH_ITEMS.filter((item) => item.section === section && isModified(item, modified)).map((item) => item.title))];
  if (!names.length) return `Every setting in ${SETTINGS_SECTION_LABELS[section]} goes back to its default.`;
  const shown = names.slice(0, 6);
  const rest = names.length - shown.length;
  return `${shown.join(", ")}${rest ? ` and ${rest} more` : ""} ${names.length === 1 ? "goes back to its default" : "go back to their defaults"}.`;
}
