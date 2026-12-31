import type { WebviewTag } from "electron";
import { useWorkspace } from "../../lib/workspace";
import { useToasts } from "../../lib/toasts";
import { formatUserError } from "../../lib/errors";
import { BROWSER_FIND_EVENT } from "../../lib/browser-find";
import { isAwaited, stopAwaiting } from "../../lib/awaited-server";
import { TabNavigations } from "../../lib/browser-tabs";
import { BrowserFindBar } from "./BrowserFindBar";
import { useCallback, useContext, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { InspectorHeadSlot } from "./inspector-slot";
import type { LocalServer } from "@capsule/shared";
import { BROWSER_APPEARANCES, BROWSER_DEVICES, browserAppearance, browserDevice, browserDeviceLabel, elementToMarkdown, harnessCapabilities, resolvedContext, type BrowserAppearance, type BrowserDeviceId } from "@capsule/shared";
import { CANCEL_PICKER_SCRIPT, elementPickerScript, readInspectedElement } from "./browser-inspect";
import { BROWSER_COMMAND_EVENT, takeBrowserCommand } from "../../lib/browser-commands";
import { BackgroundBrowser } from "./BackgroundBrowser";
import { BrowserControls } from "./BrowserControls";
import "./browser-inspect.css";
import { showNativeContextMenu } from "../../lib/bridge";
import { registerSelectionReader, selectionContext, touchSelectionSurface } from "../../lib/selection-share";
import { isMac } from "../../lib/keybindings";
// Electron's custom element reads a string attribute. React drops boolean
// `true` on this non-standard attribute despite WebViewHTMLAttributes' type.
const guestAttributes: Record<string, string> = { allowpopups: "true" };
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CameraIcon,
  ExternalLinkIcon,
  GlobeIcon,
  MinusIcon,
  MoreVerticalIcon,
  MousePointerClickIcon,
  PlayIcon,
  PlusIcon,
  XIcon,
  RefreshIcon,
  SmartphoneIcon,
  TerminalIcon,
} from "./icons";

export interface BrowserRecent {
  url: string;
  title: string;
  lastUsedAt: string;
}

const BROWSER_RECENTS_KEY = "capsule.browser.recents";
const MAX_RECENTS = 6;

export function parseBrowserRecents(raw: string | null): BrowserRecent[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 100).flatMap((entry): BrowserRecent[] => {
      if (!entry || typeof entry !== "object" || typeof entry.url !== "string" || typeof entry.title !== "string" ||
        typeof entry.lastUsedAt !== "string" || !Number.isFinite(Date.parse(entry.lastUsedAt))) return [];
      try {
        const url = new URL(entry.url);
        if (!["http:", "https:"].includes(url.protocol) || url.href.length > 2048) return [];
        url.username = ""; url.password = "";
        return [{ url: url.href, title: entry.title.slice(0, 512), lastUsedAt: entry.lastUsedAt }];
      } catch { return []; }
    }).slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

export function mergeBrowserRecent(existing: BrowserRecent[], next: BrowserRecent): BrowserRecent[] {
  return [next, ...existing.filter((entry) => entry.url !== next.url)].slice(0, MAX_RECENTS);
}

const LOAD_FAILURES: Array<[RegExp, string]> = [
  [/^ERR_CONNECTION_REFUSED$/, "nothing is answering there. Check that the server is running."],
  [/^ERR_NAME_(NOT_RESOLVED|RESOLUTION_FAILED)$/, "that address could not be found."],
  [/^ERR_INTERNET_DISCONNECTED$/, "this computer is offline."],
  [/^ERR_(CONNECTION_)?TIMED_OUT$/, "it took too long to answer."],
  [/^ERR_(CONNECTION_RESET|CONNECTION_CLOSED|EMPTY_RESPONSE)$/, "the connection dropped before the page arrived."],
  [/^ERR_ADDRESS_UNREACHABLE$/, "that address cannot be reached from this computer."],
  [/^ERR_CERT_/, "its security certificate is not trusted."],
  [/^ERR_SSL_PROTOCOL_ERROR$/, "it does not speak HTTPS. Try http:// instead."],
  [/^ERR_TOO_MANY_REDIRECTS$/, "it keeps redirecting to itself."],
];

/** A dev server's own certificate, on this computer: a person may open it anyway. Main checks this again. */
export function mayOpenAnyway(description: string | undefined, url: string): boolean {
  return /^ERR_CERT_(AUTHORITY_INVALID|COMMON_NAME_INVALID|DATE_INVALID)$/.test(description?.trim() ?? "") && /^https:\/\/(localhost|[^/:]+\.localhost|127(\.\d{1,3}){3}|\[::1\])(?=[:/]|$)/i.test(url);
}

/** A failed page load in plain words; the network code stays at the end for anyone searching it. */
export function describeLoadFailure(description: string | undefined, url: string): string {
  const code = description?.trim() ?? "";
  const reason = LOAD_FAILURES.find(([pattern]) => pattern.test(code))?.[1];
  const host = hostOf(url) || "the page";
  if (reason) return `Could not open ${host}: ${reason}`;
  return code ? `Could not open ${host} (${code}).` : `Could not open ${host}.`;
}

export function removeBrowserRecent(existing: BrowserRecent[], url: string): BrowserRecent[] {
  return existing.filter((entry) => entry.url !== url);
}

