import type { WebContents } from "electron";
import { browserAppearance, browserDevice, type BrowserAppearance, type BrowserDeviceId } from "@capsule/shared";

/*
 * What size and theme a page is shown at. The theme has no setting of its own
 * in Electron, only over the debugger, and it lasts as long as the attachment
 * does. So a page that is not on the system's theme keeps one, and a key press
 * shares it.
 */

export interface PageView { device: BrowserDeviceId; appearance: BrowserAppearance }

const views = new WeakMap<WebContents, PageView>();
const held = new WeakSet<WebContents>();

export const pageView = (contents: WebContents): PageView => views.get(contents) ?? { device: "responsive", appearance: "system" };
export const holdsDebugger = (contents: WebContents): boolean => held.has(contents);

/** Responsive turns emulation off; every other device fixes the page size, pixel ratio and screen mode. */
export function emulateDevice(contents: WebContents, id: unknown): void {
  const device = browserDevice(id);
  if (!device) throw new Error("Choose Responsive, iPhone, iPad or Desktop.");
  if (!device.width || !device.height) contents.disableDeviceEmulation();
  else {
    contents.enableDeviceEmulation({
      screenPosition: device.mobile ? "mobile" : "desktop",
      screenSize: { width: device.width, height: device.height },
      viewPosition: { x: 0, y: 0 },
      viewSize: { width: device.width, height: device.height },
      deviceScaleFactor: device.scale ?? 0,
      scale: 1,
    });
  }
  views.set(contents, { ...pageView(contents), device: device.id });
}

export async function emulateAppearance(contents: WebContents, value: unknown): Promise<void> {
  const appearance = browserAppearance(value);
  if (!appearance) throw new Error("Choose System, Light or Dark.");
  if (appearance === pageView(contents).appearance) return;
  const transport = contents.debugger;
  if (!held.has(contents)) {
    if (transport.isAttached()) throw new Error("The page is busy. Try again in a moment.");
    transport.attach("1.3");
    held.add(contents);
    transport.once("detach", () => { held.delete(contents); views.set(contents, { ...pageView(contents), appearance: "system" }); });
  }
  if (appearance === "system") { transport.detach(); return; }
  await transport.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: appearance }] });
  views.set(contents, { ...pageView(contents), appearance });
}
