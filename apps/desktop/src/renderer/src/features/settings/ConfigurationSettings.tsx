import { APPROVAL_PRESETS, approvalPreset, LONG_COMMAND_SECONDS, TOKEN_FROM_ENVIRONMENT_MASK } from "@capsule/shared";
import type {
  ArchiveInactiveAfter,
  CapsuleSettings,
  PrMergeMethod,
  PrReviewDelivery,
  QuickTaskShortcut,
  ReasoningSummary,
  SandboxMode,
  WebAccess,
} from "@capsule/shared";
import { useEffect, useState, type ReactNode } from "react";
import { AdvancedRows, SettingRow, Switch } from "./controls";
import { isMac, keysText } from "../../lib/keybindings";
import { saveOnEnter } from "../../lib/saved-field";
import { useWorkspace } from "../../lib/workspace";

const WEB_OPTIONS: Array<{ id: WebAccess; label: string }> = [
  { id: "on", label: "On" },
  { id: "ask", label: "Ask first" },
  { id: "off", label: "Off" },
];

const SANDBOX_OPTIONS: Array<{ id: SandboxMode; label: string }> = [
  { id: "ask", label: "Ask first" },
  { id: "off", label: "Off" },
  { id: "strict", label: "Strict" },
];

const REASONING_OPTIONS: Array<{ id: ReasoningSummary; label: string }> = [
  { id: "visible", label: "Shown" },
  { id: "collapsed", label: "Folded" },
  { id: "hidden", label: "Hidden" },
];

const ARCHIVE_OPTIONS: Array<{ id: ArchiveInactiveAfter; label: string }> = [
  { id: "never", label: "Never" },
  { id: "1d", label: "After 1 day" },
  { id: "7d", label: "After 7 days" },
  { id: "30d", label: "After 30 days" },
];
const MERGE_OPTIONS: Array<{ id: PrMergeMethod; label: string }> = [
  { id: "squash", label: "Squash" },
  { id: "merge", label: "Merge commit" },
  { id: "rebase", label: "Rebase" },
];
const REVIEW_OPTIONS: Array<{ id: PrReviewDelivery; label: string }> = [
  { id: "current", label: "This conversation" },
  { id: "new-chat", label: "A new conversation" },
];

interface SectionProps {
  settings: CapsuleSettings;
  onPatch: (next: Partial<CapsuleSettings>) => void;
}

