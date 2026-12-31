import type { ToolKind } from "./tool-run-summary.js";

/*
 * Capsule gives agents tools of its own: the browser, the simulator, the board,
 * notes, the team and channels. An agent reports one by its name for programs, such as
 * `mcp__capsule-browser__browser_click`. People read what it does instead.
 */

type Words = [plain: string, doing: string, done: string];

const OWN_TOOLS: Record<string, { words: Words; kind?: ToolKind }> = {
  browser_status: { words: ["Check the page", "Checking the page", "Checked the page"], kind: "browse" },
  browser_navigate: { words: ["Open", "Opening", "Opened"], kind: "browse" },
  browser_snapshot: { words: ["Read the page", "Reading the page", "Read the page"], kind: "browse" },
  browser_click: { words: ["Click in the page", "Clicking in the page", "Clicked in the page"], kind: "browse" },
  browser_type: { words: ["Type in the page", "Typing in the page", "Typed in the page"], kind: "browse" },
  browser_select: { words: ["Choose an option in the page", "Choosing an option in the page", "Chose an option in the page"], kind: "browse" },
  browser_press: { words: ["Press a key in the page", "Pressing a key in the page", "Pressed a key in the page"], kind: "browse" },
  browser_scroll: { words: ["Scroll the page", "Scrolling the page", "Scrolled the page"], kind: "browse" },
  browser_screenshot: { words: ["Take a picture of the page", "Taking a picture of the page", "Took a picture of the page"], kind: "browse" },
  browser_hover: { words: ["Point at something in the page", "Pointing at something in the page", "Pointed at something in the page"], kind: "browse" },
  browser_drag: { words: ["Drag something in the page", "Dragging something in the page", "Dragged something in the page"], kind: "browse" },
  browser_wait: { words: ["Wait for the page", "Waiting for the page", "Waited for the page"], kind: "browse" },
  browser_history: { words: ["Go back, forward or reload", "Going back, forward or reloading", "Went back, forward or reloaded"], kind: "browse" },
  browser_view: { words: ["Change the page’s size or theme", "Changing the page’s size or theme", "Changed the page’s size or theme"], kind: "browse" },
  browser_evaluate: { words: ["Run JavaScript in the page", "Running JavaScript in the page", "Ran JavaScript in the page"], kind: "browse" },
  browser_diagnostics: { words: ["Check the page for errors", "Checking the page for errors", "Checked the page for errors"], kind: "browse" },
  simulator_status: { words: ["Check the simulator", "Checking the simulator", "Checked the simulator"] },
  simulator_screenshot: { words: ["Take a picture of the simulator", "Taking a picture of the simulator", "Took a picture of the simulator"] },
  simulator_tap: { words: ["Tap in the simulator", "Tapping in the simulator", "Tapped in the simulator"] },
  simulator_swipe: { words: ["Swipe in the simulator", "Swiping in the simulator", "Swiped in the simulator"] },
  simulator_type: { words: ["Type in the simulator", "Typing in the simulator", "Typed in the simulator"] },
  simulator_key: { words: ["Press a key in the simulator", "Pressing a key in the simulator", "Pressed a key in the simulator"] },
  simulator_home: { words: ["Go to the Home Screen", "Going to the Home Screen", "Went to the Home Screen"] },
  simulator_open_url: { words: ["Open a link in the simulator", "Opening a link in the simulator", "Opened a link in the simulator"] },
  simulator_apps: { words: ["List the simulator’s apps", "Listing the simulator’s apps", "Listed the simulator’s apps"] },
  simulator_launch: { words: ["Open an app in the simulator", "Opening an app in the simulator", "Opened an app in the simulator"] },
  create_task: { words: ["Add a task to the board", "Adding a task to the board", "Added a task to the board"] },
  start_task: { words: ["Start a task on the board", "Starting a task on the board", "Started a task on the board"] },
  list_tasks: { words: ["Read the board", "Reading the board", "Read the board"] },
  remember: { words: ["Suggest a note", "Suggesting a note", "Suggested a note"] },
  read_notes: { words: ["Read the project’s notes", "Reading the project’s notes", "Read the project’s notes"] },
  read_guide: { words: ["Read a guide", "Reading a guide", "Read a guide"] },
  list_team: { words: ["Check the team", "Checking the team", "Checked the team"] },
  read_messages: { words: ["Read the team board", "Reading the team board", "Read the team board"] },
  post_message: { words: ["Post on the team board", "Posting on the team board", "Posted on the team board"] },
  channel_members: { words: ["See who is in the channel", "Checking who is in the channel", "Checked who is in the channel"] },
  channel_read: { words: ["Read the channel", "Reading the channel", "Read the channel"] },
  channel_post: { words: ["Post in the channel", "Posting in the channel", "Posted in the channel"] },
  channel_tasks: { words: ["Read the channel’s tasks", "Reading the channel’s tasks", "Read the channel’s tasks"] },
  channel_finish_task: { words: ["Finish a task in the channel", "Finishing a task in the channel", "Finished a task in the channel"] },
};

const SERVERS = "capsule[-_](?:browser|simulator|tasks|notes|team|channel)";
/** Every way an agent writes one: `mcp__server__tool`, `server: tool`, `server/tool`, `server.tool` and `tool (server MCP Server)`. */
const NAMED = [new RegExp(`^(?:mcp__)?${SERVERS}(?:__|[:/.]\\s*|\\s+)(\\w+)$`, "u"), new RegExp(`^(\\w+)\\s+\\(${SERVERS}(?:\\s+MCP(?:\\s+server)?)?\\)$`, "iu")];

function find(title: string): string | undefined {
  const text = title.trim();
  // One agent reports only the tool. These names say whose they are; "remember" alone could be anyone's.
  const name = NAMED.map((form) => form.exec(text)?.[1]).find(Boolean) ?? (/^(?:(?:browser|simulator)_\w+|read_guide)$/u.test(text) ? text : undefined);
  return name && Object.hasOwn(OWN_TOOLS, name) ? name : undefined;
}

/** The address as a person says it: without the scheme, and without what follows a question mark. */
function pageName(address: string | undefined): string | undefined {
  try {
    const url = new URL(address ?? "");
    return `${url.host.replace(/^www\./u, "")}${url.pathname.replace(/\/$/u, "")}` || undefined;
  } catch { return undefined; }
}

/** What a step with one of Capsule's own tools is, in plain words, or undefined for any other tool. */
export function ownToolLabel(title: string, status?: string, input?: string): string | undefined {
  const name = find(title);
  if (!name) return undefined;
  const [plain, doing, done] = OWN_TOOLS[name]!.words;
  const words = status === "running" ? doing : status === "completed" ? done : plain;
  return name === "browser_navigate" ? `${words} ${pageName(input?.trim()) ?? "a page"}` : words;
}

export function ownToolKind(title: string): ToolKind | undefined {
  const name = find(title);
  return name ? OWN_TOOLS[name]!.kind : undefined;
}

/** What an approval for one of them asks. The page's address, when there is one, is shown under it. */
export function ownToolQuestion(tool: { server: string; tool: string } | undefined): string | undefined {
  const name = tool && find(`mcp__${tool.server}__${tool.tool}`);
  if (!name) return undefined;
  const doing = OWN_TOOLS[name]!.words[1];
  return `Allow ${doing.charAt(0).toLowerCase()}${doing.slice(1)}${name === "browser_navigate" ? " a page" : ""}?`;
}
