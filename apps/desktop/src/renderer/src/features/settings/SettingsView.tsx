import { useEffect, useState } from "react";
import { collectTags, type CapsuleSettings, type WritableScope } from "@capsule/shared";
import { routeSettingsPatch, sectionTakesProjectValues, settingsFileTarget, settingsLayerView, type SettingSourceChip } from "../../lib/config-view";
import { SaveToControl, SettingSourceContext, type SettingSourceState } from "../customization/SettingSource";
import { CustomizationDoctor } from "../customization/CustomizationDoctor";
import { PermissionRulesCard } from "../customization/PermissionRulesCard";
import { AppearanceSettings } from "./AppearanceSettings";
import { KeybindingsSettings } from "./KeybindingsSettings";
import { ProcessMonitor } from "./ProcessMonitor";
import { PerformanceDiagnostics } from "./PerformanceDiagnostics";
import { Troubleshooting } from "./Troubleshooting";
import { VoiceSettings } from "./VoiceSettings";
import { RuntimeModeRow } from "./RuntimeModeRow";
import { useRevealSetting } from "./reveal";
import { SourceControlTools } from "./SourceControlTools";
import { WorktreeStorage } from "./WorktreeStorage";
import { OpenInSettings } from "../open-in/OpenInSettings";
import {
  SETTINGS_SECTION_LABELS,
  SECTIONS_WITH_DEFAULTS,
  type SettingsSectionId,
  resetSummary,
} from "./settings-search";
import {
  ChatCard,
  ConversationsCard,
  DesktopCard,
  GatewayApiKeysRow,
  GitCard,
  NewConversationsCard,
  NotificationsCard,
  RepliesCard,
  SkillCatalogCard,
} from "./ConfigurationSettings";
import { AboutCard } from "./AboutModal";
import { CommandsCard } from "./CommandsCard";
import { McpServersSettings } from "../customization/McpServersSettings";
import { AutomationsSettings } from "../automations/AutomationsSettings";
import { StatusLineSettings } from "../status-line/StatusLineSettings";
import { ProfilesCard, ResponseStyleCard } from "../customization/ProfilesCard";
import { RemoteAccessSettings } from "./RemoteAccessSettings";
import { AnalyticsSettings } from "./AnalyticsSettings";
import { PlanModeCard } from "./PlanModeSettings";
import { SavedPromptsSettings } from "./SavedPromptsSettings";
import { TagsSettings } from "../threads/TagsSettings";
import { AdvancedRows, FoldedSection, SettingRow } from "./controls";
import { PluginsPanel } from "../plugins/PluginsPanel";
import { ChartIcon, CpuIcon, FileIcon, FolderIcon, GitBranchIcon, GridIcon, HistoryIcon, InfoIcon, KeyboardIcon, LinkIcon, SettingsIcon, SmartphoneIcon, SparkIcon, SunIcon, MoreHorizontalIcon, WrenchIcon } from "../shell/icons";
import { formatProjectRoot } from "../../lib/paths";
import { copyAnchor, type MenuAnchor } from "../../lib/action-menu";
import { formatUserError } from "../../lib/errors";
import { useToasts } from "../../lib/toasts";
import { modifiedKeys } from "../../lib/config-view";
import { dictationUnavailableReason } from "../../lib/dictation";
import { shortcutLabel } from "../../lib/keybindings";
import { useWorkspace } from "../../lib/workspace";
import { ActionMenu } from "../shell/ActionMenu";
import { SettingSource } from "../customization/SettingSource";

/*
 * Sections a user can name before they open them. The old list had a
 * "Configuration" tab holding seven unrelated cards while "General" held four
 * settings that overlapped them — "Default agent" in one, "Agent defaults" in
 * the other. Each card now sits under the heading someone would look in.
 */