function Choice<T extends string>({ value, options, label, onChange }: {
  value: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  label: string;
  onChange: (next: T) => void;
}) {
  return (
    <select className="field-select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
      {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  );
}

/** A text setting saved when the field loses focus after a change. Tabbing past it writes nothing, least of all into a file a project shares. */
function TextSetting({ value, placeholder, label, multiline, onSave }: {
  value: string;
  placeholder: string;
  label: string;
  multiline?: boolean;
  onSave: (next: string) => void;
}) {
  const save = (next: string) => { if (next !== value) onSave(next); };
  if (multiline) {
    return <textarea className="field-select" aria-label={label} key={value} defaultValue={value} placeholder={placeholder} rows={3} onBlur={(event) => save(event.target.value)} />;
  }
  return (
    <input
      className="field-select"
      aria-label={label}
      key={value}
      defaultValue={value}
      placeholder={placeholder}
      spellCheck={false}
      onBlur={(event) => save(event.target.value)}
      onKeyDown={saveOnEnter}
    />
  );
}

/** What a new conversation starts with. Each of these can be changed per conversation in the composer. */
export function NewConversationsCard({ settings, onPatch, agents, routeRow }: SectionProps & {
  agents: Array<{ id: string; name: string }>;
  /** Where agents run, folded under Advanced because only Gateway users change it. */
  routeRow: ReactNode;
}) {
  return (
    <div className="card">
      <h3>New conversations</h3>
      <SettingRow label="Default agent" setting="defaultAgentId" hint="Selected when you start a conversation.">
        <Choice
          label="Default agent"
          /* Unset, or an agent that has gone, is said as such rather than shown as whichever agent is listed first. */
          value={agents.some((agent) => agent.id === settings.defaultAgentId) ? settings.defaultAgentId! : ""}
          options={[...(agents.some((agent) => agent.id === settings.defaultAgentId) ? [] : [{ id: "", label: "First available" }]), ...agents.map((agent) => ({ id: agent.id, label: agent.name }))]}
          onChange={(defaultAgentId) => { if (defaultAgentId) onPatch({ defaultAgentId }); }}
        />
      </SettingRow>
      <SettingRow label="Workspace" setting="defaultWorkspaceMode" hint="Where a conversation in a Git project starts. A worktree gets its own branch and folder.">
        <Choice
          label="Workspace"
          value={settings.defaultWorkspaceMode}
          options={[{ id: "local", label: "Current checkout" }, { id: "worktree", label: "New worktree" }]}
          onChange={(defaultWorkspaceMode) => onPatch({ defaultWorkspaceMode })}
        />
      </SettingRow>
      <SettingRow label="Permissions" setting="defaultPermission" hint={approvalPreset(settings.defaultPermission).summary}>
        <Choice
          label="Permissions"
          value={approvalPreset(settings.defaultPermission).id}
          options={APPROVAL_PRESETS}
          onChange={(defaultPermission) => onPatch({ defaultPermission: defaultPermission as CapsuleSettings["defaultPermission"] })}
        />
      </SettingRow>
      <SettingRow label="Web search" setting="webAccess" hint="Whether agents may search and read the public web.">
        <Choice label="Web search" value={settings.webAccess} options={WEB_OPTIONS} onChange={(webAccess) => onPatch({ webAccess })} />
      </SettingRow>
      <AdvancedRows>
        <SettingRow label="Sandbox" setting="sandbox" hint="How freely agents may run commands on this computer. Strict also blocks the project terminal.">
          <Choice label="Sandbox" value={settings.sandbox} options={SANDBOX_OPTIONS} onChange={(sandbox) => onPatch({ sandbox })} />
        </SettingRow>
        {routeRow}
      </AdvancedRows>
    </div>
  );
}

export function RepliesCard({ settings, onPatch }: SectionProps) {
  return (
    <div className="card">
      <h3>Replies</h3>
      <SettingRow label="Thinking" setting="reasoningSummary" hint="How the agent’s thinking shows while a turn runs.">
        <Choice label="Thinking" value={settings.reasoningSummary} options={REASONING_OPTIONS} onChange={(reasoningSummary) => onPatch({ reasoningSummary })} />
      </SettingRow>
      <SettingRow label="Charts and mockups" setting="visualReplies" hint="Tell agents, at the start of a conversation, that a reply can show a chart, a diagram or a mockup. Off leaves agents to answer in text.">
        <Switch checked={settings.visualReplies} label="Charts and mockups" onChange={(visualReplies) => onPatch({ visualReplies })} />
      </SettingRow>
      <SettingRow label="Built-in guides" setting="builtInGuides" hint="Agents read Capsule’s own guide for the work at hand: design, tests, security, data and more. Review also marks changed lines where an interface looks careless.">
        <Switch checked={settings.builtInGuides} label="Built-in guides" onChange={(builtInGuides) => onPatch({ builtInGuides })} />
      </SettingRow>
    </div>
  );
}

/*
 * Presets over the switches under Advanced; nothing new is stored. The preset
 * shown is whichever one the switches match, so changing a switch by hand
 * reads as Custom rather than a preset that no longer describes what happens.
 */
const NOTIFICATION_PRESETS = {
  everything: { label: "Everything", values: { notifyRunComplete: true, notifyApprovals: true, notifyLongCommands: true, bounceDockOnAttention: true, dockBadge: true } },
  needed: { label: "When I'm needed", values: { notifyRunComplete: false, notifyApprovals: true, notifyLongCommands: false, bounceDockOnAttention: true, dockBadge: true } },
  app: { label: "Only in the app", values: { notifyRunComplete: false, notifyApprovals: false, notifyLongCommands: false, bounceDockOnAttention: false, dockBadge: false } },
} as const;
type NotificationPreset = keyof typeof NOTIFICATION_PRESETS;

function notificationPreset(settings: SectionProps["settings"]): NotificationPreset | "custom" {
  const match = (Object.keys(NOTIFICATION_PRESETS) as NotificationPreset[]).find((id) =>
    Object.entries(NOTIFICATION_PRESETS[id].values).every(([key, value]) => settings[key as keyof typeof settings] === value));
  return match ?? "custom";
}

/** The system can hide notifications without saying so, and then every switch here looks on while nothing arrives. */
function NotificationTest() {
  const [sent, setSent] = useState<boolean>();
  if (!window.capsule.isDesktop) return null;
  return (
    <SettingRow
      label="Test notification"
      hint={sent === undefined ? "Send one desktop notification to check that they reach you." : sent
        ? "Sent. If nothing appeared, notifications for Capsule are off in your system settings, or a Focus mode is hiding them." : "Notifications are not available on this computer."}
    >
      <div className="setting-inline settings-inline-tight">
        {sent && <button className="chip" type="button" onClick={() => void window.capsule.openNotificationSettings()}>Open system settings</button>}
        <button className="chip" type="button" onClick={() => void window.capsule.testNotification().then(setSent, () => setSent(false))}>Send a test</button>
      </div>
    </SettingRow>
  );
}

/** What the chosen option does. The menu names the others. */
const PRESET_HINTS: Record<NotificationPreset | "custom", string> = {
  everything: "Finished turns, approvals and long commands, while Capsule is in the background.",
  needed: "Only when an agent is waiting on you.",
  app: "Nothing outside the window.",
  custom: "Your own mix, set under Advanced.",
};

export function NotificationsCard({ settings, onPatch }: SectionProps) {
  const preset = notificationPreset(settings);
  return (
    <div className="card">
      <h3>Notifications</h3>
      <SettingRow
        label="Notify me"
        hint={PRESET_HINTS[preset]}
      >
        <select
          className="field-select"
          aria-label="Notification preset"
          value={preset}
          onChange={(event) => {
            const id = event.target.value as NotificationPreset;
            if (id in NOTIFICATION_PRESETS) void onPatch({ ...NOTIFICATION_PRESETS[id].values });
          }}
        >
          {(Object.keys(NOTIFICATION_PRESETS) as NotificationPreset[]).map((id) => <option key={id} value={id}>{NOTIFICATION_PRESETS[id].label}</option>)}
          {preset === "custom" && <option value="custom" disabled>Custom</option>}
        </select>
      </SettingRow>
      <SettingRow
        label="In-app notifications" setting="inAppNotifications"
        hint="While you are in Capsule, show a toast with Open when another conversation finishes, fails or needs you."
      >
        <Switch checked={settings.inAppNotifications} label="In-app notifications" onChange={(inAppNotifications) => onPatch({ inAppNotifications })} />
      </SettingRow>
      <NotificationTest />
      <SettingRow label="Notification sound" setting="notificationSound" hint="Play the system sound with each desktop notification. Focus modes can still silence it.">
        <Switch checked={settings.notificationSound} label="Notification sound" onChange={(notificationSound) => onPatch({ notificationSound })} />
      </SettingRow>
      <SettingRow label="Show what was said" setting="notificationDetails" hint="Quote the reply, the request or the error in desktop notifications. Turn it off if others can see your screen.">
        <Switch checked={settings.notificationDetails} label="Show what was said" onChange={(notificationDetails) => onPatch({ notificationDetails })} />
      </SettingRow>
      <AdvancedRows>
        <SettingRow
          label="Finished turns" setting="notifyRunComplete"
          hint="Notify when a turn finishes, fails or hits a usage limit, or a snooze ends, while Capsule is in the background."
        >
          <Switch checked={settings.notifyRunComplete} label="Finished turns" onChange={(notifyRunComplete) => onPatch({ notifyRunComplete })} />
        </SettingRow>
        <SettingRow
          label="Approvals and questions" setting="notifyApprovals"
          hint="Notify when an agent needs approval or asks you something while Capsule is in the background."
        >
          <Switch checked={settings.notifyApprovals} label="Approvals and questions" onChange={(notifyApprovals) => onPatch({ notifyApprovals })} />
        </SettingRow>
        <SettingRow
          label="Long-running commands" setting="notifyLongCommands"
          hint="Notify when a command that ran without asking is still going while Capsule is in the background."
        >
          <div className="setting-inline">
            <select
              className="field-select"
              aria-label="Long-running command threshold"
              value={settings.longCommandSeconds}
              disabled={!settings.notifyLongCommands}
              onChange={(event) => onPatch({ longCommandSeconds: Number(event.target.value) })}
            >
              {LONG_COMMAND_SECONDS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds < 60 ? `After ${seconds} seconds` : `After ${seconds / 60} minute${seconds === 60 ? "" : "s"}`}
                </option>
              ))}
            </select>
            <Switch checked={settings.notifyLongCommands} label="Long-running commands" onChange={(notifyLongCommands) => onPatch({ notifyLongCommands })} />
          </div>
        </SettingRow>
        <SettingRow label="Bounce the Dock icon" setting="bounceDockOnAttention" hint="When a desktop notification goes out. On Windows the taskbar button flashes instead.">
          <Switch checked={settings.bounceDockOnAttention} label="Bounce the Dock icon" onChange={(bounceDockOnAttention) => onPatch({ bounceDockOnAttention })} />
        </SettingRow>
        <SettingRow label="Dock badge" setting="dockBadge" hint="Count the conversations waiting on you: a decision, a failure, or a finished turn you have not read. On Windows the taskbar button gets a dot instead.">
          <Switch checked={settings.dockBadge} label="Dock badge" onChange={(dockBadge) => onPatch({ dockBadge })} />
        </SettingRow>
      </AdvancedRows>
    </div>
  );
}

