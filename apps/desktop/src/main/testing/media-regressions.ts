import { app, BrowserWindow, protocol, session, webContents } from "electron";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
    console.log("Media regressions passed");
    clearTimeout(watchdog);
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
  finally { rmSync(root, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }); }
});
