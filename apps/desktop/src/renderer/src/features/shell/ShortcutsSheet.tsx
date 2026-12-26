import { useEffect, useRef, useState } from "react";
import { parseChordSequence, takenByMenu } from "@capsule/shared";
import { CONTEXT_LABELS, actionLabel, fixedShortcuts, isMac, registryRows, sequenceSymbols } from "../../lib/keybindings";
import { topModal, useModalFocus } from "../../lib/modal-focus";
import { SHOW_SHORTCUTS_EVENT } from "../../lib/shortcuts-event";
import { useWorkspace } from "../../lib/workspace";
import { XIcon } from "./icons";

/**
 * Every keyboard shortcut on one sheet (⌘/), including the ones the user has
 * rebound, so the keys can be learned without opening Settings.
 */
export function ShortcutsSheet() {
  const { keyBindings, commands, setView, setSettingsTab } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const card = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useModalFocus(card, open, close, "[data-autofocus]");
  /* An open modal keeps the workspace's shortcuts out; the one that opened this sheet still closes it. */
  useEffect(() => {
    const modal = open ? topModal() : undefined;
    if (modal) modal.toggle = "show-shortcuts";
  }, [open]);
  useEffect(() => {
    const show = () => { setQuery(""); setOpen((current) => !current); };
    window.addEventListener(SHOW_SHORTCUTS_EVENT, show);
    return () => window.removeEventListener(SHOW_SHORTCUTS_EVENT, show);
  }, []);
  if (!open) return null;
  const mac = isMac();
  const where = (context: string) => (context === "global" ? "" : ` (${CONTEXT_LABELS[context as keyof typeof CONTEXT_LABELS]})`);
  const rows: Array<{ id: string; label: string; group: string; keys: string[][] }> = [
    ...registryRows(keyBindings).flatMap(({ command, bindings }) => {
      if (command.menuOwned) {
        const parsed = parseChordSequence(command.keys);
        return parsed.ok ? [{ id: command.id, label: command.label, group: command.group, keys: sequenceSymbols(parsed.sequence) }] : [];
      }
      return bindings.filter((binding) => !takenByMenu(binding.sequence, mac)).map((binding, index) => ({ id: `${command.id}-${index}`, label: `${command.label}${where(binding.context)}`, group: command.group, keys: sequenceSymbols(binding.sequence) }));
    }),
    ...keyBindings
      .filter((binding) => binding.action.includes(":") && !takenByMenu(binding.sequence, mac))
      .map((binding, index) => ({ id: `custom-${index}`, label: `${actionLabel(binding.action, commands?.list?.commands)}${where(binding.context)}`, group: "Yours", keys: sequenceSymbols(binding.sequence) })),
    ...fixedShortcuts(mac).map((row) => ({ id: row.label, label: row.label, group: "Always the same", keys: sequenceSymbols(row.sequence, mac) })),
  ];
  const needle = query.trim().toLowerCase();
  const found = needle ? rows.filter((row) => `${row.label} ${row.keys.flat().join(" ")} ${row.keys.flat().join("")}`.toLowerCase().includes(needle)) : rows;
  const groups = [...new Set(found.map((row) => row.group))];
  return (
    <div className="palette-backdrop center" onClick={close}>
      <div className="dialog shortcuts-sheet" ref={card} role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" onClick={(event) => event.stopPropagation()}>
        <header className="shortcuts-sheet-head">
          <h3 id="shortcuts-title">Keyboard shortcuts</h3>
          <button type="button" className="icon-btn" title="Close (Esc)" aria-label="Close" onClick={close}><XIcon size={14} /></button>
        </header>
        <input className="shortcuts-filter" type="text" data-autofocus aria-label="Find a shortcut" placeholder="Find a shortcut" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="shortcuts-list" tabIndex={-1}>
          {groups.map((group) => (
            <section key={group} aria-label={group}>
              <h4>{group}</h4>
              <dl>
                {found.filter((row) => row.group === group).map((row) => (
                  <div key={row.id} className="shortcuts-row">
                    <dt title={row.label}>{row.label}</dt>
                    <dd>{row.keys.map((chord, index) => (
                      <span key={index} className="shortcut-chord">{chord.map((key, at) => <kbd key={at}>{key}</kbd>)}</span>
                    ))}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          {found.length === 0 && <p role="status">No shortcut matches “{query.trim()}”.</p>}
        </div>
        <footer className="shortcuts-sheet-foot">
          <button type="button" className="chip" onClick={() => { close(); setSettingsTab("shortcuts"); setView("settings"); }}>Change shortcuts in Settings</button>
        </footer>
      </div>
    </div>
  );
}