export function ChatCard({ settings, onPatch }: SectionProps) {
  const sendOnEnter = settings.composerSendKey !== "cmd-enter";
  return (
    <div className="card">
      <h3>Chat</h3>
      <SettingRow
        label="Send key" setting="composerSendKey"
        hint={sendOnEnter
          ? `Enter or ${keysText("cmd+enter")} sends. Shift+Enter starts a new line. ${keysText("cmd+shift+enter")} sends and starts another conversation.`
          : `${keysText("cmd+enter")} sends. Enter starts a new line. ${keysText("cmd+shift+enter")} sends and starts another conversation.`}
      >
        <Choice
          label="Send key"
          value={settings.composerSendKey}
          options={[{ id: "enter", label: "Enter" }, { id: "cmd-enter", label: keysText("cmd+enter") }]}
          onChange={(composerSendKey) => onPatch({ composerSendKey })}
        />
      </SettingRow>
      <SettingRow
        label="Follow-ups" setting="followUpBehavior"
        hint="What a message sent while the agent works does. Agents that cannot take one mid-turn, and messages with attachments or skills, always wait."
      >
        <Choice
          label="Follow-ups"
          value={settings.followUpBehavior}
          options={[{ id: "steer", label: "Join the running turn" }, { id: "queue", label: "Wait for the turn to end" }]}
          onChange={(followUpBehavior) => onPatch({ followUpBehavior })}
        />
      </SettingRow>
      <SettingRow label="Follow agent in Files" setting="followAgent" hint="While a turn runs, Files shows the file the agent is reading or editing. Opening a file yourself pauses it until the next turn.">
        <Switch checked={settings.followAgent} label="Follow agent in Files" onChange={(followAgent) => onPatch({ followAgent })} />
      </SettingRow>
    </div>
  );
}

