import type { HarnessPermissionProfile } from "./harness.js";
import { changesNothing, isEverydayCommand, isPlainPage, isProtectedPath, isSecretPath } from "./everyday-commands.js";
import { isInsideFolder } from "./paths.js";

/**
 * Ask, Auto and Full: how much an agent may do before a person says yes.
 *
 * The stored ids are the older permission profiles, so threads and settings
 * saved before the rename keep their meaning: "strict" is Ask, "default" is
 * Auto, "approve-all" is Full. Each route carries a preset differently, and
 * `approvalCarrier` says how, in words the composer shows next to the choice.
 */
export interface ApprovalPresetSpec {
  id: HarnessPermissionProfile;
  label: "Ask" | "Auto" | "Full";
  summary: string;
}

export const APPROVAL_PRESETS: readonly ApprovalPresetSpec[] = [
  { id: "strict", label: "Ask", summary: "Every edit and command asks first." },
  { id: "default", label: "Auto", summary: "The agent works on its own and asks before anything risky." },
  { id: "approve-all", label: "Full", summary: "Nothing asks. The agent edits and runs commands on its own." },
];

export function approvalPreset(profile: string | undefined): ApprovalPresetSpec {
  return APPROVAL_PRESETS.find((preset) => preset.id === profile) ?? APPROVAL_PRESETS[1]!;
}

/** The one of two permissions that asks more. */
export function stricterPermission(one: HarnessPermissionProfile, other: HarnessPermissionProfile): HarnessPermissionProfile {
  const freedom = (id: HarnessPermissionProfile) => APPROVAL_PRESETS.findIndex((preset) => preset.id === id);
  return freedom(one) < freedom(other) ? one : other;
}

export type ApprovalRoute = "direct" | "gateway" | "mock";

/** enforced: the route does what the preset says. approximated: it does something close, named in `detail`. */
export type ApprovalCarry = "enforced" | "approximated" | "not-carried";

export interface ApprovalCarrier {
  carry: ApprovalCarry;
  detail: string;
  /** The agent's own mode that matches this preset, when Capsule knows the agent's mode names. */
  agentMode?: string;
}

/*
 * The agent's own permission that lines up with each preset, so a person can
 * line the two up in Agent settings.
 */
const AGENT_MODES: Readonly<Record<string, Record<HarnessPermissionProfile, string>>> = {
  claude: { strict: "default", default: "auto", "approve-all": "bypassPermissions" },
  codex: { strict: "supervised", default: "auto", "approve-all": "full-access" },
};

/** An agent's `permissions` setting: the value that asks about everything, and the one that asks only about risk. */
export interface OwnReview { asks: string; reviews: string; /** It checks each step against Capsule's rules, so it may judge the rest itself. */ heedsRules?: true }

/**
 * Agents that can tell routine work from risk better than a list of commands
 * can: Claude Code judges each action, and Codex works inside a sandbox and
 * asks to leave it. Auto hands the judging to them. The rest ask Capsule.
 */
export const OWN_REVIEW: Readonly<Record<string, OwnReview>> = {
  claude: { asks: "default", reviews: "auto", heedsRules: true },
  codex: { asks: "supervised", reviews: "auto" },
};

const GATEWAY: Record<HarnessPermissionProfile, ApprovalCarrier> = {
  strict: { carry: "approximated", detail: "The Gateway cannot ask, so it refuses what needs approval (acpx deny-all)." },
  default: { carry: "approximated", detail: "The Gateway has no middle mode, so commands run without asking too (acpx approve-all)." },
  "approve-all": { carry: "enforced", detail: "The Gateway approves every tool (acpx approve-all)." },
};

export function approvalCarrier(
  profile: string | undefined,
  target: { route: ApprovalRoute; harnessId?: string },
): ApprovalCarrier {
  const preset = approvalPreset(profile).id;
  if (target.route === "mock") {
    return { carry: "not-carried", detail: "The demo runtime asks only when a prompt contains [approval]." };
  }
  if (target.route === "gateway") return GATEWAY[preset];
  const agentMode = target.harnessId ? AGENT_MODES[target.harnessId]?.[preset] : undefined;
  const withMode = (carrier: ApprovalCarrier): ApprovalCarrier => (agentMode ? { ...carrier, agentMode } : carrier);
  if (preset === "approve-all") return withMode({ carry: "enforced", detail: "Capsule allows every request the agent makes." });
  if (target.harnessId === "claude") {
    return withMode({ carry: "enforced", detail: preset === "strict" ? "Capsule shows you every request the agent makes." : "Claude reviews each action, stops what it finds risky, and asks you about the most serious ones." });
  }
  if (target.harnessId === "codex") {
    return withMode({
      carry: "enforced",
      detail: preset === "strict" ? "Codex works read-only and asks to do more." : "Codex works in a sandbox around the folder and asks to go beyond it.",
    });
  }
  return withMode({ carry: "approximated", detail: "The agent’s own mode decides what it asks about, so some actions may not reach you." });
}

/**
 * A preset's menu row: what it means, then a caveat only where this route does
 * not carry it exactly. The agent's own mode id (acceptEdits and the like) is
 * plumbing, not something a person chooses by, so an exact match adds nothing.
 */
