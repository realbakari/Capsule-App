import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE, mixHex } from "../packages/shared/src/appearance.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const renderer = path.join(root, "apps/desktop/src/renderer/src");
const read = (file) => readFileSync(path.join(renderer, file), "utf8");
const app = read("styles.css");
const tokens = readFileSync(path.join(root, "packages/ui/src/tokens.css"), "utf8");

/** Every innermost rule: its selectors, its declarations and the at-rules around it. */
function rules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import[^;]*;/g, "");
  const found = [];
  const open = [];
  let head = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") {
      open.push({ prelude: text.slice(head, i).trim().replace(/\s+/g, " "), start: i + 1, leaf: true });
      if (open.length > 1) open.at(-2).leaf = false;
      head = i + 1;
    } else if (text[i] === "}") {
      const block = open.pop();
      if (block.leaf) found.push({
        selectors: block.prelude.split(/,(?![^(]*\))/).map((part) => part.trim()),
        body: text.slice(block.start, i),
        within: open.map((outer) => outer.prelude).join(" "),
      });
      head = i + 1;
    } else if (text[i] === ";") head = i + 1;
  }
  return found;
}

/** The last value given to a property by rules naming exactly this selector. */
function value(css, selector, property, within = "") {
  let last;
  for (const rule of rules(css)) {
    if (rule.within !== within || !rule.selectors.includes(selector)) continue;
    for (const declaration of rule.body.split(";")) {
      const at = declaration.indexOf(":");
      if (declaration.slice(0, at).trim() === property) last = declaration.slice(at + 1).trim();
    }
  }
  return last;
}