export function ConversationsCard({ settings, onPatch }: SectionProps) {
  return (
    <div className="card">
      <h3>Conversations</h3>
      <SettingRow label="Resume after usage limits" setting="autoResumeOnLimit" hint="When a provider’s usage limit stops a turn and says when it resets, send the prompt again then. Off asks each time.">
        <Switch checked={settings.autoResumeOnLimit} label="Resume after usage limits" onChange={(autoResumeOnLimit) => onPatch({ autoResumeOnLimit })} />
      </SettingRow>
      <SettingRow label="Continue after a restart" setting="continueAfterRestart" hint="If Capsule quits during a turn, queue its prompt again when Capsule reopens. Turns on a Gateway are left alone, since the Gateway may still be running them.">
        <Switch checked={settings.continueAfterRestart} label="Continue after a restart" onChange={(continueAfterRestart) => onPatch({ continueAfterRestart })} />
      </SettingRow>
      <SettingRow label="Archive inactive conversations" setting="archiveInactiveAfter" hint="Running, pinned and unread conversations are never archived.">
        <Choice label="Archive inactive conversations" value={settings.archiveInactiveAfter} options={ARCHIVE_OPTIONS} onChange={(archiveInactiveAfter) => onPatch({ archiveInactiveAfter })} />
      </SettingRow>
      <SettingRow label="Confirm before deleting" setting="confirmDelete" hint="Ask before deleting a conversation. Deleting a project always asks.">
        <Switch checked={settings.confirmDelete} label="Confirm before deleting" onChange={(confirmDelete) => onPatch({ confirmDelete })} />
      </SettingRow>
      <SettingRow label="Confirm before archiving" setting="confirmArchive" hint="Ask before archiving a conversation. Without it, Archive offers Undo for a few seconds.">
        <Switch checked={settings.confirmArchive} label="Confirm before archiving" onChange={(confirmArchive) => onPatch({ confirmArchive })} />
      </SettingRow>
    </div>
  );
}