/* Each section has a mark and, after the first two, a small group heading, so the list scans at a glance. */
export const SETTINGS_TABS: Array<{ id: SettingsSectionId; label: string; icon: typeof SettingsIcon; group?: string }> = [
  { id: "general", label: "General", icon: SettingsIcon },
  { id: "appearance", label: "Appearance", icon: SunIcon },
  { id: "agents", label: "Agents", icon: CpuIcon, group: "Runtime" },
  { id: "tools", label: "Tools (MCP)", icon: WrenchIcon },
  { id: "gateway", label: "Gateway", icon: LinkIcon },
  { id: "projects", label: "Projects", icon: FolderIcon, group: "Code" },
  { id: "sourceControl", label: "Source control", icon: GitBranchIcon },
  { id: "skills", label: "Skills & commands", icon: SparkIcon },
  { id: "automations", label: "Automations", icon: HistoryIcon },
  { id: "plugins", label: "Plugins", icon: GridIcon },
  { id: "shortcuts", label: "Shortcuts", icon: KeyboardIcon, group: "App" },
  { id: "devices", label: "Devices & access", icon: SmartphoneIcon },
  { id: "diagnostics", label: "Diagnostics", icon: ChartIcon },
  { id: "about", label: "About", icon: InfoIcon },
];


const counted = (count: number, noun: string) => count === 0 ? "None" : `${count} ${noun}${count === 1 ? "" : "s"}`;

/** What applies to a whole section and is rarely wanted. */
function SectionMenu({ label, disabled, file, onRestore }: { label: string; /** Why nothing can be restored. */ disabled?: string; /** The settings file this section saves to. */ file?: { name: string; open: () => void }; onRestore: () => void }) {
  const [anchor, setAnchor] = useState<MenuAnchor>();
  return <>
    <button type="button" className="icon-btn" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={Boolean(anchor)}
      onClick={(event) => setAnchor(copyAnchor(event.currentTarget.getBoundingClientRect()))}>
      <MoreHorizontalIcon size={14} />
    </button>
    {anchor && <ActionMenu
      items={[...(file ? [{ id: "file", label: `Open ${file.name}`, icon: "file" as const }] : []), { id: "restore", label: "Restore defaults", icon: "history", enabled: !disabled, title: disabled }]}
      point={{ x: anchor.left, y: anchor.bottom }} anchor={anchor} keyboard
      onClose={() => setAnchor(undefined)}
      onSelect={(id) => { setAnchor(undefined); if (id === "file") file?.open(); else onRestore(); }} />}
  </>;
}