function lint(css) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "capsule-css-"));
  try {
    mkdirSync(path.join(dir, "packages/ui/src"), { recursive: true });
    mkdirSync(path.join(dir, "apps/desktop/src/renderer/src"), { recursive: true });
    writeFileSync(path.join(dir, "packages/ui/src/tokens.css"), ":root { --text-muted: #555; --focus-ring: 2px solid #555; }");
    writeFileSync(path.join(dir, "apps/desktop/src/renderer/src/styles.css"), css);
    const run = spawnSync(process.execPath, [path.join(root, "scripts/check-css-tokens.mjs"), "--root", dir], { encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    return { status: run.status, output: run.stdout + run.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("the CSS lint", () => {
  it("refuses the focus ring inside another outline, with or without a fallback", () => {
    for (const ring of ["var(--focus-ring)", "var(--focus-ring, var(--text-muted))", "var( --focus-ring , red)"]) {
      const result = lint(`.row:focus-visible { outline: 2px solid ${ring}; }`);
      expect(result.output, ring).toContain("uses --focus-ring as a colour");
      expect(result.status).toBe(1);
    }
  }, 60_000);

  it("accepts the focus ring as the whole outline", () => {
    expect(lint(".row:focus-visible { outline: var(--focus-ring); }").status).toBe(0);
  }, 60_000);
});

describe("theme-neutral feedback", () => {
  it("draws the selection and scrollbar thumbs from the text colour", () => {
    expect(value(tokens, "::selection", "background")).toContain("var(--text)");
    const thumbs = rules(tokens).filter((rule) => rule.selectors.some((selector) => selector.includes("scrollbar-thumb")) && /background:/.test(rule.body));
    expect(thumbs.length).toBeGreaterThan(0);
    for (const thumb of thumbs) expect(thumb.body).not.toMatch(/\brgba?\(|#[0-9a-f]{3}/i);
  });
});

describe("a destructive dialog button", () => {
  it("stays readable on the light footer, at rest and under the pointer", () => {
    const red = value(tokens, 'html[data-theme="light"]', "--red");
    const footer = mixHex(DEFAULT_LIGHT_PALETTE.background, "#000000", 0.06);
    for (const selector of [".dialog .actions button.danger", ".dialog .actions button.danger:hover:not(:disabled)"]) {
      const tint = Number(/^color-mix\(in srgb, var\(--red\) (\d+)%/.exec(value(app, selector, "background"))[1]) / 100;
      expect(contrastRatio(red, mixHex(footer, red, tint)), selector).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("the scrollbar thumb", () => {
  /* Drawn over the default canvas in each theme; 3:1 is what a control needs to be seen. */
  it("is visible while its scroller is hovered, and darker while dragged", () => {
    const share = (selector) => /^light-dark\(color-mix\(in srgb, var\(--text\) (\d+)%, transparent\), color-mix\(in srgb, var\(--text\) (\d+)%, transparent\)\)$/.exec(value(tokens, selector, "background")).slice(1).map((part) => Number(part) / 100);
    const hover = share("::-webkit-scrollbar-thumb:hover");
    const active = share("::-webkit-scrollbar-thumb:active");
    [DEFAULT_LIGHT_PALETTE, DEFAULT_DARK_PALETTE].forEach((palette, index) => {
      const ratio = (amount) => contrastRatio(mixHex(palette.background, palette.foreground, amount), palette.background);
      expect(ratio(hover[index])).toBeGreaterThanOrEqual(3);
      expect(ratio(active[index])).toBeGreaterThan(ratio(hover[index]));
    });
  });
});

describe("keyboard focus", () => {
  it.each([
    ["styles.css", ".installed-skill-row:focus-visible"],
    ["styles.css", ".skill-catalog-main:focus-visible"],
    ["styles.css", ".sidebar-search:has(input:focus-visible)"],
    ["styles.css", ".preview-address-input:focus-visible"],
    ["styles.css", ".file-editor-area:focus-visible"],
    ["styles.css", ".terminal-dock-rail:focus-visible"],
    ["features/channels/channels.css", ".channel-message-search:has(input:focus-visible)"],
    ["features/board/board.css", ".board-menu button:focus-visible"],
    ["features/board/board.css", ".board-dialog-list button:focus-visible"],
    ["features/conversation/stash-panel.css", ".stash-search:has(input:focus-visible)"],
  ])("%s draws the shared ring on %s", (file, selector) => {
    expect(value(read(file), selector, "outline")).toBe("var(--focus-ring)");
  });
});

describe("sidebar rows", () => {
  it("keep the focus ring inside, where the scroller cannot clip it", () => {
    for (const row of [".thread-row", ".project-row", ".project-toggle", ".thread-more", ".thread-quick-action", ".thread-pin", ".show-more", ".settings-nav button", ".list-item", ".icon-btn"]) {
      expect(value(app, `${row}:focus-visible`, "outline-offset"), row).toBe("var(--focus-offset-inset)");
    }
  });

  it("say their status at a readable size, in room for a long one", () => {
    expect(value(app, ".thread-status", "font-size")).toBe("var(--text-xs)");
    /* "Working 1h 12m" beside an agent icon measures 111px in the system font. */
    expect(Number.parseFloat(value(app, ".thread-meta", "max-width")) * 16).toBeGreaterThanOrEqual(112);
    expect(value(app, ".sidebar-search input", "font-size")).toBe("var(--text-ui)");
    expect(value(app, ".show-more", "font-size")).toBe("var(--text-xs)");
  });
});

describe("overlays and keys", () => {
  it("open menus at once and popovers almost at once", () => {
    for (const menu of [".menu-select-pop", ".action-menu"]) expect(value(app, menu, "animation"), menu).toBeUndefined();
    for (const popover of [".topbar-dropdown-menu", ".agent-model-picker", ".agent-command-popover", ".project-pulls-popover"]) {
      expect(value(app, popover, "animation"), popover).toBe("overlay-in var(--motion-instant) var(--motion-ease)");
    }
  });

  it("draw every key cap from one rule", () => {
    const caps = [".shortcut-keys kbd", ".shortcuts-row kbd", ".palette-hints kbd", ".app-tooltip kbd", ".terminal-add-to-chat kbd", ".panel-launcher-kbd"];
    const css = app + read("features/terminal/terminal.css");
    for (const cap of caps) {
      const drawn = rules(css).filter((rule) => rule.selectors.includes(cap) && /background|border|font/.test(rule.body));
      expect(drawn, cap).toHaveLength(1);
      expect(drawn[0].selectors).toEqual(expect.arrayContaining(caps));
    }
  });

  it("mark the open row and the highlighted item when the system replaces the colours", () => {
    const forced = rules(app).filter((rule) => rule.within === "@media (forced-colors: active)").flatMap((rule) => rule.selectors).join(" ");
    for (const part of [".thread-row", ".settings-nav button", "[data-highlighted", "[aria-selected", "[aria-pressed"]) expect(forced).toContain(part);
  });
});

describe("a settings row", () => {
  it("stacks when the settings column, not the window, is under 32rem", () => {
    expect(value(app, ".settings-body", "container")).toBe("settings / inline-size");
    expect(value(app, ".settings-body .setting", "grid-template-columns", "@container settings (max-width: 32rem)")).toBe("minmax(0, 1fr)");
    expect(value(app, ".settings-body .setting-control", "justify-content", "@container settings (max-width: 32rem)")).toBe("flex-start");
  });
});

describe("panels and layers", () => {
  const narrow = "@media (max-width: 1100px)";

  it("keeps the narrow panel under the titlebar, with no rail that cannot resize it", () => {
    expect(value(app, ".inspector", "top", narrow)).toBe("var(--workspace-topbar-height)");
    expect(value(app, ".inspector-rail", "display", narrow)).toBe("none");
    expect(value(app, ".app > .inspector", "height"), "a full height would push the panel past the window").toBeUndefined();
  });

  it("opens the palette above a skill's detail", () => {
    const layer = (selector) => Number(value(tokens, ":root", /var\((--z-[a-z]+)\)/.exec(value(app, selector, "z-index"))[1]));
    expect(layer(".skill-inspect-overlay")).toBeLessThan(Number(value(tokens, ":root", "--z-palette")));
  });

  it("sizes the review drawer by the panel that contains it", () => {
    expect(value(app, ".inspector", "will-change")).toContain("transform");
    expect(value(app, ".pr-review-drawer", "max-width")).toBe("calc(100% - 2.5rem)");
  });
});

describe("reduced motion", () => {
  /* A scroll call's own behavior beats the stylesheet's `scroll-behavior: auto`, so the script has to ask. */
  it("is asked about wherever a script scrolls smoothly", () => {
    const unaware = readdirSync(renderer, { recursive: true })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^testing/.test(file))
      .filter((file) => {
        const source = read(file);
        return /behavior:[^,})]*"smooth"/.test(source.replace(/matchMedia\([^)]*\)[^,}]*"smooth"/g, ""));
      });
    expect(unaware).toEqual([]);
  });
});