/** The window for handing over a task from any app, and whether its keys work. */
function QuickTaskRow() {
  const { api, keyBindings, setSettingsTab } = useWorkspace();
  const [shortcut, setShortcut] = useState<QuickTaskShortcut>();
  useEffect(() => {
    let shown = true;
    void api.quickTaskShortcut().then((next: QuickTaskShortcut) => { if (shown) setShortcut(next); });
    return () => { shown = false; };
  }, [api, keyBindings]);
  return <SettingRow label="Quick task" hint={`Hand a task to an agent from any app. ${shortcut?.problem ?? ""}`}>
    <button type="button" className="ghost" title="Change the shortcut" onClick={() => setSettingsTab("shortcuts")}>{shortcut?.keys ? keysText(shortcut.keys) : "Set a shortcut"}</button>
    <button type="button" className="ghost" onClick={() => void api.openQuickTask()}>Open</button>
  </SettingRow>;
}

export function DesktopCard({ settings, onPatch }: SectionProps) {
  const { api } = useWorkspace();
  return (
    <div className="card">
      <h3>System</h3>
      <SettingRow label="Launch at login" setting="launchAtLogin" hint="Open Capsule when you sign in to this computer. Needs the installed app.">
        <Switch checked={settings.launchAtLogin} label="Launch at login" onChange={(launchAtLogin) => onPatch({ launchAtLogin })} />
      </SettingRow>
      {api.isDesktop && isMac() ? <QuickTaskRow /> : null}
      <SettingRow label="Menu bar" setting="showMenuBarExtra" hint="Show Capsule in the menu bar, with what needs you, who is working and each agent’s limits.">
        <Switch checked={settings.showMenuBarExtra} label="Menu bar" onChange={(showMenuBarExtra) => onPatch({ showMenuBarExtra })} />
      </SettingRow>
      <SettingRow label="Keep computer awake" setting="keepAwakeWhileRunning" hint="Stop the computer from sleeping while an agent works or your phone is connected, and for a minute after. The display can still turn off.">
        <Switch checked={settings.keepAwakeWhileRunning} label="Keep computer awake" onChange={(keepAwakeWhileRunning) => onPatch({ keepAwakeWhileRunning })} />
      </SettingRow>
      <SettingRow label="Download updates automatically" setting="autoDownloadUpdates" hint="Capsule restarts to install only when you ask, after running work finishes.">
        <Switch checked={settings.autoDownloadUpdates} label="Download updates automatically" onChange={(autoDownloadUpdates) => onPatch({ autoDownloadUpdates })} />
      </SettingRow>
      <SettingRow label="Agents open any website" setting="agentBrowserPage" hint="Off, an agent can open only pages this computer serves, such as the site it is building. On, it can open any website without asking. Either way it uses a page of its own that you can watch in the reply, with none of your sign-ins.">
        <Switch checked={settings.agentBrowserPage} label="Agents open any website" onChange={(agentBrowserPage) => onPatch({ agentBrowserPage })} />
      </SettingRow>
      <AdvancedRows>
        <SettingRow label="Agent simulator access" setting="agentSimulatorAccess" hint="Let an agent on this computer see and drive the iOS Simulator attached in a conversation’s Simulator panel.">
          <Switch checked={settings.agentSimulatorAccess} label="Agent simulator access" onChange={(agentSimulatorAccess) => onPatch({ agentSimulatorAccess })} />
        </SettingRow>
      </AdvancedRows>
    </div>
  );
}

