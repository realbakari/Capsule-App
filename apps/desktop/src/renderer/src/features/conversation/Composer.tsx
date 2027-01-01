import { SkillMark } from "../library/SkillMark";
import { contextTone } from "../../lib/context-window";
import { formatUserError } from "../../lib/errors";
import { formatBytes } from "../../lib/process-metrics";
import { agentControls, folderBasename, reportedAgentControls, harnessCapabilities, nextFavoriteModel, planModeSupport, withoutPlanChoice, type PlanRoute } from "@capsule/shared";
import { approvalCarrier, approvalPreset, type HarnessPermissionProfile } from "@capsule/shared";
import { TurnModeChip } from "./TurnModeChip";
import "./plan-mode.css";
import { PlanHandoff } from "./PlanHandoff";
import { pastesAsText } from "../../lib/paste-kind";
import { CYCLE_FAVORITE_MODEL_EVENT, latestPlanRun } from "../../lib/turn-mode";
import { useHarnessDiscovery } from "../../lib/harness-discovery";
import { AgentControl } from "../harness/AgentControl";
import { ContextWindowMeter } from "./ContextWindowMeter";
import { useHandoff } from "../handoff/Handoff";
import { DictationButton, DictationNote, DictationRow, useDictation } from "./Dictation";
import { dictationUnavailableReason, isDictating, namesIn } from "../../lib/dictation";
import { StatusLine } from "../status-line/StatusLine";
import { agentSwitchNotice, canSteerTurn, compactCommandFor, harnessDisplayName } from "../../lib/harness";
import { AgentModelPicker } from "./AgentModelPicker";
import { ChoiceRows, sentenceCase } from "./ChoiceRows";
import { PermissionsMenu, type ApprovalChoice } from "./PermissionsMenu";
import { RunOnControl, RunOnSummary, useRunOn } from "../best-of-n/RunOnPicker";
import { GatewayBanner } from "../shell/GatewayBanner";
import { useAskOnTheSide } from "../side-chat/use-side-chat";
import { TemporaryThreadBanner } from "../threads/ThreadMarks";
import { useThreadActions } from "../threads/ThreadActions";
import { FOLDER_MISSING, FOLDER_REQUIRED, GATEWAY_CONNECTION_REQUIRED, agentSetupNotice, signInEnding } from "../../lib/harness-preflight";
import { AgentSetupNotice } from "./AgentSetupNotice";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { AcpConfigOption, ChatMessage, FileEntry, Skill } from "@capsule/shared";
import { searchProjectFiles } from "../../lib/bridge";
import { useComposerDraft, useWorkspace } from "../../lib/workspace";
import { formatProjectRoot } from "../../lib/paths";
import { WorktreeBasePicker } from "../worktree-base/WorktreeBasePicker";
import { MenuSelect } from "../shell/MenuSelect";
import {
  ArrowUpIcon,
  BookmarkIcon,
  CheckIcon,
  ClockIcon,
  FileIcon,
  FolderIcon,
  GitBranchIcon,
  PaperclipIcon,
  StopIcon,
  TerminalIcon,
  XIcon,
} from "../shell/icons";
import { ComposerMenu, detectTrigger, listedPath, matchesSpaced, spacedMention, type SuggestItem } from "./ComposerMenu";
import { StashPanel } from "./StashPanel";
import { ContextFullNotice, SecretNotice } from "./ComposerNotices";
import { conversationTooLong, findSecrets, isAgentCommand, shortName, splitQuotes } from "@capsule/shared";
import { useNextStep } from "./use-next-step";
import { useIssueMentions } from "./use-issue-mentions";
import { stopReading } from "../../lib/read-aloud";
import { continueList } from "../../lib/list-continuation";
import { latestTurn } from "../../lib/review-scope";
import { typesIntoComposer } from "../../lib/type-to-composer";
import { filesInFolder, folderReference, relativeFolder } from "../../lib/changed-in-folder";
import { pictureFileAsPng } from "../../lib/picture-export";
import { GoalRow } from "../goal/GoalRow";
import { QueuedPrompts } from "./QueuedPrompts";
import { earlierPrompts, recallablePrompts } from "../../lib/prompt-queue";
import { distinctSkills, firstSkills, searchComposerSkills, skillCommand, skillSource } from "../../lib/composer-skills";
import { composerPlaceholder, RESTING_CHARS, shouldRestComposer, visualLines } from "../../lib/composer-rest";
import { composerPrimaryAction, PRIMARY_ACTION_LABELS } from "../../lib/composer-primary-action";
import { openComposerControl } from "../../lib/composer-controls";
import { COMMAND_SOURCE_LABELS, commandDetail, commandInDraft } from "../../lib/commands";
import { INSERT_COMMAND_EVENT, KEY_COMMAND_EVENT, isMac, shortcutLabel, keysText } from "../../lib/keybindings";
import { rankGrouped } from "../../lib/composer-rank";
import { isNarrow } from "../../lib/narrow";
import { goalCommand, goalUnavailable, initPrompt, mentionSources, rememberCommand, sideChatCommand, parseBangCommand, templateCommand, templateVariables, type PromptTemplate } from "@capsule/shared";
import { Quotes, useQuoteRemoval } from "./Quotes";
import { CONTEXT_ICONS, ContextChip, ContextPicker, PendingChip, TemplateForm, useContextResolver, type ContextPickerKind } from "./ComposerContext";
import { NoteSuggestion } from "../memory/ProjectMemory";
import { detectInstructionFiles } from "../project/ProjectInstructions";
import { carriesFileRow, fileRowMention, readFileRowDrag } from "../shell/file-row-actions";

/*
 * What the / menu offers: things that shape this conversation. Going
 * somewhere else in the app (settings, the panel, the terminal) belongs to
 * the command palette, and choosing an agent belongs to /model.
 */
function slashCommands(input: {
  /* Skills belong in this menu too, but an installed set can run to dozens: they
     join once something is typed, and one row browses them until then. */
  skills: Skill[];
  searching: boolean;
  setSkillId: (id: string) => void;
  createTask: () => void;
  chooseModel: () => void;
  /** Absent for a device that can only read. */
  plan?: { on: boolean; toggle: () => void };
  /** Absent where there is no conversation to ask beside, or nothing may be sent. */
  side?: boolean;
  /** Absent when this agent keeps no goal Capsule can follow. */
  goal?: boolean;
  remember?: boolean;
  /** Absent when the agent offers no compact command. */
  compact?: () => void;
  /** Absent when there is no project folder to write AGENTS.md into. */
  init?: () => void;
  templates: Array<{ template: PromptTemplate; scope: "Project" | "Personal" }>;
  useTemplate: (template: PromptTemplate) => void;
}): SuggestItem[] {
  const names = input.skills.map(skillCommand);
  const repeated = new Set(names.filter((name, index) => names.indexOf(name) !== index));
  return [
    { id: "new", label: "/new", detail: "New conversation", run: () => input.createTask() },
    ...(input.init ? [{ id: "init", label: "/init", detail: "Ask the agent to write or refresh AGENTS.md", run: input.init }] : []),
    { id: "model", label: "/model", detail: "Choose the agent, model and effort", run: input.chooseModel },
    ...(input.plan ? [{ id: "plan", label: "/plan", detail: input.plan.on ? "Turn off plan mode" : "Plan the next turn before changing files", run: input.plan.toggle }] : []),
    ...(input.side ? [{ id: "side", label: "/side", detail: "Ask a quick question beside the conversation", insert: "/side " }] : []),
    ...(input.goal ? [{ id: "goal", label: "/goal", detail: "Keep working until something is true", insert: "/goal " }] : []),
    ...(input.compact ? [{ id: "compact", label: "/compact", detail: "Ask the agent to summarize its context into less", run: input.compact }] : []),
    ...(input.remember ? [{ id: "remember", label: "/remember", detail: "Keep a note every agent in this project gets", insert: "/remember " }] : []),
    { id: "stash", label: "/stash", detail: `Find saved drafts. ${isMac() ? "⌘S" : "Ctrl+S"} stashes the current draft` },
    ...input.templates.map(({ template, scope }) => ({
      id: `template-${scope}-${template.name}`,
      label: templateCommand(template),
      detail: template.description ?? template.prompt.replace(/\s+/gu, " "),
      badge: scope,
      ...(templateVariables(template.prompt).length ? { run: () => input.useTemplate(template) } : { insert: template.prompt }),
    })),
    ...(input.skills.length ? [{ id: "skills", label: "/skills", detail: `Browse ${input.skills.length} installed ${input.skills.length === 1 ? "skill" : "skills"}` }] : []),
    ...(input.searching ? input.skills : []).map((skill) => ({
      icon: <SkillMark skill={skill} />,
      id: `skill-${skill.id}`,
      label: skillCommand(skill),
      detail: skill.description || `Use the ${skill.name} skill`,
      group: "Skills",
      // Two skills can share a name and not their instructions, so those say where each is from.
      ...(repeated.has(skillCommand(skill)) ? { badge: skillSource(skill) } : {}),
      run: () => input.setSkillId(skill.id),
    })),
  ];
}

/** Pointer clicks on the primary button are ignored this long after it changes between Send and Stop. */
const SWAP_SETTLE_MS = 500;

const PICTURE_NAME = /\.(?:png|jpe?g|gif|webp|heic|heif)$/i;

/** How soon after an Escape that closed something another Escape is still read as dismissing. */
const ESCAPE_SETTLE_MS = 600;

/** A drag or drop, from React or from the page. */
/** What a held message does once its files are ready: send, send and start another, or go into the running turn. */
type HeldSend = "send" | "next" | "queue" | "steer";
type Dropped = { dataTransfer: DataTransfer; preventDefault: () => void };

/** The most text kept as an attachment. In the message box itself it would freeze the window. */
const MAX_PASTE_BYTES = 2 * 1024 * 1024;

