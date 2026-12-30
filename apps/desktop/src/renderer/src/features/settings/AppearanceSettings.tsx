import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_DARK_PALETTE,
  DEFAULT_LIGHT_PALETTE,
  type AppearanceCodeFont,
  type AppearancePalette,
  type AppearanceTheme,
  type AppearanceUiFont,
  type CapsuleSettings,
  type ThemeSummary,
  type TranscriptSize,
  type CodeTextSize,
  TERMINAL_FONT_SIZES,
  DEFAULT_CAPSULE_SETTINGS,
  type TranscriptWidth,
} from "@capsule/shared";
import {
  resolveThemeTokens,
  BUILTIN_TOKENS,
  themeColorOver,
} from "@capsule/shared";
import { FoldedSection, SettingRow, Switch } from "./controls";
import { SettingSource } from "../customization/SettingSource";
import { BackdropCard } from "../appearance/BackdropCard";
import { ThemesCard } from "../appearance/ThemePicker";
import { formatUserError } from "../../lib/errors";
import { themeVars } from "../../lib/theme-apply";
import { useWorkspace } from "../../lib/workspace";
import { isMac } from "../../lib/keybindings";
import { saveOnEnter } from "../../lib/saved-field";

/** The token each palette colour stands for, when a theme other than the built-in is chosen. */
const COLOUR_TOKENS = { accent: "accent", background: "base", foreground: "text" } as const;
type ColourKey = keyof typeof COLOUR_TOKENS;

/**
 * With Capsule Light or Dark chosen, the palette's colours are the theme.
 * With another theme, they show that theme's colours, and a change is
 * written to `themeOverrides` for it, as a Customize layer on the theme.
 */
function useThemeColours(appearance: "light" | "dark") {
  const { config, setConfigValue } = useWorkspace();
  const state = config?.themes;
  const theme = state?.themes.find((item) => item.id === state[appearance]);
  if (!state || !theme || theme.builtin) return undefined;
  const resolved = resolveThemeTokens({ id: theme.id, name: theme.name, appearance: theme.appearance, tokens: theme.tokens }, theme.appearance);
  /* A theme may let the page show through a colour. A picker takes a solid one, so it gets what is seen. */
  const base = themeColorOver(resolved.base, BUILTIN_TOKENS[appearance].base) ?? BUILTIN_TOKENS[appearance].base;
  const over = (key: ColourKey) => themeColorOver(resolved[COLOUR_TOKENS[key]], base) ?? base;
  const own = state.overrides[theme.id] ?? {};
  const write = (next: Record<string, string>) => setConfigValue({
    key: "themeOverrides",
    value: Object.keys(next).length ? { ...state.overrides, [theme.id]: next } : Object.fromEntries(Object.entries(state.overrides).filter(([id]) => id !== theme.id)),
    scope: "user",
  });
  return {
    theme,
    colours: { background: base, accent: over("accent"), foreground: over("foreground") } as Record<ColourKey, string>,
    changes: (Object.values(COLOUR_TOKENS) as string[]).filter((token) => token in own).length,
    set: (key: ColourKey, value: string) => write({ ...own, [COLOUR_TOKENS[key]]: value }),
    reset: () => write(Object.fromEntries(Object.entries(own).filter(([token]) => !(Object.values(COLOUR_TOKENS) as string[]).includes(token)))),
  };
}

export type ThemeColours = NonNullable<ReturnType<typeof useThemeColours>>;

/** How far one appearance is from its defaults, for the folded row. Fonts have rows of their own. */
function changesLabel(palette: AppearancePalette, defaults: AppearancePalette, theme: ThemeColours | undefined): string {
  const own = (["translucentSidebar", "contrast"] as const).filter((key) => palette[key] !== defaults[key]).length;
  const colours = theme ? theme.changes
    : (Object.keys(COLOUR_TOKENS) as ColourKey[]).filter((key) => palette[key].toUpperCase() !== defaults[key].toUpperCase()).length;
  const changes = own + colours;
  return changes === 0 ? "default" : `${changes} ${changes === 1 ? "change" : "changes"}`;
}

