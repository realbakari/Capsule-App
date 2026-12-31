import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { TerminalDataEvent, TerminalExitEvent, TerminalHandle } from "@capsule/shared";
import { conversationFolderRoots, DEFAULT_CAPSULE_SETTINGS, folderBasename, localTimings, splitQuotes } from "@capsule/shared";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";

import { ChevronDownIcon, PlusIcon, TerminalIcon, XIcon } from "../shell/icons";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { isMac, withShortcut } from "../../lib/keybindings";
import { CLOSE_TERMINAL_TAB_EVENT } from "../triage/useCloseTab";
import { showNativeContextMenu } from "../../lib/bridge";
import { registerSelectionReader, selectionContext, touchSelectionSurface } from "../../lib/selection-share";
import { TERMINAL_TAB_EVENT, actionTabCandidates, actionTabLabel, onTerminalCommand, takeTerminalCommand, terminalInput, type ActionTab, type TerminalRequest } from "../../lib/terminal-requests";
import { fileReference, osc7Folder, type TerminalLinkTarget } from "../../lib/terminal-links";
import { findSummary } from "../../lib/browser-find";
import { findInPane, usePaneFind } from "../../lib/pane-find";
import { FindBar } from "../shell/FindBar";
import { findInTerminal } from "./terminalFind";
import { insertBlock, terminalSnippet } from "../../lib/terminal-selection";
import { registerTerminalLinks, terminalHyperlinks, type TerminalLinkHandlers } from "./terminalLinks";
import "./terminal.css";

const MIN_HEIGHT = 140;
const MAX_HEIGHT_RATIO = 0.75;
const DEFAULT_HEIGHT = 280;
const MAX_TERMINALS = 8;
const FULL = "This folder has eight terminals. Close one before opening another.";
const HEIGHT_STEP = 24;
const HEIGHT_KEY = "capsule.terminal.height";
/* Enough for a full build or test log; xterm's own default of 1,000 lines cuts most of them. */
const SCROLLBACK = 10_000;
const DEFAULT_TERMINAL_FONT_SIZE = DEFAULT_CAPSULE_SETTINGS.terminalFontSize;

interface Pane {
  id: string;
  /** "Terminal 2": the tab's name, unique among the dock's open tabs. An action's tab is 0 and named after it. */
  number: number;
  label: string;
  terminal: Terminal;
  fit: FitAddon;
  /** Set when the shell ended with a failure; a clean exit closes the tab instead. */
  exitCode?: number;
  /** The action this tab was opened for: running it again reuses the tab while its shell is idle. */
  action?: string;
}

function macLineKey(event: KeyboardEvent): string | undefined {
  if (event.metaKey && !event.altKey) return { ArrowLeft: "\x01", ArrowRight: "\x05", Backspace: "\x15" }[event.key];
  if (event.altKey && !event.metaKey) return { ArrowLeft: "\x1bb", ArrowRight: "\x1bf", Backspace: "\x1b\x7f" }[event.key];
  return undefined;
}

/**
 * Shells inside Capsule, docked under the conversation.
 *
 * The pty lives in the main process; this owns the emulator and forwards
 * keystrokes by id. Panes are kept mounted and hidden rather than unmounted,
 * because tearing down an xterm loses the scrollback and the running command.
 */