export function Composer({
  awayFromLatest = false,
}: {
  /** True while the thread is scrolled away from the latest messages. */
  awayFromLatest?: boolean;
}) {
  const workspace = useWorkspace();
  const threadActions = useThreadActions();
  const handoff = useHandoff();
  const { contextUsage } = workspace;
  const { draft: message, attachments } = useComposerDraft();
  /* What was quoted shows above the field, so everything here that reads or edits the draft means the words typed. */
  const { quotes, head, text: draft } = useMemo(() => splitQuotes(message), [message]);
  const {
    setDraft: setMessage,
    send,
    sendAndContinue,
    busy,
    setMode,
    agentId,
    setAgentId,
    agents,
    skills,
    session,
    project,
    git,
    messages,
    runAgentCommand,
    pickProjectDirectory,
    activeRun,
    stopRun,
    createTask,
    setView,
    openAgents,
    setSkillId,
    skillId,
    setPermissionProfile,
    draftApproval,
    setDraftApproval,
    harnessStatuses,
    loadHarnessStatus,
    setHarnessOption,
    api,
    projectId,
    connected,
    ready,
    checkoutBranch,
    settings,
    projectSettings,
    sendBlockReason,
    doctorHarness,
    workspaceMode,
    setWorkspaceMode,
    events,
    harnesses,
    promptStashes,
    pickAttachments,
    attachClipboardImage,
    attachFiles,
    mode,
    removeAttachment,
    stashCurrentPrompt,
    restorePromptStash,
    turnMode,
    setTurnMode,
    favoriteModels,
    toggleFavoriteModel,
    runs,
  } = workspace;
  const runOn = useRunOn();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dictationContext = () => ({
    projectId, root: session?.workingDirectory,
    words: [...namesIn([...messages.slice(-12).map((message) => message.content), draft].join("\n")), git?.branch, project?.name, ...harnesses.map((harness) => harness.name)]
      .filter((word): word is string => Boolean(word)).slice(0, 300),
  });
  const setDraft = useCallback((next: string | ((current: string) => string)) => setMessage((current) => {
    const held = splitQuotes(current);
    return held.head + (typeof next === "string" ? next : next(held.text));
  }), [setMessage]);
  const quoteRemoval = useQuoteRemoval(message, setMessage, session?.id);
  const dictation = useDictation({ api, context: dictationContext, draft, setDraft, field: textareaRef, scope: `${projectId ?? ""}:${session?.id ?? ""}` });
  /* The microphone would hear a reply being read out. */
  useEffect(() => { if (dictation.active) stopReading(); }, [dictation.active]);
  const [recall, setRecall] = useState<{ index: number; original: string }>();
  /* Prompts from before the messages on screen, read only when ↑ goes past those. The transcript stays where it is. */
  const [pastPrompts, setPast] = useState<{ id: string; messages: ChatMessage[]; hasMore: boolean }>();
  const past = pastPrompts?.id === session?.id ? pastPrompts : undefined;
  const readingPast = useRef<string>(undefined);
  const recallable = useMemo(() => {
    const shown = new Set(messages.map((message) => message.id));
    return recallablePrompts([...(past?.messages ?? []).filter((message) => !shown.has(message.id)), ...messages]);
  }, [past, messages]);
  useEffect(() => { setRecall(undefined); }, [session?.id]);
  useEffect(() => {
    if (!recall) return;
    // Typing over a recalled prompt ends the walk; the draft is the person's again.
    if (message !== recallable[recall.index]) setRecall(undefined);
  }, [message]);
  const inlinePasteUntil = useRef(0);
  const composerRef = useRef<HTMLDivElement>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [dropping, setDropping] = useState(false);
  const [caret, setCaret] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);
  /* The caret was moved onto a word already written. Its menu waits until that word is typed in. */
  const [caretMoved, setCaretMoved] = useState(false);
  const menuId = useId();
  const [picker, setPicker] = useState<"file" | "skill">();
  const [contextPicker, setContextPicker] = useState<ContextPickerKind>();
  const [template, setTemplate] = useState<PromptTemplate>();
  const resolver = useContextResolver();
  const [pickerQuery, setPickerQuery] = useState("");
  const [searchingFiles, setSearchingFiles] = useState(false);
  const [fileState, setFileState] = useState("Searching files…");
  const [picking, setPicking] = useState(false);
  const selectionScope = JSON.stringify([projectId, session?.id, draft]);
  const owner = JSON.stringify([projectId, session?.id]);
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const [stashOpen, setStashOpen] = useState(false);
  const [pendingSelection, setPendingSelection] = useState<{ scope: string; position: number }>();
  useLayoutEffect(() => {
    if (!pendingSelection) return;
    // React must commit the controlled value before restoring its caret. An
    // animation frame can run first under load and then lose the selection.
    if (pendingSelection.scope === selectionScope) {
      // A source that opened its own picker or form keeps the focus it took.
      if (!picker && !contextPicker && !template && !stashOpen) textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(pendingSelection.position, pendingSelection.position);
      setCaret(pendingSelection.position);
    }
    setPendingSelection(undefined);
  }, [pendingSelection, selectionScope, picker, contextPicker, template, stashOpen]);
  const draftNow = useRef(draft);
  draftNow.current = draft;
  const messageNow = useRef(message);
  messageNow.current = message;
  const setAsideNow = useRef(workspace.setAsideDraft);
  setAsideNow.current = workspace.setAsideDraft;
  const setNoticeNow = useRef(workspace.setNotice);
  setNoticeNow.current = workspace.setNotice;
  /* A key bound to `command:<name>` puts the command in the draft, as picking it from the `/` menu does. */
  useEffect(() => {
    const insert = (event: Event) => {
      const text = (event as CustomEvent<{ text?: string }>).detail?.text;
      if (!text) return;
      if (draftNow.current.trim() !== text.trim() && setAsideNow.current()) setNoticeNow.current("What you were writing is in Stash.");
      setDraft(text);
      setMenuDismissed(false);
      setCaretMoved(false);
      setPendingSelection({ scope: JSON.stringify([projectId, session?.id, text]), position: text.length });
    };
    window.addEventListener(INSERT_COMMAND_EVENT, insert);
    return () => window.removeEventListener(INSERT_COMMAND_EVENT, insert);
  }, [projectId, session?.id, setDraft]);
  const agentConnected = Boolean(session?.harnessId && session.harnessState && session.harnessState !== "closed");
  /* Until the next message goes, a conversation switched to another agent is still connected to the last one. Its models and settings are not the new one's. */
  const harnessLive = agentConnected && session?.harnessId === agentId;
  const liveHarnessSessionId = agentConnected ? session?.id : undefined;
  const cachedStatus = liveHarnessSessionId ? harnessStatuses[liveHarnessSessionId] : undefined;
  const harnessStatus = cachedStatus?.session.openclawSessionKey === session?.openclawSessionKey ? cachedStatus : undefined;
  const compactCommand = compactCommandFor({ session, agentId, live: agentConnected, commands: harnessLive ? harnessStatus?.parsed?.availableCommands : undefined });
  /*
   * One read per thread and session key. A status that comes back under
   * another key never matches, and re-reading on every render looped.
   */
  const requestedStatus = useRef<string>(undefined);
  useEffect(() => {
    if (harnessStatus) { requestedStatus.current = undefined; return; }
    if (!liveHarnessSessionId) return;
    const wanted = `${liveHarnessSessionId}\n${session?.openclawSessionKey ?? ""}`;
    if (requestedStatus.current === wanted) return;
    requestedStatus.current = wanted;
    void loadHarnessStatus(liveHarnessSessionId);
  }, [harnessStatus, liveHarnessSessionId, session?.openclawSessionKey, loadHarnessStatus]);

  const capabilityHarness = harnesses.find((item) => item.id === agentId);
  const capabilities = harnessCapabilities({ harness: capabilityHarness, session, status: harnessStatus });
  const draftConfiguration = workspace.draftHarnessConfig ?? { options: {} };
  /* A paired browser with conversation control picks the model; everything else about the agent stays on the computer. */
  const mayChooseModel = api.isDesktop === true || api.remoteMode === "control";
  const discovery = useHarnessDiscovery(api, projectId, agentId, draftConfiguration.model,
    !harnessLive && capabilities.route === "direct" && Boolean(capabilityHarness) && capabilityHarness?.readiness !== "missing_cli" && mayChooseModel, session?.id);
  const controls = harnessLive ? agentControls(session, harnessStatus)
    : reportedAgentControls(discovery.result?.reported?.configOptions);
  /* The Plan chip owns the plan choice; the mode picker keeps whatever else the agent offers. */
  const modeControl = withoutPlanChoice(controls.mode);
  const planOptions = harnessLive ? harnessStatus?.parsed?.reported?.configOptions : discovery.result?.reported?.configOptions;
  const planRoute: PlanRoute = workspace.status?.kind === "mock" ? "mock" : capabilities.route === "direct" ? "direct" : "gateway";
  const planSupport = planModeSupport({ harnessId: capabilityHarness?.id, harnessName: capabilityHarness?.name ?? agents.find((item) => item.id === agentId)?.name,
    route: planRoute, options: planOptions, reported: Boolean(planOptions) });
  const gatewayUnavailable = ready && !connected && capabilities.route !== "direct" && workspace.status?.kind !== "mock";
  const folderProblem = sendBlockReason === FOLDER_REQUIRED || sendBlockReason === FOLDER_MISSING;
  const models = harnessLive ? harnessStatus?.parsed?.models : discovery.result?.models;
  const nextModel = workspace.nextModel;
  const runningModel =
    harnessLive ? models?.currentModelId ?? harnessStatus?.parsed?.model ?? session?.modelOverride ?? ""
      : draftConfiguration.model ?? models?.currentModelId ?? "";
  const currentModel = nextModel ?? runningModel;

  /* When something last used an Escape to close itself, by the event clock. */
  const lastDismissal = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    const note = (event: KeyboardEvent) => { if (event.key === "Escape" && event.defaultPrevented) lastDismissal.current = event.timeStamp; };
    window.addEventListener("keydown", note);
    return () => window.removeEventListener("keydown", note);
  }, []);
  /* A paired browser without conversation control can read but never send. */
  const readOnlyViewer = api.isDesktop === false && api.remoteMode !== "control";
  /* Paired or shared for reading: what it cannot do is left out, and one line says how to change that. The website's sample keeps its buttons. */
  const viewing = readOnlyViewer && Boolean(api.remoteMode);
  const toggleTurnMode = () => void setTurnMode(turnMode === "plan" ? "act" : "plan");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const liveHarnessId = agentConnected ? session?.harnessId : undefined;
  /* Undefined until the agent list has arrived: a tile for "Agent" is a mark
     for a name nobody picked. */
  const selectedAgentName = agents.find((item) => item.id === agentId)?.name;
  const switchNotice = agentSwitchNotice({
    from: messages.length > 0 ? session?.harnessId : undefined,
    to: agentId,
    toName: selectedAgentName,
  });
  const folderPath = session?.workingDirectory || project?.workingDirectory;
  const folder = folderBasename(folderPath);
  /* A conversation that has not started yet: where it runs can still change. */
  const newThread = !session || (messages.length === 0 && !activeRun);
  const word = detectTrigger(draft, caret);
  /* Past a space, an @ is still a file's name only while some file carries those words. */
  const spaced = word ? undefined : spacedMention(draft, caret);
  const spacedFits = spaced && files.some((file) => file.type === "file" && matchesSpaced(file.path, spaced.query));
  const trigger = word ?? (spacedFits ? spaced : undefined);
  const written = word ?? spaced;
  const noSuchFile = useRef<{ start: number; query: string }>(undefined);
  const menuOpen = Boolean(picker || (trigger && !caretMoved)) && !menuDismissed && !dictation.active;
  /* A warning about a key has to be seen before the send, so the box opens for it. */
  const holdsSecret = useMemo(() => findSecrets(draft).length > 0, [draft]);
  /* One question the agent will take any answer to can be answered from here as well as from its card. */
  const askable = useMemo(() => {
    const asked = readOnlyViewer ? [] : workspace.pendingApprovals.filter((request) => request.details?.questions?.length);
    const question = asked.length === 1 && asked[0]!.details!.questions!.length === 1 ? asked[0]!.details!.questions![0]! : undefined;
    return question?.allowOther && !question.secret ? { request: asked[0]!, question } : undefined;
  }, [readOnlyViewer, workspace.pendingApprovals]);
  /*
   * A question can arrive in the middle of a message. What was begun before it
   * is still a message, so Enter does not hand it over as the answer. An empty
   * field ends that: whatever is written next has the question in view.
   */
  const begunBefore = useRef(new Map<string, boolean>());
  if (askable) {
    const { id } = askable.request;
    if (!begunBefore.current.has(id)) begunBefore.current.set(id, Boolean(message.trim()));
    else if (!message.trim()) begunBefore.current.set(id, false);
  }
  const answering = askable && !begunBefore.current.get(askable.request.id) ? askable : undefined;
  const resting = shouldRestComposer({
    awayFromLatest,
    blocking: Boolean(holdsSecret || picker || contextPicker || template || modelPickerOpen || stashOpen || dropping || menuOpen || dictation.state.phase !== "idle"),
    // A long draft wraps; resting would hide all but its first line.
    multiline: draft.includes("\n") || draft.length > RESTING_CHARS,
    hasAttachments: quotes.length > 0 || attachments.length > 0 || resolver.pending.length > 0,
    hasSkill: Boolean(skillId),
  });
  const searchKind = picker ?? trigger?.kind;
  const searchQuery = picker ? pickerQuery : trigger?.query ?? "";
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !composerRef.current?.contains(event.target)) { setPicker(undefined); setMenuDismissed(true); }
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menuOpen]);
  useEffect(() => { setPicker(undefined); setPickerQuery(""); setMenuDismissed(true); setCaretMoved(true); setContextPicker(undefined); setTemplate(undefined); setStashOpen(false); }, [projectId, session?.id]);

  /* A narrower box wraps the same words onto more lines, so its height is measured again. */
  const [fieldWidth, setFieldWidth] = useState(0);
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setFieldWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (resting) {
      // The stylesheet sizes the resting field; a height left inline would beat it.
      el.style.removeProperty("height");
      return;
    }
    el.style.height = "auto";
    // Let the CSS text scale own the cap rather than freezing it at 176px.
    const maximumHeight = Number.parseFloat(getComputedStyle(el).maxHeight);
    el.style.height = `${Number.isFinite(maximumHeight) ? Math.min(el.scrollHeight, maximumHeight) : el.scrollHeight}px`;
  }, [draft, resting, fieldWidth]);

  const spacedQuery = !picker && !menuDismissed && !dictation.active ? spaced?.query : undefined;
  const spacedStart = spaced?.start;
  useEffect(() => {
    if (spacedQuery === undefined || spacedStart === undefined || !projectId || !folderPath) return;
    // Once no file fits, more words cannot make one fit.
    const none = noSuchFile.current;
    if (none && none.start === spacedStart && spacedQuery.startsWith(none.query)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchProjectFiles(projectId, listedPath(spacedQuery).trim(), folderPath).then((entries) => {
        if (cancelled) return;
        const fits = entries.filter((file) => file.type === "file" && matchesSpaced(file.path, spacedQuery));
        noSuchFile.current = fits.length ? undefined : { start: spacedStart, query: spacedQuery };
        setFiles(fits);
      }).catch(() => { /* It is read as ordinary words. */ });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [folderPath, projectId, spacedQuery, spacedStart]);
  const spacedOpen = Boolean(spaced) && !picker;
  useEffect(() => {
    // What was found stays while a name goes on past a space, so the list does not blink.
    if (spacedOpen) { setSearchingFiles(false); return; }
    setFiles([]);
    setSearchingFiles(false);
    if (!menuOpen || searchKind !== "file") return;
    if (!projectId || !folderPath) { setFileState("Attach a project folder to search its files."); return; }
    let cancelled = false;
    setFileState("Searching files…");
    setSearchingFiles(true);
    const timer = window.setTimeout(() => {
      void searchProjectFiles(projectId, listedPath(searchQuery), folderPath)
        .then((entries) => { if (!cancelled) { setFiles(entries.filter((file) => !file.line)); setFileState("No matching files."); } })
        .catch(() => { if (!cancelled) setFileState("File search failed. Change the query or reopen to retry."); })
        .finally(() => { if (!cancelled) setSearchingFiles(false); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [folderPath, projectId, searchKind, searchQuery, menuOpen, spacedOpen]);

  /* A project's saved prompts come first and win a name clash: they are what the repository agreed on. */
  const templates = useMemo(() => {
    const shared = project?.projectFile?.status === "ok" ? project.projectFile.file.prompts ?? [] : [];
    const taken = new Set(shared.map((item) => templateCommand(item)));
    return [
      ...shared.map((item) => ({ template: item, scope: "Project" as const })),
      ...(settings?.composerPrompts ?? []).filter((item) => !taken.has(templateCommand(item))).map((item) => ({ template: item, scope: "Personal" as const })),
    ];
  }, [project?.projectFile, settings?.composerPrompts]);

  const installedSkills = useMemo(() => distinctSkills(skills), [skills]);
  const commands = workspace.commands?.list?.commands;
  const askOnTheSide = useAskOnTheSide();
  const canSetGoal = !readOnlyViewer && !goalUnavailable({ harnessId: capabilityHarness?.id, harnessName: capabilityHarness?.name, runtime: planRoute });
  const canAskOnTheSide = !readOnlyViewer && !newThread;
  /* Only an agent Capsule runs directly reports its commands; the Gateway route shares no list. Another agent picked for the next message would not know them. */
  const agentCommands = harnessLive && session?.openclawSessionKey?.startsWith("direct:") && !readOnlyViewer ? harnessStatus?.parsed?.availableCommands : undefined;
  const agentLabel = harnessDisplayName(harnesses, session?.harnessId, "Agent");
  /* Project commands lead the menu, then Capsule's, then the agent's own; each sits under a heading once there is more than one. */
  function slashItems(): SuggestItem[] {
    if (trigger?.kind !== "slash") return [];
    const own: SuggestItem[] = (commands ?? []).map((command) => ({
      id: `command-${command.name}`,
      label: `/${command.name}`,
      detail: commandDetail(command),
      badge: COMMAND_SOURCE_LABELS[command.source],
      group: "Commands",
      kind: "command" as const,
      insert: `/${command.name} `,
    }));
    const builtIn = slashCommands({
      skills: installedSkills,
      searching: Boolean(trigger.query),
      setSkillId,
      createTask,
      chooseModel: () => { const reason = openComposerControl("model"); if (reason) workspace.setNotice(reason); },
      plan: readOnlyViewer ? undefined : { on: turnMode === "plan", toggle: toggleTurnMode },
      side: canAskOnTheSide,
      goal: canSetGoal,
      remember: api.isDesktop === true && Boolean(projectId),
      compact: compactCommand && !readOnlyViewer ? () => void runAgentCommand(compactCommand) : undefined,
      init: projectId && folderPath ? () => void runInit() : undefined,
      templates,
      useTemplate: setTemplate,
    });
    // A name Capsule already answers to stays Capsule's; and the agent’s own is left out.
    const taken = new Set([...own, ...builtIn].map((item) => item.label));
    const fromAgent: SuggestItem[] = (agentCommands ?? []).filter((command) => !taken.has(`/${command.name}`)).map((command) => ({
      id: `agent-${command.name}`,
      label: `/${command.name}`,
      detail: command.description || (command.inputHint ? `Takes ${command.inputHint}` : `${agentLabel} command`),
      badge: agentLabel,
      group: agentLabel,
      kind: "command" as const,
      // A command that takes input goes into the message to finish; one that does not runs as its own turn.
      ...(command.inputHint === undefined && api.isDesktop === true
        ? { run: async () => { await runAgentCommand(command.name); } }
        : { insert: `/${command.name} ` }),
    }));
    const grouped = own.length || fromAgent.length || builtIn.some((item) => item.group);
    const all = [...own, ...builtIn.map((item) => grouped ? { ...item, group: item.group ?? "Capsule" } : item), ...fromAgent];
    return firstSkills(rankGrouped(all, trigger.query, (item) => item.label, (item) => item.detail));
  }

  const skillItems = useMemo<SuggestItem[]>(
    () =>
      searchComposerSkills(skills, searchQuery)
        .map((item) => ({
          id: item.id,
          label: item.name,
          detail: item.description,
          icon: <SkillMark skill={item} />,
          badge: skillSource(item),
          kind: "skill" as const,
          run: () => setSkillId(item.id),
        })),
    [setSkillId, skills, searchQuery],
  );

  /* What the work has touched is what is usually meant, so changed files lead an `@` with nothing typed after it. */
  const changedHere = useMemo(() => filesInFolder(git), [git]);
  const fileItems = useMemo<SuggestItem[]>(
    () => {
      const found = files.filter((item) => item.type === "file" && (!spacedOpen || matchesSpaced(item.path, searchQuery)));
      const lead = searchQuery ? [] : changedHere.slice(0, 6).map((path) => ({ path, name: path.split("/").at(-1)! }));
      const listed = new Set(lead.map((item) => item.path));
      return [...lead, ...found.filter((item) => !listed.has(item.path))].slice(0, 40).map((item, index) => ({
        ...(lead.length ? { group: index < lead.length ? "Changed files" : "Project files" } : changedHere.includes(item.path) ? { badge: "Changed" } : {}),
        id: item.path,
        label: item.name,
        detail: item.path.includes("/") ? item.path.slice(0, item.path.lastIndexOf("/")) : "Project root",
        kind: "file" as const,
        /*
         * Typed after an `@`, the name stays in the sentence and the agent reads
         * the file itself, so the message can still join a running turn. A
         * picture goes with it too, since not every agent can open one. Picked
         * from the attach menu, there is no sentence for it to be part of.
         */
        ...(picker ? {} : { insert: `@${item.path} ` }),
        run: async () => {
          const attached = async () => Boolean(folderPath) && attachFiles([`${folderPath!.replace(/\/$/, "")}/${item.path}`]);
          if (picker) { if (!await attached()) throw new Error("File was not attached. Check the file or choose another."); return; }
          if (mode === "chat") setMode("code");
          // A picture this agent cannot take is still named, and the refusal says why it was not attached.
          if (PICTURE_NAME.test(item.path)) await attached();
        },
      }));
    },
    [files, folderPath, attachFiles, changedHere, searchQuery, spacedOpen, picker, mode, setMode],
  );
  const issueItems = useIssueMentions({ api, projectId, query: menuOpen && !picker && trigger?.kind === "issue" ? trigger.query : undefined, attach: workspace.attachContext });

  /* `@` offers the context sources first, then files. Each source reaches past this
     window (git, a command, the network), so a paired browser is not offered them. */
  const contextItems: SuggestItem[] = !picker && trigger?.kind === "file" && api.isDesktop === true && projectId
    ? mentionSources(trigger.query).map((source) => ({
      id: `context-${source.kind}`,
      label: `@${source.keyword}`,
      detail: source.detail,
      icon: CONTEXT_ICONS[source.kind](14),
      insert: "",
      run: () => {
        if (source.kind === "thread" || source.kind === "diff" || source.kind === "url") setContextPicker(source.kind);
        else void resolver.attachDiagnostics();
      },
    }))
    : [];

  const items = !menuOpen
    ? []
    : searchKind === "slash"
      ? slashItems()
      : searchKind === "skill"
        ? skillItems
        : searchKind === "file"
          ? [...contextItems, ...fileItems]
          : searchKind === "issue" ? issueItems : [];

  useEffect(() => {
    setMenuIndex(0);
  }, [searchKind, searchQuery]);
  /* A closed menu stays closed while the same word is typed; the next `/`, `@` or `$` opens it again. */
  useEffect(() => { setMenuDismissed(false); }, [picker ?? written?.kind, written?.start]);

  const [expanding, setExpanding] = useState(false);
  async function clearGoal() {
    if (!session) return;
    try { await api.clearSessionGoal(session.id); }
    catch (error) { workspace.setNotice(formatUserError(error)); }
  }

  /*
   * Sending while a file is still being added waits for the file. It is dropped
   * when the message changes, when the conversation is left, or when a file was
   * refused, which its own notice says: what goes is only ever what was there.
   */
  const heldScope = JSON.stringify([projectId, session?.id]);
  const [held, setHeld] = useState<{ scope: string; draft: string; files: number; how: HeldSend }>();
  const holding = held?.scope === heldScope && held.draft === message ? held : undefined;
  const waitForFiles = (how: HeldSend): boolean => {
    if (!workspace.preparingAttachments) return false;
    setHeld({ scope: heldScope, draft: message, files: attachments.length + workspace.preparingAttachments, how });
    return true;
  };
  const sendHeld = useRef((_how: HeldSend) => {});
  sendHeld.current = (how) => { if (how === "queue" || how === "steer") void workspace.sendFollowUp(how); else void submit(how === "next"); };
  useEffect(() => {
    if (!held) return;
    const files = attachments.length + workspace.preparingAttachments;
    if (!holding) setHeld(undefined);
    else if (files > held.files) setHeld({ ...held, files });
    else if (!workspace.preparingAttachments) { setHeld(undefined); if (files === held.files) sendHeld.current(held.how); }
  }, [held, holding, attachments, workspace.preparingAttachments]);

  async function submit(continueToNew = false) {
    // An @ source or ! command still running would be left behind by this send, or by this edit.
    if (contextWait) { workspace.setNotice(contextWait); return; }
    if (waitForFiles(continueToNew ? "next" : "send")) return;
    if (workspace.queuedEdit) { await workspace.saveQueuedEdit(); return; }
    // The agent hears nothing until its question is answered, so what is written now is the answer.
    if (answering && (message.trim() || attachments.length) && !skillId && !isAgentCommand(draft) && !draft.trimStart().startsWith("!")) {
      const { request, question } = answering, text = message, files = attachments;
      setMessage("");
      for (const file of files) workspace.removeAttachment(file.path);
      try {
        const answers = { [question.id]: text.trim() ? [text.trim()] : [] };
        if (files.length && session) await api.answerAgentQuestion(request.id, answers, { sessionId: session.id, files: { [question.id]: files.map(({ thumbnail: _thumbnail, ...file }) => file) } });
        else await api.answerAgentQuestion(request.id, answers);
      } catch (error) {
        workspace.giveBackText({ prompt: text, attachments: files });
        workspace.setNotice(formatUserError(error));
        return;
      }
      // Answered: a view that cannot refresh does not take the answer back.
      await workspace.refresh().catch((error: unknown) => workspace.setNotice(formatUserError(error)));
      return;
    }
    const beside = canAskOnTheSide ? sideChatCommand(draft) : undefined;
    // A project's own command of the same name keeps it.
    if (beside && !commands?.some((command) => draft.trim().split(/\s/u, 1)[0] === `/${command.name}`)) {
      if (attachments.length) { workspace.setNotice("A side chat takes text only. Remove the attachments, or send this in the conversation."); return; }
      if (askOnTheSide(head + beside.question, { send: true })) setMessage("");
      return;
    }
    const noted = api.isDesktop === true && projectId && !commands?.some((command) => command.name === "remember") ? rememberCommand(draft) : undefined;
    if (noted) {
      if (!noted.text) { workspace.setNotice("Say what to remember, such as /remember run the tests with make check."); return; }
      try {
        await api.updateProjectNotes(projectId!, { type: "add", text: noted.text });
        setDraft("");
        workspace.setNotice("Kept. New conversations in this project get it.");
      } catch (error) { workspace.setNotice(formatUserError(error)); }
      return;
    }
    const goalAction = goalCommand(draft)?.type;
    if ((goalAction === "show" || goalAction === "pause" || goalAction === "clear") && canSetGoal && !commands?.some((command) => command.name === "goal")) {
      const held = session?.goal && !session.goal.forget;
      if (!held || goalAction === "show") { workspace.setNotice(goalAction === "show" ? "Say what to reach, such as /goal the tests pass." : "This conversation has no goal."); return; }
      setDraft("");
      if (goalAction === "clear") await clearGoal();
      else if (activeRun) await stopRun();
      return;
    }
    /* With two or more agents picked under Run on…, sending starts the comparison instead. */
    if (runOn.active) return runOn.start();
    /*
     * A `send: review` command fills the composer with its expansion for
     * editing. Expanding can run shell on the desktop, so a paired device sends
     * it instead, and the desktop expands it as it would any command.
     */
    const review = api.isDesktop === true && projectId ? commandInDraft(draft, commands) : undefined;
    if (review?.send !== "review") return continueToNew ? sendAndContinue() : send();
    if (expanding) return;
    setExpanding(true);
    try {
      const result = await api.commandsExpand({ projectId: projectId!, ...(session ? { sessionId: session.id } : {}), text: draft });
      const next = workspace.replaceDraftText(0, draft, result.text);
      if (next === undefined) { workspace.setNotice("The message changed while the command was being filled in, so it was left as it is. Send again to fill it in."); return; }
      setPendingSelection({ scope: JSON.stringify([projectId, session?.id, next]), position: result.text.length });
      if (result.attachments.length) await attachFiles(result.attachments.map((file) => file.path));
      if (result.problems.length) workspace.setNotice(result.problems.join(" "));
    } catch (error) {
      workspace.setNotice(formatUserError(error));
    } finally {
      setExpanding(false);
    }
  }

  function syncCaret() {
    const el = textareaRef.current;
    if (!el || el.selectionStart === caret) return;
    const next = el.selectionStart;
    const under = detectTrigger(draft, next) ?? spacedMention(draft, next);
    if (!menuOpen || under?.start !== written?.start) setCaretMoved(true);
    setCaret(next);
  }

  /*
   * Change the message the way typing would, so ⌘Z takes the change back.
   * Setting a controlled value directly empties the field's undo history.
   * Where the browser refuses the edit, the draft is set as before.
   */
  function editDraft(start: number, end: number, text: string): string {
    const now = draftNow.current;
    const next = now.slice(0, start) + text + now.slice(end);
    const field = textareaRef.current;
    if (field && !field.readOnly && field.value === now) {
      // The edit needs the field focused; a picker's own search box that just opened keeps the focus it took.
      const typingElsewhere = document.activeElement !== field && document.activeElement?.matches("input, textarea, select") ? document.activeElement as HTMLElement : undefined;
      field.focus();
      field.setSelectionRange(start, end);
      const done = text ? document.execCommand("insertText", false, text) : start === end || document.execCommand("delete");
      typingElsewhere?.focus();
      if (done && field.value === next) return next;
    }
    setDraft(next);
    return next;
  }

  /** Puts another whole message in the box, its quotes included. */
  function replaceMessage(next: string): string {
    if (!quotes.length && !splitQuotes(next).quotes.length) return editDraft(0, draft.length, next);
    setMessage(next);
    return splitQuotes(next).text;
  }

  /** The @ and / buttons type their key where the caret is now, which another conversation's caret is not. */
  function insertKey(key: "@" | "/") {
    const now = draftNow.current, at = Math.min(textareaRef.current?.selectionStart ?? now.length, now.length);
    const free = !at || (/(?:^|\s)$/.test(now.slice(0, at)) && (key === "@" || now[at - 1] === "\n"));
    const text = `${free ? "" : key === "@" ? " " : "\n"}${key}`;
    setMenuDismissed(false);
    const next = editDraft(at, at, text);
    setCaretMoved(false);
    setPendingSelection({ scope: JSON.stringify([projectId, session?.id, next]), position: at + text.length });
  }

  async function applyItem(item: SuggestItem) {
    if (picking) return;
    setPicking(true);
    try {
      // /new opens another conversation, so its own text goes first or it stays behind as this one's draft.
      if (trigger?.kind === "slash" && item.id === "new") editDraft(trigger.start, caret, "");
      await item.run?.();
      if (ownerRef.current !== owner) {
        // Another conversation is open. Only this one's draft loses the words that asked for the item.
        if (!picker && trigger) workspace.replaceDraftText(trigger.start, draft.slice(trigger.start, caret), item.insert ?? "");
        return;
      }
      const typed = !picker && trigger ? draft.slice(trigger.start, caret) : undefined;
      // Typed over while the item was being fetched: those words are the person's now.
      if (typed !== undefined && !draftNow.current.startsWith(typed, trigger!.start)) { setPicker(undefined); return; }
      const position = typed !== undefined ? trigger!.start + (item.insert?.length ?? 0) : caret;
      const nextDraft = typed !== undefined ? editDraft(trigger!.start, caret, item.insert ?? "") : draftNow.current;
      // Clear /stash before moving focus to search, or the native edit dismisses the panel.
      if (trigger?.kind === "slash" && item.id === "stash") setStashOpen(true);
      if (trigger?.kind === "slash" && item.id === "skills") { openPicker("skill"); return; }
      setPicker(undefined);
      setMenuDismissed(true);
      setPendingSelection({ scope: JSON.stringify([projectId, session?.id, nextDraft]), position });
    } catch (error) { workspace.setNotice(formatUserError(error)); }
    finally { setPicking(false); }
  }

  /** ↑ at the oldest prompt loaded: read further back, then show the next one unless the person has moved on. */
  async function recallOlder(index: number, original: string) {
    const oldest = past?.messages[0] ?? messages.find((message) => !message.id.startsWith("local-"));
    if (!session || !oldest || readingPast.current === session.id) return;
    const { id } = session;
    const text = message;
    readingPast.current = id;
    try {
      const page = await earlierPrompts((before) => api.listMessagePage(id, { limit: 100, before }), oldest, () => ownerRef.current === owner);
      if (ownerRef.current !== owner) return;
      const known = [...page.messages, ...(past?.messages ?? [])];
      setPast({ id, messages: known, hasMore: page.hasMore });
      const shown = new Set(messages.map((message) => message.id));
      const next = recallablePrompts([...known.filter((message) => !shown.has(message.id)), ...messages])[index + 1];
      if (next === undefined || messageNow.current !== text) return;
      setRecall({ index: index + 1, original });
      replaceMessage(next);
    } catch (error) {
      if (ownerRef.current === owner) workspace.setNotice(`Earlier prompts could not be loaded. ${formatUserError(error)}`);
    } finally { if (readingPast.current === id) readingPast.current = undefined; }
  }

  /** The button goes with its chip, so the keyboard moves to the next one, or back to the message. */
  function removeChip(path: string, event: ReactMouseEvent) {
    const chips = () => Array.from(composerRef.current?.querySelectorAll<HTMLButtonElement>('.composer-attachments button[aria-label^="Remove "]') ?? []);
    const button = event.currentTarget as HTMLButtonElement;
    const at = event.detail === 0 ? chips().indexOf(button) : -1;
    removeAttachment(path);
    requestAnimationFrame(() => {
      // The frame can come late. A picker opened by then keeps the focus it took.
      const active = document.activeElement;
      if (active && active !== document.body && active !== button) return;
      const left = at < 0 ? [] : chips();
      (left[Math.min(at, left.length - 1)] ?? textareaRef.current)?.focus();
    });
  }

  function openPicker(kind: "file" | "skill") { setPicker(kind); setPickerQuery(""); setMenuDismissed(false); setMenuIndex(0); }

  function composing(event: { nativeEvent: { isComposing?: boolean }; keyCode?: number }) {
    return Boolean(event.nativeEvent.isComposing) || event.keyCode === 229;
  }

  async function runInit() {
    if (!projectId) return;
    const found = await detectInstructionFiles(api, projectId);
    await workspace.sendPrompt(initPrompt(found));
  }

  function runBang(command: string) {
    if (api.isDesktop !== true) { workspace.setNotice("Commands after ! run only in the desktop app."); return; }
    setDraft("");
    void resolver.runCommand(command).then((attached) => {
      // Give a failed command back so it can be fixed and run again.
      if (!attached) workspace.giveBackText({ prompt: `!${command}`, attachments: [] });
    });
  }

  function fillFromTemplate(text: string) {
    setTemplate(undefined);
    const kept = draft.trimEnd().length;
    const nextDraft = editDraft(kept, draft.length, kept ? `\n${text}` : text);
    setPendingSelection({ scope: JSON.stringify([projectId, session?.id, nextDraft]), position: nextDraft.length });
  }

  const approval = approvalPreset(session ? session.permissionProfile ?? projectSettings?.defaultPermission ?? settings?.defaultPermission : draftApproval ?? projectSettings?.defaultPermission ?? settings?.defaultPermission);
  const approvalRoute = capabilities.route === "direct" ? "direct" : capabilities.route === "openclaw" ? "gateway" : undefined;
  /*
   * When Capsule's approval setting sets the agent's own permission mode, a
   * second "Agent permissions" chip beside it could contradict it; show one.
   */
  const approvalSetsAgentMode = Boolean(approvalRoute && approvalCarrier(approval.id, { route: approvalRoute, harnessId: agentId }).agentMode);
  const permissionsControl = approvalSetsAgentMode ? undefined : controls.permissions;
  const sendOnEnter = settings?.composerSendKey !== "cmd-enter";
  const selectedHarness = harnesses.find((item) => item.id === agentId);
  const setupNotice = session?.paused ? undefined : agentSetupNotice(selectedHarness, sendBlockReason) ?? (sendBlockReason ? undefined : signInEnding(selectedHarness));
  /* A queued message open for editing is text for the agent, whatever it starts with. */
  const bang = workspace.queuedEdit ? undefined : parseBangCommand(draft);
  /* The list of the turn that is running. Once it ends, its own plan card keeps the list. */
  const planReady = !activeRun && Boolean(latestPlanRun(runs, session?.id));
  const modelChoices = models?.availableModels.map((model) => model.modelId) ?? [];
  const chooseModel = (id: string) => {
    if (activeRun) { workspace.setNextModel(id === runningModel ? undefined : id); return; }
    if (harnessLive) { void setHarnessOption("model", id); return; }
    workspace.setDraftHarnessConfig({ model: id, options: {} });
    if (nextModel) workspace.setNextModel(undefined);
  };
  const cycleFavorite = useRef<() => void>(() => undefined);
  cycleFavorite.current = () => {
    if (readOnlyViewer) return;
    const next = nextFavoriteModel(favoriteModels, agentId, modelChoices, currentModel);
    if (!next) {
      workspace.setNotice(modelChoices.length ? `Star models in the model picker to cycle through them${((keys) => keys ? ` with ${keys}` : "")(shortcutLabel("cycle-favorite-model", workspace.keyBindings))}.` : "This agent has not reported its models yet. Open the model picker to load them.");
      return;
    }
    if (busy) { workspace.setNotice("Wait for the message to send."); return; }
    if (next !== currentModel) chooseModel(next);
  };
  useEffect(() => {
    const onCycle = () => cycleFavorite.current();
    window.addEventListener(CYCLE_FAVORITE_MODEL_EVENT, onCycle);
    return () => window.removeEventListener(CYCLE_FAVORITE_MODEL_EVENT, onCycle);
  }, []);

  /* Approvals join the footer only while they differ from the default; the picker always holds them. */
  const defaultApproval = approvalPreset(projectSettings?.defaultPermission ?? settings?.defaultPermission);
  const approvalUnavailable = api.isDesktop !== true ? "Change approvals on the desktop." : busy ? "Wait for the message to send." : approvalRoute === "gateway" && activeRun ? "Wait for this turn to finish." : undefined;
  const changeApproval = (id: HarnessPermissionProfile) => { if (session) void setPermissionProfile(id); else setDraftApproval(id); };
  /* Exact agent settings travel only on the direct route; the Gateway carries model and approvals. */
  const directRoute = capabilities.route === "direct";
  const effortOption = directRoute ? controls.effort : undefined;
  const effortValue = effortOption ? harnessLive ? effortOption.currentValue : draftConfiguration.options[effortOption.id] ?? effortOption.currentValue : undefined;
  const effortName = effortOption?.choices.find((choice) => choice.value === effortValue)?.name;
  /* A faster speed can cost more, so the closed picker says while one is on. */
  const speedOption = directRoute ? controls.speed : undefined;
  const speedValue = speedOption ? harnessLive ? speedOption.currentValue : draftConfiguration.options[speedOption.id] ?? speedOption.currentValue : undefined;
  const speedName = speedValue === speedOption?.choices[0]?.value ? undefined : speedOption?.choices.find((choice) => choice.value === speedValue)?.name;
  const settingsLabel = [effortName, speedName].filter((name) => name !== undefined).map(sentenceCase).join(" · ") || undefined;
  /* The modes Claude Code and Codex report are permission modes, so they sit with approvals rather than effort. */
  const agentModeOption = directRoute ? modeControl : undefined;
  const agentPermissionsOption = directRoute ? permissionsControl : undefined;
  const settingBusy = busy || Boolean(activeRun);
  function settingRows(option: AcpConfigOption, label: string) {
    if (harnessLive && session) return <AgentControl key={`${session.id}:${option.id}`} sessionId={session.id} option={option} label={label} disabled={settingBusy} />;
    return <ChoiceRows key={option.id} label={label} current={String(draftConfiguration.options[option.id] ?? option.currentValue ?? "")}
      choices={option.choices.map((choice) => ({ value: choice.value, name: choice.name, description: choice.description }))}
      unavailableReason={api.isDesktop !== true ? "Change agent settings on the desktop." : busy ? "Wait for the message to send." : undefined}
      onPick={(value) => workspace.setDraftHarnessConfig({ ...draftConfiguration, options: { ...draftConfiguration.options, [option.id]: value } })} />;
  }
  const approvalChoice: ApprovalChoice | undefined = approvalRoute
    ? { current: approval.id, route: approvalRoute, harnessId: capabilityHarness?.id ?? session?.harnessId, unavailableReason: approvalUnavailable, onPick: changeApproval } : undefined;
  const agentPermissionSettings = agentModeOption || agentPermissionsOption ? <>
    {agentModeOption && <div className="permissions-agent"><p>Agent mode</p>{settingRows(agentModeOption, "Agent mode")}</div>}
    {agentPermissionsOption && <div className="permissions-agent"><p>Agent permissions</p>{settingRows(agentPermissionsOption, "Agent permissions")}</div>}
  </> : undefined;
  const hasPermissions = Boolean(approvalChoice || agentPermissionSettings);
  /* One place before and after the first message: the end of the row under the composer. It reads stronger while it differs from the default. */
  const permissions = hasPermissions && !runOn.active ? <PermissionsMenu approval={approvalChoice} agentSettings={agentPermissionSettings}
    changed={!newThread && Boolean(approvalChoice) && approval.id !== defaultApproval.id} /> : null;
  const settingLabels = effortOption ? ["Reasoning effort"] : [];
  const recentAgents = useMemo(() => [...new Set([...workspace.sessions ?? []].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).flatMap((item) => item.harnessId ?? []))], [workspace.sessions]);
  /* The Reasoning column says why it is empty rather than vanishing. */
  const effortRows = effortOption ? settingRows(effortOption, "Reasoning effort")
    : <p className="agent-model-reasoning-note">{capabilities.route === "openclaw" ? "Effort isn’t adjustable on the Gateway route."
      : directRoute && !harnessLive && discovery.loading ? "Loading effort levels…"
      : directRoute ? "This agent reports no effort levels." : "Effort isn’t adjustable here."}</p>;
  const reasoning = speedOption ? <>{effortRows}<div className="agent-model-speed"><p>Speed</p>{settingRows(speedOption, "Speed")}{speedOption.description && <small>{speedOption.description}</small>}</div></> : effortRows;

  /* Send stays Send while a turn runs; an empty draft is what turns it into Stop. */
  const hasContent = Boolean(message.trim()) || attachments.length > 0 || Boolean(skillId);
  /* A message sent while the agent is still starting queues behind the first one. */
  const running = Boolean(activeRun) || (workspace.turnStarting && hasContent);
  const takesSteers = canSteerTurn({ harness: harnesses.find((item) => item.id === session?.harnessId), session, status: harnessStatus, mayControl: !readOnlyViewer });
  /* Whether this draft could go into the running turn at all; the setting picks between that and the queue. */
  const canSteerDraft = attachments.length === 0 && !skillId && !isAgentCommand(draft) && takesSteers;
  const steerTurn = settings?.followUpBehavior === "steer" && canSteerDraft && Boolean(activeRun);
  const resolvingContext = resolver.pending.filter((item) => !item.error);
  const contextWait = resolvingContext.length
    ? `Wait for ${resolvingContext.map((item) => item.kind === "command" ? `!${item.label}` : `@${item.kind}`).join(", ")} to finish attaching before sending.`
    : undefined;
  /* A phone or tablet keyboard's Return makes a new line; the send button sends. */
  const touchKeyboard = (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) || (api.isDesktop === false && isNarrow());
  const returnSends = sendOnEnter && !touchKeyboard;
  const queuedEdit = workspace.queuedEdit;
  const contextLevel = contextUsage ? contextTone(contextUsage.fraction) : "normal";
  const lastTurn = latestTurn(runs, session?.id);
  const refusedAsTooLong = lastTurn?.status === "failed" && conversationTooLong(lastTurn.error) ? lastTurn.id : undefined;
  /* Offered only when nothing else is waiting on the person, and never sent for them. */
  const nextStep = useNextStep({
    enabled: !running && !busy && !hasContent && !resting && !newThread && !readOnlyViewer && !queuedEdit && !runOn.active && !planReady
      && !sendBlockReason && !workspace.queue.length && !workspace.pendingApproval && resolver.pending.length === 0 && !dictation.active,
    sessionId: session?.id, runs, events: events ?? [], messages,
  });
  function takeSuggestion() {
    if (!nextStep.text) return;
    const next = editDraft(0, draft.length, nextStep.text);
    setPendingSelection({ scope: JSON.stringify([projectId, session?.id, next]), position: next.length });
  }
  const primary = composerPrimaryAction({ running, stopping: Boolean(activeRun && workspace.stoppingRunIds?.includes(activeRun.id)),
    hasContent, bang: Boolean(bang), steer: steerTurn });
  const otherKeys = shortcutLabel("composer-other-action", workspace.keyBindings);
  /* Send and Stop share one place, so the second half of a double click would stop the turn the first half started. */
  const stopShown = !queuedEdit && primary.kind === "stop";
  const swap = useRef({ stopShown, at: -Infinity });
  if (swap.current.stopShown !== stopShown) swap.current = { stopShown, at: performance.now() };
  const justSwapped = (event: { detail: number }) => event.detail > 0 && performance.now() - swap.current.at < SWAP_SETTLE_MS;
  /* Keys pressed while no control has the focus belong to the message. */
  const keysToComposer = !readOnlyViewer && !dictation.active;
  useEffect(() => {
    if (!keysToComposer) return;
    const onKey = (event: KeyboardEvent) => {
      const field = textareaRef.current;
      // Focus moves before the key's own effect, so the character lands in the field.
      if (field?.offsetParent && typesIntoComposer(event)) field.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keysToComposer]);
  /* The follow-up the primary button would not send: queue instead of steer, or steer instead of queue. */
  const keyActions = useRef<Record<string, () => void>>({});
  keyActions.current = {
    "composer-other-action": () => {
      if (queuedEdit) { void submit(); return; }
      if (!running || primary.kind === "run-command" || !hasContent) { void submit(); return; }
      if (readOnlyViewer) { workspace.setNotice("This device can only read."); return; }
      if (contextWait) { workspace.setNotice(contextWait); return; }
      if (primary.kind === "steer") { if (!waitForFiles("queue")) void workspace.sendFollowUp("queue"); return; }
      if (!canSteerDraft) {
        workspace.setNotice(attachments.length || skillId ? "Files and skills can’t go into a running turn, so this one waits in the queue." : `${harnessDisplayName(harnesses, session?.harnessId, "This agent")} can’t take messages mid-turn here.`);
        return;
      }
      void workspace.sendFollowUp("steer");
    },
    "steer-first-queued": () => {
      const first = workspace.queue[0];
      if (!first) { workspace.setNotice("Nothing is queued."); return; }
      if (readOnlyViewer) { workspace.setNotice("This device can only read."); return; }
      if (!running) { workspace.releaseQueued(first.id); return; }
      if (first.attachments.length || first.skillId) { workspace.setNotice("Files and skills can’t go into a running turn, so the first queued message waits for this turn to end."); return; }
      if (!takesSteers) {
        workspace.setNotice(`${harnessDisplayName(harnesses, session?.harnessId, "This agent")} can’t take messages mid-turn here.`);
        return;
      }
      void workspace.steerQueued(first.id);
    },
  };
  useEffect(() => {
    const onKey = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id === "composer-other-action" || id === "steer-first-queued") keyActions.current[id]?.();
    };
    window.addEventListener(KEY_COMMAND_EVENT, onKey);
    return () => window.removeEventListener(KEY_COMMAND_EVENT, onKey);
  }, []);

  function dragOver(event: Dropped) {
    if (carriesFileRow(event.dataTransfer.types)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDropping(true);
      return;
    }
    // Only files attach. Dragged text is left to the field, which inserts it where it lands.
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    setDropping(true);
  }

  function dropFiles(event: Dropped) {
    // A row dragged from the Files tree is a mention, the same as its menu's Mention in composer.
    const row = readFileRowDrag(event.dataTransfer);
    if (row) {
      event.preventDefault();
      setDropping(false);
      workspace.mentionFile(fileRowMention(row, session?.workingDirectory ?? project?.workingDirectory));
      textareaRef.current?.focus();
      return;
    }
    setDropping(false);
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    try {
    // A folder cannot be attached, and one among files would have the whole drop refused.
    const folders = new Set(Array.from(event.dataTransfer.items).filter((item) => item.kind === "file")
      .flatMap((item, index) => item.webkitGetAsEntry?.()?.isDirectory ? [index] : []));
    const paths = Array.from(event.dataTransfer.files)
      .filter((_, index) => !folders.has(index))
      .map((file) => api.getPathForFile(file))
      .filter((filePath): filePath is string => Boolean(filePath));
    if (paths.length > 0) void attachFiles(paths);
    else if (event.dataTransfer.files.length > folders.size) {
      // A picture dragged out of a web page has no file on this Mac, only its own bytes.
      const picture = Array.from(event.dataTransfer.files).find((file) => file.type.startsWith("image/"));
      if (picture) void workspace.attachImage(pictureFileAsPng(picture));
      else workspace.setNotice("That isn’t a file on this Mac yet. Copy the image and paste it here, or save it first.");
    }
    const dropped = Array.from(event.dataTransfer.files).flatMap((file, index) => folders.has(index) ? [api.getPathForFile(file)].filter(Boolean) : []);
    // A folder of this project is a mention, the same as one dragged from the Files tree. Any other is written out as its path.
    for (const folder of dropped) {
      const relative = relativeFolder(folder, folderPath);
      if (relative) workspace.mentionFile(relative);
      else setDraft((current) => `${current}${current && !/\s$/.test(current) ? " " : ""}${folderReference(folder)} `);
    }
    if (dropped.length) textareaRef.current?.focus();
    } catch (error) { workspace.setNotice(formatUserError(error)); }
  }

  /* The whole conversation takes a drop, since that is where a dragged file is aimed; the composer shows it is ready. */
  const drops = useRef({ dragOver, dropFiles });
  drops.current = { dragOver, dropFiles };
  useEffect(() => {
    const page = composerRef.current?.closest<HTMLElement>("section.main");
    if (!page || readOnlyViewer) return;
    const outside = (event: DragEvent) => event.dataTransfer && !(event.target as Element | null)?.closest?.(".composer-glass");
    const over = (event: DragEvent) => { if (outside(event)) drops.current.dragOver(event as Dropped); };
    const drop = (event: DragEvent) => { if (outside(event)) drops.current.dropFiles(event as Dropped); };
    const leave = (event: DragEvent) => { if (!page.contains(event.relatedTarget as Node | null)) setDropping(false); };
    page.addEventListener("dragover", over);
    page.addEventListener("drop", drop);
    page.addEventListener("dragleave", leave);
    return () => {
      page.removeEventListener("dragover", over);
      page.removeEventListener("drop", drop);
      page.removeEventListener("dragleave", leave);
    };
  }, [readOnlyViewer]);

  return (
    <div ref={composerRef} data-keymap-context="composer" className={`composer composer-dock${busy ? " composer-dock--with-activity" : ""}${resting ? " composer--resting" : ""}`}>
      <NoteSuggestion key={session?.id} />
      {session?.goal ? <GoalRow sessionId={session.id} goal={session.goal} working={Boolean(activeRun)}
        {...(readOnlyViewer ? {} : {
          ...(activeRun ? {} : { onResume: () => void workspace.resumeGoal() }),
          onEdit: () => window.dispatchEvent(new CustomEvent(INSERT_COMMAND_EVENT, { detail: { text: `/goal ${session.goal!.objective}` } })),
          onClear: () => void clearGoal(),
        })} /> : null}
      <div
        className={`composer-glass${dropping ? " dropping" : ""}${resting ? " composer-glass--resting" : ""}`}
        onDragOver={dragOver}
        /* Moving over a button inside is not leaving. */
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false); }}
        /*
         * A pasted screenshot becomes an attachment.
         * Files that carry a path (pasted from Finder) go straight to
         * attachFiles; bitmap data has no path, so the main process writes it
         * out first. Large text is folded only when the route supports resources;
         * ordinary text and explicit inline pastes retain native editing behavior.
         */
        onPaste={(event) => {
          try {
          const data = event.clipboardData;
          if (!data) return;
          const paths = Array.from(data.files)
            .map((file) => api.getPathForFile(file))
            .filter((filePath): filePath is string => Boolean(filePath));
          if (paths.length > 0) {
            event.preventDefault();
            void attachFiles(paths);
            return;
          }
          const hasImage = Array.from(data.items).some((item) =>
            item.type.startsWith("image/"),
          ) && !pastesAsText(data.getData("text/plain"));
          if (!hasImage) {
            const text = data.getData("text/plain");
            const bytes = new TextEncoder().encode(text).length;
            // Do not turn a working plain prompt into an unsupported resource.
            const supportsText = capabilities.route !== "direct" || (harnessStatus?.parsed?.reported ?? discovery.result?.reported)?.embeddedContext === true;
            const inline = Date.now() <= inlinePasteUntil.current;
            inlinePasteUntil.current = 0;
            if (bytes > MAX_PASTE_BYTES) {
              event.preventDefault();
              workspace.setNotice(`That is ${formatBytes(bytes)} of text, too much for a message. Save it as a file in the project and mention it with @.`);
              return;
            }
            if (bytes >= 32 * 1024 && supportsText && api.isDesktop !== false && !inline && event.target === textareaRef.current) {
              event.preventDefault();
              const start = textareaRef.current.selectionStart;
              const end = textareaRef.current.selectionEnd;
              const replaced = draft.slice(start, end);
              void workspace.attachPastedText(text).then((attached) => {
                const next = attached && replaced ? workspace.replaceDraftText(start, replaced, "") : undefined;
                if (next !== undefined) setPendingSelection({ scope: JSON.stringify([projectId, session?.id, next]), position: start });
              });
            }
            return;
          }
          // Only swallow the keystroke once we know an image is there, or a
          // normal text paste would stop working.
          event.preventDefault();
          void attachClipboardImage();
          } catch (error) {
            event.preventDefault();
            workspace.setNotice(formatUserError(error));
          }
        }}
        onDrop={dropFiles}
      >
        {picker && <div className="composer-context-picker">
          <div className="composer-context-tabs">
            <button type="button" aria-pressed={picker === "skill"} onClick={() => openPicker("skill")}>Skills</button>
            <button type="button" aria-pressed={picker === "file"} onClick={() => openPicker("file")}>Project files</button>
            <button type="button" onClick={() => { setPicker(undefined); setMenuDismissed(true); textareaRef.current?.focus(); }} aria-label="Close context picker"><XIcon size={14} /></button>
          </div>
          <input autoFocus aria-label={picker === "skill" ? "Search skills" : "Search project files"} placeholder={picker === "skill" ? "Search skills by name or description…" : "Search files…"} value={pickerQuery}
            role="combobox" aria-expanded="true" aria-autocomplete="list"
            aria-controls={menuId} aria-activedescendant={items[menuIndex] ? `${menuId}-${menuIndex}` : undefined}
            onChange={(event) => setPickerQuery(event.target.value)} onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") { event.preventDefault(); setPicker(undefined); setMenuDismissed(true); textareaRef.current?.focus(); }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setMenuIndex((current) => Math.max(0, Math.min(items.length - 1, current + (event.key === "ArrowDown" ? 1 : -1)))); }
              if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey && items[menuIndex])) { event.preventDefault(); if (items[menuIndex]) void applyItem(items[menuIndex]); }
            }} />
          <ComposerMenu id={menuId} items={items} index={menuIndex} onHover={setMenuIndex} onPick={(item) => void applyItem(item)} empty={picker === "file" ? fileState : "No installed skills match. Browse Skills to install one."} />
        </div>}
        {contextPicker && !picker && <ContextPicker kind={contextPicker} resolver={resolver} onClose={() => { setContextPicker(undefined); textareaRef.current?.focus(); }} />}
        {template && !picker && !contextPicker && <TemplateForm key={template.name} template={template} onCancel={() => { setTemplate(undefined); textareaRef.current?.focus(); }} onFill={fillFromTemplate} />}
        {expanding && <div className="meta" role="status">Expanding {commandInDraft(draft, commands) ? `/${commandInDraft(draft, commands)!.name}` : "the command"} for review…</div>}
        {workspace.preparingAttachments > 0 && <div className="meta" role="status">{holding
          ? <>Sends when the {workspace.preparingAttachments === 1 ? "attachment is" : "attachments are"} ready. <button type="button" className="chip" onClick={() => { setHeld(undefined); textareaRef.current?.focus(); }}>Cancel</button></>
          : `Preparing ${workspace.preparingAttachments} attachment${workspace.preparingAttachments === 1 ? "" : "s"}…`}</div>}
        {!picker && <ComposerMenu
          id={menuId}
          items={items}
          index={menuIndex}
          onHover={setMenuIndex}
          onPick={(item) => void applyItem(item)}
          empty={menuOpen ? searchKind === "file" ? fileState : searchKind === "skill" ? "No installed skills match." : searchKind === "issue" ? undefined : "No matching commands." : undefined}
        />}
        {/* What there is to say, on the box's own surface: lines above the message, which stays where it is. */}
        <div className="composer-notes">
        {setupNotice && selectedHarness && !runOn.active ? (
            <AgentSetupNotice notice={setupNotice} harness={selectedHarness} canAct={!readOnlyViewer && api.isDesktop !== false} />
          ) : sendBlockReason && !runOn.active && !(gatewayUnavailable && sendBlockReason === GATEWAY_CONNECTION_REQUIRED) && (
            <div className={`composer-note composer-preflight${readOnlyViewer ? " read-only" : ""}`} role="status">
              <span title={sendBlockReason}>{sendBlockReason}</span>
              <div className="composer-note-actions">
              {/* A read-only viewer can do neither; the reason is the whole message. */}
              {readOnlyViewer ? null : session?.paused ? (
                <button className="ghost" type="button" onClick={() => void threadActions.resume(session.id)}>
                  Resume
                </button>
              ) : folderProblem ? (
                /* No folder: the fix is a folder, not a doctor. */
                <button className="ghost" type="button" onClick={() => void pickProjectDirectory()}>
                  {sendBlockReason === FOLDER_MISSING ? "Find folder" : "Attach folder"}
                </button>
              ) : selectedHarness ? (
                <button className="ghost" type="button" onClick={() => void doctorHarness(selectedHarness.id)}>
                  Check agent
                </button>
              ) : null}
              {readOnlyViewer || session?.paused || folderProblem ? null : <button className="ghost" type="button" onClick={openAgents}>
                Open Agents
              </button>}
              </div>
            </div>
          )}
          {(refusedAsTooLong || contextLevel === "critical") && !running && !resting && !readOnlyViewer && !newThread && <ContextFullNotice fraction={contextUsage?.fraction}
            refused={Boolean(refusedAsTooLong)} scope={refusedAsTooLong ?? session?.id ?? ""} onHandoff={session && !handoff.disabledReason ? () => handoff.openHandoff(session.id) : undefined}
            onCompact={compactCommand && api.isDesktop !== false ? () => void runAgentCommand(compactCommand) : undefined} onFresh={() => void createTask()} />}
          <SecretNotice draft={message} onReplace={(next) => {
            const text = replaceMessage(next);
            setPendingSelection({ scope: JSON.stringify([projectId, session?.id, text]), position: text.length });
          }} />
          {(dictation.state.phase === "error" || dictation.state.phase === "discarded") && <DictationNote state={dictation.state} api={api} onPutBack={dictation.putBack} onDismiss={dictation.dismiss} />}
          {queuedEdit && <div className="composer-note composer-queued-edit" role="status">
            <span>Editing queued message</span>
            <button type="button" className="ghost" onClick={() => { workspace.cancelQueuedEdit(); textareaRef.current?.focus(); }}>Cancel</button>
          </div>}
          {bang && (
            <div className="composer-note composer-bang-hint" role="status">
              <TerminalIcon size={12} />
              {api.isDesktop === true
                ? <span>{sendOnEnter ? "Enter" : keysText("cmd+enter")} runs <code>{bang}</code> in {folder ?? "the project folder"}. The output is attached; nothing is sent yet.</span>
                : <span>Commands after ! run only in the desktop app.</span>}
            </div>
          )}
          {/* What goes out first sits next to what is being typed. */}
          <QueuedPrompts />
        </div>
        {skillId && <div className="composer-context-chips">
          <span className="composer-skill-chip" title={skills.find((item) => item.id === skillId)?.description}>
            <span>Skill · {skills.find((item) => item.id === skillId)?.name ?? "Unavailable skill"}</span>
            <button type="button" aria-label="Remove selected skill" onClick={() => setSkillId(undefined)}><XIcon size={12} /></button>
          </span>
          <button type="button" className="ghost" onClick={() => openPicker("skill")}>Change</button>
        </div>}
        <Quotes quotes={quotes} onChange={(left) => { quoteRemoval.remove(left); textareaRef.current?.focus(); }} />
        <div className="composer-prompt">
        <textarea
          ref={textareaRef}
          readOnly={dictation.active}
          className={resting ? "composer-field composer-field--resting" : "composer-field"}
          rows={1}
          value={draft}
          aria-label="Message"
          dir="auto"
          aria-description={nextStep.text ? `Suggested: ${nextStep.text}. Press Tab to use it or Escape to dismiss it.` : "Use @ for files, $ for skills, # for issues and / for commands."}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={!picker && menuOpen && (searchKind !== "issue" || items.length > 0)}
          enterKeyHint={returnSends ? "send" : "enter"}
          aria-controls={!picker && menuOpen ? menuId : undefined}
          aria-activedescendant={!picker && items[menuIndex] ? `${menuId}-${menuIndex}` : undefined}
          placeholder={readOnlyViewer ? "Read only on this device" : dictation.active ? "Say what you want done" : nextStep.text?.replaceAll("`", "") ?? composerPlaceholder({ running, asked: Boolean(answering), steer: steerTurn, started: !newThread })}
          onChange={(event) => {
            setDraft(event.target.value);
            setCaret(event.target.selectionStart);
            setCaretMoved(false);
          }}
          onClick={syncCaret}
          onKeyUp={syncCaret}
          onSelect={syncCaret}
          onKeyDown={(event) => {
            // A key the shortcut map already acted on is not also typing here.
            if (composing(event) || event.nativeEvent.defaultPrevented) return;
            if (quoteRemoval.onKey(event)) return;
            if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "v") inlinePasteUntil.current = Date.now() + 2000;
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
              event.preventDefault();
              if (event.repeat || dictation.active) return;
              if (hasContent) {
                stashCurrentPrompt();
                setStashOpen(false);
              } else {
                setStashOpen((value) => !value);
              }
              return;
            }
            if (event.key === "Escape" && stashOpen) { event.preventDefault(); setStashOpen(false); return; }
            /* Held down, the Enter that took a suggestion would also send. */
            if (event.key === "Enter" && event.repeat && !event.shiftKey && (returnSends || event.metaKey || event.ctrlKey)) { event.preventDefault(); return; }
            if (items.length > 0) {
              // With Shift these keep their own meaning: select text, or switch Plan.
              if (event.key === "ArrowDown" && !event.shiftKey) {
                event.preventDefault();
                setMenuIndex((current) => Math.min(items.length - 1, current + 1));
                return;
              }
              if (event.key === "ArrowUp" && !event.shiftKey) {
                event.preventDefault();
                setMenuIndex((current) => Math.max(0, current - 1));
                return;
              }
              if (event.key === "Tab" && !event.shiftKey) {
                event.preventDefault();
                if (items[menuIndex]) applyItem(items[menuIndex]);
                return;
              }
              if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
                if (items[menuIndex]) {
                  event.preventDefault();
                  applyItem(items[menuIndex]);
                  return;
                }
              }
            }
            /* Enter while an @ search is still looking is meant for the list about to show, not for sending the half-typed name. */
            if (event.key === "Enter" && searchingFiles && menuOpen && !event.metaKey && !event.ctrlKey && !event.shiftKey && returnSends) {
              event.preventDefault();
              return;
            }
            /* Tab takes the suggestion only while one shows in an empty field; otherwise it moves on as usual. */
            if (nextStep.text && !draft && event.key === "Tab" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
              event.preventDefault();
              takeSuggestion();
              return;
            }
            if (event.key === "Tab" && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && !readOnlyViewer) {
              event.preventDefault();
              toggleTurnMode();
              return;
            }
            if (event.key === "Escape") {
              if (menuOpen) { event.preventDefault(); setMenuDismissed(true); return; }
              if (queuedEdit) { event.preventDefault(); workspace.cancelQueuedEdit(); return; }
              if (nextStep.text && !draft) { event.preventDefault(); nextStep.dismiss(); return; }
              /*
               * With nothing to dismiss, Escape stops the running turn, the way
               * the Stop button does. Not a held key, and not straight after an
               * Escape that closed something: that is someone still dismissing.
               */
              if (activeRun && !readOnlyViewer && !workspace.stoppingRunIds?.includes(activeRun.id) && !event.repeat && event.timeStamp - lastDismissal.current > ESCAPE_SETTLE_MS) {
                event.preventDefault();
                void stopRun();
              }
              return;
            }
            /* ⌥↑ in an empty prompt takes the last queued follow-up back to edit. */
            if (event.key === "ArrowUp" && event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && !menuOpen && !event.currentTarget.value.trim()) {
              const last = workspace.queue.at(-1);
              if (last) { event.preventDefault(); workspace.editQueued(last.id); return; }
            }
            /*
             * ArrowUp in an empty prompt, or at its start, walks back through
             * what this thread was asked before; ArrowDown walks forward and
             * finally restores whatever was being typed. Inside a recalled
             * prompt of several lines, the arrows move the caret until it
             * reaches the first line (up) or the last (down).
             */
            if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !menuOpen && items.length === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
              const field = event.currentTarget;
              const history = recallable;
              const atStart = draft === "" || (field.selectionStart === 0 && field.selectionEnd === 0);
              // A long line wraps, and only the browser knows where: there the arrows move until the caret reaches the end of the text.
              const wraps = visualLines(field) > field.value.split("\n").length;
              const onFirstLine = wraps ? field.selectionStart === 0 : !field.value.slice(0, field.selectionStart).includes("\n");
              const onLastLine = wraps ? field.selectionEnd === field.value.length : !field.value.slice(field.selectionEnd).includes("\n");
              if (event.key === "ArrowUp" && (atStart || (recall && onFirstLine)) && (recall?.index ?? -1) >= history.length - 1 && (past ? past.hasMore : workspace.hasOlderMessages)) {
                event.preventDefault();
                void recallOlder(recall?.index ?? -1, recall?.original ?? message);
                return;
              }
              if (event.key === "ArrowUp" && history.length > 0 && (atStart || (recall && onFirstLine))) {
                event.preventDefault();
                const index = recall ? Math.min(recall.index + 1, history.length - 1) : 0;
                if (recall && index === recall.index) return;
                setRecall({ index, original: recall?.original ?? message });
                replaceMessage(history[index]!);
                return;
              }
              if (event.key === "ArrowDown" && recall && onLastLine) {
                event.preventDefault();
                if (recall.index === 0) { replaceMessage(recall.original); setRecall(undefined); }
                else { setRecall({ ...recall, index: recall.index - 1 }); replaceMessage(history[recall.index - 1]!); }
                return;
              }
            }
            /* `!command` runs here instead of reaching the agent. */
            if (bang && event.key === "Enter" && !event.shiftKey && (returnSends || event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              runBang(bang);
              return;
            }
            /* ⌘Enter always sends; adding Shift also starts another conversation. */
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              void submit(event.shiftKey);
              return;
            }
            /* The key that makes a new line keeps a list going. */
            if (event.key === "Enter" && !event.altKey && (event.shiftKey || !returnSends)) {
              const field = event.currentTarget;
              const edit = continueList(draft, field.selectionStart, field.selectionEnd);
              if (edit) {
                event.preventDefault();
                const next = editDraft(edit.start, edit.end, edit.text);
                setPendingSelection({ scope: JSON.stringify([projectId, session?.id, next]), position: edit.start + edit.text.length });
                return;
              }
            }
            /* Enter with nothing to pick from an open menu sends, as it does with the menu closed. */
            if (event.key === "Enter" && !event.shiftKey) {
              if (!returnSends) return;
              event.preventDefault();
              void submit();
            }
          }}
        />
        {nextStep.text && <button type="button" className="composer-suggestion" title="Use this suggestion · Esc dismisses it" aria-label={`Use suggestion: ${nextStep.text}`}
          onClick={takeSuggestion}><kbd>Tab</kbd></button>}
        </div>
        {(attachments.length > 0 || resolver.pending.length > 0) && (
          <div className="composer-attachments" aria-label="Attached files">
            {attachments.map((attachment) => attachment.context ? (
              <ContextChip key={attachment.path} attachment={attachment} context={attachment.context} onRemove={(event) => removeChip(attachment.path, event)} />
            ) : (
              <span
                className={`composer-attachment${attachment.thumbnail ? " composer-attachment--image" : ""}`}
                key={attachment.path}
                title={attachment.path}
              >
                {/* An image shows itself. A pasted screenshot as a grey file
                    chip told you nothing about which screenshot it was. */}
                {attachment.thumbnail ? (
                  <button type="button" className="composer-attachment-open" aria-label={`Open ${attachment.name}`} title={`Open ${attachment.name}`}
                    onClick={() => void workspace.openPath(attachment.path)}><img className="composer-attachment-thumb" src={attachment.thumbnail} alt="" /></button>
                ) : (
                  <FileIcon size={12} />
                )}
                {attachment.thumbnail ? null : <span>{shortName(attachment.name)}</span>}
                <button
                  type="button"
                  aria-label={`Remove ${attachment.name}`}
                  onClick={(event) => removeChip(attachment.path, event)}
                >
                  <XIcon size={10} />
                </button>
              </span>
            ))}
            {resolver.pending.map((item) => <PendingChip key={item.id} item={item} onDismiss={() => { resolver.dismiss(item.id); textareaRef.current?.focus(); }} />)}
          </div>
        )}
        {stashOpen && <StashPanel hasDraft={hasContent}
          onDismiss={focus => {
            setStashOpen(false);
            if (focus) textareaRef.current?.focus();
          }}
          onRestore={entry => {
            // Use a native edit so Undo still works, then restore files and the skill.
            const text = replaceMessage(entry.prompt);
            restorePromptStash(entry.id);
            setStashOpen(false);
            setPendingSelection({ scope: JSON.stringify([projectId, session?.id, text]), position: text.length });
          }}
        />}
        <TemporaryThreadBanner />
        {gatewayUnavailable && <GatewayBanner inset />}
        <div className="composer-row">
          {isDictating(dictation.state) && <DictationRow state={dictation.state} level={dictation.level} onCancel={dictation.cancel} onFinish={dictation.finish} />}
          {/* Attach on the left, with a turn setting beside it only while it differs from the usual. */}
          <div className="composer-tools">
            {!viewing && <button className="icon-btn composer-attach" title="Attach files" aria-label="Attach files" onClick={() => void pickAttachments()}>
              <PaperclipIcon size={14} />
            </button>}
            {/* The keys that open the menus, as buttons, so nobody has to know them first. */}
            {!readOnlyViewer && ([["@", "Mention a file"], ["/", "Commands and skills"]] as const).map(([key, label]) => <button key={key} type="button"
              className="icon-btn composer-key" title={`${label} · type ${key}`} aria-label={label} disabled={dictation.active}
              onClick={() => insertKey(key)}>{key}</button>)}
            {promptStashes.length > 0 && !readOnlyViewer && <button type="button" className="icon-btn stash-trigger"
              aria-haspopup="dialog" aria-expanded={stashOpen} aria-label={`Open stash, ${promptStashes.length} saved`}
              title="Stashed prompts" disabled={dictation.active}
              onClick={() => { setPicker(undefined); setMenuDismissed(true); setStashOpen(value => !value); }}>
              <BookmarkIcon size={14} /><span>{promptStashes.length}</span>
            </button>}
            {/* Plan shows only while it is on (from /plan or ⇧Tab); asking the agent for a plan needs no switch. */}
            {!readOnlyViewer && !runOn.active && turnMode === "plan" && <TurnModeChip support={planSupport} onTurnOff={toggleTurnMode}
              disabledReason={busy ? "Wait for the message to send." : undefined} />}
          </div>
          <div className="composer-controls">
            {/* Under Run on…, the candidates are the agents; the single-agent controls would describe a turn that is not sent. */}
            {runOn.active ? <RunOnSummary runOn={runOn} /> : <AgentModelPicker agents={agents} harnesses={harnesses} agentId={agentId} liveHarnessId={liveHarnessId}
              models={models} currentModel={currentModel} availability={!harnessLive && models?.availableModels.length ? { state: "available", detail: "Reported by the installed agent." } : capabilities.model}
              disabled={busy || Boolean(activeRun) || !mayChooseModel}
              disabledReason={!mayChooseModel ? "Change the agent or model on the computer running Capsule." : busy ? "Wait for the message to send." : activeRun ? "The agent can change once this turn finishes. A model you pick now starts with your next message." : undefined}
              forNextMessage={Boolean(activeRun) && harnessLive && !busy && mayChooseModel}
              loading={discovery.loading} error={discovery.error} onRetry={discovery.retry}
              onManage={api.isDesktop === false ? undefined : openAgents} onOpenChange={setModelPickerOpen}
              onAgent={setAgentId} onModel={chooseModel}
              favorites={favoriteModels} onToggleFavorite={readOnlyViewer || api.isDesktop === false ? undefined : (id) => void toggleFavoriteModel(agentId, id).catch((error: unknown) => workspace.setNotice(formatUserError(error)))}
              modeModels={settings?.modeModels[agentId]}
              onModeModel={api.isDesktop === false ? undefined : (mode, id) => {
                const current = settings?.modeModels ?? {};
                const row = { ...current[agentId], [mode]: current[agentId]?.[mode] === id ? undefined : id };
                void workspace.updateSettings({ modeModels: { ...current, [agentId]: row } }).catch((error: unknown) => workspace.setNotice(formatUserError(error)));
              }}
              profiles={workspace.config?.profiles} onProfile={(id) => void workspace.startWithProfile(id)}
              recentAgents={recentAgents} detail={nextModel ? "Next message" : settingsLabel} settingLabels={settingLabels} reasoning={reasoning} />}
          </div>
          <div className="composer-prompt-actions">
            {!viewing && <DictationButton unavailable={dictationUnavailableReason(api)} keys={shortcutLabel("dictation", workspace.keyBindings)} onStart={dictation.toggle} />}
            {/* Quiet until it fills up: the ring is neutral below the warning level and colours from there. */}
            {contextUsage && (
              <ContextWindowMeter
                used={contextUsage.used}
                limit={contextUsage.limit}
                fraction={contextUsage.fraction}
                tone={contextLevel}
                key={session?.id}
                onBreakdown={session && api.contextBreakdown ? () => api.contextBreakdown(session.id) : undefined}
                onCompact={compactCommand && !readOnlyViewer ? () => void runAgentCommand(compactCommand) : undefined}
                onFresh={() => void createTask()}
                onHandoff={session && !handoff.disabledReason ? () => handoff.openHandoff(session.id) : undefined}
                compactUnavailable={readOnlyViewer ? "This device can only read." : compactCommand ? undefined : harnessLive ? "This agent does not offer a compact command." : "Start an agent conversation first."}
              />
            )}
            {viewing ? null : queuedEdit ? (
              <button className="send-btn" aria-label="Update queued message" title="Update queued message · Esc cancels the edit"
                disabled={busy || picking || dictation.active || !hasContent || readOnlyViewer || Boolean(contextWait)}
                onClick={() => void submit()}>
                <CheckIcon size={14} />
              </button>
            ) : primary.kind === "stop" ? (
              <button className="send-btn stop" disabled={readOnlyViewer || primary.stopping} title={readOnlyViewer ? "This device can only read." : primary.stopping ? "Stopping. Waiting for the agent to finish its current step." : "Stop (Esc)"} aria-label={primary.stopping ? "Stopping" : "Stop"} onClick={(event) => { if (!justSwapped(event)) void stopRun(); }}>
                <StopIcon size={16} />
              </button>
            ) : (
              <button
                className="send-btn"
                aria-label={runOn.active && primary.kind === "send" ? `Run on ${runOn.picks.length} agents` : PRIMARY_ACTION_LABELS[primary.kind]}
                disabled={(busy && !running) || picking || expanding || dictation.active || runOn.starting || !hasContent
                  || (primary.kind !== "run-command" && Boolean(contextWait))
                  || (primary.kind === "queue" || primary.kind === "steer" ? readOnlyViewer : primary.kind !== "run-command" && !runOn.active && Boolean(sendBlockReason))}
                title={
                  primary.kind === "run-command" ? `Run ${bang} and attach its output`
                    : contextWait ? contextWait
                    : primary.kind === "queue" ? `Queue for when this turn ends${canSteerDraft && otherKeys ? ` · ${otherKeys} sends it into the turn now` : ""} · Esc stops the turn`
                    : primary.kind === "steer" ? `Send into the running turn${otherKeys ? ` · ${otherKeys} queues it instead` : ""} · Esc stops the turn`
                    : runOn.active ? runOn.mode === "team" ? `Start a team of ${runOn.picks.length}` : `Send to ${runOn.picks.length} agents, each in its own worktree`
                    : sendBlockReason || `Send · ${returnSends ? "Enter" : keysText("cmd+enter")} · ${keysText("cmd+shift+enter")} sends and starts another conversation`
                }
                onClick={(event) => { if (justSwapped(event)) return; if (bang) runBang(bang); else void submit(); }}
              >
                {primary.kind === "run-command" ? <TerminalIcon size={14} /> : primary.kind === "queue" ? <ClockIcon size={14} /> : <ArrowUpIcon size={14} />}
              </button>
            )}
          </div>
        </div>
        {switchNotice && !sendBlockReason && !busy && !activeRun && (
          <p className="composer-switch-note" role="status">
            {switchNotice}
          </p>
        )}
      </div>
      {/* Where a new conversation will run. Once it has started, Conversation details says so. */}
      <div className="composer-context">
        {newThread && <>
        {/* A paired device starts in the project's own folder and branch; choosing others is for the computer. */}
        {api.isDesktop === false ? <span className="composer-place inline-icon"><FolderIcon size={12} />{session?.workspaceMode === "worktree" ? "Worktree" : git?.isRepo ? "Current checkout" : folder ?? "No folder"}</span>
          : git?.isRepo ? <MenuSelect ariaLabel="Conversation workspace" value={workspaceMode} icon={<FolderIcon size={13} />}
          options={[
            { id: "local", label: "Current checkout", detail: workspaceMode === "local" && folderPath ? formatProjectRoot(folderPath, { home: window.capsule.homeDir }) : "Share the current checkout." },
            { id: "worktree", label: "Worktree", detail: "Use an isolated branch and folder for this conversation." },
            { id: "folder", label: "Change folder…", detail: "Choose a working folder on this computer." },
          ]}
          onChange={(id) => { if (id === "folder") void pickProjectDirectory(); else void setWorkspaceMode(id as "local" | "worktree"); }} /> : <button
          type="button"
          className={!folder ? "missing" : ""}
          onClick={() => void pickProjectDirectory()}
          title={
            folderPath
              ? formatProjectRoot(folderPath, { home: window.capsule.homeDir })
              : `Attach a folder (${keysText("cmd+o")})`
          }
        >
          <FolderIcon size={12} />
          {folder ?? "No folder"}
        </button>}
        {git?.isRepo && projectId && session?.workspaceMode === "worktree" && session.worktreeBranch && api.isDesktop !== false ? (
          <span className="worktree-base-slot" title="The branch this worktree starts from. It can change until the first message.">
            <span className="worktree-base-from">from</span>
            <WorktreeBasePicker projectId={projectId} value={session.worktreeBaseRef} onChange={(ref) => workspace.setWorktreeBase(ref)} />
          </span>
        ) : null}
        <RunOnControl runOn={runOn} />
        {!git?.isRepo && session?.workspaceMode === "worktree" && session.worktreeBranch && (
          <span className="workspace-mode-label">Isolated · {session.worktreeBranch}</span>
        )}
        <span className="composer-context-end">
          {git?.isRepo && git.branches.length > 0 && (
            <span className="inline-icon composer-branch">
              <GitBranchIcon size={12} />
              {api.isDesktop === false ? <span className="composer-place">{git.branch}</span> : <MenuSelect
                ariaLabel="Branch"
                value={git.branch ?? git.branches[0] ?? ""}
                options={[...git.branches, ...(git.remoteBranches ?? [])].map((item) => ({ id: item, label: item,
                  detail: git.missingWorktrees?.[item] ? "Its worktree folder no longer exists." : undefined,
                  disabledReason: git.checkedOutElsewhere?.[item] ? `Checked out in ${git.checkedOutElsewhere[item]}` : undefined }))}
                search={git.branches.length + (git.remoteBranches?.length ?? 0) > 8 ? { label: "Filter branches", placeholder: "Search branches", empty: "No branch matches." } : undefined}
                onChange={(id) => void checkoutBranch(id)}
              />}
            </span>
          )}
          {permissions}
        </span>
        </>}
        {/* A started conversation keeps its branch in view; the count of changes opens Review. */}
        {!newThread && ((git?.isRepo && git.branch) || permissions) && (
          <span className="composer-context-end">
            {git?.isRepo && git.branch && <>
            {session?.workspaceMode === "worktree" && <span className="workspace-mode-label">Worktree</span>}
            <button type="button" className="composer-branch-status" title={git.dirty ? `${git.changed} changed ${git.changed === 1 ? "file" : "files"} on ${git.branch} · Open Review` : `${git.branch} · Open Review`}
              onClick={() => { workspace.setInspectorTab("changes"); workspace.setInspectorOpen(true); }}>
              <GitBranchIcon size={12} />
              <span className="composer-branch-name">{git.branch}</span>
              {git.dirty && git.changed > 0 ? <span className="composer-branch-changes">{git.changed} changed</span> : null}
            </button>
            </>}
            {permissions}
          </span>
        )}
        <StatusLine />
      </div>
      {/* Always mounted so its fade plays both ways; the status line beside it is what screen readers hear. */}
      <div className="composer-dock-activity" aria-hidden>
        <span className="dot on live" />
        <span className="shimmer-text">
          Sending…
          <span className="shimmer-overlay" aria-hidden>Sending…</span>
        </span>
      </div>
      <span className="sr-only" role="status">{busy ? "Sending…" : ""}</span>
    </div>
  );
}
