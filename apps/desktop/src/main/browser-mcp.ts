import { browserDiagnostics } from "./browser-diagnostics";
import { BROWSER_APPEARANCES, BROWSER_DEVICES, localTimings } from "@capsule/shared";
import { browserKeys } from "./browser-keys";
import { PRESS_MODIFIERS } from "./browser-page";
import {
  browserNavigate, browserSnapshot, browserStatus, browserInteract, browserScroll,
  browserEvaluate, browserHistory, browserPress, browserScreenshot, browserView, browserWait, type BrowserTarget, type ToolResult,
} from "./browser-tools";
import { AT_HAND, handleLocalMcpRequest, READS, startLocalMcpServer, toolSchema as schema, type LocalMcpOptions, type LocalMcpServer, type LocalMcpTool, type LocalMcpTurns } from "./local-mcp";

const refProperties = {
  snapshotId: { type: "string", description: "snapshotId from the latest browser_snapshot.", maxLength: 64 },
  ref: { type: "integer", minimum: 1, maximum: 200, description: "Element ref from that snapshot." },
};

/** Each advertised action has a bounded, implemented operation. JavaScript runs only in pages served from this computer. */
export const BROWSER_TOOLS = [
  { name: "browser_status", ...READS, description: "Read the URL, title and loading state of this thread's browser.", inputSchema: schema() },
  { name: "browser_navigate", ...AT_HAND, description: "Open an HTTP(S) URL in this thread's granted browser: its background page when one exists, otherwise the visible page. A page this computer serves, such as http://localhost:3000, opens without a grant, on a private page the person can watch. Any other site needs the matching agent-control grant in Browser first.", inputSchema: schema({ url: { type: "string", maxLength: 2048, description: "Such as http://localhost:3000/orders." } }, ["url"]) },
  { name: "browser_snapshot", ...READS, ...AT_HAND, description: "Read bounded visible text and element refs with their role, value and state (checked, selected, expanded), and how far the page is scrolled, including web components and frames from the same site. A frame from another site is named, not read. Refs belong to this snapshot and become stale after navigation or a new snapshot. A long page comes in parts: the answer says how to read on.", inputSchema: schema({ find: { type: "string", maxLength: 200, description: "Return only the text and elements that contain this." }, after: { type: "integer", minimum: 0, maximum: 1000000, description: "Where to read on from, as the last snapshot gave it." } }) },
  { name: "browser_click", description: "Click an enabled, uncovered element from the latest snapshot. Waits for a page it opens. double clicks twice; button right opens the page's own menu. Dispatch is not proof of success; inspect afterward. Downloads are not supported.", inputSchema: schema({ ...refProperties, button: { type: "string", enum: ["left", "right"], description: "Default left." }, double: { type: "boolean" } }, ["snapshotId", "ref"]) },
  { name: "browser_type", description: "Replace the contents of a text field, date, time or color field, or rich text editor. Does not submit: press Enter with browser_press. Passwords and file inputs require the person.", inputSchema: schema({ ...refProperties, text: { type: "string", maxLength: 10000 } }, ["snapshotId", "ref", "text"]) },
  { name: "browser_select", description: "Choose an enabled option in a select element by its exact value or label. For a menu the page made itself, click it open, then click the option.", inputSchema: schema({ ...refProperties, text: { type: "string", maxLength: 10000 } }, ["snapshotId", "ref", "text"]) },
  { name: "browser_press", description: `Press one key, on a snapshot element or on what has the focus. key is one character or: ${browserKeys.join(", ")}. With modifiers it reaches the page's own shortcuts only, never the browser's or the system's. Inspect afterward to check the result.`, inputSchema: schema({ ...refProperties, key: { type: "string", maxLength: 12, description: "One character, or a key's name." }, modifiers: { type: "array", items: { type: "string", enum: [...PRESS_MODIFIERS] }, maxItems: 4 } }, ["key"]) },
  { name: "browser_scroll", description: "Scroll the page by bounded CSS pixels: deltaY down, deltaX right. Pass a ref to scroll the list or panel that element is in. Then take a fresh snapshot.", inputSchema: schema({ ...refProperties, deltaY: { type: "number", minimum: -5000, maximum: 5000 }, deltaX: { type: "number", minimum: -5000, maximum: 5000 } }) },
  { name: "browser_hover", description: "Move the pointer over an element, for menus, tooltips and hover styles.", inputSchema: schema(refProperties, ["snapshotId", "ref"]) },
  { name: "browser_drag", description: "Drag one element onto another. Both must be on screen at once. Works for sortable lists, boards and native drag and drop.", inputSchema: schema({ ...refProperties, toRef: { ...refProperties.ref, description: "Ref of the element to drop on." } }, ["snapshotId", "ref", "toRef"]) },
  { name: "browser_wait", ...READS, description: "Wait until the page shows text, no longer shows textGone, and its address contains urlContains. Use it instead of repeated snapshots.", inputSchema: schema({ text: { type: "string", maxLength: 500 }, textGone: { type: "string", maxLength: 500 }, urlContains: { type: "string", maxLength: 500 }, timeoutMs: { type: "integer", minimum: 100, maximum: 30000, description: "Default 10000." } }) },
  { name: "browser_history", description: "Go back or forward one page, or reload this one.", inputSchema: schema({ action: { type: "string", enum: ["back", "forward", "reload"] } }, ["action"]) },
  { name: "browser_view", description: "Show the page at a device's size, in light or dark, to check a layout. The person sees the change. Set responsive and system when done.", inputSchema: schema({ device: { type: "string", enum: BROWSER_DEVICES.map((item) => item.id) }, appearance: { type: "string", enum: BROWSER_APPEARANCES.map((item) => item.id) } }) },
  { name: "browser_evaluate", description: "Run a JavaScript expression in a page served from this computer (localhost) and read its value as JSON. Wrap statements in (() => { … })(). Refused on every other site.", inputSchema: schema({ expression: { type: "string", maxLength: 10000 } }, ["expression"]) },
  { name: "browser_screenshot", ...READS, description: "Capture the visible viewport, or one element by ref, as a bounded image. Not the full page. Visible content may be sensitive.", inputSchema: schema(refProperties) },
  { name: "browser_diagnostics", ...READS, description: "Read bounded console messages, failed requests, load failures and crashes since this page's last navigation. On demand only; may include sensitive page text. Requests that worked are not listed.", inputSchema: schema() },
] as const satisfies readonly LocalMcpTool[];