export function approvalOptionDetail(profile: string | undefined, target: { route: ApprovalRoute; harnessId?: string }): string {
  const carrier = approvalCarrier(profile, target);
  const summary = approvalPreset(profile).summary;
  if (carrier.carry === "enforced") return summary;
  return `${summary} ${carrier.carry === "not-carried" ? "Not carried here: " : ""}${carrier.detail}`;
}

/** What the agent asked to do, as far as a preset needs to know. */
export interface PermissionAsk {
  /** The ACP tool kind: read, edit, delete, move, search, execute, think, fetch, switch_mode, other. */
  kind?: string;
  locations: readonly string[];
  /** The exact command or page, when the agent reported it in full. */
  command?: string;
  url?: string;
  /** The agent asked to go past its sandbox, or its own settings say a person must answer. */
  insists?: boolean;
  /** The agent runs without asking and stopped at this all the same: it could delete a whole project, home folder or disk. */
  wipes?: boolean;
  /** The turn is only planning, so nothing should change yet. */
  planning?: boolean;
  /** An MCP tool as `server/tool`, when its server is one Capsule itself gave the agent. */
  ownTool?: string;
}

/** Capsule's own tools that change nothing outside Capsule: the team board, channels, and notes a person still has to keep. */
const OWN_READS = new Set(["capsule-team/list_team", "capsule-team/read_messages", "capsule-notes/read_notes", "capsule-notes/read_guide"]);
const OWN_WRITES = new Set(["capsule-team/post_message", "capsule-notes/remember"]);
/**
 * The person put the agent in the channel to talk there, and these tools reach nothing else.
 * What an agent named there may do is asked about in its own conversation.
 */
const OWN_CHANNEL = /^capsule-channel\/channel_[a-z_]+$/u;

/**
 * The person allows the browser for one conversation, in its panel, and that
 * covers reading, clicking and typing there. The browser refuses every call
 * without it, so asking about each step would ask the same thing again.
 */
const OWN_BROWSER = /^capsule-browser\/browser_[a-z]+$/u;
/** These may change something on the page's own site, so a turn that only plans still asks. */
const BROWSER_ACTIONS = new Set(["click", "type", "select", "press", "drag", "evaluate"].map((action) => `capsule-browser/browser_${action}`));

const READ_KINDS = new Set(["read", "search", "think"]);
const EDIT_KINDS = new Set(["edit", "move"]);

/** Full allows everything, except deleting a whole folder the person lives in, and a change by a turn which only plans. */
function allowedByFull(ask: PermissionAsk, workspaceRoot: string | undefined): boolean {
  if (ask.wipes) return false;
  if (!ask.planning || ask.kind === "fetch" || READ_KINDS.has(ask.kind ?? "")) return true;
  return ask.kind === "execute" && Boolean(ask.command && workspaceRoot && changesNothing(ask.command, workspaceRoot));
}

/**
 * Whether Capsule answers a direct agent's permission request itself or shows
 * it. Only Full allows something it cannot place. Under Auto this is what is
 * left after an agent's own review (`OWN_REVIEW`), and everything from an agent
 * without one: it needs every location inside the workspace and a command it
 * recognises, and deleting always asks.
 */
export function directApprovalDecision(
  profile: string | undefined,
  ask: PermissionAsk,
  workspaceRoot: string | undefined,
  /** The project's other folders, which the agent may read but not change. */
  readable: readonly string[] = [],
): "allow" | "ask" {
  const preset = approvalPreset(profile).id;
  if (preset === "approve-all" && allowedByFull(ask, workspaceRoot)) return "allow";
  if (ask.insists) return "ask";
  // Reading what Capsule already holds is neither an edit nor a command, so Ask has nothing to ask.
  if (ask.ownTool && (OWN_READS.has(ask.ownTool) || OWN_CHANNEL.test(ask.ownTool))) return "allow";
  if (ask.ownTool && OWN_BROWSER.test(ask.ownTool) && !(ask.planning && BROWSER_ACTIONS.has(ask.ownTool))) return "allow";
  if (preset === "strict") return "ask";
  if (ask.ownTool && OWN_WRITES.has(ask.ownTool)) return "allow";
  if (!workspaceRoot || !ask.kind) return "ask";
  const inside = ask.locations.every((location) => isInsideFolder(location, workspaceRoot));
  if (ask.locations.some(isSecretPath)) return "ask";
  // A read that does not say which file could be of any file.
  if (ask.kind === "read" && !ask.locations.length) return "ask";
  if (READ_KINDS.has(ask.kind)) return ask.locations.every((location) => [workspaceRoot, ...readable].some((root) => isInsideFolder(location.startsWith("/") ? location : `${workspaceRoot}/${location}`, root))) ? "allow" : "ask";
  if (ask.kind === "fetch") return ask.url && isPlainPage(ask.url) ? "allow" : "ask";
  if (ask.planning) return ask.kind === "execute" && inside && ask.command && changesNothing(ask.command, workspaceRoot) ? "allow" : "ask";
  if (EDIT_KINDS.has(ask.kind)) return ask.locations.length > 0 && inside && !ask.locations.some((location) => isProtectedPath(location, workspaceRoot)) ? "allow" : "ask";
  if (ask.kind === "execute") return inside && ask.command && isEverydayCommand(ask.command, workspaceRoot) ? "allow" : "ask";
  return "ask";
}
