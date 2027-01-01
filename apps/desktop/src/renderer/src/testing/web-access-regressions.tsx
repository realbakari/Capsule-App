import { createRoot } from "react-dom/client";
import { DEFAULT_CAPSULE_SETTINGS, type CapsuleSettings, type RemoteAccessStatus, type TerminalCommandStatus } from "@capsule/shared";
import { RemoteAccessSettings } from "../features/settings/RemoteAccessSettings";
import { AnalyticsSettings } from "../features/settings/AnalyticsSettings";
import { RemoteSessionBanner } from "../features/shell/RemoteSessionBanner";
import { Troubleshooting } from "../features/settings/Troubleshooting";
import { VoiceSettings } from "../features/settings/VoiceSettings";
import { HostedApp, HostedInFrame } from "../features/hosted/HostedApp";
import { forgetHostedSession, readHostedSession } from "../features/hosted/hosted-link";
import { assert, fill, settle, until } from "./control-harness";

export async function runWebAccessRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const root = createRoot(host);
  const pairings: string[] = [];
  const patches: Partial<CapsuleSettings>[] = [];
  let copied = "";
  let status: RemoteAccessStatus = { reach: "loopback", url: "http://127.0.0.1:5000", controlAvailable: true, devices: [] };
  let terminal: TerminalCommandStatus = {};
  const revoked: string[] = [];
  const revokedDevices: string[] = [];
  let confirmOpen = false;
  let links = [{ id: "share_1", sessionId: "s1", createdAt: new Date().toISOString() }];
  const api = { isDesktop: true, remoteMode: "desktop", on: () => () => {},
    listShareLinks: async () => links,
    revokeShareLink: async (id: string) => { revoked.push(id); links = []; },
    threadPresence: async () => [{ sessionId: "s1", viewers: [{ kind: "phone", label: "iPhone", since: Date.now() }] }],
    remoteStatus: async () => status,
    terminalCommandStatus: async () => terminal,
    remotePair: async (access: string) => { pairings.push(access); return "http://127.0.0.1:5000/#pair=test"; },
    remoteRevoke: async (id: string) => { revokedDevices.push(id); status = { ...status, devices: status.devices.filter((device) => device.id !== id) }; return true; },
    analyticsStatus: async () => ({ enabled: false, pending: 0 }),
    getDiagnostics: async () => ({ capsuleVersion: "9.9.9", electronVersion: "43.0.0", gatewayStatus: "disconnected", databaseStatus: "connected", log: [
      { at: "2026-12-30T08:00:00.000Z", level: "info", area: "app", text: "Capsule 9.9.9 started" },
      { at: "2026-12-31T08:00:00.000Z", level: "error", area: "turn", text: "Codex failed after 3s", detail: "Usage limit reached.", sessionId: "s1" },
      ...[1, 2, 3].map((second) => ({ at: `2026-12-31T08:00:0${second}.000Z`, level: "info", area: "git", text: "Removed 2 checkpoints" })),
    ] }),
  };
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (value: string) => { copied = value; } } });
  const field = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  const button = (name: string) => Array.from(host.querySelectorAll("button")).find((item) => item.textContent === name);
  const type = async (input: HTMLInputElement, value: string) => {
    fill(input, value); await settle();
  };
  /** The capsule command: off until asked for, then where it is and what is in its way. */
  async function runTerminalSettings() {
    const show = async (terminalCommand: boolean, next: TerminalCommandStatus) => {
      terminal = next; root.render(null); await settle();
      root.render(<RemoteAccessSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, terminalCommand }} patch={async (value) => { patches.push(value); }} />);
      await settle(); await settle();
      return host.querySelector(".terminal-command-status")?.textContent ?? "";
    };
    const command = "/Users/sam/.local/bin/capsule";
    assert(!await show(false, {}) && !field("Terminal command").checked && host.textContent?.includes("including to answer an approval"), "The terminal command was on by default, or did not say what it lets a program do");
    field("Terminal command").click(); await settle();
    assert(patches.at(-1)?.terminalCommand === true, "Turning on the terminal command did not save");
    assert((await show(true, { path: command, onPath: true })).startsWith("Ready."), "An installed command did not say it is ready");
    assert((await show(true, { path: command, onPath: false })).includes("Add /Users/sam/.local/bin to your PATH"), "A folder the terminal does not search was not explained");
    const hidden = await show(true, { path: command, onPath: true, hiddenBy: "/opt/other/bin/capsule" });
    assert(hidden.includes("/opt/other/bin/capsule") && hidden.includes(command) && !hidden.includes("Ready"), "Another program of the same name was not mentioned");
    await show(true, { error: "There is already another command." });
    assert(host.querySelector('[role="alert"]')?.textContent === "There is already another command.", "A command that could not be installed gave no reason");
    await show(true, { unavailable: true });
    assert(field("Terminal command").disabled && !field("Terminal command").checked, "The terminal command could be turned on where it does not work");
  }
  /** The switch for the web app, its link, and the address other devices need. */
  async function runHostedSettings() {
    const patch = async (value: Partial<CapsuleSettings>) => { patches.push(value); };
    const show = async (settings: Partial<CapsuleSettings>, next: RemoteAccessStatus) => {
      status = next; root.render(null); await settle();
      root.render(<RemoteAccessSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, ...settings }} patch={patch} />); await settle(); await settle();
    };
    const listening: RemoteAccessStatus = { reach: "loopback", url: "http://127.0.0.1:5000", controlAvailable: true, devices: [] };
    const pairing = { pairingUrl: "http://127.0.0.1:5000/#pair=test", pairingExpiresAt: Date.now() + 60_000 };
    const hostedPairingUrl = "https://www.cpcl.dev/app#pair=test&host=http://127.0.0.1:5000";
    await show({}, { reach: "off", devices: [] });
    const allow = field("Allow the web app at cpcl.dev");
    assert(!allow.checked && host.textContent?.includes("code then comes from cpcl.dev instead of this computer"), "The web app was on, or did not say where its code comes from");
    allow.click(); await settle();
    assert(patches.at(-1)?.remoteHostedApp === true, "Allowing the web app did not save an explicit choice");
    await show({ remoteAccess: "loopback" }, { ...listening, ...pairing });
    await until(() => host.querySelector(".remote-pairing-url"), "The pairing link never showed");
    assert(!host.querySelector(".remote-hosted-url") && !host.textContent?.includes("web app cannot use"), "A web app link was offered while it is off");
    await show({ remoteAccess: "loopback", remoteHostedApp: true }, { ...listening, ...pairing, hostedPairingUrl, devices: [{ id: "h", label: "Browser", hosted: true, scopes: ["read"], createdAt: Date.now(), lastSeenAt: Date.now(), expiresAt: Date.now() + 3_600_000 }] });
    const hostedLink = await until(() => host.querySelector(".remote-hosted-url"), "The web app link was not offered");
    assert(hostedLink.textContent?.includes(hostedPairingUrl), "The web app link was not shown in full");
    button("Copy web app link")!.click(); await until(() => button("Copied"), "Copying the web app link did not confirm");
    assert(copied === hostedPairingUrl && host.textContent?.includes("Web app at cpcl.dev · Read only"), "The web app link was not copied, or its session not named");
    await show({ remoteAccess: "network", remoteHostedApp: true }, { ...listening, ...pairing, reach: "network", controlAvailable: false });
    await until(() => host.textContent?.includes("The web app cannot use this link"), "A link browsers block was not explained");
    assert(field("HTTPS address").disabled, "The HTTPS address could be set for This network");
    await show({ remoteAccess: "loopback" }, listening);
    const saved = patches.length;
    await type(field("HTTPS address"), "http://capsule.example"); button("Save")!.click();
    await until(() => host.querySelector('[role="alert"]')?.textContent?.includes("https://capsule.example.com"), "An address without TLS was not refused in words");
    await type(field("HTTPS address"), "https://www.cpcl.dev"); button("Save")!.click(); await settle();
    assert(patches.length === saved && host.querySelector('[role="alert"]'), "An unusable address was saved");
    await type(field("HTTPS address"), "https://capsule.example/"); button("Save")!.click(); await settle();
    assert(patches.at(-1)?.remotePublicUrl === "https://capsule.example", "The HTTPS address was not saved as an origin");
    await show({ remoteAccess: "loopback", remotePublicUrl: "https://capsule.example" }, { ...listening, fixedPublicUrl: "https://launch.example" });
    await until(() => field("HTTPS address").disabled && field("HTTPS address").value === "https://launch.example", "The launch environment did not win over the setting");
  }
  /** Reaching this computer from another network: off until asked for, then how it is going. */
  async function runRelaySettings() {
    const show = async (remoteRelay: string | undefined, next: Partial<RemoteAccessStatus>) => {
      status = { reach: "loopback", url: "http://127.0.0.1:5000", controlAvailable: true, devices: [], ...next }; root.render(null); await settle();
      root.render(<RemoteAccessSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, remoteAccess: "loopback", remoteRelay }} patch={async (value) => { patches.push(value); }} />);
      await settle(); await settle();
      return host.textContent ?? "";
    };
    const name = "Reach it from anywhere", onlyHere = "only a simulator on this Mac can use the code";
    await show(undefined, {});
    assert(!field(name), "The relay was offered while no phone can connect");
    assert((await show(undefined, { phoneAvailable: true })).includes("The relay cannot read what passes") && !field(name).checked && host.textContent!.includes(onlyHere), "The relay was on by default, or did not say what it can see");
    field(name).click(); await settle();
    assert(patches.at(-1)?.remoteRelay === "https://relay.cpcl.dev", "Turning the relay on did not save its address");
    assert((await show("https://relay.example", { phoneAvailable: true, relay: { state: "connecting" } })).includes("through relay.example") && host.textContent!.includes("Connecting…"), "The relay in use, or that it is still connecting, was not shown");
    const ready = await show("https://relay.example", { phoneAvailable: true, relay: { state: "online" } });
    assert(ready.includes("Ready.") && !ready.includes(onlyHere) && !ready.includes("This computer only"), "A phone that can pair through the relay was told it cannot");
    await show("https://relay.example", { phoneAvailable: true, relay: { state: "offline", error: "The relay at relay.example cannot be reached." } });
    assert(host.querySelector('[role="alert"]')?.textContent?.includes("cannot be reached") && !host.textContent!.includes("Ready."), "A relay that does not answer was not reported");
    field(name).click(); await settle();
    assert("remoteRelay" in patches.at(-1)! && patches.at(-1)!.remoteRelay === undefined, "Turning the relay off did not clear it");
  }
  /** The page at cpcl.dev/app: nothing sent before Connect, and an answer for each way it can fail. */
  async function runHostedPage() {
    const [fetchBefore, socketBefore, bridgeBefore] = [window.fetch, window.WebSocket, window.capsule];
    const link = { token: "one-time-token", origin: "https://capsule.example" };
    const requests: string[] = [];
    let answer: () => Promise<Response> = async () => new Response(JSON.stringify({ token: "session" }), { status: 200 });
    let ready: Record<string, unknown> = { type: "ready", scopes: ["read"], protocol: 3 };
    let sockets: FakeSocket[] = [];
    class FakeSocket extends EventTarget {
      static OPEN = 1;
      readyState = 0;
      constructor(readonly url: string) {
        super(); requests.push(url); sockets.push(this);
        setTimeout(() => { if (this.readyState) return; this.readyState = 1; this.dispatchEvent(new Event("open")); });
      }
      send(text: string) { if ("token" in (JSON.parse(text) as object)) setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(ready) }))); }
      close(code = 1000) { this.readyState = 3; this.dispatchEvent(new CloseEvent("close", { code })); }
    }
    const title = () => host.querySelector("h1")?.textContent;
    const show = async (props: { link?: typeof link; unreadable?: boolean }) => {
      root.render(null); await settle(); requests.length = 0; sockets = [];
      root.render(<HostedApp {...props} workspace={<p>Workspace open</p>} />); await settle();
    };
    try {
      window.fetch = async (input) => { requests.push(String(input)); return answer(); };
      window.WebSocket = FakeSocket as never;
      forgetHostedSession();
      await show({});
      assert(title() === "Connect your computer" && host.querySelectorAll("ol li").length === 3 && host.querySelector('a[href="/docs/reading-from-another-device"]'), "The empty page did not explain how to connect");
      await type(host.querySelector<HTMLInputElement>("#hosted-link")!, "nonsense"); button("Continue")!.click(); await settle();
      assert(host.querySelector('[role="alert"]')?.textContent?.includes("not a pairing link") && host.querySelector("#hosted-link")?.getAttribute("aria-invalid") === "true", "A wrong link was not refused in words");
      await type(host.querySelector<HTMLInputElement>("#hosted-link")!, "https://www.cpcl.dev/app#pair=one-time-token&host=https://capsule.example"); button("Continue")!.click(); await settle();
      assert(title() === "Connect to this computer?" && document.activeElement === host.querySelector("h1"), "A pasted link did not ask first, or its heading did not take focus");
      await show({ unreadable: true });
      assert(host.textContent?.includes("That link is not complete"), "A broken link looked like no link");

      await show({ link });
      assert(host.querySelector("code")?.textContent === link.origin && requests.length === 0, "A link did not name its computer, or sent something before Connect");
      button("Connect")!.click(); await until(() => host.textContent === "Workspace open", "The workspace never opened");
      assert(requests.join() === "https://capsule.example/pair,wss://capsule.example/rpc", `Connect asked for ${requests.join()}`);
      assert(readHostedSession()?.origin === link.origin && window.capsule.remoteMode === "read", "The session was not kept with its address");
      sockets[0]!.close(1006); await settle();
      assert(host.textContent === "Workspace open", "A dropped connection threw away the open workspace");

      // The same tab again: its session is used without a link.
      await show({}); await until(() => host.textContent === "Workspace open", "A reload lost the session");
      assert(requests.join() === "wss://capsule.example/rpc", "A reload paired again");
      sockets[0]!.close(4401); await until(() => title() === "This browser is no longer paired", "Revoking left the page looking connected");
      assert(!readHostedSession(), "A revoked session was kept");

      answer = async () => new Response("{}", { status: 401 });
      await show({ link }); button("Connect")!.click();
      await until(() => title() === "This link has expired", "An expired link was not named");

      answer = async () => { throw new TypeError("Failed to fetch"); };
      await show({ link }); button("Connect")!.click();
      await until(() => title() === "Could not reach that computer", "A silent computer was not named");
      assert(["asleep", "network", "Allow the web app at cpcl.dev"].every((cause) => host.querySelector("ul")?.textContent?.includes(cause)), "The likely causes were not listed");
      assert(host.querySelector<HTMLAnchorElement>("a.hosted-button")?.href === "https://capsule.example/#pair=one-time-token", "The unused link was not offered for the computer's own page");
      answer = async () => new Response(JSON.stringify({ token: "session" }), { status: 200 });
      button("Try again")!.click(); await until(() => host.textContent === "Workspace open", "Trying again did not use the same link");

      forgetHostedSession(); ready = { ...ready, protocol: 4, version: "9.9.9" };
      await show({ link }); button("Connect")!.click();
      await until(() => title() === "This page does not match that Capsule", "Another protocol was not named");
      assert(host.textContent?.includes("Capsule 9.9.9") && host.querySelector<HTMLAnchorElement>("a.hosted-button")?.href === "https://capsule.example/", "Another version did not lead to the computer's own page");

      await show({ link: { ...link, origin: "http://192.0.2.10:5000" } });
      assert(title() === "This page cannot reach that address" && !button("Connect"), "An address browsers block was offered for connecting");
      assert(host.querySelector<HTMLAnchorElement>("a.hosted-button")?.href === "http://192.0.2.10:5000/#pair=one-time-token" && requests.length === 0, "The computer's own page was not offered with the same link");
      button("Use another link")!.click(); await settle();
      assert(title() === "Connect your computer", "There was no way back to the start");

      // A refused network permission is named, not guessed at, and the unused link is kept.
      const query = navigator.permissions.query;
      navigator.permissions.query = async () => ({ state: "denied" }) as PermissionStatus;
      try {
        answer = async () => { throw new TypeError("Failed to fetch"); };
        await show({ link }); button("Connect")!.click();
        await until(() => title() === "Your browser blocked the connection", "A refused network permission was not named");
        assert(button("Try again") && host.querySelector<HTMLAnchorElement>("a.hosted-button")?.href.endsWith("#pair=one-time-token"), "The refusal lost the unused link");
      } finally { navigator.permissions.query = query; }

      root.render(<HostedInFrame />); await settle();
      const own = host.querySelector<HTMLAnchorElement>("a.hosted-button");
      assert(!button("Connect") && !host.querySelector("#hosted-link") && own?.target === "_blank" && own.getAttribute("href") === "/app", "Another site's page could frame Connect");
    } finally {
      root.render(null); await settle(); forgetHostedSession();
      window.fetch = fetchBefore; window.WebSocket = socketBefore; window.capsule = bridgeBefore; document.title = "";
    }
  }
  try {
    await runHostedPage();
    window.testWorkspace = { api, sessions: [{ id: "s1", projectId: "p1", title: "Fix the login form" }], setProjectId: () => {}, setView: () => {},
      setConfirm: (confirm?: { title: string; onConfirm: () => void }) => { confirmOpen = Boolean(confirm); if (confirm?.title.startsWith("Revoke all 2")) confirm.onConfirm(); } };
    const patch = async (value: Partial<CapsuleSettings>) => { patches.push(value); };
    root.render(<RemoteAccessSettings settings={DEFAULT_CAPSULE_SETTINGS} patch={patch} />); await settle();
    const permissions = await until(() => host.querySelector<HTMLSelectElement>('[aria-label="Browser link permission"]'), "Browser access card never showed the device permission");
    assert(permissions.value === "read", "Pairing must start read-only");
    permissions.value = "control"; permissions.dispatchEvent(new Event("change", { bubbles: true })); await settle();
    Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.includes("Create link"))!.click(); await settle();
    assert(pairings.join() === "control" && copied === "http://127.0.0.1:5000/#pair=test", "Control pairing did not copy the scoped link");
    const shareSettings = host.querySelector(".share-settings");
    assert(shareSettings?.textContent?.includes("iPhone") && shareSettings.textContent.includes("Viewing Fix the login form"), "Connected devices did not name the thread they view");
    assert(shareSettings?.textContent?.includes("never expires"), "Share links were not listed");
    Array.from(shareSettings!.querySelectorAll("button")).find((button) => button.textContent === "Revoke")!.click(); await settle(); await settle();
    assert(revoked.join() === "share_1" && host.querySelector(".share-settings")?.textContent?.includes("None yet. Share a conversation"), "Revoking a share link did not take it off the list");
    const now = Date.now();
    status = { ...status, devices: [
      { id: "d1", label: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", transport: "browser", scopes: ["read"], createdAt: now - 3_600_000, connected: true, lastSeenAt: now - 3_600_000, expiresAt: now + 11 * 3_600_000 },
      { id: "d2", label: "Pixel", transport: "phone", scopes: ["read", "control"], createdAt: now - 3 * 86_400_000, lastSeenAt: now - 2 * 86_400_000, expiresAt: now + 365 * 86_400_000 },
    ] };
    root.render(<RemoteAccessSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, remoteAccess: "loopback" }} patch={patch} />); await settle(); await settle();
    const devices = await until(() => host.querySelector(".remote-devices-heading")?.parentElement, "Paired devices never listed");
    assert(devices.textContent?.includes("Safari on iPhone") && !devices.textContent.includes("Mozilla"), "A paired browser was named by its raw user agent");
    assert(devices.textContent?.includes("Read only · connected now · expires in 11h"), "A browser pairing did not say what it may do and when it ends");
    assert(devices.textContent?.includes("Phone, encrypted · Conversation control · last active 2 days ago · paired ") && !devices.textContent.includes("read, control"), "A phone pairing showed raw scopes");
    Array.from(devices.querySelectorAll("button")).find((button) => button.textContent === "Revoke all")!.click(); await settle(); await settle();
    assert(revokedDevices.join() === "d1,d2" && !confirmOpen, "Revoke all did not end every pairing and close its confirmation");
    await until(() => host.textContent?.includes("None yet. A device appears here"), "Revoked devices stayed listed");
    // A reach set at launch holds until quit, so the setting cannot be a live control.
    status = { ...status, heldByLaunch: true };
    root.render(<RemoteAccessSettings settings={DEFAULT_CAPSULE_SETTINGS} patch={patch} />); await settle(); await settle();
    const reach = await until(() => host.querySelector<HTMLSelectElement>('[aria-label="Who can reach it"]'), "Reach control missing");
    await until(() => reach.disabled && reach.value === "loopback" && host.textContent?.includes("stays until Capsule quits"), "A launch-held reach showed the saved setting as if it applied");
    status = { ...status, heldByLaunch: undefined };
    // Switching to This network while Conversation control is chosen falls back to read, without a remount.
    status = { ...status, reach: "network", controlAvailable: false };
    root.render(<RemoteAccessSettings settings={{ ...DEFAULT_CAPSULE_SETTINGS, remoteAccess: "network" }} patch={patch} />); await settle(); await settle();
    assert(host.querySelector<HTMLSelectElement>('[aria-label="Browser link permission"]')?.value === "read", "An unavailable Conversation control stayed selected");
    assert(host.querySelector<HTMLOptionElement>('option[value="control"]')?.disabled && host.textContent?.includes("HTTP is read-only"), "Plaintext network offered control");
    await runTerminalSettings();
    await runHostedSettings();
    await runRelaySettings();
    root.render(<AnalyticsSettings settings={DEFAULT_CAPSULE_SETTINGS} patch={patch} />); await settle();
    const consent = host.querySelector<HTMLInputElement>('[aria-label="Share usage reports"]')!;
    assert(!consent.checked, "Analytics was implicitly enabled");
    await until(() => host.textContent?.includes("Collection is off"), "Disabled usage report status never loaded");
    consent.click(); await settle();
    assert(patches.at(-1)?.analyticsEnabled === true, "Opt-in did not save an explicit choice");
    const enabled = { ...DEFAULT_CAPSULE_SETTINGS, analyticsEnabled: true };
    const delivering = { ...api, analyticsStatus: async () => ({
      ...await api.analyticsStatus(), enabled: true, pending: 2, lastSentAt: "2026-01-01T10:00:00Z",
    }) };
    const renderReports = (source: typeof api) => {
      window.testWorkspace = { api: source };
      root.render(<AnalyticsSettings settings={enabled} patch={async () => { throw new Error("Save failed"); }} />);
    };
    renderReports(delivering);
    await until(() => host.querySelector("time") && host.textContent?.includes("2 queued"), "Delivery details missing");
    renderReports({ ...api, analyticsStatus: async () => { throw new Error("Unavailable"); } });
    await until(() => host.textContent?.includes("Retrying"), "Status failure stayed hidden");
    assert(host.querySelector("time"), "A failed status read lost the last successful delivery");
    renderReports(delivering);
    await until(() => !host.querySelector('[role="alert"]'), "Recovered status retained a stale error");
    consent.click();
    await until(() => host.textContent?.includes("Could not save"), "Failed consent change stayed hidden");
    renderReports({ ...delivering });
    await settle();
    assert(host.textContent?.includes("Could not save"), "A status read cleared a save failure");
    window.testWorkspace = { api: { ...api, isDesktop: false, remoteMode: "control" } };
    root.render(<AnalyticsSettings settings={DEFAULT_CAPSULE_SETTINGS} patch={patch} />); await settle();
    assert(host.querySelector<HTMLInputElement>("input")?.disabled && host.textContent?.includes("host computer"), "Browser could change host consent");
    root.render(<Troubleshooting />); await settle();
    const troubleshooting = await until(() => host.querySelector(".troubleshooting")?.textContent?.includes("Capsule 9.9.9") ? host.querySelector(".troubleshooting") : null, "Troubleshooting never showed the version");
    assert(troubleshooting.textContent?.includes("Not connected. It is optional"), "Troubleshooting did not show the Gateway state in words");
    const log = host.querySelector<HTMLElement>(".activity-log")!, lines = () => Array.from(log.querySelectorAll("li p:first-child")).map((line) => line.textContent);
    assert(lines().join() === "Removed 2 checkpoints 3 times,Error: Codex failed after 3s,Capsule 9.9.9 started", `The log is not newest first with repeats counted: ${lines().join()}`);
    assert(log.querySelectorAll("h4").length === 2 && log.querySelector(".activity-log-detail")?.textContent === "Usage limit reached.", "The log has no days, or hides why something failed");
    Array.from(log.querySelectorAll("button")).find((button) => button.textContent === "1 problem")!.click(); await settle();
    assert(lines().join() === "Error: Codex failed after 3s", "Problems are not shown alone");
    Array.from(log.querySelectorAll("button")).find((button) => button.textContent === "1 problem")!.click(); await settle();
    await type(log.querySelector("input")!, "checkpoints");
    assert(lines().join() === "Removed 2 checkpoints 3 times", "The log cannot be searched");
    Array.from(troubleshooting.querySelectorAll("button")).find((button) => button.textContent === "Copy diagnostics")!.click();
    await until(() => troubleshooting.textContent?.includes("Copied"), "Copy diagnostics did not confirm");
    assert(copied.includes("\"capsuleVersion\": \"9.9.9\"") && copied.includes("Removed 2 checkpoints") && copied.includes("rendererPerformance"), "Copied diagnostics missed the version, log or timings");
    const panes: string[] = [];
    const voiceApi = { ...api, platform: "darwin", getDictationStatus: async () => ({ available: true }),
      openDictationSettings: async (pane: string) => { panes.push(pane); } };
    window.testWorkspace = { api: voiceApi, keyBindings: [] };
    root.render(<VoiceSettings />); await settle();
    await until(() => host.querySelector(".voice-settings")?.textContent?.includes("Available on this Mac"), "Voice did not report speech recognition as available");
    Array.from(host.querySelectorAll<HTMLButtonElement>(".voice-settings button")).find((button) => button.textContent === "Microphone")!.click(); await settle();
    assert(panes.join() === "microphone", "Voice did not open the microphone privacy pane");
    window.testWorkspace = { api: { ...voiceApi, getDictationStatus: async () => ({ available: false, detail: "On-device speech recognition is unavailable." }) }, keyBindings: [] };
    root.render(null); await settle(); root.render(<VoiceSettings />); await settle();
    await until(() => host.querySelector(".voice-settings")?.textContent?.includes("On-device speech recognition is unavailable."), "Voice hid why speech recognition is unavailable");
    window.testWorkspace = { api: { ...voiceApi, isDesktop: false, remoteMode: "control" }, keyBindings: [] };
    root.render(null); await settle(); root.render(<VoiceSettings />); await settle();
    assert(host.textContent?.includes("Dictation runs on the Mac") && !host.querySelector(".voice-settings button"), "A paired device was offered the host's privacy settings");
    window.testWorkspace = { api: { ...api, isDesktop: false, remoteMode: "control" } };
    root.render(<RemoteSessionBanner />); await settle();
    assert(host.textContent?.includes("Conversation control") && host.textContent?.includes("New conversations use Ask"), "Browser control permission is not visible");
    root.render(<RemoteAccessSettings settings={DEFAULT_CAPSULE_SETTINGS} patch={patch} />); await settle();
    assert(host.textContent?.includes("Manage pairing") && !host.querySelector("select"), "Remote browser offered administrative pairing");
  } finally {
    root.unmount(); window.testWorkspace = previous;
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
}
