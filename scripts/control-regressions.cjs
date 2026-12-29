// A hidden, isolated renderer for the approval, question and settings controls. It never loads Capsule's profile.
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const KEYS = { Escape: { windowsVirtualKeyCode: 27 }, Enter: { windowsVirtualKeyCode: 13, text: "\r" }, Tab: { windowsVirtualKeyCode: 9 }, " ": { windowsVirtualKeyCode: 32, text: " " } };

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: /^https?:/i.test(details.url) }));
  const window = new BrowserWindow({ show: process.platform === "win32", width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const send = (method, params) => window.webContents.debugger.sendCommand(method, params);
  window.webContents.on("console-message", (event, _level, legacy) => {
    const message = event.message ?? legacy;
    console.log("Renderer:", message);
    // The page asks for a real key press, so buttons and forms react as they do for a person.
    const [, how, key] = /^(press|hold):([\s\S]+)$/.exec(message) ?? [];
    if (!how) return;
    const down = (autoRepeat) => send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key === " " ? "Space" : key, autoRepeat, ...KEYS[key] });
    // The repeats come slowly enough for the page to draw what the press opened.
    const pressed = how === "press" ? down(false) : [false, true, true, true].reduce((earlier, repeat) => earlier.then(async () => {
      await down(repeat);
      await new Promise((resolve) => { setTimeout(resolve, 60); });
    }), Promise.resolve());
    void pressed.then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key === " " ? "Space" : key, windowsVirtualKeyCode: KEYS[key]?.windowsVirtualKeyCode }));
  });
  try {
    const bundlePath = process.argv.find((arg) => arg.startsWith("--renderer-test-bundle="))?.slice("--renderer-test-bundle=".length);
    if (!bundlePath) throw new Error("Missing renderer test bundle");
    await window.loadFile(path.join(path.dirname(bundlePath), "index.html"));
    window.webContents.debugger.attach("1.3");
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const slowdown = Number(process.env.CAPSULE_TEST_SLOWDOWN);
    if (slowdown > 1) await send("Emulation.setCPUThrottlingRate", { rate: slowdown });
    await window.webContents.executeJavaScript(fs.readFileSync(bundlePath, "utf8"));
    const result = await window.webContents.executeJavaScript("window.runControlRegressions().then(value => ({ value }), error => ({ error: String(error.stack || error) }))");
    if (result.error) throw new Error(result.error);
    console.log(result.value);
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