/*
 * Capsule cannot hand an API key to an agent the Gateway starts: the agent
 * reads the Gateway's environment. This says where to put one instead.
 */
export function GatewayApiKeysRow() {
  return (
    <SettingRow
      label="API keys"
      stacked
      hint="Agents on a Gateway read keys from the Gateway’s environment, not from Capsule. Their own sign-in works without one. A Gateway installed as a service does not read your shell, so set keys where it starts."
    >
      <pre className="mono settings-snippet">OPENAI_API_KEY=… ANTHROPIC_API_KEY=… openclaw gateway run</pre>
    </SettingRow>
  );
}

export function SkillCatalogCard({ settings, onPatch }: SectionProps) {
  return (
    <div className="card">
      <h3>Skill catalog</h3>
      <SettingRow
        label="skills.sh token"
        hint="Optional. Adds install counts to the catalog. The token expires about every 12 hours. Without one, the catalog reads skills from GitHub."
      >
        <input
          className="field-select"
          type="password"
          aria-label="skills.sh token"
          autoComplete="off"
          spellCheck={false}
          key={settings.skillsShToken ?? ""}
          defaultValue=""
          placeholder={settings.skillsShToken === TOKEN_FROM_ENVIRONMENT_MASK ? "From environment" : settings.skillsShToken ? "Saved" : "Optional"}
          onBlur={(event) => {
            const next = event.target.value.trim();
            if (next) onPatch({ skillsShToken: next });
          }}
          onKeyDown={saveOnEnter}
        />
      </SettingRow>
      {settings.skillsShToken === TOKEN_FROM_ENVIRONMENT_MASK ? (
        <p className="faint">Capsule started with <code>VERCEL_OIDC_TOKEN</code> set and is using it. It is not saved. A token entered here is used instead.</p>
      ) : settings.skillsShToken && (
        <div className="setting-inline">
          <span className="faint">A skills.sh token is saved, encrypted where this computer allows it.</span>
          <button type="button" className="ghost" onClick={() => onPatch({ skillsShToken: "" })}>
            Clear token
          </button>
        </div>
      )}
    </div>
  );
}