export function TerminalDock({ cwd, onClose, onEmpty, visible = true, focusOnStart = true }: {
  cwd: string;
  onClose: () => void;
  onEmpty?: () => void;
  visible?: boolean;
  /** The dock was opened, rather than shown by a change of folder; its first shell takes the keyboard. */
  focusOnStart?: boolean;
}) {
  const { api, attachContext, project, session, setBrowserUrl, openInspector, openFile, setDraft, setConfirm, keyBindings, settings } = useWorkspace();
  const fontSize = settings?.terminalFontSize ?? DEFAULT_TERMINAL_FONT_SIZE;
  const fontSizeRef = useRef(fontSize);
  fontSizeRef.current = fontSize;
  const mac = isMac();
  /*
   * xterm keeps one link provider for a pane's life, so it reads the current
   * conversation through a ref: switching to another thread in the same folder
   * must change where a click goes, not keep the first thread's handlers.
   */
  const links = useRef({ roots: [] as string[], setBrowserUrl, openInspector, openFile, setDraft });
  links.current = { roots: project ? conversationFolderRoots(project, session?.workingDirectory) : [], setBrowserUrl, openInspector, openFile, setDraft };
  const shellFolders = useRef(new Map<string, string>());
  const [hint, setHint] = useState<{ text: string; x: number; y: number }>();
  const [chip, setChip] = useState<{ paneId: string; x: number; y: number }>();
  const panesBox = useRef<HTMLDivElement>(null);
  const selecting = useRef(false);
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  const [panes, setPanes] = useState<Pane[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  /* The pane someone asked for takes the keyboard once it is on screen. Nothing else moves focus here. */
  const focusWanted = useRef<string>(undefined);
  const startFocused = useRef(focusOnStart);
  const dock = useRef<HTMLElement>(null);
  const [preferredHeight, setHeight] = useState(() => {
    let stored = Number.NaN;
    try { stored = Number(localStorage.getItem(HEIGHT_KEY)); } catch { /* Unreadable storage keeps the default. */ }
    return Number.isFinite(stored) && stored >= MIN_HEIGHT ? stored : DEFAULT_HEIGHT;
  });
  const [viewport, setViewport] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setViewport(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // A height chosen on a taller window gives way on a shorter one, and comes back with it.
  const height = Math.min(preferredHeight, maxTerminalHeight(viewport));
  const hosts = useRef(new Map<string, HTMLDivElement>());
  const panesRef = useRef<Pane[]>([]);
  panesRef.current = panes;
  const readyPanes = useRef(new Set<string>());
  const openingPanes = useRef(0);
  useEffect(() => {
    for (const pane of panes) {
      if (readyPanes.current.has(pane.id)) continue;
      readyPanes.current.add(pane.id);
      void api.terminalAcknowledge?.(pane.id, 0).catch((error) => setError(formatUserError(error)));
    }
  }, [api, panes]);

  /** Starts a shell and its emulator. The caller decides where the pane goes. */
  const createPane = useCallback(async (): Promise<Pane> => {
    const terminal = new Terminal({
      allowProposedApi: true,
      cursorBlink: true,
      fontFamily: terminalFont(),
      fontSize: fontSizeRef.current,
      lineHeight: 1.2,
      scrollback: SCROLLBACK,
      // The panel reads as part of the app, not a pasted-in black rectangle.
      theme: terminalTheme(),
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    let handle: TerminalHandle;
    try { handle = await api.terminalStart({ cwd, cols: 80, rows: 24 }) as TerminalHandle; }
    catch (error) { terminal.dispose(); throw error; }
    terminal.onData((data) => void api.terminalInput(handle.id, data).catch((error) => setError(formatUserError(error))));
    terminal.onResize(({ cols, rows }) => void api.terminalResize(handle.id, cols, rows));
    terminal.parser.registerOscHandler(7, (data) => {
      const folder = osc7Folder(data);
      if (folder) shellFolders.current.set(handle.id, folder);
      return false;
    });
    const linkHandlers: TerminalLinkHandlers = {
      context: () => ({ cwd: shellFolders.current.get(handle.id) ?? cwd, roots: links.current.roots }),
      modifier: { label: mac ? "⌘" : "Ctrl", held: (event) => mac ? event.metaKey : event.ctrlKey },
      open: (target, outside) => openLinkRef.current(target, outside),
      hover: (next) => setHint(next && placeHintRef.current(next)),
    };
    registerTerminalLinks(terminal, linkHandlers);
    terminal.options.linkHandler = terminalHyperlinks(() => terminal.hasSelection(), linkHandlers);
    terminal.onSelectionChange(() => { if (!selecting.current) placeChipRef.current(handle.id); });
    terminal.onScroll(() => placeChipRef.current(handle.id));
    terminal.attachCustomKeyEventHandler((event) => {
      // The Mac line-editing keys, as the shell knows them.
      const edit = event.type !== "keydown" ? undefined
        // Plain F6 moves on to the next part of the window.
        : event.key === "F6" && event.ctrlKey ? "\x1b[17~"
        : mac && !event.shiftKey && !event.ctrlKey ? macLineKey(event) : undefined;
      if (edit) {
        event.preventDefault();
        void api.terminalInput(handle.id, edit).catch((error) => setError(formatUserError(error)));
        return false;
      }
      const chord = mac ? event.metaKey && !event.shiftKey : event.ctrlKey && event.shiftKey;
      if (event.type !== "keydown" || !chord || event.key.toLowerCase() !== "l" || !terminal.hasSelection()) return true;
      event.preventDefault();
      addToChatRef.current(handle.id);
      return false;
    });
    return { id: handle.id, number: 0, label: "", terminal, fit };
    // Everything else it reads is a ref; `mac` follows a platform that never changes.
  }, [api, cwd]);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  /* A typed command waits for the person to press Return; an action's runs at once. */
  const typeInto = useCallback(async (pane: Pane, request: TerminalRequest) => {
    try {
      // A shell still starting would drop part of a long line, or hand it to a question its profile asks.
      if (!await api.terminalReady(pane.id)) {
        if (alive.current && panesRef.current.includes(pane)) setError(`The shell did not reach its prompt, so ${request.kind === "run" ? `“${request.tab.label}” was not run` : "the command was not typed"}. Answer what it asks, then try again.`);
        return;
      }
      await api.terminalInput(pane.id, terminalInput(request));
    } catch (error) { setError(formatUserError(error)); }
  }, [api]);

  /* Named as it joins the list, which is synchronous, so two shells starting together never share a name. */
  const admitPane = useCallback((pane: Pane, tab?: ActionTab, focus = true) => {
    if (tab) {
      pane.action = tab.key;
      pane.label = actionTabLabel(tab.label, panesRef.current.map((item) => item.label));
    } else {
      pane.number = nextTerminalNumber(panesRef.current.map((item) => item.number));
      pane.label = `Terminal ${pane.number}`;
    }
    panesRef.current = [...panesRef.current, pane];
    if (focus) focusWanted.current = pane.id;
    setPanes(panesRef.current);
    setActiveId(pane.id);
  }, []);

  const [renaming, setRenaming] = useState<string>();
  // A shell just opened is still owed the keyboard, and would take it from the name.
  const startRename = (id: string) => { focusWanted.current = undefined; setRenaming(id); };
  const rename = (id: string, label: string) => { if (label) setPanes((current) => current.map((pane) => pane.id === id ? { ...pane, label } : pane)); };

  /** Bring a pane someone chose to the front, with the keyboard. */
  const showPane = useCallback((pane: Pane) => {
    if (pane.id === activeIdRef.current) { pane.terminal.focus(); return; }
    focusWanted.current = pane.id;
    setActiveId(pane.id);
  }, []);

  const openPane = useCallback(async (tab?: ActionTab): Promise<Pane | undefined> => {
    if (panesRef.current.length + openingPanes.current >= MAX_TERMINALS) {
      setError(FULL);
      return undefined;
    }
    openingPanes.current++;
    try {
      const pane = await createPane();
      if (!alive.current) { void api.terminalStop(pane.id).catch(() => undefined); pane.terminal.dispose(); return; }
      setError(undefined);
      admitPane(pane, tab);
      return pane;
    } catch (error) { if (alive.current) setError(formatUserError(error)); return undefined; }
    finally { openingPanes.current--; }
  }, [admitPane, api, createPane]);

  const disposePane = useCallback(
    (pane: Pane) => {
      void api.terminalStop(pane.id).catch(() => undefined);
      pane.terminal.dispose();
      hosts.current.delete(pane.id);
      readyPanes.current.delete(pane.id);
      shellFolders.current.delete(pane.id);
    },
    [api],
  );

  /*
   * One shell for the life of this folder's dock. Hiding and navigation keep
   * the dock mounted; closing a shell or the app ends it.
   *
   * The first shell is started here rather than in a guarded effect because
   * starting one is asynchronous: a guard that reads pane state still sees an
   * empty list on a second pass and opens a second tab. Mount owns the pane,
   * unmount takes it away, and a shell that arrives after unmount is stopped
   * on the spot.
   */
  useEffect(() => {
    alive.current = true;
    let unmounted = false;
    openingPanes.current++;
    void createPane().then((pane) => {
      if (unmounted) {
        disposePane(pane);
        return;
      }
      // Opened to run something: the first shell takes it, named after the action that asked.
      const request = visibleRef.current ? takeTerminalCommand() : undefined;
      admitPane(pane, request?.kind === "run" ? request.tab : undefined, startFocused.current || Boolean(request));
      if (request) void typeInto(pane, request);
    }).catch((error) => { if (!unmounted) setError(formatUserError(error)); })
      .finally(() => { openingPanes.current--; });
    return () => {
      alive.current = false;
      unmounted = true;
      for (const pane of panesRef.current) disposePane(pane);
      panesRef.current = [];
      setPanes([]);
      setActiveId(undefined);
    };
  }, [admitPane, createPane, disposePane, typeInto]);

  /*
   * A command for a dock already on screen gets a shell of its own, so it
   * never lands in the middle of whatever the open one is running. An action
   * goes back to its own tab instead, while that shell sits at its prompt.
   */
  const deliver = useCallback(async (request: TerminalRequest) => {
    let pane: Pane | undefined;
    if (request.kind === "run") {
      const tabs = panesRef.current.map((item) => ({ id: item.id, action: item.action, exitCode: item.exitCode, folder: shellFolders.current.get(item.id) }));
      for (const id of actionTabCandidates(tabs, request.tab.key, activeIdRef.current, cwd)) {
        if (!await api.terminalIdle(id).catch(() => false)) continue;
        pane = panesRef.current.find((item) => item.id === id);
        if (pane) break;
      }
    }
    pane ??= await openPane(request.kind === "run" ? request.tab : undefined);
    if (!pane) return;
    showPane(pane);
    void typeInto(pane, request);
  }, [api, cwd, openPane, showPane, typeInto]);

  /* While the first shell is still starting, a request waits for it instead. */
  useEffect(() => {
    if (!visible) return;
    if (panesRef.current.length > 0) {
      const waiting = takeTerminalCommand();
      if (waiting) void deliver(waiting);
    }
    return onTerminalCommand((request) => {
      if (panesRef.current.length === 0) return false;
      void deliver(request);
      return true;
    });
  }, [visible, deliver]);

  useEffect(() => {
    const offData = api.on("terminalData", (payload) => {
      const event = payload as TerminalDataEvent;
      const pane = panesRef.current.find((pane) => pane.id === event.id);
      if (!pane) return;
      const rendered = localTimings.start("terminal.render");
      pane.terminal.write(event.data, () => {
        rendered();
        if (alive.current && event.sequence !== undefined) {
          void api.terminalAcknowledge(pane.id, event.sequence).catch((error) => setError(formatUserError(error)));
        }
      });
    });
    const offExit = api.on("terminalExit", (payload) => {
      const event = payload as TerminalExitEvent;
      if (!panesRef.current.some((pane) => pane.id === event.id)) return;
      // `exit` or Control-D ends the tab, as in any terminal; a failure stays so its last output can be read.
      if (event.code === 0 && !event.error) {
        closePaneRef.current(event.id);
        return;
      }
      if (event.error) setError(formatUserError(event.error));
      setPanes((current) =>
        current.map((pane) => (pane.id === event.id ? { ...pane, exitCode: event.code } : pane)),
      );
    });
    return () => {
      offData();
      offExit();
    };
  }, [api]);

  // Attach each pane to its host once, and fit it whenever the dock changes size.
  useEffect(() => {
    for (const pane of panes) {
      const host = hosts.current.get(pane.id);
      if (!host || host.childElementCount > 0) continue;
      pane.terminal.open(host);
    }
    const active = panes.find((pane) => pane.id === activeId);
    if (active) {
      requestAnimationFrame(() => {
        try {
          active.fit.fit();
        } catch {
          // The pane can be measured before layout settles; the next fit wins.
        }
        if (focusWanted.current !== active.id) return;
        focusWanted.current = undefined;
        active.terminal.focus();
      });
    }
  }, [panes, activeId, height]);

  useEffect(() => {
    const onResize = () => {
      const active = panesRef.current.find((pane) => pane.id === activeId);
      try {
        active?.fit.fit();
      } catch {
        // Same as above: an unmeasurable pane is refit on the next change.
      }
      if (activeId) placeChipRef.current(activeId);
    };
    // The pane box, not the window: opening the side panel narrows the dock too.
    const box = panesBox.current;
    if (!box) return;
    const observer = new ResizeObserver(onResize);
    observer.observe(box);
    return () => observer.disconnect();
  }, [activeId]);

  const closePane = useCallback(
    (id: string, byHand = false) => {
      const pane = panesRef.current.find((item) => item.id === id);
      if (!pane) return;
      // The shell in use ended or was closed: the next one takes over the keyboard, but only from this dock.
      // One that ended before its first frame was still owed it, and by then nothing holds it.
      const inUse = id === activeIdRef.current;
      const handOver = byHand || (inUse && (focusWanted.current === id || dock.current?.contains(document.activeElement)));
      disposePane(pane);
      const rest = panesRef.current.filter((item) => item.id !== id);
      if (handOver) focusWanted.current = inUse ? rest.at(-1)?.id : activeIdRef.current;
      panesRef.current = rest;
      setPanes(rest);
      if (rest.length === 0) (onEmpty ?? onClose)();
      else setActiveId((currentId) => currentId === id ? rest[rest.length - 1]!.id : currentId);
    },
    [disposePane, onClose, onEmpty],
  );
  const closePaneRef = useRef(closePane);
  closePaneRef.current = closePane;

  /*
   * A stray click must not end a dev server, so a shell with something in its
   * foreground asks first. Windows cannot tell the two apart; asking about
   * every idle shell there would only teach people to click through.
   */
  const requestClose = async (pane: Pane, byKey = false) => {
    // Off macOS the key that closes a tab also deletes a word in a shell, so pressing it always asks.
    const meantForShell = byKey && api.platform !== "darwin";
    if (pane.exitCode === undefined && (meantForShell || (api.platform !== "win32" && !await api.terminalIdle(pane.id).catch(() => false)))) {
      // It can end by itself while main looks.
      if (!alive.current || panesRef.current.find((item) => item.id === pane.id)?.exitCode !== undefined) return;
      if (!panesRef.current.some((item) => item.id === pane.id)) return;
      setConfirm({
        title: `Close ${pane.label}?`,
        detail: "Closing this tab stops whatever is running in it.",
        danger: true,
        confirmLabel: "Close terminal",
        onConfirm: () => { setConfirm(undefined); closePaneRef.current(pane.id, true); },
      });
      return;
    }
    closePaneRef.current(pane.id, true);
  };
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  useEffect(() => {
    const element = dock.current;
    const close = () => {
      const pane = panesRef.current.find((item) => item.id === activeIdRef.current);
      if (pane) void requestCloseRef.current(pane, true);
    };
    element?.addEventListener(CLOSE_TERMINAL_TAB_EVENT, close);
    return () => element?.removeEventListener(CLOSE_TERMINAL_TAB_EVENT, close);
  }, []);

  useEffect(() => {
    const element = dock.current;
    const step = (event: Event) => {
      const at = panesRef.current.findIndex((item) => item.id === activeIdRef.current);
      const count = panesRef.current.length;
      if (count > 1) showPane(panesRef.current[(at + (event as CustomEvent<number>).detail + count) % count]!);
    };
    element?.addEventListener(TERMINAL_TAB_EVENT, step);
    return () => element?.removeEventListener(TERMINAL_TAB_EVENT, step);
  }, [showPane]);

  const [finding, closeFind] = usePaneFind(dock);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState({ at: 0, count: 0 });
  /** Reads the output again each time, as it grows and drops its oldest lines. */
  const goToMatch = (text: string, choose: (count: number) => number) => {
    const terminal = panesRef.current.find((item) => item.id === activeIdRef.current)?.terminal;
    if (!terminal) return;
    const matches = findInTerminal(terminal.buffer.active, terminal.cols, text);
    const at = matches.length ? (choose(matches.length) + matches.length) % matches.length : 0;
    setFound({ at, count: matches.length });
    const match = matches[at];
    if (!match) { terminal.clearSelection(); return; }
    terminal.select(match.column, match.row, match.length);
    terminal.scrollToLine(Math.max(0, match.row - Math.floor(terminal.rows / 2)));
  };
  // Another tab has its own output, so its matches are counted afresh, from the latest.
  const goToMatchRef = useRef(goToMatch);
  goToMatchRef.current = goToMatch;
  useEffect(() => { if (finding && query.trim()) goToMatchRef.current(query, (count) => count - 1); }, [finding, query, activeId]);

  /* The output is read aloud only while something listens: it costs work on every line. */
  useEffect(() => {
    const follow = () => void api.screenReader?.().then((on) => { for (const pane of panesRef.current) pane.terminal.options.screenReaderMode = on; }).catch(() => undefined);
    follow();
    return api.on("state", (payload) => { if ((payload as { command?: string }).command === "screen-reader") follow(); });
  }, [api, panes.length]);

  /* A new size from Appearance applies to the shells already open. */
  useEffect(() => {
    for (const pane of panesRef.current) {
      if (pane.terminal.options.fontSize === fontSize) continue;
      pane.terminal.options.fontSize = fontSize;
      try { pane.fit.fit(); } catch { /* A hidden pane is refit when shown. */ }
    }
  }, [fontSize]);

  /* Off, Option types the characters a keyboard layout puts there, which some layouts need for brackets. */
  const optionKey = settings?.terminalOptionKey === true;
  useEffect(() => { for (const pane of panesRef.current) pane.terminal.options.macOptionIsMeta = optionKey; }, [optionKey, panes.length]);

  /* Theme and code font follow Appearance while the shells run, not only when a tab opens. */
  useEffect(() => {
    let frame = 0;
    const restyle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const theme = terminalTheme();
        const fontFamily = terminalFont();
        for (const pane of panesRef.current) {
          pane.terminal.options.theme = theme;
          if (pane.terminal.options.fontFamily !== fontFamily) {
            pane.terminal.options.fontFamily = fontFamily;
            try { pane.fit.fit(); } catch { /* A hidden pane is refit when shown. */ }
          }
        }
      });
    };
    const observer = new MutationObserver(restyle);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-surface", "style", "class"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", restyle);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scheme.removeEventListener("change", restyle);
    };
  }, []);

  const openLink = (target: TerminalLinkTarget, outside: boolean) => {
    if (target.kind === "file") {
      links.current.openFile(fileReference(target), target.root);
      return;
    }
    if (outside) {
      window.open(target.url, "_blank", "noopener");
      return;
    }
    links.current.setBrowserUrl(target.url);
    links.current.openInspector("browser");
  };
  const openLinkRef = useRef(openLink);
  openLinkRef.current = openLink;

  /** Hints and the chip live inside the pane box, so they clip and move with it. */
  const placeHint = (next: { text: string; x: number; y: number }) => {
    const box = panesBox.current?.getBoundingClientRect();
    if (!box) return undefined;
    return { text: next.text, x: Math.max(0, Math.min(next.x - box.left, box.width - 300)), y: next.y - box.top };
  };
  const placeHintRef = useRef(placeHint);
  placeHintRef.current = placeHint;

  const placeChip = (paneId: string) => {
    const pane = panesRef.current.find((item) => item.id === paneId);
    const box = panesBox.current?.getBoundingClientRect();
    const screen = hosts.current.get(paneId)?.querySelector(".xterm-screen")?.getBoundingClientRect();
    const position = pane?.terminal.getSelectionPosition();
    if (!pane || !box || !screen || !position || !pane.terminal.getSelection().trim()) {
      setChip((current) => current?.paneId === paneId ? undefined : current);
      return;
    }
    const { cols, rows } = pane.terminal;
    const cellWidth = screen.width / cols;
    const cellHeight = screen.height / rows;
    const row = Math.min(rows - 1, Math.max(0, position.end.y - pane.terminal.buffer.active.viewportY));
    const below = (row + 1) * cellHeight + 4;
    const y = screen.top - box.top + (below + 26 > screen.height ? Math.max(0, row * cellHeight - 28) : below);
    const x = screen.left - box.left + Math.min(Math.max(0, position.end.x * cellWidth - 40), screen.width - 130);
    setChip({ paneId, x, y });
  };
  const placeChipRef = useRef(placeChip);
  placeChipRef.current = placeChip;

  const addToChat = (paneId: string) => {
    const index = panesRef.current.findIndex((item) => item.id === paneId);
    const pane = panesRef.current[index];
    if (!pane) return;
    const folder = folderBasename(cwd) ?? "the project";
    const label = panesRef.current.length > 1 ? `${folder} (${pane.label})` : folder;
    const snippet = terminalSnippet(pane.terminal.getSelection(), label);
    if (!snippet) return;
    const field = document.querySelector<HTMLTextAreaElement>("textarea.composer-field");
    let caret = 0;
    links.current.setDraft((current) => {
      // A restored draft that was never clicked into reports its caret at 0; that is no choice.
      const { head, text } = splitQuotes(current);
      const placed = field && field.value === text && (field.selectionEnd > 0 || document.activeElement === field);
      const at = placed ? field.selectionEnd : text.length;
      const next = insertBlock(text, at, snippet.text);
      caret = next.caret;
      return head + next.draft;
    });
    pane.terminal.clearSelection();
    setChip(undefined);
    // The draft commits on the next render; the caret goes after the block once it has.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!field?.isConnected) return;
      field.focus();
      field.setSelectionRange(caret, caret);
    }));
  };
  const addToChatRef = useRef(addToChat);
  addToChatRef.current = addToChat;

  useEffect(() => {
    if (activeId) placeChipRef.current(activeId);
    else setChip(undefined);
  }, [activeId, height]);

  const onPaneMouseDown = (event: ReactMouseEvent) => {
    if (event.button !== 0) return;
    selecting.current = true;
    setChip(undefined);
    const done = () => {
      selecting.current = false;
      window.removeEventListener("mouseup", done);
      if (activeId) requestAnimationFrame(() => placeChipRef.current(activeId));
    };
    window.addEventListener("mouseup", done);
  };

  /** Puts text in the shell. A line break in it runs what came before, unless the program says it takes a paste whole. */
  const paste = (pane: Pane, copied: string) => {
    // A control character in the text could end the paste early and type the rest.
    const text = copied.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
    const lines = text.split(/\r\n?|\n/).length;
    const go = () => { setConfirm(undefined); pane.terminal.paste(text); pane.terminal.focus(); };
    if (lines === 1 || pane.terminal.modes.bracketedPasteMode) { go(); return; }
    setConfirm({
      title: lines === 2 && /[\r\n]$/.test(text) ? "Paste and run this line?" : `Paste ${lines} lines?`,
      detail: "The program in this terminal runs each line as soon as it arrives.",
      confirmLabel: "Paste",
      onConfirm: go,
    });
  };

  const onPaneContextMenu = async (event: ReactMouseEvent, pane: Pane) => {
    event.preventDefault();
    const selection = pane.terminal.hasSelection();
    const picked = await showNativeContextMenu([
      { id: "add", label: "Add Selection to Chat", enabled: selection },
      ...(api.isDesktop === true ? [{ id: "send", label: "Attach Selection as Context", enabled: selection }] : []),
      { id: "copy", label: "Copy", enabled: selection, separatorBefore: true },
      { id: "paste", label: "Paste" },
      { id: "select-all", label: "Select All" },
      { id: "find", label: "Find…", separatorBefore: true },
      { id: "bottom", label: "Scroll to Bottom" },
      { id: "clear", label: "Clear" },
    ], { x: event.clientX, y: event.clientY });
    if (picked === "add") addToChat(pane.id);
    else if (picked === "send") void attachContext(selectionContext({ origin: "terminal", text: pane.terminal.getSelection() }));
    else if (picked === "copy") void navigator.clipboard.writeText(pane.terminal.getSelection()).catch(() => undefined);
    else if (picked === "paste") void navigator.clipboard.readText().then((text) => paste(pane, text)).catch(() => undefined);
    else if (picked === "select-all") pane.terminal.selectAll();
    else if (picked === "find") { findInPane(dock.current); return; }
    else if (picked === "bottom") pane.terminal.scrollToBottom();
    else if (picked === "clear") pane.terminal.clear();
    if (picked && picked !== "add" && picked !== "send" && picked !== "unavailable") pane.terminal.focus();
  };

  const clampHeight = (next: number) => Math.min(maxTerminalHeight(window.innerHeight), Math.max(MIN_HEIGHT, Math.round(next)));
  const rememberHeight = (next: number) => {
    try { localStorage.setItem(HEIGHT_KEY, String(next)); } catch { /* The height still applies to this window. */ }
  };
  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = height;
    const onMove = (move: PointerEvent) => setHeight(clampHeight(startHeight + (startY - move.clientY)));
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      rememberHeight(heightRef.current);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  const resizeByKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.key === "ArrowUp" ? HEIGHT_STEP : event.key === "ArrowDown" ? -HEIGHT_STEP : 0;
    const next = step ? clampHeight(height + step) : event.key === "Home" ? MIN_HEIGHT : event.key === "End" ? maxTerminalHeight(window.innerHeight) : undefined;
    if (next === undefined) return;
    event.preventDefault();
    setHeight(next);
    rememberHeight(next);
  };
  const resetHeight = () => {
    setHeight(DEFAULT_HEIGHT);
    rememberHeight(DEFAULT_HEIGHT);
  };
  const activePane = panes.find((pane) => pane.id === activeId);
  useEffect(() => {
    if (!visible || !activePane || api.isDesktop !== true) return;
    return registerSelectionReader("terminal", () => {
      const text = activePane.terminal.getSelection();
      return text.trim() ? { origin: "terminal", text } : undefined;
    });
  }, [activePane, api.isDesktop, visible]);

  const heightRef = useRef(height);
  heightRef.current = height;

  return (
    <section ref={dock} className="terminal-dock" style={{ height }} aria-label="Terminal" data-keymap-context="terminal" data-find-pane>
      {error && <div role="alert" className="notice notice-dismissable">
        <span>{error}</span>
        <button type="button" className="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={() => setError(undefined)}><XIcon size={12} /></button>
      </div>}
      <div
        className="terminal-dock-rail"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize terminal"
        aria-valuenow={height}
        aria-valuemin={MIN_HEIGHT}
        aria-valuemax={maxTerminalHeight(viewport)}
        tabIndex={0}
        title="Drag to resize. Double-click to reset."
        onPointerDown={startResize}
        onDoubleClick={resetHeight}
        onKeyDown={resizeByKey}
      />
      <div className="terminal-tabs">
        <div className="terminal-tab-scroll">
        {panes.map((pane) => (
          <div
            key={pane.id}
            className={`terminal-tab${pane.id === activeId ? " active" : ""}${pane.exitCode !== undefined ? " exited" : ""}`}
          >
            {renaming === pane.id ? <input className="terminal-tab-name" autoFocus defaultValue={pane.label} aria-label="Terminal name" maxLength={40}
              onFocus={(event) => event.target.select()}
              onBlur={(event) => { setRenaming(undefined); rename(pane.id, event.target.value.trim()); }}
              onKeyDown={(event) => {
                if ((event.key !== "Enter" && event.key !== "Escape") || event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                if (event.key === "Escape") event.currentTarget.value = pane.label;
                pane.terminal.focus();
              }} /> : <button type="button" aria-pressed={pane.id === activeId} title={`${shellFolders.current.get(pane.id) ?? cwd}\nDouble-click to rename`} onClick={() => showPane(pane)}
              onDoubleClick={() => startRename(pane.id)} onKeyDown={(event) => { if (event.key === "F2") { event.preventDefault(); startRename(pane.id); } }}>
              <TerminalIcon size={12} />
              <span>{pane.label}</span>
              {pane.exitCode !== undefined ? <small>{pane.exitCode < 0 ? "stopped" : `exited ${pane.exitCode}`}</small> : null}
            </button>}
            <button
              type="button"
              className="terminal-tab-close"
              aria-label={`Close ${pane.label}`}
              onClick={() => void requestClose(pane)}
            >
              <XIcon size={11} />
            </button>
          </div>
        ))}
        </div>
        <button
          type="button"
          className="icon-btn"
          title={panes.length >= MAX_TERMINALS ? FULL : "New terminal"}
          aria-label="New terminal"
          disabled={panes.length >= MAX_TERMINALS}
          onClick={() => void openPane()}
        >
          <PlusIcon size={13} />
        </button>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          title={withShortcut("Hide terminal", "toggle-terminal", keyBindings)}
          aria-label="Hide terminal"
          onClick={onClose}
        >
          <ChevronDownIcon size={14} />
        </button>
      </div>
      {finding ? <FindBar label="Find in terminal" asked={finding} query={query} summary={findSummary({ activeMatchOrdinal: found.at + 1, matches: found.count }, query)}
        onQuery={setQuery} onStep={(delta) => goToMatch(query, () => found.at + delta)}
        onClose={() => { closeFind(); activePane?.terminal.focus(); }} /> : null}
      <div className="terminal-panes" ref={panesBox} onPointerDown={() => touchSelectionSurface("terminal")}>
        {panes.map((pane) => (
          <div
            key={pane.id}
            className={`terminal-pane${pane.id === activeId ? " active" : ""}`}
            ref={(node) => {
              if (node) hosts.current.set(pane.id, node);
            }}
            onMouseDown={onPaneMouseDown}
            onPasteCapture={(event) => {
              event.preventDefault();
              event.stopPropagation();
              paste(pane, event.clipboardData.getData("text/plain"));
            }}
            onContextMenu={(event) => void onPaneContextMenu(event, pane)}
          />
        ))}
        {chip && !finding && chip.paneId === activeId && (
          <button
            type="button"
            className="terminal-add-to-chat"
            style={{ left: chip.x, top: chip.y }}
            title="Add the selection to this conversation’s message"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => addToChat(chip.paneId)}
          >
            Add to chat
            <kbd>{mac ? "⌘L" : "Ctrl+Shift+L"}</kbd>
          </button>
        )}
        {hint && <div className="terminal-link-hint" role="tooltip" style={{ left: hint.x, top: hint.y + 14 }}>{hint.text}</div>}
      </div>
    </section>
  );
}

