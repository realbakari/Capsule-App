import { describe, expect, it } from "vitest";
import {
  appearanceCssVars,
  DEFAULT_DARK_PALETTE,
  DEFAULT_LIGHT_PALETTE,
  relativeLuminance,
  clampContrast,
  inkOn,
  isDarkColor,
  mixHex,
  normalizeAppearancePalette,
  normalizeHexColor,
} from "./appearance.js";

describe("appearance palettes", () => {
  it("normalizes hex colors and contrast", () => {
    expect(normalizeHexColor("339cff", "#000000")).toBe("#339CFF");
    expect(normalizeHexColor("nope", "#181818")).toBe("#181818");
    expect(clampContrast(142)).toBe(100);
    expect(clampContrast(-4)).toBe(0);
  });

  it("mixes colors and picks readable ink", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(isDarkColor("#181818")).toBe(true);
    expect(inkOn("#F3F3EE")).toBe("#111111");
    expect(inkOn("#1A1C1F")).toBe("#FFFFFF");
    expect(inkOn("#FFFFFF")).toBe("#111111");
  });

  it("emits CSS variables for a dark palette", () => {
    const vars = appearanceCssVars(
      normalizeAppearancePalette(
        {
          accent: "#F3F3EE",
          background: "#181818",
          foreground: "#FFFFFF",
          contrast: 45,
          translucentSidebar: true,
        },
        {
          accent: "#F3F3EE",
          background: "#181818",
          foreground: "#FFFFFF",
          contrast: 45,
          translucentSidebar: true,
          uiFont: "system",
          codeFont: "sf-mono",
        },
      ),
    );
    expect(vars["--accent"]).toBe("#F3F3EE");
    expect(vars["--bg"]).toBe("#181818");
    expect(vars["--text"]).toBe("#FFFFFF");
    expect(vars["--sidebar-filter"]).toContain("blur");
    expect(vars["--bg-active"]).not.toBe(vars["--bg-hover"]);
  });
});

describe("an accent that matches the background", () => {
  it("draws with the text colour instead, so switches and focus rings stay visible", () => {
    const light = appearanceCssVars({ background: "#F4F4F1", foreground: "#161614", accent: "#FFFFFF" });
    expect(light["--accent"]).toBe("#161614");
    expect(light["--ring"]).toBe("#161614");
    expect(light["--accent-fg"]).toBe("#FFFFFF");
  });

  it("keeps an accent that stands out", () => {
    const dark = appearanceCssVars({ background: "#0A0A0A", foreground: "#F2F2F2", accent: "#F3F3EE" });
    expect(dark["--accent"]).toBe("#F3F3EE");
  });
});

describe("the default colours", () => {
  it("moves an unchanged earlier default on, and leaves a chosen palette alone", () => {
    const old = { accent: "#F3F3EE", background: "#0A0A0A", foreground: "#F5F5F5", contrast: 60 };
    expect(normalizeAppearancePalette(old, DEFAULT_DARK_PALETTE)).toMatchObject({ background: DEFAULT_DARK_PALETTE.background, foreground: DEFAULT_DARK_PALETTE.foreground, contrast: 60 });
    expect(normalizeAppearancePalette({ ...old, foreground: "#FFFFFF" }, DEFAULT_DARK_PALETTE)).toMatchObject({ background: "#0A0A0A", foreground: "#FFFFFF" });
  });
  it("raises a card above an off-white canvas, and keeps it visible on pure white", () => {
    const light = appearanceCssVars(DEFAULT_LIGHT_PALETTE);
    expect(relativeLuminance(light["--bg-elevated"]!)).toBeGreaterThan(relativeLuminance(light["--bg"]!));
    const white = appearanceCssVars({ ...DEFAULT_LIGHT_PALETTE, background: "#FFFFFF" });
    expect(relativeLuminance(white["--bg-elevated"]!)).toBeLessThan(1);
  });
});

it("draws a theme's own colours even when they match an earlier default", () => {
  const vars = appearanceCssVars({ ...DEFAULT_LIGHT_PALETTE, background: "#FFFFFF", foreground: "#1A1C1F" });
  expect(vars["--bg"]).toBe("#FFFFFF");
  expect(vars["--text"]).toBe("#1A1C1F");
  expect(relativeLuminance(vars["--bg-sidebar"]!)).toBeGreaterThan(0.45);
});