/** Diffs, pull requests, then commits and branches: three sections, the order someone reviewing work meets them. */
export function GitCard({ settings, onPatch }: SectionProps) {
  /* These act without asking, so the folded row says which are on. */
  const automations = [
    settings.prWatchAndFix && "Watch and fix",
    settings.prAutoMerge && "Auto-merge",
    settings.autoSettleMerged && "Settle after merge",
    settings.prWatchUntilMerged && "Watch until merged",
  ].filter(Boolean);
  return (
    <>
      <div className="card">
        <h3>Diffs</h3>
        <SettingRow label="Diff layout" setting="diffLayout" hint="For Review and pull request diffs. Diffs inside a conversation stay one column.">
          <Choice label="Diff layout" value={settings.diffLayout} options={[{ id: "split", label: "Side by side" }, { id: "unified", label: "One column" }]} onChange={(diffLayout) => onPatch({ diffLayout })} />
        </SettingRow>
        <SettingRow label="Diff files" setting="diffFileState" hint="Whether each changed file starts open or folded.">
          <Choice label="Diff files" value={settings.diffFileState} options={[{ id: "expanded", label: "Open" }, { id: "collapsed", label: "Folded" }]} onChange={(diffFileState) => onPatch({ diffFileState })} />
        </SettingRow>
        <SettingRow label="Ignore whitespace" setting="diffIgnoreWhitespace" hint="Review starts with whitespace-only changes hidden. Review’s View menu can switch it per conversation.">
          <Switch checked={settings.diffIgnoreWhitespace} label="Ignore whitespace in Review" onChange={(diffIgnoreWhitespace) => onPatch({ diffIgnoreWhitespace })} />
        </SettingRow>
      </div>
      <div className="card">
        <h3>Pull requests</h3>
        <p className="muted">Uses the GitHub CLI (<span className="mono">gh</span>) when it is installed and signed in.</p>
        <SettingRow label="Create draft pull requests" setting="prDraft" hint="Open pull requests as drafts.">
          <Switch checked={settings.prDraft} label="Create draft pull requests" onChange={(prDraft) => onPatch({ prDraft })} />
        </SettingRow>
        <SettingRow label="Pull request merge method" setting="prMergeMethod" hint="Used when Capsule merges a pull request.">
          <Choice label="Pull request merge method" value={settings.prMergeMethod} options={MERGE_OPTIONS} onChange={(prMergeMethod) => onPatch({ prMergeMethod })} />
        </SettingRow>
        <AdvancedRows summary={automations.length ? `On: ${automations.join(", ")}` : undefined}>
          <SettingRow label="Watch and fix pull requests" setting="prWatchAndFix" hint="When checks fail on a pull request you opened, ask the agent to fix them and push.">
            <Switch checked={settings.prWatchAndFix} label="Watch and fix pull requests" onChange={(prWatchAndFix) => onPatch({ prWatchAndFix })} />
          </SettingRow>
          <SettingRow label="Send check fixes to" setting="prReviewDelivery" hint="Where the prompt to fix failing checks goes.">
            <Choice label="Send check fixes to" value={settings.prReviewDelivery} options={REVIEW_OPTIONS} onChange={(prReviewDelivery) => onPatch({ prReviewDelivery })} />
          </SettingRow>
          <SettingRow label="Auto-merge when ready" setting="prAutoMerge" hint="Merge a pull request you opened once its checks pass. Capsule must be running.">
            <Switch checked={settings.prAutoMerge} label="Auto-merge when ready" onChange={(prAutoMerge) => onPatch({ prAutoMerge })} />
          </SettingRow>
          <SettingRow label="Settle merged conversations" setting="autoSettleMerged" hint="When a watched pull request merges, settle the conversation that opened it. A new message brings it back.">
            <Switch checked={settings.autoSettleMerged} label="Settle merged conversations" onChange={(autoSettleMerged) => onPatch({ autoSettleMerged })} />
          </SettingRow>
          <SettingRow label="Continue watching until merged" setting="prWatchUntilMerged" hint="Keep checking an open pull request until it is merged or closed.">
            <Switch checked={settings.prWatchUntilMerged} label="Continue watching until merged" onChange={(prWatchUntilMerged) => onPatch({ prWatchUntilMerged })} />
          </SettingRow>
          <SettingRow label="Pull request instructions" setting="prInstructions" hint="Added when the agent writes a pull request title and description." stacked>
            <TextSetting multiline label="Pull request instructions" value={settings.prInstructions ?? ""} placeholder="Add pull request guidance…" onSave={(prInstructions) => onPatch({ prInstructions })} />
          </SettingRow>
        </AdvancedRows>
      </div>
      <div className="card">
        <h3>Commits and branches</h3>
        <SettingRow label="Branch prefix" setting="branchPrefix" hint="Put before the name of each new branch, as in capsule/fix-login. Leave empty for no prefix.">
          <TextSetting label="Branch prefix" value={settings.branchPrefix ?? ""} placeholder="capsule" onSave={(branchPrefix) => onPatch({ branchPrefix })} />
        </SettingRow>
        <SettingRow label="Force push with lease" setting="gitForceWithLease" hint="Push with --force-with-lease, so a rewritten branch updates the remote without overwriting commits you have not seen.">
          <Switch checked={settings.gitForceWithLease} label="Force push with lease" onChange={(gitForceWithLease) => onPatch({ gitForceWithLease })} />
        </SettingRow>
        <AdvancedRows>
          <SettingRow label="Commit instructions" setting="commitInstructions" hint="Added when the agent writes a commit message." stacked>
            <TextSetting multiline label="Commit instructions" value={settings.commitInstructions ?? ""} placeholder="Add commit message guidance…" onSave={(commitInstructions) => onPatch({ commitInstructions })} />
          </SettingRow>
        </AdvancedRows>
      </div>
    </>
  );
}