/** Folder ownership outlives a view; no shell is moved into another cwd. */
export function PersistentTerminals({ cwd, visible, onClose }: { cwd?: string; visible: boolean; onClose: () => void }) {
  const [roots, setRoots] = useState<string[]>([]);
  /* Opening the dock hands it the keyboard; reaching another folder with it open does not. */
  const shown = useRef({ visible, opened: false });
  if (shown.current.visible !== visible) shown.current = { visible, opened: visible };
  useEffect(() => { shown.current.opened = false; }, [cwd]);
  useEffect(() => {
    if (visible && cwd) setRoots((current) => current.includes(cwd) || current.length >= 16 ? current : [...current, cwd]);
  }, [cwd, visible]);
  return <>{visible && cwd && !roots.includes(cwd) && roots.length >= 16 && <p role="status">Terminal folder limit reached. Close every terminal in another folder before opening one here.</p>}
  {roots.map((root) => <div key={root} hidden={!visible || root !== cwd}>
    <TerminalDock cwd={root} visible={visible && root === cwd} focusOnStart={shown.current.opened} onClose={onClose} onEmpty={() => {
      setRoots((current) => current.filter((item) => item !== root));
      if (root === cwd) onClose();
    }} />
  </div>)}</>;
}

const ANSI = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;
const ANSI_NAMES = [...ANSI, ...ANSI.map((name) => `bright${name[0]!.toUpperCase()}${name.slice(1)}`)];
const ANSI_TOKENS = [...ANSI.map((name) => `--terminal-${name}`), ...ANSI.map((name) => `--terminal-bright-${name}`)];