function recentAge(isoDate: string): string {
  const minutes = Math.max(1, Math.round((Date.now() - new Date(isoDate).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function normalizedBrowserUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return "";
  // "error: not found" is a search; "file:///My notes.html", "C:\My notes" and a script with a space in it are not.
  const words = /\s/.test(trimmed) && !/^(?:[a-z][a-z0-9+.-]*:[\\/]|(?:javascript|data|blob|file):\S)/i.test(trimmed);
  if (!words && /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed) && !/^https?:/i.test(trimmed)) return "";
  const local = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)(?=[:/]|$)/i.test(trimmed);
  // Words, or one word with no dot or port, are a search; "example.com" and "devbox:3000" are addresses.
  const host = trimmed.split(/[/?#]/, 1)[0] ?? "";
  if (!/^https?:/i.test(trimmed) && (/\s/.test(trimmed) || (!local && !/[.:]/.test(host)))) return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `${local ? "http" : "https"}://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    return !parsed.username && !parsed.password && (parsed.protocol === "http:" || parsed.protocol === "https:") ? parsed.toString() : "";
  } catch {
    return "";
  }
}

interface BrowserTab { id: string; url: string; title: string }
let tabSequence = 0;
const newTabId = () => `tab-${Date.now().toString(36)}-${(tabSequence += 1)}`;
function hostOf(url: string): string { try { return new URL(url).host; } catch { return url; } }

/** Past this a page's new-tab links open in the tab they are in, so a page cannot fill the strip. */
const MAX_LINKED_TABS = 20;

const keptTabs = new Map<string, { tabs: BrowserTab[]; active: string }>();

export function EmbeddedBrowser({
  address,
  memoryKey,
  onAddressChange,
  localServers,
  serversLoading,
  serversError,
  onRetryServers,
  onOpenExternal,
  shown = true,
}: {
  address: string;
  /** False while another panel is in front: the page stays as it was left, and the agent's access to it ends. */
  shown?: boolean;
  /** Whose tabs these are, kept while the panel is closed or another conversation is open. */
  memoryKey?: string;
  onAddressChange: (value: string) => void;
  localServers: LocalServer[];
  serversLoading: boolean;
  serversError?: string;
  onRetryServers?: () => void;
  onOpenExternal: (url: string) => void;
}) {
  const { api, project, settings, runProjectAction, session, agentId, harnesses, harnessStatuses, view: workspaceView, inspectorOpen, setConfirm, attachContext, attachFiles, attachClipboardImage } = useWorkspace();
  const desktopBrowser = navigator.userAgent.includes("Electron/");
  /* Inspect and device sizes change the page or the draft: the desktop only, never a paired viewer. */
  const canInspect = api.isDesktop === true && desktopBrowser;
  const browserCapability = harnessCapabilities({ harness: harnesses?.find((item) => item.id === agentId), session, status: session ? harnessStatuses?.[session.id] : undefined }).browser;
  /* The project's own servers that are not running yet. A paired viewer has no terminal to start them in. */
  const portOf = (url: string) => hostOf(url).split(":")[1];
  const startable = api.isDesktop === false ? [] : (project?.actions ?? []).filter(({ previewUrl }) =>
    previewUrl && !localServers.some((server) => portOf(server.url) === portOf(previewUrl)));
  const initialUrl = normalizedBrowserUrl(address);
  const [agentControl, setAgentControl] = useState(false);
  const [controlBusy, setControlBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [pageTitle, setPageTitle] = useState<string>();
  /*
   * Tabs. One live page shows at a time; the others keep their address and
   * title, and switching loads the tab's address into the page. That keeps a
   * single registered page for the agent's browser tools.
   */
  const [tabs, setTabs] = useState<BrowserTab[]>(() => {
    const kept = memoryKey === undefined ? undefined : keptTabs.get(memoryKey);
    if (!kept) return [{ id: newTabId(), url: initialUrl, title: "" }];
    return kept.tabs.map((tab) => tab.id === kept.active && initialUrl && tab.url !== initialUrl ? { ...tab, url: initialUrl, title: "" } : tab);
  });
  const [activeTab, setActiveTab] = useState(() => (memoryKey === undefined ? undefined : keptTabs.get(memoryKey)?.active) ?? tabs[0]!.id);
  useEffect(() => {
    if (memoryKey === undefined) return;
    keptTabs.delete(memoryKey);
    keptTabs.set(memoryKey, { tabs, active: activeTab });
    if (keptTabs.size > 40) keptTabs.delete(keptTabs.keys().next().value!);
  }, [memoryKey, tabs, activeTab]);
  /* What is being typed over the page's address. A page that finishes loading meanwhile does not take it away. */
  const [typed, setTyped] = useState<string>();
  const addressField = useRef<HTMLInputElement>(null);
  const editAddress = () => { addressField.current?.focus(); addressField.current?.select(); };
  useEffect(() => { if (document.activeElement !== addressField.current) setTyped(undefined); }, [address, activeTab]);
  const front = useRef(activeTab);
  front.current = activeTab;
  const navigations = useRef(new TabNavigations()).current;
  const patchTab = useCallback((id: string, patch: Partial<BrowserTab>) => setTabs((current) => current.map((tab) => tab.id === id ? { ...tab, ...patch } : tab)), []);
  const headSlot = useContext(InspectorHeadSlot);
  const [deviceId, setDeviceId] = useState<BrowserDeviceId>("responsive");
  const [appearance, setAppearance] = useState<BrowserAppearance>("system");
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>();
  const frameObserver = useRef<ResizeObserver | undefined>(undefined);
  const deviceMenuRef = useRef<HTMLDivElement>(null);
  const controlEpoch = useRef(0);
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  // Keep the guest's initial src stable across committed navigations.
  const [guestUrl, setGuestUrl] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [error, setError] = useState<string>();
  /* The address that did not load, which never became the page's own; Reload asks for it again. */
  const [failedUrl, setFailedUrl] = useState<string>();
  /* The page of an action whose server has not answered yet. */
  const [waitingFor, setWaitingFor] = useState<string>();
  /* A page on this computer refused for its certificate, which a person may open. */
  const [untrusted, setUntrusted] = useState<string>();
  const [pickActive, setPickActive] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [zoomFactor, setZoomFactor] = useState(1.0);
  const [finding, setFinding] = useState(false);
  const [recents, setRecents] = useState<BrowserRecent[]>(() => {
    try {
      return parseBrowserRecents(localStorage.getItem(BROWSER_RECENTS_KEY));
    } catch {
      return [];
    }
  });

  const webviewRef = useRef<WebviewTag>(null);
  const [mountedView, setMountedView] = useState<WebviewTag | null>(null);
  const attachView = useCallback((view: WebviewTag | null) => {
    webviewRef.current = view;
    setMountedView(view);
  }, []);
  const publishedAddress = useRef(address);
  const ownerId = session?.id;
  const moreMenuAnchorRef = useRef<HTMLDivElement>(null);
  const toasts = useToasts();
  /* ⌘F from the page itself (forwarded by main) or from elsewhere in the pane opens find. */
  useEffect(() => {
    if (!desktopBrowser) return;
    const open = () => setFinding(true);
    const off = api.on?.("state", (payload: unknown) => {
      const message = payload as { command?: string; webContentsId?: number; url?: string; background?: boolean; name?: string; device?: string; appearance?: string };
      if (message.webContentsId === undefined || message.webContentsId !== mountedView?.getWebContentsId?.()) return;
      if (message.command === "browser-find") open();
      if (message.command === "browser-address") editAddress();
      if (message.command === "browser-open-tab" && message.url) openLinkRef.current(message.url, message.background === true);
      if (message.command === "browser-view") {
        const size = browserDevice(message.device), theme = browserAppearance(message.appearance);
        if (size) setDeviceId(size.id);
        if (theme) setAppearance(theme);
      }
      if (message.command === "browser-stayed") stayedRef.current();
      if (message.command === "browser-permission-refused" && message.name) refusedRef.current(message.name);
      if (message.command === "browser-download-blocked") showBlockedRef.current(message.name);
    });
    window.addEventListener(BROWSER_FIND_EVENT, open);
    return () => { off?.(); window.removeEventListener(BROWSER_FIND_EVENT, open); };
  }, [api, desktopBrowser, mountedView]);

  useEffect(() => {
    if (!desktopBrowser) return;
    let disposed = false;
    void api.registerBrowserView?.(undefined, ownerId).catch((error) => {
      if (!disposed) setError(formatUserError(error));
    });
    return () => {
      disposed = true;
      controlEpoch.current++;
      if (ownerId) void api.setBrowserControl?.(ownerId, false).catch(() => undefined);
    };
  }, [api, ownerId, desktopBrowser]);

  useEffect(() => {
    if (!ownerId || !desktopBrowser || (workspaceView !== undefined && workspaceView !== "chat") || inspectorOpen === false || !shown) {
      controlEpoch.current++;
      setAgentControl(false);
      if (ownerId && desktopBrowser) void api.setBrowserControl?.(ownerId, false).catch(() => undefined);
    }
  }, [api, ownerId, desktopBrowser, workspaceView, inspectorOpen, shown]);

  const toggleAgentControl = async () => {
    if (!ownerId) return;
    const epoch = controlEpoch.current;
    setControlBusy(true);
    try {
      await api.setBrowserControl(ownerId, !agentControl);
      if (epoch === controlEpoch.current) setAgentControl(!agentControl);
    } catch (error) { setError(formatUserError(error)); }
    finally { setControlBusy(false); }
  };

  /* The conversation's Allow notice: grant only if it is not already on. */
  const allowAgentRef = useRef(() => {});
  allowAgentRef.current = () => { if (!agentControl && !controlBusy) void toggleAgentControl(); };

  const { show: showNotice } = toasts;
  /* A page's own links and downloads, passed on by main. */
  const openLinkRef = useRef((_url: string, _background: boolean) => {});
  /* What showed before the page was asked to go elsewhere. One with unsaved changes may stay, and then the tabs and address go back to it. */
  const leaving = useRef<{ tabs: BrowserTab[]; active: string; title?: string; url: string } | undefined>(undefined);
  const stayedRef = useRef(() => {});
  const rememberPageRef = useRef(() => {});
  const showBlockedRef = useRef((_name?: string) => {});
  showBlockedRef.current = (name) => {
    const url = webviewRef.current?.getURL();
    showNotice({ key: "browser", tone: "info", title: `This browser does not download files, so ${name ? `“${name}”` : "the file"} was not saved.`,
      action: url && normalizedBrowserUrl(url) ? { label: "Open page in your browser", run: () => onOpenExternal(url) } : undefined });
  };
  /* A page asks again each time its button is pressed. Once for each page says enough. */
  const toldRefused = useRef("");
  const refusedRef = useRef((_wanted: string) => {});
  refusedRef.current = (wanted) => {
    const url = webviewRef.current?.getURL() ?? "", told = `${hostOf(url)} ${wanted}`;
    if (toldRefused.current === told) return;
    toldRefused.current = told;
    showNotice({ key: "browser", tone: "info", title: `This page asked to ${wanted}. Pages in this browser cannot.`,
      action: normalizedBrowserUrl(url) ? { label: "Open page in your browser", run: () => onOpenExternal(url) } : undefined });
  };
  const showToast = useCallback((message: string, tone: "success" | "error" = "success") => {
    showNotice({ key: "browser", tone, title: message });
  }, [showNotice]);

  const publishAddress = useCallback((value: string) => {
    publishedAddress.current = value;
    onAddressChange(value);
  }, [onAddressChange]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (!moreMenuAnchorRef.current?.contains(event.target as Node)) {
        setMoreMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMoreMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenuOpen]);

  const loadFailed = useCallback((code: string | undefined, url: string) => {
    setFailedUrl(normalizedBrowserUrl(url) || undefined);
    if (code?.trim() === "ERR_CONNECTION_REFUSED" && isAwaited(url)) { setWaitingFor(url); return; }
    setWaitingFor(undefined);
    setUntrusted(mayOpenAnyway(code, url) ? url : undefined);
    setError(describeLoadFailure(code, url));
  }, []);

  const loadPage = useCallback((view: WebviewTag, url: string) => {
    void view.loadURL(url).catch((error) => {
      const reason = formatUserError(error);
      // Another load took this one's place, here or in another tab: nothing failed.
      if (/ERR_ABORTED|\(-3\)/.test(reason) || normalizedBrowserUrl(publishedAddress.current) !== url) return;
      loadFailed(/ERR_[A-Z0-9_]+/.exec(reason)?.[0] ?? reason, url);
    });
  }, [loadFailed]);

  /* Asks again each second until the server answers, the person goes elsewhere, or a minute has passed. */
  useEffect(() => {
    if (!waitingFor) return undefined;
    const timer = window.setInterval(() => {
      const view = webviewRef.current;
      if (!view || normalizedBrowserUrl(publishedAddress.current) !== normalizedBrowserUrl(waitingFor)) { setWaitingFor(undefined); return; }
      if (!view.isLoading()) loadPage(view, normalizedBrowserUrl(waitingFor));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [waitingFor, loadPage]);
  const stopWaiting = () => { stopAwaiting(); if (waitingFor) loadFailed("ERR_CONNECTION_REFUSED", waitingFor); };

  const openAnyway = async (url: string) => {
    try {
      const view = webviewRef.current;
      if (!view) return;
      await api.allowBrowserCertificate(view.getWebContentsId(), url);
      navigate(url);
    } catch (error) { setError(formatUserError(error)); }
  };

  useEffect(() => {
    if (address === publishedAddress.current) return;
    publishedAddress.current = address;
    const next = normalizedBrowserUrl(address);
    if (!next || next === currentUrl) return;
    setError(undefined);
    if (webviewRef.current) { rememberPageRef.current(); loadPage(webviewRef.current, next); }
    else { setGuestUrl(next); setCurrentUrl(next); patchTab(front.current, { url: next }); }
  }, [address, currentUrl, loadPage, patchTab]);

  const changeRecents = (update: (current: BrowserRecent[]) => BrowserRecent[]) => setRecents((current) => {
    const next = update(current);
    try {
      localStorage.setItem(BROWSER_RECENTS_KEY, JSON.stringify(next));
    } catch {}
    return next;
  });

  const rememberCurrentPage = () => {
    const view = webviewRef.current;
    if (!view) return;
    const url = view.getURL();
    if (!normalizedBrowserUrl(url)) return;
    const title = view.getTitle().trim();
    const owner = navigations.owner(front.current);
    if (owner === front.current) setPageTitle(title || undefined);
    if (title) patchTab(owner, { title });
    const entry: BrowserRecent = {
      url,
      title: title || new URL(url).hostname,
      lastUsedAt: new Date().toISOString(),
    };
    changeRecents((current) => mergeBrowserRecent(current, entry));
  };

  const forgetRecent = (url: string) => changeRecents((current) => removeBrowserRecent(current, url));

  const syncNavigation = () => {
    const view = webviewRef.current;
    if (!view) return;
    setCanGoBack(view.canGoBack());
    setCanGoForward(view.canGoForward());
  };

  useEffect(() => {
    const view = mountedView;
    if (!view) return undefined;
    const started = () => {
      setFailedUrl(undefined);
      setPickActive(false);
      setLoading(true);
      setError(undefined);
      setUntrusted(undefined);
    };
    const stopped = () => {
      setLoading(false);
      syncNavigation();
      rememberCurrentPage();
    };
    const began = (event: Event) => {
      const detail = event as Event & { url?: string; isMainFrame?: boolean };
      if (detail.url && detail.isMainFrame !== false) navigations.started(detail.url, front.current);
    };
    const navigated = (event: Event) => {
      const next = (event as Event & { url?: string }).url;
      if (next && (event as Event & { isMainFrame?: boolean }).isMainFrame !== false) {
        leaving.current = undefined;
        setWaitingFor(undefined);
        const owner = navigations.committed(front.current);
        patchTab(owner, { url: next });
        if (owner === front.current) { setCurrentUrl(next); publishAddress(next); }
      }
      syncNavigation();
    };
    const failed = (event: Event) => {
      const detail = event as Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean };
      if (detail.errorCode === -3 || detail.isMainFrame === false) return;
      setLoading(false);
      const url = (event as Event & { validatedURL?: string }).validatedURL || view.getURL();
      loadFailed(detail.errorDescription, url);
    };
    const crashed = () => { setFailedUrl(undefined); setLoading(false); setReady(false); setError("The page process stopped. Reload to recover it."); };
    view.addEventListener("render-process-gone", crashed);
    view.addEventListener("did-start-loading", started);
    view.addEventListener("did-stop-loading", stopped);
    /*
     * Tell the main process which guest this pane owns, so the agent's browser
     * tools can drive it directly. Registered on attach and cleared on unmount:
     * a stale id would point at a page nobody is looking at any more.
     */
    const register = (domReady = false) => {
      try {
        if (domReady) { setReady(true); setZoomFactor(view.getZoomFactor()); }
        void api.registerBrowserView?.(view.getWebContentsId(), ownerId, domReady).catch((error) => setError(`Agent browser tools could not connect: ${formatUserError(error)}`));
      } catch {
        // The guest is not attached yet; dom-ready will come round again.
      }
    };
    const onReady = () => register(true);
    view.addEventListener("dom-ready", onReady);
    register();
    view.addEventListener("did-start-navigation", began);
    view.addEventListener("did-navigate", navigated);
    view.addEventListener("did-navigate-in-page", navigated);
    view.addEventListener("page-title-updated", rememberCurrentPage);
    view.addEventListener("did-fail-load", failed);
    return () => {
      view.removeEventListener("render-process-gone", crashed);
      view.removeEventListener("did-start-loading", started);
      view.removeEventListener("did-stop-loading", stopped);
      view.removeEventListener("dom-ready", onReady);
      setReady(false);
      void api.registerBrowserView?.(undefined, ownerId).catch(() => undefined);
      navigations.reset();
      view.removeEventListener("did-start-navigation", began);
      view.removeEventListener("did-navigate", navigated);
      view.removeEventListener("did-navigate-in-page", navigated);
      view.removeEventListener("page-title-updated", rememberCurrentPage);
      view.removeEventListener("did-fail-load", failed);
    };
  }, [mountedView, api, publishAddress, ownerId, navigations, patchTab, loadFailed]);

  /* "Send selection to conversation": the page's selected text and where it came from. The guest keeps its selection while the palette has focus. */
  const attachRef = useRef(attachContext);
  attachRef.current = attachContext;
  const readPageSelection = useCallback(async () => {
    const view = webviewRef.current;
    if (!view || !ready) return undefined;
    const text = String(await view.executeJavaScript("String(window.getSelection ? window.getSelection() : '')"));
    return text.trim() ? { origin: "browser" as const, text, url: view.getURL(), title: view.getTitle() } : undefined;
  }, [ready]);

  useEffect(() => {
    const view = mountedView;
    if (!view || api.isDesktop !== true || !shown) return undefined;
    const unregister = registerSelectionReader("browser", readPageSelection);
    const touched = () => touchSelectionSurface("browser");
    const menu = (event: Event) => {
      const params = (event as Event & { params?: { selectionText?: string; x: number; y: number } }).params;
      const text = params?.selectionText ?? "";
      if (!params || !text.trim()) return;
      const rect = view.getBoundingClientRect();
      void showNativeContextMenu([
        { id: "copy", label: "Copy" },
        { id: "send", label: "Send selection to conversation" },
      ], { x: rect.left + params.x, y: rect.top + params.y }).then((picked) => {
        if (picked === "copy") void navigator.clipboard.writeText(text);
        if (picked === "send") void attachRef.current(selectionContext({ origin: "browser", text, url: view.getURL(), title: view.getTitle() }));
      });
    };
    view.addEventListener("focus", touched);
    view.addEventListener("context-menu", menu);
    return () => { unregister(); view.removeEventListener("focus", touched); view.removeEventListener("context-menu", menu); };
  }, [api.isDesktop, mountedView, readPageSelection, shown]);

  const rememberPage = () => { if (currentUrl) leaving.current = { tabs, active: activeTab, title: pageTitle, url: currentUrl }; };
  rememberPageRef.current = rememberPage;
  stayedRef.current = () => {
    const before = leaving.current;
    leaving.current = undefined;
    navigations.stayed();
    setLoading(false);
    setTyped(undefined);
    if (!before) return;
    front.current = before.active;
    setTabs(before.tabs);
    setActiveTab(before.active);
    setPageTitle(before.title);
    publishAddress(before.url);
  };
  const showTab = (tab: BrowserTab) => {
    setActiveTab(tab.id);
    front.current = tab.id;
    setPageTitle(tab.title || undefined);
    setError(undefined);
    if (tab.url) navigate(tab.url);
    else { publishAddress(""); setGuestUrl(""); setCurrentUrl(""); }
  };
  const openTab = (url = "", behind = false) => {
    const tab: BrowserTab = { id: newTabId(), url, title: "" };
    setTabs((current) => [...current, tab]);
    if (!behind) showTab(tab);
  };
  openLinkRef.current = (link, behind) => {
    const url = normalizedBrowserUrl(link);
    if (url && tabs.length < MAX_LINKED_TABS) openTab(url, behind);
    else if (url && !behind) navigate(url);
  };
  const closeTab = (id: string) => {
    const index = tabs.findIndex((tab) => tab.id === id);
    const rest = tabs.filter((tab) => tab.id !== id);
    if (rest.length === 0) { const blank: BrowserTab = { id: newTabId(), url: "", title: "" }; setTabs([blank]); showTab(blank); return; }
    setTabs(rest);
    if (id === activeTab) showTab(rest[Math.min(index, rest.length - 1)]!);
  };
  const tabLabel = (tab: BrowserTab) => tab.title || (tab.url ? hostOf(tab.url) : "New tab");

  const navigate = (value: string) => {
    const next = normalizedBrowserUrl(value);
    if (!next) {
      setError("Enter a valid HTTP or HTTPS address.");
      return;
    }
    setError(undefined);
    setWaitingFor(undefined);
    setTyped(undefined);
    rememberPage();
    publishAddress(next);
    navigations.request(front.current, next);
    if (webviewRef.current) loadPage(webviewRef.current, next);
    else { setGuestUrl(next); setCurrentUrl(next); patchTab(front.current, { url: next }); }
  };

  const cancelPick = useCallback(() => {
    setPickActive(false);
    void webviewRef.current?.executeJavaScript(CANCEL_PICKER_SCRIPT).catch(() => undefined);
  }, []);

  const handlePickElement = async () => {
    const view = webviewRef.current;
    if (!view || !currentUrl || !canInspect) return;
    if (pickActive) {
      cancelPick();
      return;
    }
    setPickActive(true);
    try {
      const element = readInspectedElement(await view.executeJavaScript(elementPickerScript()));
      setPickActive(false);
      if (!element) return;
      const label = element.selector.length > 60 ? `${element.selector.slice(0, 59)}…` : element.selector;
      const attached = await attachContext(resolvedContext("element", label, elementToMarkdown(element), element.url));
      if (!attached) return;
      const image = await api.captureBrowserElement(view.getWebContentsId(), element.rect).catch(() => undefined);
      if (image) await attachFiles([image]);
      showToast(image ? "Element and screenshot attached to the conversation" : "Element attached. It was off screen, so there is no screenshot.");
    } catch (error) {
      setPickActive(false);
      showToast(`Could not inspect the element: ${formatUserError(error)}`, "error");
    }
  };
  const pickRef = useRef(handlePickElement);
  pickRef.current = handlePickElement;

  /* Esc leaves inspect mode wherever focus is; the page handles it itself when it has focus. */
  useEffect(() => {
    if (!pickActive) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); cancelPick(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pickActive, cancelPick]);

  const device = browserDevice(deviceId) ?? BROWSER_DEVICES[0]!;
  const chooseDevice = useCallback((next: BrowserDeviceId) => {
    setDeviceMenuOpen(false);
    setDeviceId(next);
  }, []);
  /* Emulation lives on the guest, so it is reapplied whenever the guest is replaced. */
  useEffect(() => {
    if (!mountedView || !ready || !canInspect) return;
    void api.emulateBrowserDevice(mountedView.getWebContentsId(), deviceId, appearance).catch((error: unknown) =>
      showToast(`Could not change how the page is shown: ${formatUserError(error)}`, "error"));
  }, [api, mountedView, ready, deviceId, appearance, canInspect]);
  const observeFrame = useCallback((frame: HTMLDivElement | null) => {
    frameObserver.current?.disconnect();
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setFrameSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(frame);
    frameObserver.current = observer;
  }, []);
  useEffect(() => {
    if (!deviceMenuOpen) return;
    const close = (event: PointerEvent) => { if (!deviceMenuRef.current?.contains(event.target as Node)) setDeviceMenuOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setDeviceMenuOpen(false); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", close); window.removeEventListener("keydown", onKey); };
  }, [deviceMenuOpen]);

  /* Palette requests: taken on mount too, since opening the panel is what mounts this page. */
  useEffect(() => {
    if (!shown) return;
    const run = () => {
      const command = takeBrowserCommand();
      if (!command) return;
      if (command.type === "device") chooseDevice(command.device);
      else if (command.type === "appearance") setAppearance(command.appearance);
      else if (command.type === "allow-agent") allowAgentRef.current();
      else if (ready) void pickRef.current();
      else showToast("Open a page in the browser first, then inspect it.");
    };
    run();
    window.addEventListener(BROWSER_COMMAND_EVENT, run);
    return () => window.removeEventListener(BROWSER_COMMAND_EVENT, run);
  }, [chooseDevice, ready, shown]);

  const handleCaptureScreenshot = async () => {
    const view = webviewRef.current;
    if (!view || !currentUrl) return;

    try {
      await api.copyBrowserScreenshot(view.getWebContentsId());
      // Already on the clipboard, so attaching it is the composer's own paste path.
      showNotice({ key: "browser", tone: "success", title: "Screenshot copied to clipboard",
        action: attachClipboardImage ? { label: "Attach to message", run: () => { void attachClipboardImage(); } } : undefined });
    } catch (failure) {
      showToast(`Could not copy the screenshot: ${formatUserError(failure)}`, "error");
    }
  };

  const handleZoomIn = () => {
    const next = Math.min(3.0, Math.round((zoomFactor + 0.1) * 10) / 10);
    setZoomFactor(next);
    webviewRef.current?.setZoomFactor(next);
  };

  const handleZoomOut = () => {
    const next = Math.max(0.5, Math.round((zoomFactor - 0.1) * 10) / 10);
    setZoomFactor(next);
    webviewRef.current?.setZoomFactor(next);
  };

  const handleResetZoom = () => {
    setZoomFactor(1.0);
    webviewRef.current?.setZoomFactor(1.0);
  };

  const handleClearCache = async () => {
    const view = webviewRef.current;
    if (!view) return;
    try {
      await api.clearBrowserData(view.getWebContentsId(), "cache");
      showToast("Browser cache cleared");
    } catch {
      showToast("Could not clear the browser cache", "error");
    }
    setMoreMenuOpen(false);
  };

  /* The app's own confirm dialog, like every other destructive action; the native one looked foreign and blocked the window. */
  const handleClearCookies = () => {
    const view = webviewRef.current;
    if (!view) return;
    setMoreMenuOpen(false);
    setConfirm({
      title: "Clear browser cookies and site storage?",
      detail: "This signs you out of sites in every Capsule browser page. Capsule projects and drafts are kept.",
      danger: true,
      confirmLabel: "Clear cookies",
      onConfirm: () => {
        setConfirm(undefined);
        void (async () => {
          try {
            await api.clearBrowserData(view.getWebContentsId(), "storage");
            view.reload();
            showToast("Browser cookies and site storage cleared");
          } catch {
            showToast("Could not clear cookies and site data", "error");
          }
        })();
      },
    });
  };


  /*
   * The panel header row, as in a browser's tab strip: the page this panel
   * shows, then its actions. Drawn into the panel's header so the page gets
   * the row back; drawn here when the browser is not inside the panel.
   */
  const head = (
    <div className="browser-head">
      <div className="browser-tabs" role="tablist" aria-label="Browser tabs">
        {tabs.map((tab) => (
          <span key={tab.id} className="browser-head-tab" role="presentation" data-active={tab.id === activeTab || undefined}>
            <button type="button" role="tab" aria-selected={tab.id === activeTab} className="browser-tab-select" title={tab.url || "New tab"} onClick={() => { if (tab.id !== activeTab) showTab(tab); }}>
              <GlobeIcon size={14} />
              <span className="truncate">{tabLabel(tab)}</span>
            </button>
            <button type="button" className="browser-tab-close" aria-label={`Close ${tabLabel(tab)}`} title="Close tab" onClick={() => closeTab(tab.id)}><XIcon size={12} /></button>
          </span>
        ))}
        <button type="button" className="icon-btn browser-tab-new" aria-label="New tab" title="New tab" onClick={() => { openTab(); setTyped(undefined); addressField.current?.focus(); }}><PlusIcon size={14} /></button>
      </div>
        <div className="preview-actions-cluster">
        <BrowserControls allowed={agentControl} disabled={!ownerId || controlBusy || browserCapability.state === "unavailable"}
          detail={browserCapability.detail} url={normalizedBrowserUrl(address)}
          active={shown && inspectorOpen !== false && (workspaceView === undefined || workspaceView === "chat")}
          backgroundAvailable={browserCapability.state !== "unavailable" && Boolean(session?.harnessId && session.openclawSessionKey?.startsWith("direct:"))}
          onToggle={() => void toggleAgentControl()} onBackgroundControl={() => setAgentControl(false)} />
        {canInspect && <button
          className={`preview-chrome-btn ${pickActive ? "active" : ""}`}
          type="button"
          aria-label="Inspect element"
          aria-pressed={pickActive}
          title={pickActive ? "Stop inspecting (Esc)" : "Inspect an element and attach it to the conversation"}
          disabled={!ready}
          onClick={() => void handlePickElement()}
        >
          <MousePointerClickIcon size={14} />
        </button>}
        {canInspect && <div className="preview-menu-anchor" ref={deviceMenuRef}>
          <button
            className={`preview-chrome-btn browser-device-btn ${deviceMenuOpen ? "active" : ""}`}
            type="button"
            aria-label={`Device size: ${browserDeviceLabel(device, frameSize)}${appearance === "system" ? "" : `, ${appearance} appearance`}`}
            aria-haspopup="menu"
            aria-expanded={deviceMenuOpen}
            title={browserDeviceLabel(device, frameSize)}
            onClick={() => setDeviceMenuOpen((open) => !open)}
          >
            <SmartphoneIcon size={14} />
            {device.width ? <span className="browser-device-size">{device.width}×{device.height}</span> : null}
            {appearance === "system" ? null : <span className="browser-device-size">{appearance === "dark" ? "Dark" : "Light"}</span>}
          </button>
          {deviceMenuOpen && (
            <div className="preview-more-menu browser-device-menu" role="menu" aria-label="Device size and appearance">
              {BROWSER_DEVICES.map((item) => (
                <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === deviceId}
                  className="preview-menu-item browser-device-item" onClick={() => chooseDevice(item.id)}>
                  <span>{item.label}</span>
                  <small>{item.width ? `${item.width} × ${item.height} @${item.scale}x` : "Fills the panel"}</small>
                </button>
              ))}
              <div className="browser-appearance" role="group" aria-label="Appearance">
                {BROWSER_APPEARANCES.map((item) => (
                  <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === appearance}
                    className="preview-menu-item browser-device-item" onClick={() => { setDeviceMenuOpen(false); setAppearance(item.id); }}>
                    <span>{item.label}</span>
                    {item.id === "system" ? <small>As this computer</small> : null}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>}

        <button
          className="preview-chrome-btn"
          type="button"
          aria-label="Capture screenshot"
          title="Capture screenshot"
          disabled={!ready}
          onClick={() => void handleCaptureScreenshot()}
        >
          <CameraIcon size={14} />
        </button>


        <div className="preview-menu-anchor" ref={moreMenuAnchorRef}>
          <button
            className={`preview-chrome-btn ${moreMenuOpen ? "active" : ""}`}
            type="button"
            aria-label="More options"
            title="More options"
            onClick={() => {
              setDevToolsOpen(ready && webviewRef.current?.isDevToolsOpened() === true);
              setMoreMenuOpen((prev) => !prev);
            }}
          >
            <MoreVerticalIcon size={14} />
          </button>

          {moreMenuOpen && (
            <div className="preview-more-menu" role="menu" aria-label="More options">
              <button type="button" role="menuitem" className="preview-menu-item" disabled={!ready} onClick={() => { setFinding(true); setMoreMenuOpen(false); }}>
                Find on page <kbd className="preview-menu-kbd">{isMac() ? "⌘F" : "Ctrl+F"}</kbd>
              </button>
              <button
                type="button"
                role="menuitem" className="preview-menu-item"
                disabled={!ready}
                onClick={() => {
                  webviewRef.current?.reloadIgnoringCache();
                  setMoreMenuOpen(false);
                }}
              >
                Hard reload
              </button>
              <button
                type="button"
                role="menuitem" className="preview-menu-item"
                disabled={!ready}
                onClick={() => {
                  if (webviewRef.current?.isDevToolsOpened()) {
                    webviewRef.current.closeDevTools();
                  } else {
                    webviewRef.current?.openDevTools();
                  }
                  setMoreMenuOpen(false);
                }}
              >
                {devToolsOpen ? "Close DevTools" : "Open DevTools"}
              </button>

              <div className="preview-menu-divider" />

              <div className="preview-zoom-row">
                <span>Zoom</span>
                <div className="preview-zoom-controls">
                  <button
                    type="button"
                    className="preview-zoom-btn"
                    title="Zoom out"
                    aria-label="Zoom out"
                    onClick={handleZoomOut}
                    disabled={zoomFactor <= 0.5}
                  >
                    <MinusIcon size={12} />
                  </button>
                  <button
                    type="button"
                    className="preview-zoom-value"
                    title="Reset zoom"
                    aria-label={`Zoom ${Math.round(zoomFactor * 100)}%, reset`}
                    onClick={handleResetZoom}
                    disabled={zoomFactor === 1.0}
                  >
                    {Math.round(zoomFactor * 100)}%
                  </button>
                  <button
                    type="button"
                    className="preview-zoom-btn"
                    title="Zoom in"
                    aria-label="Zoom in"
                    onClick={handleZoomIn}
                    disabled={zoomFactor >= 3.0}
                  >
                    <PlusIcon size={12} />
                  </button>
                </div>
              </div>

              <div className="preview-menu-divider" />

              <button
                type="button"
                role="menuitem" className="preview-menu-item"
                disabled={!ready}
                onClick={() => void handleClearCache()}
              >
                Clear cache
              </button>
              <button
                type="button"
                role="menuitem" className="preview-menu-item"
                disabled={!ready}
                onClick={() => void handleClearCookies()}
              >
                Clear cookies and site data
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (!desktopBrowser) return (
    <div className="panel-tool-pane"><BackgroundBrowser desktop={false} url="" available={false} active={shown && inspectorOpen !== false} /></div>
  );

  return (
    <div className="panel-browser-pane" onKeyDown={(event) => {
      if (event.key.toLowerCase() === "l" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) { event.preventDefault(); editAddress(); }
    }}>
      {headSlot ? createPortal(head, headSlot) : head}
      <div className="panel-browser-nav preview-chrome-row">
        <div className="preview-nav-cluster">
          <button
            className="preview-chrome-btn"
            type="button"
            aria-label="Back"
            title="Back"
            disabled={!canGoBack}
            onClick={() => webviewRef.current?.goBack()}
          >
            <ArrowLeftIcon size={14} />
          </button>
          <button
            className="preview-chrome-btn"
            type="button"
            aria-label="Forward"
            title="Forward"
            disabled={!canGoForward}
            onClick={() => webviewRef.current?.goForward()}
          >
            <ArrowRightIcon size={14} />
          </button>
          <button
            className="preview-chrome-btn"
            type="button"
            aria-label={loading ? "Stop loading" : "Reload"}
            title={loading ? "Stop loading" : "Reload"}
            disabled={!currentUrl}
            onClick={() => (loading ? webviewRef.current?.stop() : webviewRef.current?.reload())}
          >
            <RefreshIcon size={14} className={loading ? "preview-spin-icon" : ""} />
          </button>
        </div>

        <form
          className="preview-address-group"
          onSubmit={(event) => {
            event.preventDefault();
            navigate(typed ?? address);
          }}
        >
          <input
            type="text"
            className="preview-address-input"
            ref={addressField}
            value={typed ?? address}
            onChange={(event) => setTyped(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setTyped(undefined);
                (event.target as HTMLInputElement).blur();
              }
            }}
            aria-label="Browser address"
            placeholder="Search or enter URL"
            spellCheck={false}
          />
          {currentUrl ? (
            <button
              className="preview-address-inline-btn"
              type="button"
              title="Open in system browser"
              aria-label="Open in system browser"
              onClick={() => onOpenExternal(currentUrl)}
            >
              <ExternalLinkIcon size={12} />
            </button>
          ) : null}
        </form>


        {loading && <div className="preview-loading-bar" />}
      </div>

      {waitingFor ? <div className="browser-error" role="status"><span>Waiting for the server at {hostOf(waitingFor)}…</span><button type="button" className="chip" onClick={stopWaiting}>Stop waiting</button></div> : null}
      {error ? <div className="browser-error" role="alert"><span>{error}</span>{untrusted && <button type="button" className="chip" title="Opens this site with this certificate until Capsule quits." onClick={() => void openAnyway(untrusted)}>Open anyway</button>}{(failedUrl ?? currentUrl) && <button type="button" className="chip" onClick={() => navigate((failedUrl ?? currentUrl)!)}>Reload</button>}</div> : null}

      {finding && currentUrl ? <BrowserFindBar view={mountedView} onClose={() => { setFinding(false); mountedView?.focus(); }} /> : null}
      {currentUrl ? (
        <div className="embedded-browser-frame" ref={observeFrame} data-device={device.id} data-inspecting={pickActive || undefined}
          style={device.width ? { "--device-width": `${device.width}px`, "--device-height": `${device.height}px` } as CSSProperties : undefined}>
          <webview
            ref={attachView}
            className="embedded-browser-webview"
            src={guestUrl}
            partition="persist:capsule-browser"
            {...guestAttributes}
            /* A page with no background of its own is white, as in any browser. Clear, its dark text was black on black in a picture. */
            webpreferences="contextIsolation=true,nodeIntegration=false,sandbox=true,transparent=no"
          />
        </div>
      ) : (
        <div className="panel-browser-links local-server-list">
          {recents.length > 0 ? (
            <section className="browser-home-section">
              <h4>Recently used</h4>
              <div className="local-server-grid recent-server-grid">
                {recents.map((recent) => (
                  <div className="browser-recent" key={recent.url}>
                    <button
                      type="button"
                      className="local-server-card"
                      onClick={() => navigate(recent.url)}
                    >
                      <span className="local-server-icon" aria-hidden><GlobeIcon size={14} /></span>
                      <span className="local-server-copy">
                        <b title={recent.title}>{recent.title}</b>
                        <small>
                          {recent.title === hostOf(recent.url) ? "" : `${hostOf(recent.url)} · `}{recentAge(recent.lastUsedAt)}
                        </small>
                      </span>
                    </button>
                    <button type="button" className="icon-btn browser-recent-remove" aria-label={`Remove ${recent.title} from recently used`} title="Remove from recently used" onClick={() => forgetRecent(recent.url)}>
                      <XIcon size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
          <section className="browser-home-section">
            <div className="row">
              <h4>Local servers</h4>
              {serversLoading ? <span className="faint local-server-status" role="status">Checking…</span>
                : onRetryServers && !serversError ? <button type="button" className="icon-btn" aria-label="Check local servers again" title="Check again" onClick={onRetryServers}><RefreshIcon size={12} /></button> : null}
            </div>
            {serversError ? <div className="notice" role="alert">
              <span>Could not refresh local servers: {serversError}</span>
              {onRetryServers && <button type="button" className="chip" disabled={serversLoading} onClick={onRetryServers}>Retry</button>}
            </div> : null}
            {localServers.length === 0 && !serversLoading && !serversError ? (
              <p className="faint">{startable.length ? "No local servers are running. Start one here, or type an address above."
                : "No local servers are running. Start your app’s dev server and it appears here, or type an address above."}</p>
            ) : null}
            <div className="local-server-grid">
              {localServers.map((server) => (
                <button
                  type="button"
                  className="local-server-card"
                  key={`${server.protocol}:${server.port}`}
                  onClick={() => navigate(server.url)}
                >
                  <span className="local-server-icon" aria-hidden><TerminalIcon size={14} /></span>
                  <span className="local-server-copy">
                    <b title={server.title || server.command}>{server.title || server.command || `Port ${server.port}`}</b>
                    <small>{hostOf(server.url)}</small>
                  </span>
                </button>
              ))}
              {startable.map((action) => (
                <button type="button" className="local-server-card" key={action.id} aria-label={`Start ${action.name}`}
                  disabled={settings?.sandbox === "strict"} title={settings?.sandbox === "strict" ? "Strict sandbox blocks terminal commands." : action.command}
                  onClick={() => runProjectAction({ ...action, openPreview: true })}>
                  <span className="local-server-icon" aria-hidden><PlayIcon size={14} /></span>
                  <span className="local-server-copy">
                    <b>{action.name}</b>
                    <small>{hostOf(action.previewUrl!)}</small>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