const THEMES: Array<{ id: AppearanceTheme; label: string }> = [
  { id: "system", label: "System" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
];
const UI_FONTS: Array<{ id: AppearanceUiFont; label: string }> = [
  { id: "system", label: "System" },
  { id: "rounded", label: "Rounded" },
  { id: "serif", label: "Serif" },
];
const CODE_FONTS: Array<{ id: AppearanceCodeFont; label: string }> = [
  { id: "sf-mono", label: "SF Mono" },
  { id: "menlo", label: "Menlo" },
  { id: "jetbrains", label: "JetBrains Mono" },
];
const TRANSCRIPT_SIZES: Array<{ id: TranscriptSize; label: string }> = [
  { id: "s", label: "Small · 13 px" },
  { id: "m", label: "Default · 14 px" },
  { id: "l", label: "Large · 16 px" },
];
const CODE_TEXT_SIZES: Array<{ id: CodeTextSize; label: string }> = [
  { id: "s", label: "Small" },
  { id: "m", label: "Default" },
  { id: "l", label: "Large" },
];
const TRANSCRIPT_WIDTHS: Array<{ id: TranscriptWidth; label: string }> = [
  { id: "narrow", label: "Narrow" },
  { id: "standard", label: "Default" },
  { id: "wide", label: "Wide" },
];

export function AppearanceSettings({
  settings,
  onPatch,
}: {
  settings: CapsuleSettings;
  onPatch: (next: Partial<CapsuleSettings>) => void;
}) {
  const light = settings.appearanceLight;
  const dark = settings.appearanceDark;
  const lightTheme = useThemeColours("light");
  const darkTheme = useThemeColours("dark");
  const themes = useWorkspace().config?.themes;
  const chosen = (appearance: "light" | "dark") => themes?.themes.find((item) => item.id === themes[appearance]);

  return (
    <div className="appearance-page">
      <ThemesCard>
        <div className="theme-picker" role="radiogroup" aria-label="Theme">
          {THEMES.map((item) => (
            <ThemeCard
              key={item.id}
              id={item.id}
              label={item.label}
              selected={settings.appearanceTheme === item.id}
              light={light}
              dark={dark}
              lightTheme={chosen("light")}
              darkTheme={chosen("dark")}
              onSelect={() => onPatch({ appearanceTheme: item.id })}
            />
          ))}
        </div>
      </ThemesCard>
      <BackdropCard />
      <div className="card">
        <h3>Text and layout</h3>
        <SettingRow
          label="Text size" setting="transcriptSize"
          hint="Size of the text in conversations."
        >
          <select
            className="field-select"
            aria-label="Text size"
            value={settings.transcriptSize}
            onChange={(event) =>
              onPatch({ transcriptSize: event.target.value as TranscriptSize })
            }
          >
            {TRANSCRIPT_SIZES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow
          label="Code text size" setting="codeTextSize"
          hint="Code blocks in replies, diffs and file previews."
        >
          <select
            className="field-select"
            aria-label="Code text size"
            value={settings.codeTextSize}
            onChange={(event) => onPatch({ codeTextSize: event.target.value as CodeTextSize })}
          >
            {CODE_TEXT_SIZES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </SettingRow>
        <SettingRow
          label="Terminal font size" setting="terminalFontSize"
          hint="Open terminals change at once."
        >
          <select
            className="field-select"
            aria-label="Terminal font size"
            value={settings.terminalFontSize}
            onChange={(event) => onPatch({ terminalFontSize: Number(event.target.value) })}
          >
            {TERMINAL_FONT_SIZES.map((size) => (
              <option key={size} value={size}>{size === DEFAULT_CAPSULE_SETTINGS.terminalFontSize ? `Default · ${size} px` : `${size} px`}</option>
            ))}
          </select>
        </SettingRow>
        <div className="setting setting-stacked appearance-sample" aria-hidden="true">
          <div className="appearance-sample-label">Preview</div>
          <div className="appearance-sample-bubble">
            <code>export function formatDate(date: Date): string</code>
            <p>Formats a date for the activity list, in the reader’s own locale.</p>
          </div>
        </div>
        {isMac() && <SettingRow label="Option as Meta in the terminal" setting="terminalOptionKey" hint="Shell and editor shortcuts such as ⌥F and ⌥B work. Option then no longer types characters like å.">
          <Switch label="Option as Meta in the terminal" checked={settings.terminalOptionKey} onChange={(terminalOptionKey) => onPatch({ terminalOptionKey })} />
        </SettingRow>}
        <SettingRow
          label="Conversation width" setting="transcriptWidth"
          hint="How wide messages and the composer can grow on large screens."
        >
          <select
            className="field-select"
            aria-label="Conversation width"
            value={settings.transcriptWidth}
            onChange={(event) =>
              onPatch({ transcriptWidth: event.target.value as TranscriptWidth })
            }
          >
            {TRANSCRIPT_WIDTHS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow label="Time format" setting="timeFormat" hint="How message times are written.">
          <select
            className="field-select"
            aria-label="Time format"
            value={settings.timeFormat}
            onChange={(event) => onPatch({ timeFormat: event.target.value as CapsuleSettings["timeFormat"] })}
          >
            <option value="system">System default</option>
            <option value="12h">12-hour</option>
            <option value="24h">24-hour</option>
          </select>
        </SettingRow>
        <SettingRow label="Tool calls" setting="toolCallDisplay" hint="Whether the commands, edits and searches in a turn start folded to one line or listed in full.">
          <select
            className="field-select"
            aria-label="Tool calls"
            value={settings.toolCallDisplay}
            onChange={(event) => onPatch({ toolCallDisplay: event.target.value as CapsuleSettings["toolCallDisplay"] })}
          >
            <option value="compact">Folded to one line</option>
            <option value="expanded">Listed in full</option>
          </select>
        </SettingRow>
        <SettingRow label="Read replies to a screen reader" setting="announceReplies" hint="VoiceOver hears each finished reply in the open conversation. Otherwise it hears only that the reply finished.">
          <Switch label="Read replies to a screen reader" checked={settings.announceReplies} onChange={(announceReplies) => onPatch({ announceReplies })} />
        </SettingRow>
        <InterfaceFontRow light={light} dark={dark} onPatch={onPatch} />
        <CodeFontRow settings={settings} light={light} dark={dark} onPatch={onPatch} />
      </div>
      <FoldedSection title="Customize colours" summary={`Light: ${changesLabel(light, DEFAULT_LIGHT_PALETTE, lightTheme)} · Dark: ${changesLabel(dark, DEFAULT_DARK_PALETTE, darkTheme)}`} sections>
        <PaletteEditor
          title="Light theme"
          hint="Used when Theme is Light, or when System follows a light Mac."
          palette={light}
          kind="light"
          theme={lightTheme}
          onChange={(appearanceLight) => onPatch({ appearanceLight })}
        />
        <PaletteEditor
          title="Dark theme"
          hint="Used when Theme is Dark, or when System follows a dark Mac."
          palette={dark}
          kind="dark"
          theme={darkTheme}
          onChange={(appearanceDark) => onPatch({ appearanceDark })}
        />
      </FoldedSection>
    </div>
  );
}

/** One interface font for both themes. Each palette keeps its own value, so older files still read. */
function InterfaceFontRow({ light, dark, onPatch }: {
  light: AppearancePalette;
  dark: AppearancePalette;
  onPatch: (next: Partial<CapsuleSettings>) => void;
}) {
  const differs = light.uiFont !== dark.uiFont;
  return (
    <SettingRow label="Interface font" hint="For everything except code, in both themes.">
      <select
        className="field-select"
        aria-label="Interface font"
        value={differs ? "differs" : light.uiFont}
        onChange={(event) => {
          const uiFont = event.target.value as AppearanceUiFont;
          onPatch({ appearanceLight: { ...light, uiFont }, appearanceDark: { ...dark, uiFont } });
        }}
      >
        {differs && <option value="differs" disabled>Different in each theme</option>}
        {UI_FONTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </SettingRow>
  );
}

/**
 * One font for code and the terminal in both themes. A built-in choice is
 * kept in each palette; a name of your own goes ahead of them.
 */
function CodeFontRow({ settings, light, dark, onPatch }: {
  settings: CapsuleSettings;
  light: AppearancePalette;
  dark: AppearancePalette;
  onPatch: (next: Partial<CapsuleSettings>) => void;
}) {
  const saved = settings.customCodeFont ?? "";
  const [naming, setNaming] = useState(false);
  const custom = naming || Boolean(saved);
  const differs = light.codeFont !== dark.codeFont;
  return (
    <SettingRow label="Code font" setting="customCodeFont" hint="For code and the terminal, in both themes. Choose Another font to name one installed on this computer.">
      <div className="setting-stack">
        <select
          className="field-select"
          aria-label="Code font"
          value={custom ? "custom" : differs ? "differs" : light.codeFont}
          onChange={(event) => {
            if (event.target.value === "custom") { setNaming(true); return; }
            const codeFont = event.target.value as AppearanceCodeFont;
            setNaming(false);
            onPatch({ appearanceLight: { ...light, codeFont }, appearanceDark: { ...dark, codeFont }, customCodeFont: "" });
          }}
        >
          {differs && !custom && <option value="differs" disabled>Different in each theme</option>}
          {CODE_FONTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          <option value="custom">Another font…</option>
        </select>
        {custom && (
          <input
            className="field-select"
            aria-label="Code font name"
            key={saved}
            defaultValue={saved}
            placeholder="e.g. Iosevka"
            spellCheck={false}
            autoFocus={naming}
            onBlur={(event) => {
              const next = event.target.value.trim();
              setNaming(false);
              if (next !== saved) onPatch({ customCodeFont: next });
            }}
            onKeyDown={saveOnEnter}
          />
        )}
      </div>
    </SettingRow>
  );
}

function ThemeCard({
  id,
  label,
  selected,
  light,
  dark,
  lightTheme,
  darkTheme,
  onSelect,
}: {
  id: AppearanceTheme;
  label: string;
  selected: boolean;
  light: AppearancePalette;
  dark: AppearancePalette;
  lightTheme?: ThemeSummary;
  darkTheme?: ThemeSummary;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`theme-card ${selected ? "active" : ""}`}
      onClick={onSelect}
    >
      <span className="theme-card-stage" data-kind={id === "system" ? "split" : id}>
        {id === "system" ? (
          <>
            <MiniChrome palette={light} theme={lightTheme} />
            <MiniChrome palette={dark} theme={darkTheme} />
          </>
        ) : (
          <MiniChrome palette={id === "light" ? light : dark} theme={id === "light" ? lightTheme : darkTheme} />
        )}
      </span>
      <span>{label}</span>
    </button>
  );
}

function MiniChrome({ palette, theme }: { palette: AppearancePalette; theme?: ThemeSummary }) {
  const vars = themeVars(palette, theme);
  return (
    <span
      className="theme-mini"
      style={{
        background: vars["--bg"],
        color: vars["--text"],
        ["--preview-accent" as string]: vars["--accent"] ?? palette.accent,
      }}
    >
      <span className="theme-mini-sidebar" style={{ background: vars["--bg-sidebar"] }} />
      <span className="theme-mini-body">
        <span className="theme-mini-line" />
        <span className="theme-mini-line short" />
        <span className="theme-mini-accent" />
      </span>
    </span>
  );
}

/**
 * A control that is dragged. It follows the hand at once and saves when the
 * hand pauses, so one drag is one save rather than a hundred file writes.
 */
function useSettled<T>(saved: T, save: (value: T) => void): [T, (value: T) => void] {
  const [value, setValue] = useState(saved);
  const pending = useRef<{ value: T; timer: number } | undefined>(undefined);
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => { if (!pending.current) setValue(saved); }, [saved]);
  const flush = () => {
    const waiting = pending.current;
    if (!waiting) return;
    window.clearTimeout(waiting.timer);
    pending.current = undefined;
    latest.current(waiting.value);
  };
  useEffect(() => () => flush(), []);
  return [value, (next) => {
    setValue(next);
    window.clearTimeout(pending.current?.timer);
    pending.current = { value: next, timer: window.setTimeout(flush, 160) };
  }];
}

function PaletteEditor({
  title,
  hint,
  palette,
  kind,
  theme,
  onChange,
}: {
  title: string;
  hint: string;
  palette: AppearancePalette;
  kind: "light" | "dark";
  theme?: ThemeColours;
  onChange: (next: AppearancePalette) => void;
}) {
  const [error, setError] = useState<string>();
  function set<K extends keyof AppearancePalette>(key: K, value: AppearancePalette[K]) {
    onChange({ ...palette, [key]: value });
  }
  const [contrast, setContrast] = useSettled(palette.contrast, (value) => set("contrast", value));
  const colour = (key: ColourKey) => theme ? theme.colours[key] : palette[key];
  const setColour = (key: ColourKey, value: string) => {
    if (!theme) {
      set(key, value);
      return;
    }
    setError(undefined);
    void theme.set(key, value).catch((reason: unknown) => setError(formatUserError(reason)));
  };
  return (
    <div className="card appearance-editor" data-kind={kind}>
      <div className="appearance-editor-head">
        <div>
          <h3>{theme ? `${title} · ${theme.theme.name}` : title}</h3>
          <p className="muted">{theme ? `The colours below customize ${theme.theme.name}. Contrast and the sidebar apply to every theme.` : hint}</p>
          {theme && theme.changes > 0 && (
            <button type="button" className="ghost palette-reset" onClick={() => void theme.reset().catch((reason: unknown) => setError(formatUserError(reason)))}>
              Use {theme.theme.name}'s own colours
            </button>
          )}
          {error && <p className="theme-message is-error" role="alert">{error}</p>}
        </div>
        <div
          className="appearance-aa"
          style={{ background: colour("background"), color: colour("foreground"), borderColor: colour("accent") }}
        >
          Aa
        </div>
      </div>
      <ColorField
        label="Accent"
        kind={kind}
        value={colour("accent")}
        onChange={(accent) => setColour("accent", accent)}
      />
      <ColorField
        label="Background"
        kind={kind}
        value={colour("background")}
        onChange={(background) => setColour("background", background)}
      />
      <ColorField
        label="Foreground"
        kind={kind}
        value={colour("foreground")}
        onChange={(foreground) => setColour("foreground", foreground)}
      />
      <SettingRow label="Translucent sidebar" hint="Let the desktop show through the sidebar.">
        <Switch
          checked={palette.translucentSidebar}
          label={`${kind === "light" ? "Light" : "Dark"} translucent sidebar`}
          onChange={(on) => set("translucentSidebar", on)}
        />
      </SettingRow>
      <SettingRow label="Contrast" hint="How strongly the sidebar and panels stand apart from the page.">
        <div className="setting-control contrast-control">
          <span className="mono">{contrast}</span>
          <input
            type="range"
            min={0}
            max={100}
            value={contrast}
            aria-label={`${kind} contrast`}
            onChange={(event) => setContrast(Number(event.target.value))}
          />
        </div>
      </SettingRow>
    </div>
  );
}

function ColorField({
  label,
  kind,
  value,
  onChange,
}: {
  label: string;
  kind: "light" | "dark";
  value: string;
  onChange: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const [picked, pick] = useSettled(value, onChange);
  const name = `${kind === "light" ? "Light" : "Dark"} ${label.toLowerCase()}`;
  /* Only a changed, complete colour is saved. Anything else goes back to what is in use. */
  const commit = () => {
    const hex = /^#?([0-9a-f]{6})$/i.exec(draft.trim())?.[1]?.toUpperCase();
    if (hex && `#${hex}` !== value.toUpperCase()) onChange(`#${hex}`);
    else setDraft(value);
  };
  return (
    <label className="setting color-field">
      <div className="setting-copy">
        <div><span className="setting-label">{label}</span></div>
      </div>
      <div className="setting-control color-control">
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(picked) ? picked : "#F3F3EE"}
          aria-label={name}
          onChange={(event) => {
            setDraft(event.target.value.toUpperCase());
            pick(event.target.value.toUpperCase());
          }}
        />
        <input
          className="mono color-hex"
          aria-label={`${name} hex`}
          data-color-field={label}
          value={draft}
          spellCheck={false}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            }
          }}
        />
      </div>
    </label>
  );
}
