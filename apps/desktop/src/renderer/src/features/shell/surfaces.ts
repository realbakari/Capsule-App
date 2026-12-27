import type { GitStatus } from "@capsule/shared";
import { changesHeadline, gitStanding, plural } from "../../lib/git-plan";
import type { InspectorTab } from "../../lib/workspace";
import { CompareIcon, CpuIcon, DiffSquareIcon, FolderIcon, GlobeIcon, MessageSquareIcon, SmartphoneIcon, UsersIcon } from "./icons";

/**
 * The panel beside the conversation shows one surface at a time. The panel's
 * title picks it. This table is the one
 * place that says which surfaces exist, how each is named and drawn, where it
 * sits, and why it cannot open.
 */
export type InspectorTool = "launcher" | "review" | "browser" | "simulator" | "files" | "side" | "agents" | "compare" | "team";

export interface SurfaceState {
  projectId?: string;
  git?: { isRepo?: boolean };
  /** `false` in a paired viewer, which has no machine to run a simulator on. */
  desktop?: boolean;
  /** The selected conversation has begun, so there is something to ask beside. */
  started?: boolean;
  /** The comparison the selected thread is a candidate in. */
  groupId?: string;
  /** The selected conversation is on a team. */
  team?: boolean;
  platform?: string;
  /** Top-level names in the conversation's folder, for telling an app the simulator can run. */
  folderNames?: readonly string[];
  /** A simulator is attached to this conversation. */
  simulatorAttached?: boolean;
}

export interface Surface {
  tool: Exclude<InspectorTool, "launcher">;
  label: string;
  detail: string;
  icon: typeof DiffSquareIcon;
  /** When it is in the empty panel's list; always, if left out. The panel's title menu names every one offered. */
  inList?: (state: SurfaceState) => boolean;
  /** A keymap command, so the shown keys follow the platform and any rebinding. */
  command?: string;
  /** One key that opens it while the panel's launcher is showing. A letter of the label, which the launcher underlines. */
  key: string;
  blockedBy: (state: SurfaceState) => string | undefined;
}

/* In order: review, look, then the workspace's files. */
export const SURFACES: Surface[] = [
  {
    tool: "review", key: "r",
    label: "Review",
    detail: "Changed files and their diff.",
    icon: DiffSquareIcon,
    // A folder known not to be a repository has nothing to review.
    inList: ({ git }) => git?.isRepo !== false,
    command: "open-review",
    // Unknown until the status loads; only a folder known not to be a repository is blocked.
    blockedBy: ({ git }) => (git?.isRepo === false ? "Available for Git repositories." : undefined),
  },
  {
    tool: "browser", key: "b",
    label: "Browser",
    detail: "Open a local app or URL.",
    icon: GlobeIcon,
    command: "open-browser",
    blockedBy: () => undefined,
  },
  {
    tool: "simulator", key: "m",
    label: "Simulator",
    detail: "Watch and drive an iOS Simulator.",
    icon: SmartphoneIcon,
    inList: ({ folderNames, simulatorAttached }) => Boolean(simulatorAttached) || looksLikeMobileApp(folderNames ?? []),
    blockedBy: ({ desktop, platform }) =>
      desktop === false ? "Available in the desktop app." : platform && platform !== "darwin" ? "Available on macOS with Xcode." : undefined,
  },
  {
    tool: "files", key: "f",
    label: "Files",
    detail: "Browse and edit workspace files.",
    icon: FolderIcon,
    blockedBy: ({ projectId }) => (projectId ? undefined : "Open a project first."),
  },
  {
    tool: "side", key: "s",
    label: "Side chat",
    detail: "Ask a quick question while the agent works.",
    icon: MessageSquareIcon,
    inList: ({ started }) => Boolean(started),
    command: "open-side-chat",
    blockedBy: ({ started }) => (started ? undefined : "Send a message first."),
  },
  { tool: "agents", key: "a", label: "Subagents", detail: "What this conversation’s agent handed to others.", icon: CpuIcon, blockedBy: () => undefined },
  {
    tool: "compare", key: "c",
    label: "Compare",
    detail: "One prompt's results from several agents, side by side.",
    icon: CompareIcon,
    blockedBy: ({ groupId }) => (groupId ? undefined : "Open a conversation from a comparison."),
  },
  {
    tool: "team", key: "t",
    label: "Team",
    detail: "Who is on the team, and what they have told each other.",
    icon: UsersIcon,
    blockedBy: ({ team }) => (team ? undefined : "Open a conversation from a team."),
  },
];

