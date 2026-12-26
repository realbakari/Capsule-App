import { useState } from "react";
import type { CapsuleSettings } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { formatProjectRoot } from "../../lib/paths";
import { SettingRow } from "./controls";

export function WorktreeStorage({ settings, chooseFolder, save, editable }: {
  settings: CapsuleSettings;
  chooseFolder: () => Promise<string | undefined>;
  save: (patch: Partial<CapsuleSettings>) => Promise<unknown>;
  editable: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function change(reset: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      const directory = reset ? "" : await chooseFolder();
      if (directory !== undefined) await save({ worktreesDirectory: directory });
    } catch (caught) {
      setError(formatUserError(caught));
    } finally { setBusy(false); }
  }
  const hint = <>
    New worktrees go to {settings.worktreesDirectory ? <code title={settings.worktreesDirectory}>{formatProjectRoot(settings.worktreesDirectory, { home: window.capsule?.homeDir })}</code> : "Capsule's own folder"}. Conversations you already have stay where they are.
    {!editable && " Change this in Capsule on the host computer."}
  </>;
  return <div className="card">
    <h3>Worktrees</h3>
    <SettingRow label="Worktree location" setting="worktreesDirectory" hint={hint}>
      <button type="button" className="ghost" disabled={busy || !editable} onClick={() => void change(false)}>Choose folder</button>
      {settings.worktreesDirectory && <button type="button" className="ghost" disabled={busy || !editable} onClick={() => void change(true)}>Use default</button>}
    </SettingRow>
    {error && <p className="commands-card-error" role="alert">{error}</p>}
  </div>;
}
