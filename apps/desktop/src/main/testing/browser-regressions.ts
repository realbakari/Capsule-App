import { app, BrowserWindow } from "electron";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { browserSnapshot, browserScreenshot, openPage, type BrowserTarget } from "../browser-tools";
import { callBrowserTool, startBrowserMcpServer, type BrowserMcpServer } from "../browser-mcp";
import { observeBrowser, browserDiagnostics } from "../browser-diagnostics";
import { secureBrowserSession } from "../browser-security";
import { BackgroundBrowsers } from "../background-browsers";
import { BrowserAccess } from "../browser-access";
import { copyBrowserScreenshot } from "../browser-clipboard";
import { createHash } from "node:crypto";
import { createSocket } from "node:dgram";
import { askBeforeLeaving } from "../browser-leave";

// No real project, profile, website, agent or sign-in is involved in this test.
const fixture = `<!doctype html><html><body>
  <label>Name <input id="name"></label><input type="password" value="password-never-in-snapshot">
  <button id="save" onclick="document.querySelector('#result').textContent='Saved'">Save</button>
  <button disabled>Disabled</button><button id="covered" style="position:absolute;left:20px;top:180px">Covered</button>
  <div style="position:absolute;left:0;top:170px;width:300px;height:70px;background:black;z-index:10"></div>
  <label>Choice <select aria-label="Choice"><option value="one">One</option><option value="two">Two</option></select></label>
  <output id="result"></output><div style="height:3000px"></div>
  <script>document.querySelector('#name').addEventListener('input', e => document.querySelector('#result').textContent=e.target.value);</script>
</body></html>`;

/** An app as people build them now: nothing scrolls but its list, and menus open as the button goes down. */
const workbench = `<!doctype html><title>Workbench</title><meta name="viewport" content="width=device-width"><style>
  html,body{height:100%;margin:0;overflow:hidden} main{height:200px;overflow:auto;width:300px} #tip:hover{color:rgb(1,2,3)} .item{height:30px;width:200px}
  @media (prefers-color-scheme: dark){body{background:rgb(9,9,9)}}</style>
  <button id="menu" aria-expanded="false">Menu</button><div id="items" hidden><div role="menuitem" id="rename">Rename</div></div>
  <a id="tip" href="#tip">Hint</a><div id="made" style="cursor:pointer;width:80px"><span>Made of divs</span></div>
  <input type="checkbox" aria-label="Agree" checked><input type="date" aria-label="Day"><input aria-label="Card" autocomplete="cc-number" value="card-never-in-snapshot">
  <div contenteditable data-placeholder="Write" id="editor" style="width:200px;min-height:20px">Old words</div>
  <div id="board" style="display:flex"><div draggable="true" id="card" aria-label="Card one" role="button" class="item">Card</div><div id="done" role="button" aria-label="Done" class="item">Done</div></div>
  <div id="rows"><div role="button" class="item" id="first">First</div><div role="button" class="item" id="second">Second</div></div>
  <main><div style="height:900px"><button>In the list</button></div></main>
  <script>
    const by = (id) => document.getElementById(id); window.log = [];
    by('menu').onpointerdown = (e) => { by('items').hidden = false; by('menu').setAttribute('aria-expanded', 'true'); };
    by('rename').onclick = () => log.push('rename'); by('made').onclick = () => log.push('made');
    by('made').ondblclick = () => log.push('double'); by('made').oncontextmenu = (e) => { e.preventDefault(); log.push('context'); };
    by('editor').oninput = (e) => log.push(e.inputType);
    by('done').ondragover = (e) => e.preventDefault(); by('card').ondragstart = (e) => e.dataTransfer.setData('text/plain', 'card'); by('done').ondrop = (e) => log.push('dropped ' + e.dataTransfer.getData('text/plain'));
    let held; by('first').onpointerdown = () => { held = true; }; document.onpointerup = (e) => { if (held) log.push('moved to ' + e.target.id); held = false; };
    document.onkeydown = (e) => { if (e.key === 'k' && e.metaKey) { e.preventDefault(); log.push('search'); } if (e.key === 'Tab' && e.shiftKey) log.push('back tab'); };
    window.later = () => setTimeout(() => { document.title = 'Ready'; by('made').textContent = 'All  saved'; }, 400);
  </script>`;

