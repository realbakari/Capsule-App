// A hidden, isolated renderer for DOM regression tests. It never loads Capsule's profile.
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

// Windows stops drawing a window that another covers, and the parts run side by side.
if (process.platform === "win32") app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    done({ cancel: /^https?:/i.test(details.url) });
  });
  // Hidden Windows windows receive roughly one animation frame per second,
  // even with backgroundThrottling disabled. Layout assertions need an actual
  // displayed frame source; this test owns its window and disposable profile.
  const window = new BrowserWindow({ show: process.platform === "win32", webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  window.webContents.on("console-message", (_event, ...details) => console.log("Renderer:", ...details));
  try {
    const bundlePath = process.argv.find((arg) => arg.startsWith("--renderer-test-bundle="))?.slice("--renderer-test-bundle=".length);
    if (!bundlePath) throw new Error("Missing renderer test bundle");
    const part = Number(process.argv.find((arg) => arg.startsWith("--renderer-test-part="))?.slice("--renderer-test-part=".length));
    await window.loadFile(path.join(path.dirname(bundlePath), "index.html"));
    await window.webContents.executeJavaScript(fs.readFileSync(bundlePath, "utf8"));
    // Hosted macOS runners can request reduced motion. Emulate one known setting
    // without changing the machine's accessibility prefs.
    window.webContents.debugger.attach("1.3");
    // Hidden windows update activeElement without delivering normal focus events.
    await window.webContents.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
    await window.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    // Set to 6 to see how the checks fare on a machine six times slower, where waits that are too short show.
    const slowdown = Number(process.env.CAPSULE_TEST_SLOWDOWN);
    if (slowdown > 1) await window.webContents.debugger.sendCommand("Emulation.setCPUThrottlingRate", { rate: slowdown });
    const result = await window.webContents.executeJavaScript(`window.runRendererRegressions(${part}).then(value => ({ value }), error => ({ error: String(error.stack || error) }))`);
    if (result.error) throw new Error(result.error);
    console.log(result.value);
    // What follows resizes the window through whole pages, once, after the first part.
    if (part !== 1) { app.exit(0); return; }
    for (const width of [380, 900, 1280]) {
      window.setContentSize(width, 800);
      // The native resize arrives asynchronously, so measure only once the page has it.
      await window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const deadline = performance.now() + 5000;
        const look = () => innerWidth === ${width} ? requestAnimationFrame(() => requestAnimationFrame(resolve))
          : performance.now() > deadline ? reject(new Error("Window stayed at " + innerWidth + ", not ${width}")) : requestAnimationFrame(look);
        look();
      })`);
      const landing = await window.webContents.executeJavaScript("window.runLandingRegressions().then(value => ({ value }), error => ({ error: String(error.stack || error) }))");
      if (landing.error) throw new Error(landing.error);
      console.log(landing.value);
    }
    window.setContentSize(800, 600);
    for (const scheme of ["dark", "light"]) {
      await window.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      await window.webContents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
      for (const theme of [scheme, "system"]) {
        const surface = await window.webContents.executeJavaScript(`window.runSurfaceRegressions(${JSON.stringify(theme)}).then(value => ({ value }), error => ({ error: String(error.stack || error) }))`);
        if (surface.error) throw new Error(surface.error);
        console.log(surface.value);
      }
    }
    // Exercise a real narrow viewport as well as the default desktop width.
    window.setContentSize(380, 650);
    // A native resize arrives asynchronously. Opening the preview before that
    // event races its intentional resize dismissal.
    await window.webContents.executeJavaScript("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const narrowDiff = await window.webContents.executeJavaScript("window.runDiffPreviewRegressions().then(() => ({}), error => ({ error: String(error.stack || error) }))");
    if (narrowDiff.error) throw new Error(narrowDiff.error);
    for (const width of [380, 900]) {
      window.setContentSize(width, 650);
      await window.webContents.executeJavaScript('window.renderAgentControlsPreview("dark")');
      await window.webContents.executeJavaScript(`(() => {
        const actions = document.querySelector('.composer-prompt-actions').getBoundingClientRect();
        const glass = document.querySelector('.composer-glass').getBoundingClientRect();
        for (const control of document.querySelectorAll('.composer-controls .menu-select-trigger')) {
          const r = control.getBoundingClientRect();
          if (r.left < glass.left || r.right > glass.right || r.left < actions.right && r.right > actions.left && r.top < actions.bottom && r.bottom > actions.top) throw new Error('Agent controls overlap or overflow the composer');
        }
      })()`);
    }
    const skillsScreenshots = process.env.CAPSULE_SKILLS_SCREENSHOTS_DIRECTORY;
    if (skillsScreenshots) fs.mkdirSync(skillsScreenshots, { recursive: true });
    for (const width of [1000, 380]) {
      window.setContentSize(width, 900);
      for (const theme of ["light", "dark"]) {
        await window.webContents.executeJavaScript(`window.renderSkillsPreview(${JSON.stringify(theme)})`);
        if (skillsScreenshots) fs.writeFileSync(path.join(skillsScreenshots, `skills-${width}-${theme}.png`), (await window.webContents.capturePage()).toPNG());
      }
    }
    const sidebarScreenshots = process.env.CAPSULE_SIDEBAR_SCREENSHOTS_DIRECTORY;
    const turnScreenshots = process.env.CAPSULE_TURN_SCREENSHOTS_DIRECTORY;
    if (turnScreenshots) {
      fs.mkdirSync(turnScreenshots, { recursive: true });
      for (const [width, expanded, theme] of [[900, false, "dark"], [900, true, "dark"], [380, true, "light"]]) {
        window.setContentSize(width, 650);
        await window.webContents.executeJavaScript(`window.renderTurnDetailsPreview(${expanded}, ${JSON.stringify(theme)})`);
        fs.writeFileSync(path.join(turnScreenshots, `turn-${width}-${expanded ? "expanded" : "compact"}-${theme}.png`), (await window.webContents.capturePage()).toPNG());
      }
    }
    if (sidebarScreenshots) {
      fs.mkdirSync(sidebarScreenshots, { recursive: true });
      for (const theme of ["dark", "light"]) {
        window.setContentSize(720, 740);
        await window.webContents.executeJavaScript(`window.renderWorkspacePreview("sidebar", ${JSON.stringify(theme)})`);
        await window.webContents.executeJavaScript(`document.querySelector('[data-thread-item]').focus({preventScroll: true}); new Promise(resolve => setTimeout(resolve, 550))`);
        fs.writeFileSync(path.join(sidebarScreenshots, `sidebar-${theme}.png`), (await window.webContents.capturePage()).toPNG());
      }
    }
    const screenshots = process.env.CAPSULE_RENDERER_SCREENSHOTS_DIRECTORY;
    const controlScreenshots = process.env.CAPSULE_CONTROLS_SCREENSHOTS_DIRECTORY;
    const simulatorScreenshots = process.env.CAPSULE_SIMULATOR_SCREENSHOTS_DIRECTORY;
    if (simulatorScreenshots) {
      fs.mkdirSync(simulatorScreenshots, { recursive: true });
      for (const [width, height] of [[546, 780], [380, 560]]) {
        window.setContentSize(width, height);
        for (const theme of ["light", "dark"]) {
          await window.webContents.executeJavaScript(`window.renderSimulatorPreview(${JSON.stringify(theme)}).then(() => new Promise(resolve => setTimeout(resolve, 200)))`);
          await window.webContents.executeJavaScript(`(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            const menu = rect(".simulator-menubar");
            const zoom = rect(".simulator-zoom");
            const card = document.querySelector(".simulator-attach");
            if (menu.bottom > zoom.top && menu.top < zoom.bottom && rect(".simulator-menu:last-child").right > zoom.left)
              throw new Error("Simulator menus overlap zoom");
            if (card.scrollWidth > card.clientWidth || card.scrollHeight > card.clientHeight)
              throw new Error("Simulator setup overflows " + card.clientWidth + "x" + card.clientHeight);
          })()`);
          fs.writeFileSync(path.join(simulatorScreenshots, `simulator-${width}-${theme}.png`), (await window.webContents.capturePage()).toPNG());
        }
      }
    }
    const filesScreenshots = process.env.CAPSULE_FILES_SCREENSHOTS_DIRECTORY;
    if (filesScreenshots) {
      fs.mkdirSync(filesScreenshots, { recursive: true });
      for (const width of [960, 420]) {
        window.setContentSize(width, 600);
        for (const theme of ["light", "dark"]) {
          await window.webContents.executeJavaScript(`window.renderFilesPreview(${width}, true, ${JSON.stringify(theme)})`);
          fs.writeFileSync(path.join(filesScreenshots, `files-${width}-${theme}.png`), (await window.webContents.capturePage()).toPNG());
        }
      }
    }
    if (controlScreenshots) {
      fs.mkdirSync(controlScreenshots, { recursive: true });
      for (const theme of ["light", "dark"]) {
        window.setContentSize(800, 310);
        for (const surface of ["Report", "AgentControls"]) {
          await window.webContents.executeJavaScript(`window.render${surface}Preview(${JSON.stringify(theme)}).then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))`);
          fs.writeFileSync(path.join(controlScreenshots, `${surface}-${theme}.png`), (await window.webContents.capturePage()).toPNG());
        }
      }
      for (const [width, theme] of [[900, "dark"], [380, "light"]]) {
        window.setContentSize(width, 650);
        /* The picker, then the Permissions popover opened from its footer. */
        for (const [name, clicks] of [["Agent and model", ['[aria-label="Agent and model"]']], ["Permissions", ['[aria-label="Agent and model"]', '.agent-model-picker [data-setting="Permissions"]']]]) {
          await window.webContents.executeJavaScript(`window.renderAgentControlsPreview(${JSON.stringify(theme)})`);
          for (const selector of clicks) await window.webContents.executeJavaScript(`document.querySelector(${JSON.stringify(selector)}).click(); new Promise(resolve => setTimeout(resolve, 150))`);
          fs.writeFileSync(path.join(controlScreenshots, `${width}-${theme}-${name}.png`), (await window.webContents.capturePage()).toPNG());
          for (let i = 0; i < clicks.length; i++) await window.webContents.executeJavaScript(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); new Promise(resolve => setTimeout(resolve, 50))`);
        }
      }
    }
    if (screenshots) {
      fs.mkdirSync(screenshots, { recursive: true });
      window.setContentSize(1000, 500);
      for (const resting of [false, true]) {
        await window.webContents.executeJavaScript(`window.renderComposerPreview(${resting})`);
        const bounds = await window.webContents.executeJavaScript("(() => { const r = document.querySelector('.composer').getBoundingClientRect(); return {x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height)}; })()");
        const capture = await window.webContents.capturePage(bounds);
        fs.writeFileSync(path.join(screenshots, resting ? "composer-compact.png" : "composer-expanded.png"), capture.toPNG());
      }
      window.setContentSize(1000, 650);
      for (const [width, openFile, name] of [[420, false, "files-narrow-tree"], [420, true, "files-narrow-preview"], [800, false, "files-split"]]) {
        await window.webContents.executeJavaScript(`window.renderFilesPreview(${width}, ${openFile})`);
        const bounds = await window.webContents.executeJavaScript("(() => { const r = document.querySelector('.panel-inspector').getBoundingClientRect(); return {x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height)}; })()");
        const capture = await window.webContents.capturePage(bounds);
        fs.writeFileSync(path.join(screenshots, `${name}.png`), capture.toPNG());
      }
      for (const [width, theme, scrolled] of [[1000, "dark", false], [1000, "dark", true], [1000, "light", false], [380, "dark", true], [380, "light", false]]) {
        window.setContentSize(width, 650);
        await window.webContents.executeJavaScript(`window.renderDiffPreview(${JSON.stringify(theme)}, ${scrolled})`);
        const bounds = await window.webContents.executeJavaScript("(() => { const r = document.querySelector('.saved-diff-preview').getBoundingClientRect(); return {x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height)}; })()");
        const capture = await window.webContents.capturePage(bounds);
        fs.writeFileSync(path.join(screenshots, `diff-${theme}-${width}${scrolled ? "-scrolled" : ""}.png`), capture.toPNG());
      }
      for (const [width, theme, closing] of [[1000, "dark", false], [380, "light", false], [1000, "dark", true]]) {
        window.setContentSize(width, 650);
        await window.webContents.executeJavaScript(`window.renderActivityPreview(${closing}, ${JSON.stringify(theme)})`);
        fs.writeFileSync(path.join(screenshots, `activity-${theme}-${width}${closing ? "-closing" : ""}.png`), (await window.webContents.capturePage()).toPNG());
      }
      for (const [width, theme] of [[900, "dark"], [380, "light"]]) {
        window.setContentSize(width, 500);
        await window.webContents.executeJavaScript(`window.renderWorktreeStoragePreview(${JSON.stringify(theme)})`);
        fs.writeFileSync(path.join(screenshots, `worktree-storage-${theme}-${width}.png`), (await window.webContents.capturePage()).toPNG());
      }
      for (const [width, theme, surface] of [[1280, "dark", "connecting"], [380, "light", "connecting"], [380, "dark", "connection-error"], [1280, "dark", "channel"], [1280, "dark", "thread"], [1280, "dark", "members"], [1280, "dark", "empty"], [1280, "dark", "settings"], [1280, "dark", "mentions"], [1280, "dark", "reactions"], [380, "light", "thread"], [380, "dark", "mentions"], [380, "light", "settings"], [1280, "dark", "harness"], [380, "light", "harness"], [1280, "dark", "route"], [380, "light", "route"]]) {
        window.setContentSize(width, 800);
        await window.webContents.executeJavaScript(`window.renderChannelPreview(${JSON.stringify(surface)}, ${JSON.stringify(theme)})`);
        fs.writeFileSync(path.join(screenshots, `channels-${surface}-${theme}-${width}.png`), (await window.webContents.capturePage()).toPNG());
        if (surface === "channel") {
          await window.webContents.executeJavaScript(`document.querySelector('[aria-label="View Alex profile"]').click(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
          await window.webContents.executeJavaScript(`(() => { const box = document.querySelector('.channel-profile-heading .channel-avatar').getBoundingClientRect(); if (Math.abs(box.width - box.height) > 1) throw new Error('Profile avatar is not square'); })()`);
          fs.writeFileSync(path.join(screenshots, "channel-profile.png"), (await window.webContents.capturePage()).toPNG());
          await window.webContents.executeJavaScript(`document.querySelector('[aria-label="Close profile"]').click(); document.querySelector('[aria-label="Formatting options"]').click(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
          fs.writeFileSync(path.join(screenshots, "channel-formatting.png"), (await window.webContents.capturePage()).toPNG());
        }
      }
    }
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