export function SettingsView() {
  const {
    status,
    harnesses: harnessList,
    api,
    newProjectName,
    setNewProjectName,
    createProject,
    createProjectFromFolder,
    pickProjectDirectory,
    project,
    projects,
    deleteProject,
    setProjectId,
    setView,
    settings: userSettings,
    updateSettings,
    config,
    setConfigValue,
    agents,
    connected,
    settingsTab: tab,
    setConfirm,
    resetSettingsSection: resetSection,
    refresh,
    sessions,
    keyBindings,
  } = useWorkspace();

  const { show: showToast } = useToasts();
  const [url, setUrl] = useState(userSettings?.gatewayUrl ?? "");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useRevealSetting(tab);
  /* Where changes go while a project is open. Back to You when the project changes. */
  const [saveTo, setSaveTo] = useState<{ projectId?: string; scope: WritableScope }>({ scope: "user" });
  const projectConfig = config?.project;
  const target: WritableScope = projectConfig && saveTo.projectId === projectConfig.projectId ? saveTo.scope : "user";
  const canWriteFiles = api.isDesktop === true && !config?.safeMode;

  useEffect(() => {
    if (userSettings?.gatewayUrl) setUrl(userSettings.gatewayUrl);
  }, [userSettings?.gatewayUrl]);

  /* Said above the section, and as a toast, since the row that failed may be far below it. */
  function fail(caught: unknown) {
    const detail = formatUserError(caught);
    setError(detail);
    showToast({ key: "settings-save", tone: "error", title: "Setting not saved", detail });
  }

  async function save(next: Partial<CapsuleSettings>) {
    const { user, layer } = routeSettingsPatch(next, target);
    for (const { key, value } of layer) await setConfigValue({ key, value, scope: target, projectId: projectConfig?.projectId });
    if (Object.keys(user).length) await updateSettings(user);
  }

  /** Runs one action and says what went wrong above the section. */
  function attempt(work: () => Promise<unknown>): Promise<void> {
    setError(undefined);
    return work().then(() => undefined, fail);
  }

  const patch = (next: Partial<CapsuleSettings>) => attempt(() => save(next));

  /* The section reset covers plain settings. A theme, its colours and the status line are saved apart from them. */
  async function restoreDefaults() {
    await resetSection(tab);
    if (tab !== "appearance") return;
    for (const key of ["theme", "themeOverrides", "statusLine"]) await setConfigValue({ key, value: undefined, scope: "user" });
  }

  function openSource(chip: SettingSourceChip) {
    setError(undefined);
    const opened = chip.layer === "legacy" || chip.layer === "plugin" ? api.openPath(chip.path) : api.configOpenFile(settingsFileTarget(chip.layer, projectConfig?.projectId));
    void Promise.resolve(opened).catch(fail);
  }

  async function connect() {
    setBusy(true);
    setError(undefined);
    try {
      const next: Partial<CapsuleSettings> = { gatewayUrl: url.trim() };
      if (token.trim()) next.gatewayToken = token.trim();
      await updateSettings(next);
      setToken("");
      await api.connectGateway(url.trim() || undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError(undefined);
    try {
      await api.disconnectGateway();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  if (!userSettings) {
    return (
      <section className="panel">
        <div className="panel-inner settings-page">
          <div className="panel-header">
            <p>Loading settings…</p>
          </div>
        </div>
      </section>
    );
  }

  const view = settingsLayerView(userSettings, config, target);
  const settings = view.settings;
  const sources: SettingSourceState = {
    view,
    projectOverrides: target === "user" ? projectConfig?.provenance : undefined,
    editable: canWriteFiles,
    open: openSource,
    reset: (key, layer) => {
      setError(undefined);
      void setConfigValue({ key, scope: layer, projectId: projectConfig?.projectId }).catch(fail);
    },
  };
  const fileScope: WritableScope = sectionTakesProjectValues(tab) ? target : "user";
  const tokenSaved = Boolean(settings.gatewayToken);
  const dictationKeys = shortcutLabel("dictation", keyBindings);
  const voice = dictationUnavailableReason(api) ? "Unavailable here" : dictationKeys ? `Dictate with ${dictationKeys}` : "Dictate from the composer";
  const styleName = config?.styles?.styles.find((style) => style.id === config.styles.selected)?.name ?? "Standard";

  return (
    <SettingSourceContext.Provider value={sources}>
    <section className="panel">
      <div className="panel-inner settings-page">
        <div className="settings">
          <div className="settings-body">
            <div className="settings-crumbbar">
              {/* One heading per page: the section's name, as the titlebar's breadcrumb ends with. */}
              <h2 className="settings-title">{SETTINGS_SECTION_LABELS[tab]}</h2>
              {tab === "agents" && (
                <div className="settings-crumb-actions" data-reveal="Installed agents">
                  <SettingSource setting="agentOverrides" />
                  <button type="button" className="ghost" title="Each agent's sign-in, updates and launch options" onClick={() => setView("runtimes")}>Open Agents</button>
                </div>
              )}
              {tab === "skills" && (
                <div className="settings-crumb-actions">
                  <button type="button" className="ghost" onClick={() => setView("skills")}>Open skills library</button>
                </div>
              )}
              {SECTIONS_WITH_DEFAULTS.has(tab) && api.isDesktop === true && (
              <div className="settings-crumb-actions">
                <SectionMenu label={SETTINGS_SECTION_LABELS[tab]}
                  file={canWriteFiles ? {
                    name: fileScope === "local" ? "settings.local.json" : "settings.json",
                    open: () => {
                      setError(undefined);
                      void api.configOpenFile(settingsFileTarget(fileScope, projectConfig?.projectId)).catch(fail);
                    },
                  } : undefined}
                  disabled={config?.safeMode ? "Safe mode changes no settings file." : undefined}
                  onRestore={() =>
                    setConfirm({
                      title: `Restore ${SETTINGS_SECTION_LABELS[tab]} defaults?`,
                      detail: `${resetSummary(tab, modifiedKeys(config))} Your user settings file no longer sets anything here.${projectConfig ? " Values this project's files set still apply in it." : ""} Other sections, and any saved tokens, are left alone.`,
                      confirmLabel: "Restore defaults",
                      danger: true,
                      onConfirm: () => { setConfirm(undefined); void attempt(restoreDefaults); },
                    })
                  } />
              </div>
              )}
            </div>
            {canWriteFiles && projectConfig && sectionTakesProjectValues(tab) && (
              <SaveToControl
                value={target}
                projectName={project?.name}
                onChange={(scope) => setSaveTo({ projectId: projectConfig.projectId, scope })}
              />
            )}
            {error && <div className="notice settings-error" role="alert">{error}</div>}
            {tab === "general" && (
              <div className="appearance-page">
                <NotificationsCard settings={settings} onPatch={(next) => void patch(next)} />
                <ChatCard settings={settings} onPatch={(next) => void patch(next)} />
                <ConversationsCard settings={settings} onPatch={(next) => void patch(next)} />
                <DesktopCard settings={settings} onPatch={(next) => void patch(next)} />
                <FoldedSection title="Voice" summary={voice}><VoiceSettings /></FoldedSection>
                <FoldedSection title="Saved prompts" summary={counted(settings.composerPrompts?.length ?? 0, "prompt")}>
                <SavedPromptsSettings settings={settings} editable={api.isDesktop !== false} onPatch={(next) => void patch(next)} onSave={save} />
                </FoldedSection>
                <FoldedSection title="Tags" summary={counted(collectTags(sessions).length, "tag")}><TagsSettings /></FoldedSection>
                <FoldedSection title="Help improve Capsule" summary={settings.analyticsEnabled ? "On" : "Off"}><AnalyticsSettings settings={settings} patch={patch} /></FoldedSection>
              </div>
            )}

            {tab === "appearance" && (
              <AppearanceSettings settings={settings} onPatch={(next) => void patch(next)} />
            )}
            {tab === "appearance" && (
              <div className="appearance-page">
                <StatusLineSettings />
              </div>
            )}
            {tab === "automations" && (
              <div className="appearance-page">
                <AutomationsSettings />
              </div>
            )}
            {tab === "plugins" && (
              <div className="appearance-page">
                <PluginsPanel />
              </div>
            )}

            {tab === "agents" && (
              <div className="appearance-page">
                <NewConversationsCard
                  settings={settings}
                  agents={agents}
                  onPatch={(next) => void patch(next)}
                  routeRow={<RuntimeModeRow settings={settings} onPatch={patch} />}
                />
                <RepliesCard settings={settings} onPatch={(next) => void patch(next)} />
                <FoldedSection title="Plan mode" summary={settings.startInPlanMode ? "Starts in Plan" : "Starts in Act"}>
                  <PlanModeCard settings={settings} harnesses={harnessList ?? []} editable={api.isDesktop !== false} onPatch={(next) => void patch(next)} />
                </FoldedSection>
                <FoldedSection title="Profiles" summary={counted(config?.profiles?.length ?? 0, "profile")}><ProfilesCard /></FoldedSection>
                <FoldedSection title="Response style" summary={styleName}><ResponseStyleCard /></FoldedSection>
                <PermissionRulesCard />
              </div>
            )}

            {tab === "tools" && (
              <div className="appearance-page">
                <McpServersSettings />
              </div>
            )}

            {tab === "sourceControl" && (
              <div className="appearance-page">
                <SourceControlTools />
                <WorktreeStorage settings={settings} chooseFolder={() => api.pickDirectory()} save={updateSettings} editable={api.isDesktop} />
                <GitCard settings={settings} onPatch={(next) => void patch(next)} />
              </div>
            )}

            {tab === "skills" && (
              <div className="appearance-page">
                <CommandsCard />
                <SkillCatalogCard settings={settings} onPatch={(next) => void patch(next)} />
              </div>
            )}

            {tab === "gateway" && (
              <>
                <div className="card">
                  <p className="muted">
                    Optional. Connect an OpenClaw Gateway for its agents, plugins and messaging channels.
                    Agents on this computer do not need one.
                  </p>
                  <SettingRow label="Gateway URL" setting="gatewayUrl" hint="The address the Gateway listens on.">
                    <input
                      type="text"
                      className="field-select"
                      aria-label="Gateway URL"
                      value={url}
                      placeholder="ws://127.0.0.1:18789"
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => setUrl(event.target.value)}
                      onBlur={() => {
                        const next = url.trim();
                        if (next && next !== settings.gatewayUrl) void patch({ gatewayUrl: next });
                      }}
                    />
                  </SettingRow>
                  <SettingRow label="Gateway token" hint={tokenSaved ? "A token is saved in the Keychain." : "Optional when the Gateway runs on this computer."}>
                    <div className="setting-inline settings-inline-tight">
                      <input
                        type="password"
                        className="field-select"
                        aria-label="Gateway token"
                        value={token}
                        placeholder={tokenSaved ? "Stored in Keychain" : "Optional"}
                        autoComplete="off"
                        onChange={(event) => setToken(event.target.value)}
                      />
                      {tokenSaved && (
                        <button className="ghost" type="button" onClick={() => void patch({ gatewayToken: "" })}>
                          Clear
                        </button>
                      )}
                    </div>
                  </SettingRow>
                  <SettingRow
                    label="Status"
                    hint={connected ? `Connected to ${status?.gatewayHost}:${status?.gatewayPort}.` : status?.state === "connecting" ? "Connecting…" : status?.state === "authentication_required" ? "The Gateway asked for sign-in or pairing." : status?.state === "error" ? "The last connection failed." : "Not connected."}
                  >
                    <div className="setting-inline settings-inline-tight">
                      <button className="ghost" type="button" disabled={busy || !connected} onClick={() => void disconnect()}>
                        Disconnect
                      </button>
                      <button className="send" type="button" disabled={busy} onClick={() => void connect()}>
                        {busy ? "Connecting…" : connected ? "Reconnect" : "Connect"}
                      </button>
                    </div>
                  </SettingRow>
                  <AdvancedRows>
                    <SettingRow
                      label="Connection details"
                      hint={`Gateway ${status?.openclawVersion ?? "version unknown"}, protocol ${status?.protocol ?? 4}. Capsule signs in with a device identity.`}
                    >
                      <span className="faint">
                        {status?.agentCount ?? 0} agents · {status?.sessionCount ?? 0} sessions · {status?.activeRunCount ?? 0} running
                      </span>
                    </SettingRow>
                    <GatewayApiKeysRow />
                  </AdvancedRows>
                </div>
              </>
            )}

            {tab === "projects" && (
              <>
              <div className="card">
                <h3>Inbox</h3>
                <SettingRow
                  label="Inbox folder" setting="projectlessFolder"
                  hint="Where conversations outside a project run. Each one gets a dated subfolder."
                >
                  <div className="setting-stack">
                    <div className="mono setting-path">
                      {formatProjectRoot(settings.projectlessFolder, {
                        home: window.capsule.homeDir,
                        fallback: `${window.capsule.homeDir}/Documents/Capsule`,
                      })}
                    </div>
                    <div className="actions" style={{ marginTop: 0 }}>
                      <button
                        className="ghost"
                        type="button"
                        onClick={() => {
                          void attempt(async () => {
                            const directory = await api.pickDirectory();
                            if (directory) await save({ projectlessFolder: directory });
                          });
                        }}
                      >
                        Choose folder
                      </button>
                      <button
                        className="ghost"
                        type="button"
                        onClick={() =>
                          void attempt(() => api.openPath(
                            settings.projectlessFolder ||
                              `${window.capsule.homeDir}/Documents/Capsule`,
                          ))
                        }
                      >
                        Show in folder
                      </button>
                      {settings.projectlessFolder && (
                        <button
                          className="ghost"
                          type="button"
                          onClick={() => void patch({ projectlessFolder: "" })}
                        >
                          Use default
                        </button>
                      )}
                    </div>
                  </div>
                </SettingRow>
              </div>
              <div className="card">
                <h3>Your projects</h3>
                <p className="muted">
                  Deleting a project removes its conversations from Capsule, not its folder.
                  Extra folders stay readable, while Git and new conversations use the first.
                </p>
                {/* The Inbox has its own card above; its folder is set there and it cannot be deleted. */}
                {projects.filter((item) => item.name !== "Inbox").map((item) => (
                  <div className="setting project-settings-row" key={item.id}>
                    <span className="project-settings-icon" aria-hidden>
                      {item.iconDataUrl ? <img src={item.iconDataUrl} alt="" /> : item.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="setting-copy">
                      <button
                        type="button"
                        className="project-settings-name"
                        title={`Open ${item.name}`}
                        onClick={() => {
                          setProjectId(item.id);
                          setView("chat");
                        }}
                      >
                        {item.name}
                      </button>
                      <p title={item.workingDirectory}>
                        {formatProjectRoot(item.workingDirectory, { home: window.capsule.homeDir, fallback: "No folder yet" })}
                        {item.extraFolders?.length ? ` · ${item.extraFolders.length} more ${item.extraFolders.length === 1 ? "folder" : "folders"}` : ""}
                      </p>
                    </div>
                    <div className="setting-control">
                      <button className="ghost" type="button" aria-label={`Choose a folder for ${item.name}`} onClick={() => void pickProjectDirectory(item.id)}>
                        Choose folder
                      </button>
                      <button
                        className="ghost"
                        type="button"
                        aria-label={`Choose an icon for ${item.name}`}
                        onClick={() => {
                          void attempt(async () => {
                            const paths = (await api.pickFiles()) as string[] | undefined;
                            const iconPath = paths?.[0];
                            if (!iconPath) return;
                            await api.updateProject(item.id, { iconPath });
                            await refresh();
                          });
                        }}
                      >
                        Choose icon
                      </button>
                      {item.iconPath ? (
                        <button
                          className="ghost"
                          type="button"
                          title="Go back to the icon Capsule finds in the project"
                          onClick={() => {
                            void attempt(async () => { await api.updateProject(item.id, { iconPath: null }); await refresh(); });
                          }}
                        >
                          Automatic icon
                        </button>
                      ) : null}
                      <button className="ghost" type="button" aria-label={`Delete ${item.name}`} onClick={() => deleteProject(item.id)}>
                        Delete…
                      </button>
                    </div>
                  </div>
                ))}
                <SettingRow label="Add a project" hint="Open a folder you already have, or name a project and choose its folder later.">
                  <form className="project-settings-add" onSubmit={(event) => { event.preventDefault(); void createProject(); }}>
                    <input
                      type="text"
                      className="field-select"
                      aria-label="New project name"
                      placeholder="Project name"
                      value={newProjectName}
                      onChange={(event) => setNewProjectName(event.target.value)}
                    />
                    <button className="ghost" type="submit" disabled={!newProjectName.trim()}>Create</button>
                    <button className="ghost" type="button" onClick={() => void createProjectFromFolder()}>From folder…</button>
                  </form>
                </SettingRow>
              </div>
              </>
            )}
            {tab === "projects" && <OpenInSettings />}

            {tab === "shortcuts" && (
              <KeybindingsSettings />
            )}

            {tab === "devices" && (
              <div className="appearance-page">
                <RemoteAccessSettings settings={settings} patch={patch} />
              </div>
            )}

            {tab === "diagnostics" && (
              <div className="appearance-page">
                <Troubleshooting />
                <CustomizationDoctor />
                <FoldedSection title="Advanced" summary="Processes and local timings" sections>
                  {/* It samples every two seconds while shown, so only when it is. */}
                  {(open) => <>
                    <div data-reveal="Process monitor">{open && <ProcessMonitor />}</div>
                    <PerformanceDiagnostics />
                  </>}
                </FoldedSection>
              </div>
            )}

            {tab === "about" && (
              <div className="card about-settings-wrapper">
                <AboutCard />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
    </SettingSourceContext.Provider>
  );
}
