import { useCallback, useEffect, useMemo, useState } from "react";
import { httpsAddress, RELAY_URL, type CapsuleSettings, type RemoteAccessStatus, type TerminalCommandStatus } from "@capsule/shared";
import { encode } from "uqr";

import { deviceLabel } from "../../lib/device-label";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { SettingRow, Switch } from "./controls";
import { ShareSettings } from "../share/ShareSettings";
import "./remote-access.css";

type PairedDevice = RemoteAccessStatus["devices"][number];

function span(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)} days`;
}

function ago(timestamp: number, now = Date.now()): string {
  return now - timestamp < 60_000 ? "just now" : `${span(now - timestamp)} ago`;
}

/** What a device can do, in the words the pairing controls use. */
export function deviceSummary(device: PairedDevice, now = Date.now()): string {
  const access = device.scopes.includes("control") ? "Conversation control" : "Read only";
  const parts = [device.transport === "phone" ? `Phone, encrypted · ${access}` : device.hosted ? `Web app at cpcl.dev · ${access}` : access, device.connected ? "connected now" : `last active ${ago(device.lastSeenAt, now)}`];
  /* Two phones of one kind have the same name; the day each was paired tells them apart. */
  if (device.transport === "phone") parts.push(`paired ${new Date(device.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`);
  /* Phones stay paired until revoked; a browser link lasts twelve hours. */
  if (device.expiresAt - now < 7 * 86_400_000) parts.push(device.expiresAt <= now ? "expired" : `expires in ${span(device.expiresAt - now)}`);
  return parts.join(" · ");
}

const REACH_HINT: Record<CapsuleSettings["remoteAccess"], string> = {
  network: "Anything on your network can load the page. Pairing is still required to see anything.",
  loopback: "This computer only.",
  off: "Off. Nothing is listening.",
};

/** How long the host honours a pairing link or code. */
const PAIRING_LIFE_MS = 5 * 60_000;

export function RemoteAccessSettings({
  settings,
  patch,
}: {
  settings: CapsuleSettings;
  patch: (input: Partial<CapsuleSettings>) => Promise<void>;
}) {
  const { api, setConfirm } = useWorkspace();
  const [status, setStatus] = useState<RemoteAccessStatus>();
  const [error, setError] = useState<string>();
  const [access, setAccess] = useState<"read" | "control">("read");
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    if (!api.isDesktop) return;
    void (api.remoteStatus() as Promise<RemoteAccessStatus>)
      .then(setStatus)
      .catch((caught: unknown) =>
        setError(formatUserError(caught)),
      );
  }, [api]);

  useEffect(load, [load, settings.remoteAccess, settings.remoteHostedApp, settings.remotePublicUrl, settings.remoteRelay]);
  /* Control chosen on This computer is not on offer once the reach is This network: fall back to read. */
  const controlAvailable = Boolean(status?.controlAvailable);
  useEffect(() => { if (!controlAvailable) setAccess("read"); }, [controlAvailable]);
  useEffect(() => {
    const off = api.on("state", (event) => {
      if (event && typeof event === "object" && "command" in event && event.command === "remote-updated") load();
    });
    return () => { off(); };
  }, [api, load]);

  /* The host says which link still works; this remembers one made here, to say what became of it. */
  const [link, setLink] = useState<{ url: string; madeAt: number; copied: boolean }>();
  const [hostedCopied, setHostedCopied] = useState<string>();
  const [linkExpired, setLinkExpired] = useState(false);
  const pairingUrl = status?.pairingUrl;
  const pairingExpiresAt = status?.pairingExpiresAt;
  /* A link also goes when the listener starts again, so only a device paired since counts as using it. */
  const linkUsed = link && status?.devices.some((device) => device.transport !== "phone" && device.createdAt >= link.madeAt);
  useEffect(() => {
    if (!pairingUrl || !pairingExpiresAt) return;
    setLinkExpired(false);
    const timer = window.setTimeout(() => { setLinkExpired(true); load(); }, Math.max(0, pairingExpiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pairingUrl, pairingExpiresAt, load]);

  if (!api.isDesktop) return <div className="card"><h3>Remote access</h3><p className="muted">Manage pairing and revoke devices on the host computer.</p></div>;

  return (
    <>
    <div className="card">
      <h3>Remote access</h3>
      <p className="muted">
        Use this workspace from a browser or the Capsule mobile app. Read-only access is the default. Conversation control
        can send work to this computer’s agents, answer approvals, and commit and push what they changed. This computer must stay awake with Capsule running.
      </p>

      <SettingRow
        label="Who can reach it" setting="remoteAccess"
        hint={status?.heldByLaunch
          ? `${REACH_HINT[status.reach]} Capsule was started with remote access on, so this stays until Capsule quits.`
          : settings.remoteAccess === "loopback" && settings.remoteRelay ? "This computer, and paired phones through the relay." : REACH_HINT[settings.remoteAccess]}
      >
        <select
          className="field-select"
          aria-label="Who can reach it"
          value={status?.heldByLaunch ? status.reach : settings.remoteAccess}
          disabled={status?.heldByLaunch}
          onChange={(event) =>
            void patch({ remoteAccess: event.target.value as CapsuleSettings["remoteAccess"] })
          }
        >
          <option value="off">Off</option>
          <option value="loopback">This computer</option>
          <option value="network">This network</option>
        </select>
      </SettingRow>

      {status?.error && <p className="settings-keybind-error" role="alert">{status.error}</p>}
      {error && <p className="settings-keybind-error" role="alert">{error}</p>}

      {status?.phoneAvailable && (
        <SettingRow
          label="Reach it from anywhere" setting="remoteRelay"
          hint={<>Lets a paired phone reach this computer over mobile data or another network, through {settings.remoteRelay ? new URL(settings.remoteRelay).host : "Capsule’s relay"}. The relay cannot read what passes: only your phone and this computer can.{" "}
            {settings.remoteRelay && status.relay?.state === "online" && <span role="status">Ready.</span>}
            {settings.remoteRelay && status.relay?.state === "connecting" && <span role="status">Connecting…</span>}</>}
        >
          <Switch label="Reach it from anywhere" checked={Boolean(settings.remoteRelay)}
            onChange={(on) => void patch({ remoteRelay: on ? RELAY_URL : undefined })} />
        </SettingRow>
      )}
      {status?.relay?.error && <p className="settings-keybind-error" role="alert">{status.relay.error}</p>}

      <SettingRow
        label="Allow the web app at cpcl.dev" setting="remoteHostedApp"
        hint="Opens this workspace at www.cpcl.dev/app. The page’s code then comes from cpcl.dev instead of this computer, and your work still goes straight between the browser and this computer. Turning it off ends its sessions at once."
      >
        <Switch label="Allow the web app at cpcl.dev" checked={settings.remoteHostedApp}
          onChange={(remoteHostedApp) => void patch({ remoteHostedApp })} />
      </SettingRow>
      {(settings.remoteAccess !== "off" || status?.url || settings.remotePublicUrl) && (
        <HttpsAddress saved={settings.remotePublicUrl} fixed={status?.fixedPublicUrl}
          network={(status?.heldByLaunch ? status.reach : settings.remoteAccess) === "network"}
          save={(remotePublicUrl) => patch({ remotePublicUrl })} />
      )}

      {status?.url && (
        <>
          <SettingRow label="Address" hint={/^http:\/\/127\.0\.0\.1[:/]/u.test(status.url) ? "Opens in a browser on this computer." : "Open this on the other device, then pair."}>
            <span className="mono">{status.url}</span>
          </SettingRow>
          <SettingRow
            label="Browser link permission"
            hint={status.controlAvailable
              ? "Conversation control can cause agents to edit files and run commands under the conversation’s permissions, and can commit and push. Only pair a device you trust."
              : status.phoneAvailable && status.reach === "network"
                ? "For the pairing link below. A browser on this network is read-only, because plain HTTP can be read by anyone on it. A phone paired with Pair a phone always gets conversation control: the mobile app connects encrypted."
                : "Network HTTP is read-only. For control from another device, use This computer behind a trusted HTTPS proxy."}
          >
            <select className="field-select" aria-label="Browser link permission" value={access}
              onChange={(event) => setAccess(event.target.value === "control" ? "control" : "read")}>
              <option value="read">Read only</option>
              <option value="control" disabled={!status.controlAvailable}>Conversation control</option>
            </select>
          </SettingRow>
          <SettingRow
            label="Pairing link"
            hint="Single use, valid for five minutes. The holder receives the selected permission for twelve hours. Keep the link private."
          >
            <div className="actions" style={{ marginTop: 0 }}>
              <button
                className="chip"
                type="button"
                disabled={creating || access === "control" && !status.controlAvailable}
                onClick={() => {
                  setCreating(true); setError(undefined);
                  const madeAt = Date.now();
                  void (api.remotePair(access) as Promise<string>)
                    .then(async (url) => {
                      const copied = await navigator.clipboard.writeText(url).then(() => true, () => false);
                      setLink({ url, madeAt, copied });
                      load();
                    })
                    .catch((caught: unknown) =>
                      setError(formatUserError(caught)),
                    ).finally(() => setCreating(false));
                }}
              >
                Create link
              </button>
            </div>
          </SettingRow>
          {status.phoneAvailable && <PhonePairing local={status.reach !== "network" && status.relay?.state !== "online"} devices={status.devices} create={() => api.remotePair("phone") as Promise<string>} />}
          {pairingUrl && !linkExpired && (
            <p className="faint remote-pairing-url">
              <span className="mono">{pairingUrl}</span>
              <br />
              <span role="status">{link?.url === pairingUrl ? link.copied ? "Copied. " : "Copy it by hand. " : ""}It works once, for five minutes. Create another for a second device.</span>
            </p>
          )}
          {pairingUrl && !linkExpired && settings.remoteHostedApp && (status.hostedPairingUrl ? (
            <p className="faint remote-pairing-url remote-hosted-url">
              Or open the same link in the web app: <span className="mono">{status.hostedPairingUrl}</span>{" "}
              <button className="chip" type="button" onClick={() => {
                const url = status.hostedPairingUrl!;
                void navigator.clipboard.writeText(url).then(() => setHostedCopied(url), () => setError("The link could not be copied. Select it and copy it by hand."));
              }}>{hostedCopied === status.hostedPairingUrl ? "Copied" : "Copy web app link"}</button>
            </p>
          ) : <p className="faint">The web app cannot use this link: browsers block a secure page from plain HTTP on a network. Choose This computer, with an HTTPS address for other devices.</p>)}
          {!creating && link && (linkExpired || !pairingUrl) && (
            <p className="faint" role="status">{linkExpired ? "That link has expired. Create another to pair a device."
              : linkUsed ? "That link has been used. The device is under Paired devices below." : "That link no longer works. Create another to pair a device."}</p>
          )}
        </>
      )}
    </div>
    <div className="card">
      <h3>Paired devices</h3>
      {status?.url ? (
        <PairedDevices
          devices={status.devices}
          revoke={(ids) => Promise.all(ids.map((id) => api.remoteRevoke(id))).then(load, () => setError("Could not revoke every device. Try again."))}
          confirm={setConfirm}
        />
      ) : <p className="faint">Turn on remote access above to pair a device. Turning it off signs every device out.</p>}
      <ShareSettings reachable={Boolean(status?.url)} />
    </div>
    <TerminalCommand on={settings.terminalCommand} change={(terminalCommand) => patch({ terminalCommand })} />
    </>
  );
}

/** The `capsule` command: where it went, and what stands between the person and typing it. */
function TerminalCommand({ on, change }: { on: boolean; change: (on: boolean) => Promise<void> }) {
  const { api } = useWorkspace();
  const [status, setStatus] = useState<TerminalCommandStatus>({});
  useEffect(() => {
    let current = true;
    const load = () => void api.terminalCommandStatus().then((next) => { if (current) setStatus(next); }, () => undefined);
    load();
    const off = api.on("state", (event) => {
      if (event && typeof event === "object" && "command" in event && event.command === "terminal-command") load();
    });
    return () => { current = false; off(); };
  }, [api]);
  const folder = status.path?.replace(/\/[^/]+$/u, "");
  return (
    <div className="card">
      <h3>Terminal</h3>
      <SettingRow label="Terminal command" setting="terminalCommand"
        hint={status.unavailable ? "Not available on Windows yet."
          : "Adds the capsule command, so you can start, follow and answer conversations from a terminal on this computer. Any program running under your account could use it too, including to answer an approval."}>
        <Switch label="Terminal command" checked={on && !status.unavailable} disabled={status.unavailable} onChange={(next) => void change(next)} />
      </SettingRow>
      {on && status.error && <p className="settings-keybind-error" role="alert">{status.error}</p>}
      {on && status.path && (
        <p className="faint terminal-command-status" role="status">
          {status.hiddenBy ? <>Your terminal finds another program with the same name first, at <span className="mono">{status.hiddenBy}</span>. Use Capsule’s with its full path, <span className="mono">{status.path}</span>, or put its folder first in your PATH.</>
            : status.onPath ? <>Ready. Open a terminal in a project’s folder and type <span className="mono">capsule</span>. It is at <span className="mono">{status.path}</span>.</>
              : <>Installed at <span className="mono">{status.path}</span>, where your terminal does not look yet. Add <span className="mono">{folder}</span> to your PATH, then open a new terminal.</>}
        </p>
      )}
    </div>
  );
}

/*
 * The address of an HTTPS proxy on this computer. Saving one restarts the
 * listener, so it waits for Save rather than following each keystroke.
 */
function HttpsAddress({ saved, fixed, network, save }: {
  saved?: string;
  /** Set by the launch environment, which wins. */
  fixed?: string;
  network: boolean;
  save: (value: string | undefined) => Promise<void>;
}) {
  const [text, setText] = useState(saved ?? "");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(saved ?? ""); }, [saved]);
  const value = text.trim();
  const submit = () => {
    const address = value ? httpsAddress(value) : undefined;
    if (value && !address) { setProblem("Enter an address such as https://capsule.example.com, with no path or sign-in."); return; }
    setProblem(undefined); setBusy(true);
    void save(address).catch((caught: unknown) => setProblem(formatUserError(caught))).finally(() => setBusy(false));
  };
  return (
    <SettingRow label="HTTPS address" setting="remotePublicUrl"
      hint={fixed ? "Set by CAPSULE_REMOTE_PUBLIC_URL when Capsule started, which wins over this setting."
        : <>For other devices, through an HTTPS proxy or private tunnel that you run on this computer. It needs Who can reach it set to This computer.{" "}
          {network && saved ? "On This network, Capsule will not start listening while it is set. " : ""}While it is set, phones cannot pair or connect. Changing it signs out paired browsers.</>}>
      <form className="remote-address" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <input type="text" inputMode="url" aria-label="HTTPS address" placeholder="https://capsule.example.com" spellCheck={false} autoComplete="off"
          value={fixed ?? text} disabled={Boolean(fixed) || busy || network && !saved} aria-invalid={problem ? true : undefined}
          onChange={(event) => { setText(event.target.value); setProblem(undefined); }} />
        {!fixed && value !== (saved ?? "") && <button className="chip" type="submit" disabled={busy}>{value ? "Save" : "Remove"}</button>}
        {problem && <p className="settings-keybind-error" role="alert">{problem}</p>}
      </form>
    </SettingRow>
  );
}

/*
 * Every device holding a pairing, what it may do, and a way to end it. The
 * list is the only place a pairing can be ended before it expires, so it
 * also offers ending all of them at once.
 */
function PairedDevices({ devices, revoke, confirm }: {
  devices: PairedDevice[];
  revoke: (ids: string[]) => Promise<unknown>;
  confirm: ReturnType<typeof useWorkspace>["setConfirm"];
}) {
  const [busy, setBusy] = useState(false);
  const end = (ids: string[]) => { setBusy(true); void revoke(ids).finally(() => setBusy(false)); };
  const endAll = () => {
    const ids = devices.map((device) => device.id);
    confirm({
      title: `Revoke all ${ids.length} devices?`,
      detail: "Each one is signed out at once and needs a new pairing link or code to come back.",
      confirmLabel: "Revoke all",
      danger: true,
      onConfirm: () => { confirm(undefined); end(ids); },
    });
  };
  if (devices.length === 0) return <p className="faint">None yet. A device appears here once it opens a pairing link or scans a code.</p>;
  return (
    <>
      <div className="remote-devices-heading">
        <span className="faint">{devices.length === 1 ? "1 device can reach this workspace." : `${devices.length} devices can reach this workspace.`}</span>
        {devices.length > 1 && <button className="ghost" type="button" disabled={busy} onClick={endAll}>Revoke all</button>}
      </div>
      {devices.map((device) => (
        <SettingRow key={device.id} label={deviceLabel(device.label)} hint={deviceSummary(device)}>
          <button className="danger" type="button" disabled={busy} aria-label={`Revoke ${deviceLabel(device.label)}`} onClick={() => end([device.id])}>
            Revoke
          </button>
        </SettingRow>
      ))}
    </>
  );
}

/*
 * Pairing the mobile app. The code carries this computer's address and the
 * fingerprint of its own certificate, so the phone connects encrypted and
 * trusts nothing else. Because the channel is encrypted end to end, a phone
 * gets conversation control even on This network.
 */
function PhonePairing({ local, devices, create }: { local: boolean; devices: PairedDevice[]; create: () => Promise<string> }) {
  const [code, setCode] = useState<{ url: string; madeAt: number; expiresAt: number; copied?: boolean }>();
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!code) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [code]);

  const remaining = code ? Math.max(0, Math.round((code.expiresAt - now) / 1000)) : 0;
  const paired = code && devices.find((device) => device.transport === "phone" && device.createdAt >= code.madeAt);
  const expired = Boolean(code) && !paired && remaining === 0;

  return (
    <SettingRow
      label="Phone"
      hint={local
        /* The phone listener answers only 127.0.0.1 here, which a real phone reaches through the relay alone. */
        ? "On This computer, only a simulator on this Mac can use the code. To pair a real phone or tablet, choose This network or turn on Reach it from anywhere."
        : "Scan with the Capsule mobile app, or the camera, to pair a phone or tablet. The connection is encrypted and can send messages, stop runs, answer approvals once, and commit and push. Single use, valid for five minutes."}
    >
      <div className="remote-phone-pairing">
        <div className="actions" style={{ marginTop: 0 }}>
          <button
            className="chip"
            type="button"
            onClick={() => {
              setError(undefined);
              void create()
                .then((url) => { const madeAt = Date.now(); setCode({ url, madeAt, expiresAt: madeAt + PAIRING_LIFE_MS }); setNow(madeAt); })
                .catch((caught: unknown) => setError(formatUserError(caught)));
            }}
          >
            {code ? "New code" : "Pair a phone"}
          </button>
        </div>
        {error && <p className="settings-keybind-error" role="alert">{error}</p>}
        {paired && <p className="faint" role="status">Paired with {deviceLabel(paired.label)}.</p>}
        {code && !expired && !paired && (
          <>
            <QrCode value={code.url} label="Phone pairing code" />
            <p className="faint remote-phone-expiry">
              Expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}.{" "}
              <button className="chip" type="button" onClick={() => void navigator.clipboard.writeText(code.url).then(
                () => setCode((current) => current && { ...current, copied: true }), () => setError("The link could not be copied. Scan the code instead."))}>{code.copied ? "Copied" : "Copy link"}</button>
            </p>
          </>
        )}
        {expired && <p className="faint" role="status">That code expired. Create a new one.</p>}
      </div>
    </SettingRow>
  );
}

/** Dark modules on a light tile in both themes, which is what scanners read best. */
function QrCode({ value, label }: { value: string; label: string }) {
  const { path, size } = useMemo(() => {
    const qr = encode(value, { ecc: "M", border: 2 });
    let d = "";
    qr.data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z`; }));
    return { path: d, size: qr.size };
  }, [value]);
  return (
    <svg className="remote-qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#111111" />
    </svg>
  );
}
