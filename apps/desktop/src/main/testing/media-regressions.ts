import { app, BrowserWindow, protocol, session, webContents } from "electron";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MEDIA_PARTITION } from "@capsule/shared";
import { confineMediaView, isMediaSession, MediaFiles, mediaScheme } from "../media-protocol";

protocol.registerSchemesAsPrivileged([mediaScheme]);

/** Ten seconds of a quiet tone. */
function tone(): Buffer {
  const rate = 8_000, samples = rate * 10, wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + samples, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(samples, 40);
  for (let index = 0; index < samples; index++) wav[44 + index] = 128 + Math.round(8 * Math.sin(index / 4));
  return wav;
}

async function until(check: () => unknown, what: string): Promise<void> {
  for (let tries = 0; tries < 200; tries++) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 50)); }
  throw new Error(`Timed out: ${what}`);
}

void app.whenReady().then(async () => {
  const watchdog = setTimeout(() => app.exit(1), 40_000);
  const root = mkdtempSync(path.join(os.tmpdir(), "capsule-media-")), outside = mkdtempSync(path.join(os.tmpdir(), "capsule-media-outside-"));
  try {
    const files = new MediaFiles();
    files.serve();
    const paper = new BrowserWindow({ show: false });
    await paper.loadURL("data:text/html,<title>Report</title><h1>Quarterly report</h1><a href='https://example.com/more'>More</a>");
    writeFileSync(path.join(root, "report 1.pdf"), await paper.webContents.printToPDF({}));
    writeFileSync(path.join(root, "tone.wav"), tone());
    writeFileSync(path.join(root, "notes.txt"), "private");
    writeFileSync(path.join(outside, "secret.wav"), tone());
    symlinkSync(path.join(outside, "secret.wav"), path.join(root, "escape.wav"));

    const ask = async (address: string, range?: string) => files.respond(new Request(address, range ? { headers: { range } } : {}));
    const wav = files.addressFor(root, "tone.wav");
    assert.equal(files.addressFor(root, "tone.wav"), wav, "the same file has two addresses");
    const part = await ask(wav, "bytes=10-19");
    assert.deepEqual([part.status, part.headers.get("content-range"), (await part.arrayBuffer()).byteLength], [206, "bytes 10-19/80044", 10]);
    const tail = await ask(wav, "bytes=-4");
    assert.deepEqual([tail.status, tail.headers.get("content-range")], [206, "bytes 80040-80043/80044"]); await tail.arrayBuffer();
    assert.equal((await ask(wav, "bytes=90000-")).status, 416);
    assert.equal((await ask("capsule-media://file/made-up/tone.wav")).status, 404, "a guessed address opened a file");
    assert.equal((await ask(files.addressFor(root, "escape.wav"))).status, 404, "a link led out of the project");
    assert.equal((await ask(files.addressFor(root, "../secret.wav"))).status, 404, "a path led out of the project");
    assert.throws(() => files.addressFor(root, "notes.txt"), /can’t be shown/);

    const opened: string[] = [];
    app.on("web-contents-created", (_event, contents) => {
      if (contents.getType() === "webview" && isMediaSession(contents.session)) confineMediaView(contents, (url) => opened.push(url));
    });
    const window = new BrowserWindow({ show: false, width: 700, height: 600, webPreferences: { sandbox: true, contextIsolation: true, webviewTag: true, backgroundThrottling: false } });
    window.webContents.on("will-attach-webview", (_event, preferences) => { preferences.partition = MEDIA_PARTITION; preferences.plugins = true; });
    const page = path.join(root, "page.html");
    writeFileSync(page, `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'unsafe-inline'; media-src capsule-media:"><audio controls></audio>
      <webview src="${files.addressFor(root, "report 1.pdf")}" partition="${MEDIA_PARTITION}" style="display:flex;width:680px;height:520px"></webview>`);
    await window.loadFile(page);
    const run = (script: string) => window.webContents.executeJavaScript(script);
    await run(`document.querySelector("audio").src = ${JSON.stringify(wav)}; void 0`);
    await until(() => run("document.querySelector('audio').duration === 10"), "the sound never loaded");
    await run("document.querySelector('audio').currentTime = 7; void 0");
    await until(() => run("(({ seeking, currentTime, seekable }) => !seeking && currentTime === 7 && seekable.end(0) === 10)(document.querySelector('audio'))"), "the player cannot move to another place");

    const guest = await new Promise<Electron.WebContents>((resolve) => { const look = () => { const found = webContents.getAllWebContents().find((item) => item.getType() === "webview"); if (found) resolve(found); else setTimeout(look, 50); }; look(); });
    assert(guest.session === session.fromPartition(MEDIA_PARTITION), "the PDF shares a session with something else");
    await until(() => guest.mainFrame.framesInSubtree.some((frame) => frame.url.startsWith("chrome-extension://")), "the PDF view never opened");
    if (process.env.CAPSULE_MEDIA_SHOT) { await new Promise((resolve) => setTimeout(resolve, 2_000)); writeFileSync(process.env.CAPSULE_MEDIA_SHOT, (await window.webContents.capturePage()).toPNG()); }
    const before = guest.getURL();
    await guest.executeJavaScript("location.href = 'https://example.com/more'; void 0").catch(() => undefined);
    await until(() => opened.length > 0, "a link in the PDF goes nowhere");
    assert(opened[0] === "https://example.com/more" && guest.getURL() === before, "a link replaced the PDF");
    await givesFullscreenKeysToTheVideo(files, root);
    console.log("Media regressions passed");
    clearTimeout(watchdog);
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
  finally { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
});

/** Two seconds of changing color, recorded by the page itself. */
const RECORD = `new Promise((done) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 160, height: 120 }), paint = canvas.getContext("2d"), parts = [];
  const recorder = new MediaRecorder(canvas.captureStream(20));
  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.onstop = async () => done(Array.from(new Uint8Array(await new Blob(parts).arrayBuffer())));
  recorder.start();
  let frame = 0;
  const timer = setInterval(() => { paint.fillStyle = "hsl(" + frame * 9 + " 60% 50%)"; paint.fillRect(0, 0, 160, 120); if (++frame > 40) { clearInterval(timer); recorder.stop(); } }, 50);
})`;

/** After the player's own fullscreen button, Space and the arrows are the video's, and the message box gets none of them. */
async function givesFullscreenKeysToTheVideo(files: MediaFiles, root: string): Promise<void> {
  // As the app's window is set up: fullscreen fills the window and not the screen.
  const window = new BrowserWindow({ show: false, width: 800, height: 700, webPreferences: { sandbox: true, contextIsolation: true, disableHtmlFullscreenWindowResize: true, backgroundThrottling: false } });
  const contents = window.webContents, run = (script: string) => contents.executeJavaScript(script, true);
  const page = path.join(root, "preview.html");
  writeFileSync(page, `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'unsafe-inline'; media-src capsule-media:"><style>video { width: 600px; height: 400px }</style><div id="root"></div>`);
  await window.loadFile(page);
  writeFileSync(path.join(root, "clip.webm"), Buffer.from(await run(RECORD)));
  await run(readFileSync(process.argv.find((arg) => arg.startsWith("--preview="))!.slice("--preview=".length), "utf8"));
  await run(`showMedia(${JSON.stringify(files.addressFor(root, "clip.webm"))}, { path: "clip.webm", kind: "binary", mime: "video/webm", revision: "1" }); void 0`);
  await until(() => run("document.querySelector('video')?.readyState > 0"), "the video never loaded");
  contents.debugger.attach("1.3");
  const send = (method: string, params: object = {}) => contents.debugger.sendCommand(method, params);
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await run("document.querySelector('textarea').focus(); document.addEventListener('fullscreenchange', () => { window.told = true; }); void 0");
  type Node = { nodeId: number; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] };
  const find = (node: Node): Node | undefined => node.attributes?.includes("-webkit-media-controls-fullscreen-button") ? node
    : [...node.children ?? [], ...node.shadowRoots ?? []].map(find).find(Boolean);
  const button = find(((await send("DOM.getDocument", { depth: -1, pierce: true })) as { root: Node }).root);
  assert(button, "the player has no fullscreen button");
  const [x1, y1, , , x2, y2] = ((await send("DOM.getBoxModel", { nodeId: button.nodeId })) as { model: { content: number[] } }).model.content as [number, number, number, number, number, number];
  const at = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, button: "left", clickCount: 1 };
  await send("Input.dispatchMouseEvent", { x: at.x, y: at.y, type: "mouseMoved" });
  await send("Input.dispatchMouseEvent", { ...at, type: "mousePressed" });
  await send("Input.dispatchMouseEvent", { ...at, type: "mouseReleased" });
  const full = () => run("document.fullscreenElement?.tagName === 'VIDEO'");
  await until(async () => await run("window.told") && await full(), "the video did not fill the window");
  const press = async (key: string, code: string, vk: number, text?: string) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, text });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
  };
  await press(" ", "Space", 32, " ");
  await until(() => run("!document.querySelector('video').paused"), "Space did not play the video");
  await press(" ", "Space", 32, " ");
  await until(() => run("document.querySelector('video').paused"), "Space did not pause the video");
  assert(await full(), "Space left fullscreen");
  await press("ArrowDown", "ArrowDown", 40);
  await until(() => run("document.querySelector('video').volume < 1"), "an arrow key did nothing");
  await press("a", "KeyA", 65, "a");
  assert.equal(await run("document.querySelector('textarea').value"), "draft", "a key for the video was typed in the message");
  window.destroy();
}
