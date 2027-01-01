import { useEffect, useState } from "react";
import type { SimulatorAction, SimulatorApp, SimulatorDeviceSettings } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useWorkspace } from "../../lib/workspace";
import { Switch } from "../settings/controls";
import { XIcon } from "./icons";

const PRIVACY_SERVICES: Array<[service: string, label: string]> = [
  ["location", "Location while using"], ["location-always", "Location always"], ["photos", "Photos"], ["photos-add", "Add to Photos"],
  ["contacts", "Contacts"], ["contacts-limited", "Contacts, limited"], ["calendar", "Calendars"], ["reminders", "Reminders"],
  ["microphone", "Microphone"], ["motion", "Motion and fitness"], ["media-library", "Media library"], ["siri", "Siri"], ["all", "Every permission"],
];

const TEXT_SIZES: Record<string, string> = {
  "extra-small": "Extra small", small: "Small", medium: "Medium", large: "Large (default)", "extra-large": "Extra large",
  "extra-extra-large": "Extra large 2", "extra-extra-extra-large": "Extra large 3",
  "accessibility-medium": "Accessibility 1", "accessibility-large": "Accessibility 2", "accessibility-extra-large": "Accessibility 3",
  "accessibility-extra-extra-large": "Accessibility 4", "accessibility-extra-extra-extra-large": "Accessibility 5",
};

/**
 * Everything on the device that is a setting rather than a gesture. Each
 * control is one action, and every value shown is read back from the device
 * after a change rather than assumed.
 */
