import type { Simulator } from "@capsule/shared";
import { CameraIcon, ChevronDownIcon, MousePointerClickIcon, PowerIcon, ShieldIcon, ShieldOffIcon, SmartphoneIcon } from "./icons";

const STATE_LABELS: Record<Simulator["state"], string> = {
  Booted: "Running",
  Booting: "Starting",
  Shutdown: "Shut down",
  "Shutting Down": "Shutting down",
  Unknown: "In an unknown state",
};

/** A device's state as people say it, not as the device list spells it. */
export function simulatorStateLabel(state: Simulator["state"]): string {
  return STATE_LABELS[state] ?? state;
}

/**
 * The screen a device shows before it is attached. Attaching is the consent
 * step: it starts the device if needed, connects touch input, and lets this
 * conversation's agent see and drive it. The card says all three before the
 * button does any of them.
 */
export function SimulatorAttach({ device, devices, supported, agentAccess, busy, menuOpen, onAttach, onCancel, onToggleMenu }: {
  device: Simulator;
  devices: Simulator[];
  supported: boolean;
  agentAccess: boolean;
  busy: boolean;
  /** The device menu lives outside the phone screen, which clips; the pane draws it. */
  menuOpen: boolean;
  onAttach: (udid: string) => void;
  onCancel: () => void;
  onToggleMenu: () => void;
}) {

  const touch = device.touch;
  const touchOk = touch.state !== "unavailable" && touch.state !== "failed";
  const starting = touch.state === "building" || touch.state === "starting";
  const deviceLabel = (
    <>
      <SmartphoneIcon size={14} />
      <span title={device.name}>{device.name}</span>
      <small>{device.runtime}</small>
    </>
  );
  const state = device.state === "Shutdown" ? "Attaching starts this device."
    : device.state === "Booted" ? "This simulator is running."
    : `Device status: ${simulatorStateLabel(device.state)}.`;

  return (
    <div className="simulator-attach">
      <div className="simulator-attach-intro">
        <span className="simulator-attach-icon"><SmartphoneIcon size={28} /></span>
        <h3>{agentAccess ? "Let this conversation’s agent control the simulator?" : "Attach this simulator?"}</h3>
        {devices.length > 1 ? (
          <button type="button" className="simulator-attach-device simulator-attach-more" aria-label={`Choose another simulator, current device ${device.name}, ${device.runtime}`}
            aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy} onClick={onToggleMenu}>
            {deviceLabel}<ChevronDownIcon size={12} />
          </button>
        ) : <div className="simulator-attach-device">{deviceLabel}</div>}
      </div>
      <div className="simulator-attach-info">
        <ul>
          <li>
            <span>{agentAccess ? <CameraIcon size={16} /> : <ShieldOffIcon size={16} />}</span>
            {agentAccess ? "The agent can capture the entire simulator screen." : "Agent access is off in Settings. Agents can’t see or control this device."}
          </li>
          <li><span><PowerIcon size={16} /></span>{state}</li>
          {!supported || !touchOk || starting ? (
            <li><span><MousePointerClickIcon size={16} /></span>
              {!supported ? "Xcode and Simulator not found" : !touchOk ? touch.detail : "Preparing touch input…"}
            </li>
          ) : agentAccess ? (
            <li><span><ShieldIcon size={16} /></span>Use test accounts and data.</li>
          ) : <li><span><MousePointerClickIcon size={16} /></span>Touch input available</li>}
        </ul>
        <details>
          <summary className="simulator-disclosure">Connection details <ChevronDownIcon size={14} /></summary>
          <p>{supported && "Xcode and Simulator installed. "}{touchOk && !starting && "Touch input available. "}
            Capsule remembers this device for this conversation. Choose Device → Detach simulator to disconnect.
          </p>
        </details>
      </div>
      <div className="simulator-attach-foot">
        {agentAccess && <p>Change access in Settings</p>}
        <div className="simulator-attach-actions">
          <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="simulator-attach-button" aria-label={busy ? "Attaching…" : "Attach simulator"}
            disabled={busy || !supported || device.state === "Shutting Down"} onClick={() => onAttach(device.udid)}>
            {busy ? "Attaching…" : "Attach"}
          </button>
        </div>
      </div>
    </div>
  );
}