void app.whenReady().then(async () => {
  const server = createServer((request, response) => {
    response.setHeader("content-type", "text/html");
    if (request.url === "/stuck.png") return;
    if (request.url === "/broken") response.statusCode = 500;
    if (request.url === "/sent-away") { response.writeHead(302, { location: "http://outside.test/" }).end(); return; }
    response.end(request.url === "/hop" ? "<!doctype html><script>location.href = '/app'</script><p>One moment</p>"
      : request.url === "/stuck" ? "<!doctype html><title>Stuck</title><button>Ready to use</button><img src='/stuck.png'>"
      : request.url === "/broken" ? "<!doctype html><title>Sorry</title><body><script>fetch('/broken?token=never-listed').then(() => document.body.append('Asked again'))</script>"
      : request.url === "/away" ? "<!doctype html><title>Away</title><a href='http://outside.test/'>Another site</a>"
      : request.url === "/links" ? "<!doctype html><title>Links</title><a href='/app' target='_blank'>In a new tab</a>"
      : request.url?.startsWith("/panel") ? `<!doctype html><webview src="/editor" partition="capsule-leave-test" style="width:400px;height:300px"></webview>`
      : request.url?.startsWith("/rename") ? `<!doctype html><input id="rename" value="half a name"><webview src="/form" partition="capsule-press-test" style="display:flex;width:400px;height:300px"></webview>`
      : request.url?.startsWith("/form") ? "<!doctype html><title>Form</title><form><input aria-label='City'></form><textarea aria-label='Notes'></textarea><button>Go</button>"
      : request.url?.startsWith("/editor") ? "<!doctype html><title>Editor</title><script>addEventListener('beforeunload', (event) => event.preventDefault())</script>" : request.url?.startsWith("/app-wide") ? workbench.replace(/<meta[^>]*>/, "") : request.url?.startsWith("/app") ? workbench : fixture);
  });
  server.on("upgrade", (request, socket) => {
    const key = request.headers["sec-websocket-key"];
    if (!key) { socket.destroy(); return; }
    const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => socket.destroy());
    socket.on("data", () => socket.end());
  });
  const watchdog = setTimeout(() => app.exit(1), 40_000);
  const window = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const page = window.webContents;
  const target: BrowserTarget = { contents: () => page };
  const background = new BackgroundBrowsers();
  observeBrowser(page);
  secureBrowserSession(page.session);
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/`;
    page.session.webRequest.onBeforeRequest((details, done) => done({ cancel: !details.url.startsWith(url) }));
    await page.loadURL(url);
    const snapshot = await browserSnapshot(target);
    assert(snapshot.ok, snapshot.detail);
    assert(!JSON.stringify(snapshot).includes("password-never-in-snapshot"));
    const data = snapshot.data as { snapshotId: string; elements: Array<{ ref: number; label: string; type?: string }> };
    const ref = (label: string) => ({ snapshotId: data.snapshotId, ref: data.elements.find((item) => item.label === label)!.ref });
    // A hostile page cannot swap the private snapshot's refs.
    await page.executeJavaScript("window.__capsuleSnapshot = {id: 'fake', nodes: new Map()}");
    const typed = await callBrowserTool(target, "browser_type", { ...ref("Name"), text: "Quoted '\" ${literal}" });
    assert(typed.ok, typed.detail);
    assert.equal(await page.executeJavaScript("document.querySelector('#result').textContent"), "Quoted '\" ${literal}");
    const clicked = await callBrowserTool(target, "browser_click", ref("Save"));
    assert(clicked.ok, clicked.detail);
    assert.equal(await page.executeJavaScript("document.querySelector('#result').textContent"), "Saved");
    assert(!(await callBrowserTool(target, "browser_click", ref("Disabled"))).ok);
    assert(!(await callBrowserTool(target, "browser_click", ref("Covered"))).ok);
    const password = data.elements.find((item) => item.type === "password")!;
    assert(!(await callBrowserTool(target, "browser_type", { snapshotId: data.snapshotId, ref: password.ref, text: "secret" })).ok);
    assert((await callBrowserTool(target, "browser_select", { ...ref("Choice"), text: "two" })).ok);
    assert.equal(await page.executeJavaScript("document.querySelector('select').value"), "two");
    await page.executeJavaScript("window.observedKeys = []; document.addEventListener('keydown', e => window.observedKeys.push(e.key))");
    for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Space"]) {
      const pressed = await callBrowserTool(target, "browser_press", { ...ref("Name"), key });
      assert(pressed.ok, pressed.detail);
    }
    assert.deepEqual(await page.executeJavaScript("window.observedKeys"), ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", " "]);
    assert((await callBrowserTool(target, "browser_scroll", { deltaY: 500 })).ok);
    assert(await page.executeJavaScript("scrollY > 0"));
    const image = await browserScreenshot(target);
    assert(image.ok, image.detail);
    assert(image.image?.data && image.image.data.length < 2_000_000);
    // Exercise the native image path without modifying the user's clipboard.
    let copiedImage = false;
    await copyBrowserScreenshot(page, (pixels) => {
      assert(!pixels.isEmpty());
      assert.equal(pixels.toPNG().subarray(1, 4).toString(), "PNG");
      copiedImage = true;
    });
    assert(copiedImage, "Screenshot did not reach the native image clipboard path");
    await browserSnapshot(target);
    assert(!(await callBrowserTool(target, "browser_click", ref("Save"))).ok, "Old snapshot was reused");
    await page.loadURL(url + "next");
    assert(!(await callBrowserTool(target, "browser_click", ref("Save"))).ok, "Navigation reused old refs");
    await page.executeJavaScript("for(let i=0;i<100;i++) console.log('diagnostic '+i)");
    assert.equal(browserDiagnostics(page).length, 80);
    // Large DOM snapshots disclose truncation and retain bounded output.
    await page.executeJavaScript("document.body.replaceChildren(...Array.from({length:6000}, () => { const e=document.createElement('p'); e.textContent='x'.repeat(50); return e; }))");
    const large = await browserSnapshot(target);
    assert((large.data as { truncated: boolean }).truncated);
    assert(Buffer.byteLength(JSON.stringify(large)) < 100_000);
    let backgroundPage = await background.control("thread-a", { kind: "start", url }, "fixture-agent");
    const paintDeadline = Date.now() + 2500;
    while (!backgroundPage.image && Date.now() < paintDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      backgroundPage = await background.inspect("thread-a", false);
    }
    assert(backgroundPage.exists && backgroundPage.image, `Hidden page did not produce a preview: ${JSON.stringify(backgroundPage)}`);
    assert.equal(backgroundPage.agentAllowed, false);
    assert.deepEqual(await background.inspect("thread-a", true), { exists: true, remoteShared: false });
    assert.deepEqual(await background.inspect("thread-b", true), { exists: false });
    assert.throws(() => background.target("thread-a", "fixture-agent")!.contents(), /access is off/);
    await assert.rejects(background.control("thread-a", { kind: "agent", allowed: true }), /Start a direct agent/);
    assert.equal((await background.inspect("thread-a", false)).agentAllowed, false);
    await background.control("thread-a", { kind: "agent", allowed: true }, "fixture-agent");
    const backgroundTarget = background.target("thread-a", "fixture-agent")!;
    assert((await browserSnapshot(backgroundTarget)).ok, "Granted background page was not usable");
    assert.throws(() => background.target("thread-a", "other-agent")!.contents(), /access is off/);
    assert.notEqual(backgroundTarget.contents()!.session, page.session, "Background page reused foreground credentials");
    await background.control("thread-a", { kind: "share", allowed: true });
    const shared = await background.inspect("thread-a", true);
    assert(shared.image && shared.url === url, "Explicit sharing did not expose a snapshot");
    const hiddenContents = backgroundTarget.contents()!;
    const connected = await hiddenContents.executeJavaScript(`new Promise(resolve => {
      const socket = new WebSocket(${JSON.stringify(url.replace("http:", "ws:"))});
      const timer = setTimeout(() => { socket.close(); resolve(false); }, 2000);
      socket.onopen = () => { clearTimeout(timer); socket.close(); resolve(true); };
      socket.onerror = () => { clearTimeout(timer); resolve(false); };
    })`);
    assert(connected, "Background preview blocked its WebSocket connection");
    const hiddenPartition = hiddenContents.session;
    const capturePage = hiddenContents.capturePage.bind(hiddenContents);
    const pixels = await capturePage();
    let finishCapture!: () => void;
    hiddenContents.capturePage = () => new Promise((resolve) => { finishCapture = () => resolve(pixels); });
    background.revokeAgent("thread-a"); // Invalidates the shared frame cache.
    const pendingSharedFrame = background.inspect("thread-a", true);
    assert(finishCapture, "Capture did not start");
    const unsharing = background.control("thread-a", { kind: "share", allowed: false });
    hiddenContents.capturePage = capturePage;
    finishCapture();
    assert.deepEqual(await pendingSharedFrame, { exists: true, remoteShared: false }, "In-flight pixels escaped after sharing was revoked");
    await unsharing;
    assert.deepEqual(await background.inspect("thread-a", true), { exists: true, remoteShared: false });
    background.revokeAgent("thread-a");
    assert.throws(() => backgroundTarget.contents(), /access is off/);
    for (const owner of ["thread-b", "thread-c", "thread-d"]) await background.control(owner, { kind: "start", url });
    await assert.rejects(background.control("thread-e", { kind: "start", url }), /At most four/);
    await assert.rejects(background.control("thread-e", { kind: "start", url: "file:///etc/passwd" }));
    await hiddenPartition.cookies.set({ url, name: "temporary", value: "fixture" });
    background.close("thread-a");
    assert.deepEqual(await background.inspect("thread-a", true), { exists: false });
    assert.throws(() => backgroundTarget.contents(), /access is off/);
    const cleanupDeadline = Date.now() + 2500;
    while ((await hiddenPartition.cookies.get({ url })).length && Date.now() < cleanupDeadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal((await hiddenPartition.cookies.get({ url })).length, 0, "Closed background profile retained cookies");
    await leavesAPageWithUnsavedChanges(url);
    await worksInThePageAndNotInTheWindow(url);
    await usesAnAppAsAPersonWould(url);
    console.log("Browser regressions passed: real page actions, isolation, stale refs, screenshots and bounded diagnostics.");
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
  finally { clearTimeout(watchdog); background.closeAll(); server.close(); }
});

/** The panel's page is a guest of the window, which Electron treats differently from a window of its own. */
async function leavesAPageWithUnsavedChanges(url: string) {
  const panel = new BrowserWindow({ show: false, width: 600, height: 400, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: true, backgroundThrottling: false } });
  const attached = new Promise<Electron.WebContents>((resolve) => panel.webContents.once("did-attach-webview", (_event, guest) => resolve(guest)));
  await panel.loadURL(`${url}panel`);
  const guest = await attached;
  const until = async (done: () => boolean, what: string | (() => string)) => { const end = Date.now() + 5_000; while (!done()) { assert(Date.now() < end, typeof what === "string" ? what : what()); await new Promise((resolve) => setTimeout(resolve, 20)); } };
  await until(() => guest.getTitle() === "Editor" && !guest.isLoading(), "the page with changes did not open");
  // The answer arrives while the page is still being told to stay, and Chromium drops what is asked of it in that instant.
  const settled = () => new Promise((resolve) => setTimeout(resolve, 200));
  const seen = { asked: 0, stayed: 0, leave: false };
  askBeforeLeaving(guest, { ask: () => { seen.asked++; return seen.leave; }, stayed: () => { seen.stayed++; } });
  // Chromium only asks for a page the person has used.
  await guest.executeJavaScript("0", true);
  void guest.loadURL(`${url}other`).catch(() => undefined);
  await until(() => seen.stayed === 1, "nobody asked before the page went");
  assert.equal(guest.getTitle(), "Editor", "the page went although the answer was to stay");
  await settled();
  guest.reload();
  await until(() => seen.stayed === 2, "Reload did not ask");
  await settled();
  // An agent is told, and the person is not asked on its behalf.
  const agent = await callBrowserTool({ contents: () => guest }, "browser_navigate", { url: `${url}other` });
  assert(!agent.ok && /changes that would be lost/.test(agent.detail) && seen.asked === 2, `the agent heard “${agent.detail}”`);
  await settled();
  seen.leave = true;
  void guest.loadURL(`${url}other`).catch(() => undefined);
  await until(() => seen.asked === 3 && guest.getURL() === `${url}other`, () => `the page did not go although the answer was to leave: ${JSON.stringify(seen)}`);
  panel.destroy();
}

/** The person is naming a conversation beside the page an agent works in. The keys are the agent's, and the field is theirs. */
async function worksInThePageAndNotInTheWindow(url: string) {
  const panel = new BrowserWindow({ show: false, width: 600, height: 500, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: true, backgroundThrottling: false } });
  const attached = new Promise<Electron.WebContents>((resolve) => panel.webContents.once("did-attach-webview", (_event, guest) => resolve(guest)));
  await panel.loadURL(`${url}rename`);
  const guest = await attached;
  const until = async (done: () => unknown, what: string) => { const end = Date.now() + 5_000; while (!(await done())) { assert(Date.now() < end, what); await new Promise((resolve) => setTimeout(resolve, 25)); } };
  await until(() => guest.getTitle() === "Form" && !guest.isLoading(), "the form did not open");
  const host = (code: string) => panel.webContents.executeJavaScript(code), page = (code: string) => guest.executeJavaScript(code);
  await host("window.seen = []; for (const type of ['blur', 'keydown', 'keyup', 'input']) rename.addEventListener(type, (event) => seen.push(event.type + ' ' + (event.key ?? ''))); rename.focus(); rename.select(); void 0");
  await page("window.keys = []; window.sent = 0; addEventListener('keydown', (event) => keys.push(event.key)); addEventListener('submit', (event) => { event.preventDefault(); sent++; }); document.querySelector('button').onclick = () => { window.pressed = (window.pressed ?? 0) + 1; }; void 0");
  const target: BrowserTarget = { contents: () => guest };
  const data = (await browserSnapshot(target)).data as { snapshotId: string; elements: Array<{ ref: number; label: string }> };
  const use = async (tool: string, label: string, extra: object = {}) => {
    const result = await callBrowserTool(target, tool, { snapshotId: data.snapshotId, ref: data.elements.find((item) => item.label === label)!.ref, ...extra });
    assert(result.ok, result.detail);
  };
  await use("browser_type", "City", { text: "Lisbon" });
  await use("browser_click", "Go");
  for (const key of ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape", "Tab", "Backspace", "Delete", "Enter"]) await use("browser_press", "City", { key });
  await use("browser_press", "Notes", { key: "Enter" });
  await use("browser_press", "Go", { key: "Space" });
  await use("browser_hover", "Notes");
  await use("browser_drag", "City", { toRef: data.elements.find((item) => item.label === "Go")!.ref });
  await until(() => page("pressed === 2"), "the page never got the keys");
  assert.deepEqual(await host("seen"), [], "an agent's work in the page reached the field beside it");
  assert.deepEqual(await host("[document.activeElement.id, rename.value]"), ["rename", "half a name"], "an agent's work in the page took the cursor");
  assert.deepEqual(await page("keys"), ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape", "Tab", "Backspace", "Delete", "Enter", "Enter", " "]);
  assert.deepEqual(await page("[sent, document.querySelector('textarea').value, document.querySelector('input').value]"), [1, "\n", "Lisbo"]);
  panel.destroy();
}

/** Every step a person takes in such an app, in the panel's page and in a hidden one. */
async function usesAnAppAsAPersonWould(url: string) {
  const window = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const contents = window.webContents, target: BrowserTarget = { contents: () => contents };
  const page = (code: string) => contents.executeJavaScript(code);
  await contents.loadURL(`${url}app`);
  type Seen = { snapshotId: string; text: string; scroll: { pageHeight: number }; elements: Array<{ ref: number; label: string; role?: string; value?: string; checked?: boolean; expanded?: boolean }> };
  let seen!: Seen;
  const look = async () => { const result = await browserSnapshot(target); assert(result.ok, result.detail); seen = result.data as Seen; assert(!JSON.stringify(seen).includes("card-never-in-snapshot"), "a card number was read"); };
  const ref = (label: string) => { const item = seen.elements.find((entry) => entry.label === label); assert(item, `${label} is not in ${JSON.stringify(seen.elements)}`); return { snapshotId: seen.snapshotId, ref: item.ref }; };
  const use = async (tool: string, args: Record<string, unknown>) => { const result = await callBrowserTool(target, tool, args); assert(result.ok, `${tool}: ${result.detail}`); return result; };
  const refused = async (tool: string, args: Record<string, unknown>, why: RegExp) => { const result = await callBrowserTool(target, tool, args); assert(!result.ok && why.test(result.detail), `${tool} answered “${result.detail}”`); };
  const log = () => page("log.splice(0)") as Promise<string[]>;

  await look();
  const state = (label: string) => { const { ref: _ref, ...rest } = seen.elements.find((item) => item.label === label)!; return rest; };
  assert.equal(state("Menu").expanded, false); assert.equal(state("Agree").checked, true); assert.equal(state("Write").value, "Old words");
  await use("browser_click", ref("Menu")); await look();
  assert.equal(state("Menu").expanded, true);
  await use("browser_click", ref("Rename"));
  await use("browser_click", { ...ref("Made of divs"), double: true });
  await use("browser_click", { ...ref("Made of divs"), button: "right" });
  assert.deepEqual(await log(), ["rename", "made", "made", "double", "context"]);
  await use("browser_click", ref("Agree")); assert.equal(await page("document.querySelector('[type=checkbox]').checked"), false);

  await use("browser_hover", ref("Hint")); assert.equal(await page("getComputedStyle(document.getElementById('tip')).color"), "rgb(1, 2, 3)");
  await use("browser_type", { ...ref("Write"), text: "New words" });
  assert.equal(await page("document.getElementById('editor').innerText"), "New words"); assert.deepEqual(await log(), ["insertText"]);
  await refused("browser_type", { ...ref("Day"), text: "tomorrow" }, /2026-01-31/); await use("browser_type", { ...ref("Day"), text: "2026-05-04" });
  assert.equal(await page("document.querySelector('[type=date]').value"), "2026-05-04");

  await use("browser_drag", { ...ref("Card one"), toRef: ref("Done").ref }); assert.deepEqual(await log(), ["dropped card"]);
  await refused("browser_drag", { ...ref("Card one"), toRef: ref("Second").ref }, /Nothing took/);
  await use("browser_drag", { ...ref("First"), toRef: ref("Second").ref }); assert.deepEqual(await log(), ["moved to second"]);

  await use("browser_press", { key: "k", modifiers: ["Meta"] }); await use("browser_press", { ...ref("Day"), key: "Tab", modifiers: ["Shift"] });
  assert.deepEqual(await log(), ["search", "back tab"]);
  assert.match((await use("browser_press", { key: "j" })).detail, /did not say it used/);
  await refused("browser_press", { key: "F5" }, /single character/);

  await use("browser_scroll", { ...ref("In the list"), deltaY: 300 }); assert.equal(await page("document.querySelector('main').scrollTop"), 300);
  assert.match((await use("browser_scroll", { ...ref("In the list"), deltaY: 5000 })).detail, /the end/);
  const part = await use("browser_screenshot", ref("Menu")); assert((part.data as { width: number }).width < 300, "the picture is not of the element");

  await page("later()"); await use("browser_wait", { text: "all saved", textGone: "Made of divs" });
  await refused("browser_wait", { text: "never here", timeoutMs: 300 }, /Not seen within 0.3 s/);
  await refused("browser_wait", {}, /Pass text/);

  assert.equal((await use("browser_evaluate", { expression: "[document.title, log.length, undefined]" })).detail, 'Value: ["Ready",0,null]');
  assert.equal((await use("browser_evaluate", { expression: "fetch(location.href).then((answer) => answer.status)" })).detail, "Value: 200");
  await refused("browser_evaluate", { expression: "missing.name" }, /missing is not defined/);

  await use("browser_navigate", { url: `${url}next` });
  await use("browser_history", { action: "back" }); assert.equal(contents.getURL(), `${url}app`);
  await use("browser_history", { action: "forward" }); assert.equal(contents.getURL(), `${url}next`);
  await refused("browser_history", { action: "forward" }, /last page/);
  await use("browser_history", { action: "reload" });
  window.destroy();

  // The agent's own page changes size and theme by itself, and a key still reaches it while its theme is held.
  const background = new BackgroundBrowsers();
  await background.control("viewer", { kind: "start", url: `${url}app` }, "fixture-agent"); await background.control("viewer", { kind: "agent", allowed: true }, "fixture-agent");
  const own = background.target("viewer", "fixture-agent")!;
  const shown = async (args: Record<string, unknown>) => { const result = await callBrowserTool(own, "browser_view", args); assert(result.ok, result.detail); return result.data; };
  assert.deepEqual(await shown({ device: "iphone", appearance: "dark" }), { width: 393, height: 852, dark: true });
  const press = await callBrowserTool(own, "browser_press", { key: "Tab" }); assert(press.ok, press.detail);
  assert.deepEqual(await shown({ appearance: "light" }), { width: 393, height: 852, dark: false });
  assert.equal(((await shown({ device: "responsive", appearance: "system" })) as { width: number }).width, 1024);
  // A page not made for a phone is laid out wide and shrunk, and the pointer still lands where it should.
  assert((await callBrowserTool(own, "browser_navigate", { url: `${url}app-wide` })).ok);
  assert.equal(((await shown({ device: "iphone" })) as { width: number }).width, 980);
  const wide = (await browserSnapshot(own)).data as Seen, hint = { snapshotId: wide.snapshotId, ref: wide.elements.find((item) => item.label === "Hint")!.ref };
  const pointed = await callBrowserTool(own, "browser_hover", hint); assert(pointed.ok, pointed.detail);
  assert.equal(await own.contents()!.executeJavaScript("getComputedStyle(document.getElementById('tip')).color"), "rgb(1, 2, 3)");
  const small = await callBrowserTool(own, "browser_screenshot", hint); assert(small.ok && (small.data as { width: number }).width < 100, small.detail);
  await shown({ device: "responsive" });
  assert(!own.contents()!.debugger.isAttached(), "the page's debugger outlived its theme");
  await openedAsItIs(own, url);
  background.closeAll();
  await opensItsOwnPage(url);
}

/** Calls a tool the way an agent does. */
function overMcp(server: BrowserMcpServer, target: BrowserTarget) {
  const { url, headers } = server.register(target);
  return async (name: string, args: object) => {
    const answer = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
    const { result } = await answer.json() as { result: { isError?: boolean; content: Array<{ text: string }> } };
    return { failed: Boolean(result.isError), text: result.content.map((part) => part.text).join("\n") };
  };
}

/** Pages that send themselves on, never finish, answer with an error or open a tab, all reached the way an agent reaches them. */
async function openedAsItIs(target: BrowserTarget, url: string) {
  const server = await startBrowserMcpServer(), call = overMcp(server, target);
  const works = async (name: string, args: object, says: RegExp) => { const { failed, text } = await call(name, args); assert(!failed, text); assert.match(text, says); return text; };
  try {
    await works("browser_navigate", { url: `${url}app` }, /Opened/);
    await works("browser_view", { device: "iphone" }, /393/);
    await works("browser_view", { device: "responsive" }, /1024/);
    await works("browser_navigate", { url: `${url}hop` }, /Opened \S+\/app\./);
    await works("browser_navigate", { url: `${url}broken` }, /The server answered 500/);
    await works("browser_wait", { text: "Asked again" }, /./);
    const listed = await works("browser_diagnostics", {}, /GET \S+\/broken answered 500/);
    assert(!listed.includes("never-listed"), "an address kept its query");
    const wrong = await call("browser_evaluate", { expression: "const one = 1; one" });
    assert(wrong.failed); assert.match(wrong.text, /SyntaxError|Unexpected|wrap statements/);
    await works("browser_navigate", { url: `${url}links` }, /Opened/);
    const contents = target.contents()!, look = (await browserSnapshot(target)).data as { snapshotId: string; elements: Array<{ ref: number }> };
    await works("browser_click", { snapshotId: look.snapshotId, ref: look.elements[0]!.ref }, /./);
    const end = Date.now() + 5_000;
    while (contents.getURL() !== `${url}app`) { assert(Date.now() < end, "a link to a new tab went nowhere"); await new Promise((resolve) => setTimeout(resolve, 25)); }
    assert.match(await openPage(contents, `${url}stuck`, 1_000), /did not finish loading/);
    await works("browser_snapshot", {}, /Ready to use/);
    await assert.rejects(openPage(contents, "http://127.0.0.1:9/"), /ERR_/);
  } finally { await server.close(); }
}

/** An agent nobody gave the browser opens what this computer serves on a page of its own. Any other site needs the setting, or the person. */
async function opensItsOwnPage(url: string) {
  let anySite = false;
  const asked: string[] = [], visible = { contents: () => { throw new Error("the person's page was used"); } };
  const pages = new BackgroundBrowsers(() => anySite);
  const access = new BrowserAccess(visible, (owner, harness) => pages.target(owner, harness), (owner) => asked.push(owner), pages);
  const agent = (owner: string) => access.target(owner, "fixture-agent");
  const server = await startBrowserMcpServer(), agents = new Map<string, ReturnType<typeof overMcp>>();
  const ask = async (owner: string, name: string, args: object) => {
    if (!agents.has(owner)) agents.set(owner, overMcp(server, agent(owner)));
    const { failed, text } = await agents.get(owner)!(name, args);
    return { ok: !failed, detail: text };
  };
  const away = "http://outside.test/";
  assert(!(await ask("a", "browser_navigate", { url: away })).ok); assert.deepEqual([asked, pages.size], [["a"], 0]);
  assert.match((await ask("a", "browser_snapshot", {})).detail, /Call browser_navigate/);
  const target = agent("a"), opened = await ask("a", "browser_navigate", { url: `${url}away` });
  assert(opened.ok, opened.detail); assert.match(opened.detail, /files and links from other sites do not load/);
  const contents = target.contents()!;
  assert.equal(contents.session.isPersistent(), false);
  // Nothing on it leaves this computer: not by address, link, redirect, script, picture, frame or call between browsers.
  const calls = createSocket("udp4"); let called = 0; calls.on("message", () => { called++; });
  await new Promise<void>((resolve) => calls.bind(0, "127.0.0.1", resolve));
  const tried = await contents.executeJavaScript(`(async () => {
    const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${calls.address().port}' }] });
    peer.createDataChannel('x'); await peer.setLocalDescription();
    const failed = (make) => new Promise((done) => { const el = make(); el.onerror = () => done('blocked'); el.onload = () => done('loaded'); document.body.append(el); });
    const answers = [await fetch('${away}steal').then(() => 'loaded', () => 'blocked'), await failed(() => Object.assign(new Image(), { src: '${away}a.png' })),
      await fetch('/app').then((answer) => answer.ok)];
    await new Promise((done) => setTimeout(done, 400)); peer.close();
    return answers;
  })()`) as unknown[];
  calls.close();
  assert.deepEqual([...tried, called], ["blocked", "blocked", true, 0]);
  // One that was tried and failed is listed. A refused one never left.
  assert(!browserDiagnostics(contents).some((entry) => entry.kind === "request"), "a request to another site was tried");
  assert.match(await contents.session.resolveProxy(away), /127\.0\.0\.1:9/); assert.equal(await contents.session.resolveProxy(url), "DIRECT");
  const look = (await browserSnapshot(target)).data as { snapshotId: string; elements: Array<{ ref: number }> };
  assert((await ask("a", "browser_click", { snapshotId: look.snapshotId, ref: look.elements[0]!.ref })).ok);
  assert.equal(contents.getURL(), `${url}away`);
  assert(!(await ask("a", "browser_navigate", { url: `${url}sent-away` })).ok); assert(!contents.getURL().includes("outside.test"));
  assert(!(await ask("a", "browser_navigate", { url: away })).ok); assert.deepEqual(asked, ["a", "a"]);
  // The person sees the page as the agent's own, with where it pointed.
  const seen = await pages.inspect("a", false);
  assert.equal(seen.own, true); assert.equal(seen.pointer?.count, 1); assert(seen.pointer.x > 0 && seen.pointer.x < 1 && seen.pointer.y > 0 && seen.pointer.y < 1);
  assert.equal(pages.kept, 0);
  // With the setting on, pages opened under the other rule go, and any address opens.
  anySite = true; pages.followSetting(); assert.equal(pages.size, 0);
  assert(pages.mayOpen("a", away)); assert((await ask("a", "browser_navigate", { url })).ok);
  // More conversations than there are pages: the oldest one of an agent's own makes room.
  for (const owner of ["b", "c", "d", "e"]) { const next = await ask(owner, "browser_navigate", { url }); assert(next.ok, next.detail); }
  assert.deepEqual([pages.size, pages.has("a"), pages.has("e")], [4, false, true]);
  pages.revokeAgent("e"); assert.equal(pages.has("e"), false, "the page outlived its agent");
  anySite = false; pages.followSetting(); assert.equal(pages.size, 0, "turning the setting off left pages that may go anywhere");
  assert.deepEqual(asked, ["a", "a"]);
  pages.closeAll(); await server.close();
}