export function SimulatorTools({ udid, apps, touchReady, agentAccess, onDetach, act, onClose }: {
  udid: string;
  apps: SimulatorApp[] | undefined;
  touchReady: boolean;
  agentAccess: boolean;
  onDetach: () => void;
  act: (action: SimulatorAction, label?: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { api, setNotice } = useWorkspace();
  const [settings, setSettings] = useState<SimulatorDeviceSettings>();
  const [error, setError] = useState<string>();
  const [latitude, setLatitude] = useState("37.3349");
  const [longitude, setLongitude] = useState("-122.00902");
  const [pushApp, setPushApp] = useState("");
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");
  const [privacyApp, setPrivacyApp] = useState("");
  const [privacyService, setPrivacyService] = useState("location");
  const userApps = (apps ?? []).filter((app) => app.type === "User");

  const read = () => {
    void api.readSimulatorSettings(udid).then((next) => { setSettings(next); setError(undefined); }).catch((reason) => setError(formatUserError(reason)));
  };
  useEffect(read, [api, udid]);
  useEffect(() => {
    if (!pushApp && userApps[0]) setPushApp(userApps[0].bundleId);
    if (!privacyApp && userApps[0]) setPrivacyApp(userApps[0].bundleId);
  }, [privacyApp, pushApp, userApps]);

  const change = (action: SimulatorAction, label?: string) => void act(action, label).then(read);
  const privacy = (action: "grant" | "revoke" | "reset") => change({ type: "privacy", action, service: privacyService, bundleId: privacyApp });
  const choices = <T extends string>(name: string, value: T | undefined, options: ReadonlyArray<readonly [T, string, string?]>, choose: (value: T) => void) => (
    <div className="simulator-choice" role="group" aria-label={name}>
      {options.map(([option, label, full]) => <button key={option} type="button" aria-label={full ?? label} aria-pressed={value === option} onClick={() => choose(option)}>{label}</button>)}
    </div>
  );

  return (
    <div className="simulator-tools" role="dialog" aria-label="Device tools" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <header>
        <strong>Device tools</strong>
        <button type="button" className="icon-btn" title="Close" aria-label="Close device tools" onClick={onClose}><XIcon size={14} /></button>
      </header>
      {error && <p className="error-text" role="alert">{error}</p>}

      <div className="simulator-tools-row">
        <span>Appearance</span>
        {choices("Appearance", settings?.appearance, [["light", "Light"], ["dark", "Dark"]], (style) => change({ type: "appearance", style }))}
      </div>
      <div className="simulator-tools-row">
        <span>Rotation</span>
        {touchReady
          ? choices("Rotation", settings?.orientation, [["portrait", "Portrait"], ["landscapeLeft", "Left", "Landscape left"], ["landscapeRight", "Right", "Landscape right"]], (orientation) => change({ type: "rotate", orientation }))
          : <small>Needs touch input</small>}
      </div>
      <div className="simulator-tools-row">
        <span>Text size</span>
        <div className="simulator-tools-stepper">
          <button type="button" className="icon-btn" aria-label="Smaller text" onClick={() => change({ type: "contentSize", size: "decrement" })}>−</button>
          <span>{settings?.contentSize ? TEXT_SIZES[settings.contentSize] ?? settings.contentSize : "…"}</span>
          <button type="button" className="icon-btn" aria-label="Larger text" onClick={() => change({ type: "contentSize", size: "increment" })}>+</button>
        </div>
      </div>
      <div className="simulator-tools-row">
        <span>Increase contrast</span>
        <Switch label="Increase contrast" checked={settings?.increaseContrast ?? false} onChange={(enabled) => change({ type: "contrast", enabled })} />
      </div>
      <div className="simulator-tools-row">
        <span>Status bar</span>
        <div>
          <button type="button" className="chip" title="9:41, full signal and a charged battery" aria-label="Clean for screenshots" onClick={() => change({ type: "statusBar", mode: "clean" })}>Clean up</button>
          <button type="button" className="chip" aria-label="Show the real status bar" onClick={() => change({ type: "statusBar", mode: "clear" })}>Show real</button>
        </div>
      </div>

      <details>
        <summary>Location</summary>
        <form onSubmit={(event) => {
          event.preventDefault();
          const lat = Number(latitude), lon = Number(longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) { setNotice("Enter a latitude and a longitude."); return; }
          change({ type: "location", latitude: lat, longitude: lon });
        }}>
          <div className="simulator-tools-pair">
            <input className="preview-address-input" aria-label="Latitude" value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="Latitude" />
            <input className="preview-address-input" aria-label="Longitude" value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="Longitude" />
          </div>
          <div className="simulator-tools-actions">
            <button type="submit" className="chip">Set location</button>
            <button type="button" className="chip" onClick={() => change({ type: "clearLocation" })}>Clear</button>
          </div>
        </form>
      </details>

      <details>
        <summary>Push notification</summary>
        {userApps.length === 0 ? <p>Install one of your apps first.</p> : (
          <form onSubmit={(event) => {
            event.preventDefault();
            change({ type: "push", bundleId: pushApp, title: pushTitle, body: pushBody }, "push");
          }}>
            <select className="preview-viewport" aria-label="App to notify" value={pushApp} onChange={(event) => setPushApp(event.target.value)}>
              {userApps.map((app) => <option key={app.bundleId} value={app.bundleId}>{app.name}</option>)}
            </select>
            <input className="preview-address-input" aria-label="Notification title" value={pushTitle} onChange={(event) => setPushTitle(event.target.value)} placeholder="Title" />
            <input className="preview-address-input" aria-label="Notification body" value={pushBody} onChange={(event) => setPushBody(event.target.value)} placeholder="Body" />
            <div className="simulator-tools-actions"><button type="submit" className="chip" disabled={!pushApp || (!pushTitle.trim() && !pushBody.trim())}>Send</button></div>
          </form>
        )}
      </details>

      <details>
        <summary>App permissions</summary>
        {userApps.length === 0 ? <p>Install one of your apps first.</p> : (
          <form onSubmit={(event) => event.preventDefault()}>
            <div className="simulator-tools-pair">
              <select className="preview-viewport" aria-label="App for permissions" value={privacyApp} onChange={(event) => setPrivacyApp(event.target.value)}>
                {userApps.map((app) => <option key={app.bundleId} value={app.bundleId}>{app.name}</option>)}
              </select>
              <select className="preview-viewport" aria-label="Permission" value={privacyService} onChange={(event) => setPrivacyService(event.target.value)}>
                {PRIVACY_SERVICES.map(([service, label]) => <option key={service} value={service}>{label}</option>)}
              </select>
            </div>
            <div className="simulator-tools-actions">
              <button type="button" className="chip" onClick={() => privacy("grant")}>Grant</button>
              <button type="button" className="chip" onClick={() => privacy("revoke")}>Revoke</button>
              <button type="button" className="chip" onClick={() => privacy("reset")}>Reset</button>
            </div>
            <p>Changing a permission may quit the app if it is running.</p>
          </form>
        )}
      </details>

      <footer>
        <p>{agentAccess ? "This conversation’s agent can see and drive this simulator while it is attached." : "Agent simulator access is off in Settings. You can still watch and tap."}</p>
        <button type="button" className="chip" onClick={onDetach} aria-label="Detach simulator">Detach</button>
      </footer>
    </div>
  );
}
