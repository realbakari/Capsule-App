import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { resolveElectronBinary, UNATTENDED } from "./electron-path.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { build } = createRequire(import.meta.url)("esbuild");

/** The agent's page reader, run in a real page as it is in the app: a private world of a hidden window with no network. */
it("reads and uses web components and same-site frames, and names the frames it cannot read", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "capsule-browser-page-"));
  try {
    const page = path.join(directory, "browser-page.cjs");
    await build({ entryPoints: [path.join(root, "apps/desktop/src/main/browser-page.ts")], bundle: true, platform: "node", format: "cjs", outfile: page });
    await writeFile(path.join(directory, "index.html"), `<!doctype html><title>Workbench</title><p>Shell</p>
      <my-card></my-card>
      <iframe id="stage" style="margin:20px;border:3px solid;padding:7px;width:400px;height:200px" srcdoc="<p>In the frame</p><button onclick=&quot;parent.clicked='frame'&quot;>Frame button</button><input aria-label='Name' oninput=&quot;parent.typed=this.value&quot;><select aria-label='Size'><option>S</option><option>M</option></select>"></iframe>
      <iframe src="https://checkout.example.test/pay?secret=1" style="width:100px;height:50px"></iframe>
      <iframe src="https://offline.example.test/" style="width:100px;height:50px"></iframe>
      <iframe sandbox srcdoc="<p>Locked down</p>" style="width:100px;height:50px"></iframe>
      <iframe src="https://hidden.example.test/" style="display:none"></iframe>
      <script>customElements.define("my-card", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "<p>In the card</p><button>Card button</button>"; this.shadowRoot.querySelector("button").onclick = () => { window.clicked = "card"; }; } });</script>`);
    await writeFile(path.join(directory, "main.cjs"), `const { app, BrowserWindow, session } = require("electron");
      const { readFileSync } = require("node:fs");
      const { BROWSER_WORLD, snapshotScript, actionScript } = require(${JSON.stringify(page)});
      app.whenReady().then(async () => {
        // Every address is answered here, so nothing reaches the network. A page from a file would be allowed into any frame.
        const html = (body) => new Response(body, { headers: { "content-type": "text/html" } });
        session.defaultSession.protocol.handle("http", () => html(readFileSync(${JSON.stringify(path.join(directory, "index.html"))}, "utf8")));
        session.defaultSession.protocol.handle("https", (request) => request.url.includes("offline") ? Response.error() : html("<p>Not ours</p>"));
        const window = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
        const { webContents } = window;
        const run = (code) => webContents.executeJavaScriptInIsolatedWorld(BROWSER_WORLD, [{ code }]);
        const page = (code) => webContents.executeJavaScript(code);
        try {
          await window.loadURL("http://workbench.localhost/");
          const seen = await run(snapshotScript("one"));
          const ref = (label) => seen.elements.find((item) => item.label === label)?.ref;
          const act = (action, label, text) => run(actionScript({ action, snapshotId: "one", ref: ref(label), text }));
          const result = { text: seen.text, labels: seen.elements.map((item) => item.label), framesNotRead: seen.framesNotRead };
          await act("click", "Card button"); result.card = await page("window.clicked");
          await act("click", "Frame button"); result.frame = await page("window.clicked");
          await act("type", "Name", "Ada"); result.typed = await page("window.typed");
          await act("select", "Size", "M"); result.size = await page("document.getElementById('stage').contentDocument.querySelector('select').value");
          await page("{ const cover = document.createElement('div'); cover.style.cssText = 'position:fixed;inset:0;background:white'; document.body.append(cover); }");
          result.covered = await act("click", "Frame button").then(() => "clicked", () => "refused");
          await page("document.body.lastChild.remove(); document.getElementById('stage').srcdoc = 'gone'; new Promise((done) => { document.getElementById('stage').onload = done; })");
          result.replaced = await act("click", "Frame button").then(() => "clicked", () => "refused");
          console.log("RESULT" + JSON.stringify(result)); app.exit(0);
        } catch (error) { console.log(String(error?.stack || error)); app.exit(1); }
      });`);
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const child = spawn(resolveElectronBinary(), [`--user-data-dir=${path.join(directory, "profile")}`, path.join(directory, "main.cjs"), ...UNATTENDED], { env: environment, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    const timer = setTimeout(() => child.kill("SIGKILL"), 45_000);
    await new Promise((resolve) => child.on("exit", resolve));
    clearTimeout(timer);
    const line = output.split("\n").find((item) => item.startsWith("RESULT"));
    expect(line, output).toBeTruthy();
    const result = JSON.parse(line.slice("RESULT".length));
    expect(result.text).toContain("In the card");
    expect(result.text).toContain("In the frame");
    expect(result.text).toContain("[frame not read: https://checkout.example.test]");
    expect(result.text).not.toContain("secret");
    expect(result.text).not.toMatch(/Not ours|Locked down/);
    expect(result.labels).toEqual(["Card button", "Frame button", "Name", "Size"]);
    expect(result).toMatchObject({ framesNotRead: ["https://checkout.example.test", "https://offline.example.test", "another site"], card: "card", frame: "frame", typed: "Ada", size: "M", covered: "refused", replaced: "refused" });
  } finally { await rm(directory, { recursive: true, force: true }); }
}, 60_000);