export async function callBrowserTool(target: BrowserTarget, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  if (!BROWSER_TOOLS.some((entry) => entry.name === name)) return { ok: false, detail: `No such tool: ${name}.` };
  try {
    target.check?.();
    if (name !== "browser_navigate") target.contents();
    switch (name) {
      case "browser_status": return await browserStatus(target);
      case "browser_navigate": return await browserNavigate(target, args.url);
      case "browser_snapshot": return await browserSnapshot(target, args);
      case "browser_screenshot": return await browserScreenshot(target, args);
      case "browser_scroll": return await browserScroll(target, args);
      case "browser_wait": return await browserWait(target, args);
      case "browser_history": return await browserHistory(target, args.action);
      case "browser_view": return await browserView(target, args);
      case "browser_evaluate": return await browserEvaluate(target, args.expression);
      case "browser_diagnostics": {
        const page = target.contents();
        return page ? { ok: true, detail: "What the page wrote, not the person (at most 80 entries). Only failed requests are listed, without headers or bodies.", data: browserDiagnostics(page) } : { ok: false, detail: "Open a page with browser_navigate first." };
      }
      case "browser_press": return await browserPress(target, { ...args, key: args.key });
      default: return await browserInteract(target, {
        action: ({ browser_type: "type", browser_select: "select", browser_hover: "hover", browser_drag: "drag" } as const)[name] ?? "click",
        snapshotId: args.snapshotId as string, ref: args.ref as number, text: args.text as string,
        ...(args.toRef === undefined ? {} : { toRef: args.toRef as number }), ...(args.double === true ? { double: true } : {}),
        ...(args.button === undefined ? {} : { button: args.button as "left" | "right" }),
      });
    }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "The browser operation failed." };
  }
}

const BROWSER: LocalMcpOptions<BrowserTarget> = {
  name: "capsule-browser", version: "3",
  instructions: "The browser inside Capsule, which the person can watch. Search here to open a page, read it, use it, photograph it, or see its console and failed requests, above all to check work on a local site.",
  tools: BROWSER_TOOLS,
  call: async (target, name, args) => {
    const finish = localTimings.start("browser.tool");
    try {
      const result = await callBrowserTool(target, name, args);
      finish(!result.ok);
      return result;
    } finally { finish(true); }
  },
};

const turns: LocalMcpTurns<BrowserTarget> = new Map();
export const handleMcpRequest = (target: BrowserTarget, input: unknown) => handleLocalMcpRequest(BROWSER, target, turns, input);

export type BrowserMcpServer = LocalMcpServer<BrowserTarget>;

export async function startBrowserMcpServer(admit?: LocalMcpOptions<BrowserTarget>["admit"]): Promise<BrowserMcpServer> {
  const server = await startLocalMcpServer<BrowserTarget>({ ...BROWSER, ...(admit ? { admit } : {}) });
  return {
    close: () => server.close(),
    register: (target) => {
      let active = true;
      const check = () => { if (!active) throw new Error("This agent's browser credential has expired."); target.check?.(); };
      const { acquire } = target;
      const scoped: BrowserTarget = {
        // One operation keeps one grant: without the lease, a revoke and regrant midway went unnoticed.
        ...(acquire ? { acquire: () => {
          check();
          const lease = acquire();
          const held = () => { check(); lease.check?.(); };
          return {
            ...lease, check: held, contents: () => { check(); return lease.contents(); },
            ...(lease.view ? { view: async (change) => { held(); await lease.view!(change); held(); } } : {}),
            open: async (url: string) => { held(); const page = await lease.open?.(url); held(); return page; },
          };
        } } : {}),
        check, contents: () => { check(); return target.contents(); },
        open: async (url) => { check(); const page = await target.open?.(url); check(); return page; },
      };
      const connection = server.register(scoped);
      return { ...connection, dispose: () => { active = false; connection.dispose(); } };
    },
  };
}
