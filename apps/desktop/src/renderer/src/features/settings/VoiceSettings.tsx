import { useEffect, useState } from "react";
import type { DictationAvailability, DictationSettingsPane } from "@capsule/shared";
import { dictationUnavailableReason } from "../../lib/dictation";
import { shortcutLabel } from "../../lib/keybindings";
import { useWorkspace } from "../../lib/workspace";
import { SettingRow } from "./controls";

/*
 * Dictation uses an on-device speech helper. When it fails, the cause is
 * almost always a macOS permission or a missing recognition model, so this card says which and opens the pane that fixes it.
 */
export function VoiceSettings() {
  const { api, keyBindings } = useWorkspace();
  const unavailable = dictationUnavailableReason(api);
  const [status, setStatus] = useState<DictationAvailability>();
  const [error, setError] = useState<string>();
  const keys = shortcutLabel("dictation", keyBindings);

  useEffect(() => {
    if (unavailable || typeof api.getDictationStatus !== "function") return;
    let alive = true;
    const check = () => void api.getDictationStatus().then((value) => { if (alive) { setStatus(value); setError(undefined); } }, () => { if (alive) setError("Could not check speech recognition."); });
    check();
    // Coming back from System Settings, the answer may have changed.
    window.addEventListener("focus", check);
    return () => { alive = false; window.removeEventListener("focus", check); };
  }, [api, unavailable]);

  const open = (pane: DictationSettingsPane) => { void api.openDictationSettings(pane).catch(() => setError("Could not open System Settings.")); };
  const ready = status?.available === true;

  return (
    <div className="card voice-settings">
      <h3>Voice</h3>
      <p className="muted">Dictation uses on-device speech recognition. Audio stays on this Mac.</p>
      {unavailable ? <p className="faint">{unavailable}</p> : <>
        <SettingRow
          label="Speech recognition"
          hint={!status && !error ? "Checking speech recognition…"
            : ready ? `Available on this Mac. To dictate, press ${keys ? `${keys} or ` : ""}the microphone in the composer.`
            : error ?? status?.detail ?? "Speech recognition is unavailable."}
        >
          {null}
        </SettingRow>
        <SettingRow label="Permissions" hint="If macOS blocked Capsule, allow it in Privacy & Security.">
          <div className="setting-inline settings-inline-tight">
            <button className="ghost" type="button" onClick={() => open("microphone")}>Microphone</button>
            <button className="ghost" type="button" onClick={() => open("speech")}>Speech Recognition</button>
          </div>
        </SettingRow>
        <SettingRow label="Language" hint="Dictation uses your system language when this Mac can recognize it on device, and US English otherwise. Add languages under Dictation in Keyboard settings.">
          <button className="ghost" type="button" onClick={() => open("dictation")}>Keyboard settings</button>
        </SettingRow>
      </>}
    </div>
  );
}
