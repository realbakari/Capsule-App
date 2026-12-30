import { describe, expect, it } from "vitest";

import { isHexColor, parseWindowState, popupPoint, restoreWindowBounds, stepZoom, trafficLightPosition, ZOOM_STEPS } from "./window-state.js";

const laptop = { workArea: { x: 0, y: 25, width: 1512, height: 945 } };
const external = { workArea: { x: 1512, y: 0, width: 2560, height: 1415 } };

describe("parseWindowState", () => {
  it("reads a saved window", () => {
    expect(parseWindowState({ x: 10, y: 20, width: 1400, height: 900, maximized: true })).toEqual({
      x: 10,
      y: 20,
      width: 1400,
      height: 900,
      maximized: true,
    });
  });

  it("refuses anything that is not a window", () => {
    expect(parseWindowState({ x: 0, y: 0, width: 700, height: 500, maximized: false, fullScreen: true })).toMatchObject({ width: 700, fullScreen: true });
    expect(parseWindowState(undefined)).toBeUndefined();
    expect(parseWindowState({ x: 0, y: 0, width: "wide", height: 900 })).toBeUndefined();
    // Smaller than the window's own minimum: restoring it would fight the
    // constraint and land somewhere nobody chose.
    expect(parseWindowState({ x: 0, y: 0, width: 400, height: 300 })).toBeUndefined();
  });
});

describe("isHexColor", () => {
  it("takes a plain hex colour and nothing else", () => {
    expect(isHexColor("#181818")).toBe(true);
    expect(isHexColor("#FFF")).toBe(false);
    expect(isHexColor("rgb(0 0 0)")).toBe(false);
    expect(isHexColor(undefined)).toBe(false);
  });
});

describe("keeps the painted background", () => {
  it("round-trips a colour the renderer resolved", () => {
    expect(
      parseWindowState({ x: 0, y: 0, width: 1400, height: 900, background: "#181818" })?.background,
    ).toBe("#181818");
  });

  it("drops anything that is not one", () => {
    expect(
      parseWindowState({ x: 0, y: 0, width: 1400, height: 900, background: "javascript:x" })
        ?.background,
    ).toBeUndefined();
  });
});

describe("restoreWindowBounds", () => {
  it("gives back the saved frame when it still lands on a display", () => {
    const saved = parseWindowState({ x: 1600, y: 100, width: 1800, height: 1000 });
    expect(restoreWindowBounds(saved, [laptop, external])).toEqual({
      x: 1600,
      y: 100,
      width: 1800,
      height: 1000,
    });
  });

  it("fits a window that still shows but was saved on a larger display", () => {
    const saved = parseWindowState({ x: 100, y: 60, width: 2400, height: 900 });
    expect(restoreWindowBounds(saved, [laptop])).toEqual({ x: 0, y: 60, width: 1512, height: 900 });
  });

  it("brings a window back when its monitor is gone", () => {
    // Saved on the external display, opened with only the laptop attached.
    const saved = parseWindowState({ x: 2400, y: 300, width: 1800, height: 1000 });
    expect(restoreWindowBounds(saved, [laptop])).toEqual({
      x: 0,
      y: 25,
      width: 1512,
      height: 945,
    });
  });

  it("has nothing to say without a saved window", () => {
    expect(restoreWindowBounds(undefined, [laptop])).toBeUndefined();
  });
});

describe("window zoom", () => {
  const saved = { x: 0, y: 0, width: 1400, height: 900 };

  it("steps through the sizes and stops at each end", () => {
    const up = ZOOM_STEPS.map((zoom) => stepZoom(zoom, "in"));
    expect(up).toEqual([0.9, 1, 1.1, 1.25, 1.5, 1.5]);
    expect(ZOOM_STEPS.map((zoom) => stepZoom(zoom, "out"))).toEqual([0.8, 0.8, 0.9, 1, 1.1, 1.25]);
    expect(stepZoom(1.5, "reset")).toBe(1);
  });

  it("comes back with the window, and ignores a size Capsule does not offer", () => {
    expect(parseWindowState({ ...saved, zoom: 1.25 })?.zoom).toBe(1.25);
    for (const zoom of [1, 0, 9, "1.25", null]) expect(parseWindowState({ ...saved, zoom })).not.toHaveProperty("zoom");
  });

  it("keeps the window buttons centred in the titlebar at every size", () => {
    expect(trafficLightPosition(1)).toEqual({ x: 16, y: 18 });
    for (const zoom of ZOOM_STEPS) {
      const { x, y } = trafficLightPosition(zoom);
      expect(x).toBe(16);
      expect(Math.abs(y + 8 - (52 * zoom) / 2)).toBeLessThanOrEqual(0.5);
    }
  });

  it("opens a menu where the pointer is, not where it would be at 100%", () => {
    expect(popupPoint({ x: 100, y: 41 }, 1.25)).toEqual({ x: 125, y: 51 });
    expect(popupPoint({ x: undefined, y: "a" }, 1.25)).toEqual({ x: undefined, y: undefined });
  });
});
