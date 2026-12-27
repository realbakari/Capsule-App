import { app, BrowserWindow, clipboard, type WebContents } from "electron";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { createServer as createPlainServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { BrowserCertificates } from "../browser-certificates";
import { secureBrowserSession } from "../browser-security";

const until = async (done: () => unknown, what: string) => { const end = Date.now() + 5_000; while (!await done()) { assert(Date.now() < end, `Timed out: ${what}`); await new Promise((resolve) => setTimeout(resolve, 20)); } };

/** A panel like the real one: a guest page in its own partition. */
async function openPanel(embedder: string, partition: string): Promise<{ window: BrowserWindow; guest: WebContents }> {
  const window = new BrowserWindow({ show: false, width: 600, height: 500, webPreferences: { sandbox: true, contextIsolation: true, webviewTag: true, disableHtmlFullscreenWindowResize: true, backgroundThrottling: false } });
  window.webContents.on("will-attach-webview", (_event, preferences) => { preferences.partition = partition; preferences.disableHtmlFullscreenWindowResize = true; });
  const attached = new Promise<WebContents>((resolve) => window.webContents.once("did-attach-webview", (_event, guest) => resolve(guest)));
  await window.loadURL(embedder);
  const guest = await attached;
  await until(() => !guest.isLoading(), "the panel's page");
  return { window, guest };
}

void app.whenReady().then(async () => {
  const watchdog = setTimeout(() => app.exit(1), 40_000);
  const directory = mkdtempSync(path.join(os.tmpdir(), "capsule-certificate-"));
  const page = "<!doctype html><title>App</title><h1 id=box>App</h1>";
  const plain = createPlainServer((request, response) => {
    response.setHeader("content-type", "text/html");
    response.end(request.url === "/panel" ? `<!doctype html><webview src="/app" style="display:flex;width:400px;height:300px"></webview>` : page);
  });
  const secure = createServer({}, (_request, response) => { response.setHeader("content-type", "text/html"); response.end(page); });
  const certificate = (name: string) => {
    const key = path.join(directory, `${name}.key`), cert = path.join(directory, `${name}.crt`);
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-keyout", key, "-out", cert], { stdio: "ignore" });
    return { key: readFileSync(key), cert: readFileSync(cert) };
  };
  secure.setSecureContext(certificate("first"));
  secure.on("upgrade", (request, socket) => {
    const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => socket.destroy());
  });
  try {
    await new Promise<void>((resolve) => plain.listen(0, "127.0.0.1", resolve));
    await new Promise<void>((resolve) => secure.listen(0, "127.0.0.1", resolve));
    const base = `http://localhost:${(plain.address() as AddressInfo).port}`, site = `https://localhost:${(secure.address() as AddressInfo).port}/`;
    const { window, guest } = await openPanel(`${base}/panel`, "capsule-access-test");
    const refused: string[] = [];
    secureBrowserSession(guest.session, { download: () => undefined, permission: (_guest, wanted) => refused.push(wanted) });
    const certificates = new BrowserCertificates();
    certificates.watch(guest);

    // A Copy button and full screen work; reading and the camera are refused, and said.
    const before = clipboard.readText();
    try {
      window.webContents.focus(); guest.focus();
      const copied = await guest.executeJavaScript("navigator.clipboard.writeText('from the page').then(() => 'copied', (error) => String(error))", true);
      // A window that is not in front has no focus to write with; the permission itself must still be granted.
      const state = await guest.executeJavaScript("navigator.permissions.query({ name: 'clipboard-write' }).then((found) => found.state)");
      assert.equal(state, "granted", `a page's Copy button is refused: ${copied}`);
      if (copied === "copied") assert.equal(clipboard.readText(), "from the page");
      else assert.match(copied, /not focused/, copied);
    } finally { clipboard.writeText(before); }
    const size = window.getContentSize();
    const filled = await guest.executeJavaScript("document.querySelector('#box').requestFullscreen().then(() => document.fullscreenElement?.id, (error) => String(error))", true);
    assert.equal(filled, "box", "a page cannot fill the panel");
    assert(!window.isFullScreen() && window.getContentSize().join() === size.join(), "full screen in the panel took the whole window");
    await guest.executeJavaScript("document.exitFullscreen()", true);
    assert.match(await guest.executeJavaScript("navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'opened', (error) => error.name)", true), /NotAllowed|NotFound/);
    await guest.executeJavaScript("new Promise((resolve) => navigator.geolocation.getCurrentPosition(() => resolve('found'), (error) => resolve(error.code)))", true).then((code) => assert.equal(code, 1));
    assert(refused.includes("know your location"), `the person heard ${refused.join()}`);

    // A page nobody looks at is given nothing.
    const hidden = await openPanel(`${base}/panel`, "capsule-access-hidden");
    secureBrowserSession(hidden.guest.session);
    assert.equal(await hidden.guest.executeJavaScript("navigator.permissions.query({ name: 'clipboard-write' }).then((found) => found.state)"), "denied");
    hidden.window.destroy();

    // A dev server's own certificate: refused, then opened by choice, for its sockets too.
    const load = (address: string) => guest.loadURL(address).then(() => "opened", (error: Error) => /ERR_[A-Z_]+/.exec(error.message)?.[0] ?? error.message);
    assert.equal(await load(site), "ERR_CERT_AUTHORITY_INVALID");
    assert.throws(() => certificates.allow(guest, "https://localhost:1/"), /no longer waiting/);
    certificates.allow(guest, site);
    assert.throws(() => certificates.allow(guest, site), /no longer waiting/, "one refusal was answered twice");
    assert.equal(await load(site), "opened", "Open anyway did not open the page");
    assert.equal(await guest.executeJavaScript(`new Promise((resolve) => { const socket = new WebSocket(${JSON.stringify(site.replace("https:", "wss:"))}); socket.onopen = () => resolve("open"); socket.onerror = () => resolve("refused"); })`), "open", "the page's own socket is refused");
    // The choice was for that certificate only.
    secure.setSecureContext(certificate("second"));
    secure.closeAllConnections();
    await guest.session.closeAllConnections();
    await load(`${base}/app`);
    const changed = await load(site);
    assert.equal(changed, "ERR_CERT_AUTHORITY_INVALID", "another certificate on the same address was accepted");
    console.log("Browser access regressions passed");
    clearTimeout(watchdog);
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
  finally { rmSync(directory, { recursive: true, force: true }); }
});
