/**
 * Where the window was last time.
 *
 * Capsule opened a fresh 1280x820 window on every launch, so anyone who works
 * in a bigger window watched the app open small and then resized it — or
 * watched macOS resize it for them, which reads as the app opening twice.
 */
export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState extends WindowBounds {
  maximized: boolean;
  fullScreen?: boolean;
  /** How large everything is drawn. Left out at 100%. */
  zoom?: number;
  /**
   * The colour the app paints, as the renderer last resolved it. The window's
   * own background is drawn before any stylesheet or setting has loaded, and
   * the app's palette is a user setting — so without remembering it, every
   * launch showed the token default and then jumped to the real one.
   */
  background?: string;
}

export interface DisplayArea {
  /** The work area, so a restored window clears the menu bar and the Dock. */
  workArea: WindowBounds;
}

export const DEFAULT_WINDOW_SIZE = { width: 1280, height: 820 };
/** Half of a small laptop's screen, so Capsule can sit beside an editor. */
export const MIN_WINDOW_SIZE = { width: 640, height: 480 };
/** How much of the window has to land on a display for it to be reachable. */
const MIN_VISIBLE = 80;

/** The sizes View, Zoom In and Zoom Out move through. */
export const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5] as const;
export type ZoomDirection = "in" | "out" | "reset";

export function stepZoom(current: number, direction: ZoomDirection): number {
  if (direction === "reset") return 1;
  return (direction === "in"
    ? ZOOM_STEPS.find((step) => step > current)
    : ZOOM_STEPS.filter((step) => step < current).at(-1)) ?? current;
}

/**
 * macOS draws the window buttons at one size whatever the zoom. Only their
 * height moves, to stay in the middle of a titlebar that grows and shrinks;
 * the stylesheet keeps the same width clear beside them.
 */
export function trafficLightPosition(zoom: number): { x: number; y: number } {
  return { x: 16, y: Math.round(26 * zoom - 8) };
}

/** A point in the page as a point in the window, which does not zoom. */
export function popupPoint(point: { x?: unknown; y?: unknown }, zoom: number): { x?: number; y?: number } {
  const scaled = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.round(value * zoom) : undefined;
  return { x: scaled(point.x), y: scaled(point.y) };
}

/** Only a plain hex colour: this value is handed straight to Electron. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value);
}

function overlap(a: WindowBounds, b: WindowBounds): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** Reads a saved state, rejecting anything that is not a usable rectangle. */
export function parseWindowState(raw: unknown): WindowState | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Partial<WindowState>;
  const numbers = [value.x, value.y, value.width, value.height];
  if (!numbers.every((entry) => typeof entry === "number" && Number.isFinite(entry))) {
    return undefined;
  }
  if ((value.width ?? 0) < MIN_WINDOW_SIZE.width || (value.height ?? 0) < MIN_WINDOW_SIZE.height) return undefined;
  return {
    x: Math.round(value.x!),
    y: Math.round(value.y!),
    width: Math.round(value.width!),
    height: Math.round(value.height!),
    maximized: value.maximized === true,
    ...(value.fullScreen === true ? { fullScreen: true } : {}),
    ...(value.zoom !== 1 && ZOOM_STEPS.some((step) => step === value.zoom) ? { zoom: value.zoom } : {}),
    ...(isHexColor(value.background) ? { background: value.background } : {}),
  };
}

/**
 * The bounds to open with. A window saved on a monitor that is no longer
 * attached would otherwise open where nobody can see it, so it comes back to
 * the primary display at the size it had, or as much of it as fits.
 */
export function restoreWindowBounds(
  state: WindowState | undefined,
  displays: readonly DisplayArea[],
): WindowBounds | undefined {
  if (!state || displays.length === 0) return undefined;
  const bounds: WindowBounds = {
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
  };
  const on = displays.map(({ workArea }) => ({ workArea, seen: overlap(bounds, workArea) })).sort((a, b) => b.seen - a.seen)[0]!;
  if (on.seen >= MIN_VISIBLE * MIN_VISIBLE) {
    // Saved on a larger display: brought down to this one, or its edges and corners could not be reached.
    const { x, y, width, height } = on.workArea;
    return {
      ...(bounds.width > width ? { x, width } : { x: bounds.x, width: bounds.width }),
      ...(bounds.height > height ? { y, height } : { y: bounds.y, height: bounds.height }),
    };
  }

  const primary = displays[0]!.workArea;
  const width = Math.min(bounds.width, primary.width);
  const height = Math.min(bounds.height, primary.height);
  return {
    width,
    height,
    x: Math.round(primary.x + (primary.width - width) / 2),
    y: Math.round(primary.y + (primary.height - height) / 2),
  };
}