/*
 * A folder the simulator can run: an Xcode project or workspace, a Swift
 * package, XcodeGen or CocoaPods, an `ios` folder (React Native, Flutter,
 * Capacitor, a prebuilt Expo app) or an EAS config. Read from top-level
 * names only, so it costs nothing beyond the listing Files already has.
 */
const MOBILE_APP_MARKERS = [/\.xcodeproj$/, /\.xcworkspace$/, /^Package\.swift$/, /^project\.yml$/, /^Podfile$/, /^ios$/, /^eas\.json$/];

export function looksLikeMobileApp(names: readonly string[]): boolean {
  return names.some((name) => MOBILE_APP_MARKERS.some((marker) => marker.test(name)));
}

/** Can exist here at all: a simulator needs the desktop app on a Mac, Compare a thread from a comparison, and Team one from a team. */
export function offered(surface: Surface, state: SurfaceState): boolean {
  if (surface.tool === "simulator") return !surface.blockedBy({ desktop: state.desktop, platform: state.platform });
  if (surface.tool === "compare") return Boolean(state.groupId);
  if (surface.tool === "team") return Boolean(state.team);
  return true;
}

/** Worth a row in the panel's launcher: offered, and when it is listed only in some states, in one of those. */
export function applies(surface: Surface, state: SurfaceState): boolean {
  return offered(surface, state) && (surface.inList?.(state) ?? true);
}

/** What the launcher can say about each panel from what the workspace already holds. */
export interface SurfaceFacts {
  git?: GitStatus;
  gitError?: string;
  browserUrl?: string;
  simulatorAttached?: boolean;
  /** The file last open in this conversation's folder. */
  lastFile?: string;
  side?: { working: boolean; questions: number };
  agentsWorking?: number;
  compared?: number;
  teamMembers?: number;
}

/** What is in a panel now, or what it is for while there is nothing in it. */
export function surfaceFact(surface: Surface, facts: SurfaceFacts): string {
  return currentFact(surface.tool, facts) ?? surface.detail.replace(/\.$/, "");
}

function currentFact(tool: Surface["tool"], { git, gitError, browserUrl, simulatorAttached, lastFile, side, agentsWorking, compared, teamMembers }: SurfaceFacts): string | undefined {
  switch (tool) {
    case "review": {
      if (gitError) return "Git status could not be read";
      if (!git?.isRepo) return undefined;
      return [changesHeadline(git), gitStanding(git)].filter(Boolean).join(", ");
    }
    case "browser": return pageName(browserUrl);
    case "simulator": return simulatorAttached ? "Attached to this conversation" : undefined;
    case "files": return lastFile;
    case "side": return side?.working ? "Answering" : side?.questions ? `${plural(side.questions, "question")} so far` : undefined;
    case "agents": return agentsWorking ? `${agentsWorking} working` : undefined;
    case "compare": return compared ? `${plural(compared, "agent")} on one prompt` : undefined;
    case "team": return teamMembers ? plural(teamMembers, "member") : undefined;
  }
}

/** An address as a person says it: no scheme, no query, no bare slash. */
function pageName(address: string | undefined): string | undefined {
  if (!address) return undefined;
  try {
    const { host, pathname } = new URL(address);
    return host ? `${host}${pathname === "/" ? "" : pathname}` : undefined;
  } catch { return undefined; }
}

export function toolFromTab(tab: InspectorTab): InspectorTool {
  if (tab === "changes" || tab === "diff") return "review";
  if (tab === "run") return "agents";
  if (tab === "preview") return "files";
  return tab;
}

/** The workspace tab that shows a surface; files show the open document when there is one. */
export function tabForTool(tool: InspectorTool, hasPreview = false): InspectorTab {
  if (tool === "review") return "changes";
  if (tool === "files") return hasPreview ? "preview" : "files";
  if (tool === "launcher") return "launcher";
  return tool;
}