/**
 * xterm cannot read CSS variables, and the ANSI tokens are `light-dark()`
 * pairs that only resolve on an element, so each is resolved through a probe.
 * All sixteen are set: a colour left to xterm's default is its own white,
 * which vanishes on a light page.
 */
export function terminalTheme(): Record<string, string> {
  const probe = document.createElement("span");
  probe.style.display = "none";
  document.body.appendChild(probe);
  const resolve = (token: string, fallback: string) => {
    probe.style.color = "";
    probe.style.color = `var(${token}, ${fallback})`;
    return getComputedStyle(probe).color || fallback;
  };
  /*
   * The surface tokens are translucent, which xterm cannot parse; it falls
   * back to a dark selection that hides black text in light mode. The
   * selection is mixed on a canvas into one opaque colour instead.
   */
  const solidSelection = (base: string, text: string) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!canvas) return text;
    canvas.fillStyle = base;
    canvas.fillRect(0, 0, 1, 1);
    canvas.globalAlpha = 0.22;
    canvas.fillStyle = text;
    canvas.fillRect(0, 0, 1, 1);
    const [red, green, blue] = canvas.getImageData(0, 0, 1, 1).data;
    return `rgb(${red}, ${green}, ${blue})`;
  };
  try {
    const text = resolve("--text", "CanvasText");
    const theme: Record<string, string> = {
      background: "#00000000",
      foreground: text,
      cursor: text,
      cursorAccent: resolve("--base", "Canvas"),
      selectionBackground: solidSelection(resolve("--base", "Canvas"), text),
    };
    ANSI_TOKENS.forEach((token, index) => { theme[ANSI_NAMES[index]!] = resolve(token, text); });
    return theme;
  } finally {
    probe.remove();
  }
}

/** The code font, which Appearance's custom code font also sets. */
export function terminalFont(): string {
  return getComputedStyle(document.documentElement).getPropertyValue("--mono").trim()
    || "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
}

/** The dock never covers more than this much of the window, so the composer stays in reach. */
function maxTerminalHeight(viewport: number): number {
  return Math.max(MIN_HEIGHT, Math.floor(viewport * MAX_HEIGHT_RATIO));
}

/** The lowest number no open tab uses, so closing Terminal 2 frees "2" for the next one. */
function nextTerminalNumber(used: readonly number[]): number {
  let number = 1;
  while (used.includes(number)) number++;
  return number;
}
