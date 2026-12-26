// DOM-only checks against the real public entry point, in an isolated profile.
const { app, BrowserWindow, session } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

app.whenReady().then(async () => {
  const root = process.argv.find((arg) => arg.startsWith("--showcase-root="))?.slice("--showcase-root=".length);
  if (!root) throw new Error("Missing showcase fixture");
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const name = pathname === "/" || ["/privacy", "/security", "/terms", "/features", "/about", "/updates", "/roadmap", "/resources", "/faq", "/support"].includes(pathname) ? "index.html" : pathname.slice(1);
    const file = path.resolve(root, name);
    if (!file.startsWith(`${root}${path.sep}`)) { response.writeHead(403).end(); return; }
    const publicFile = name === "icon.png" ? path.resolve("apps/desktop/src/renderer/public", name) : file;
    try {
      const type = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png" }[path.extname(publicFile)] ?? "application/octet-stream";
      response.writeHead(200, { "Content-Type": type }).end(fs.readFileSync(publicFile));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: /^https?:/.test(details.url) && !details.url.startsWith(`${origin}/`) }));
  const window = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
  } });
  const errors = [];
  window.webContents.on("console-message", (_event, level, message) => { if (level === 3) errors.push(message); });
  async function evaluate(script) { return window.webContents.executeJavaScript(script); }
  async function capture(name) {
    const destination = process.env.CAPSULE_SHOWCASE_SCREENSHOTS;
    if (!destination) return;
    fs.mkdirSync(destination, { recursive: true });
    // Capture the settled view, including transitions started by the last click.
    await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`);
    await evaluate(`Promise.allSettled(document.getAnimations()
      .filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime))
      .map(a => a.finished)).then(() => true)`);
    const screenshot = await window.webContents.capturePage();
    fs.writeFileSync(path.join(destination, `${name}.png`), screenshot.toPNG());
  }
  async function waitFor(expression, patience = 5_000) {
    for (const end = Date.now() + patience; Date.now() < end;) {
      if (await evaluate(expression)) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Showcase did not become ready: ${expression}\n${errors.join("\n")}`);
  }
  // A build machine may ask for reduced motion, so each part says which it is about.
  const motion = (value) => window.webContents.debugger.sendCommand("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
  try {
    // The setting needs a page to hold it, and stays for the next one.
    await window.loadURL("about:blank");
    window.webContents.debugger.attach("1.3");
    await motion("no-preference");
    await window.loadURL(origin);
    await waitFor("document.querySelectorAll('[data-scene]').length === 5");
    assert.match(await evaluate("document.title"), /One workspace for you and your coding agents/);
    assert.match(await evaluate("document.querySelector('meta[name=description]').content"), /review|diff/i);
    // The website is dark down to the document, so overscroll and first paint match the page.
    assert.equal(await evaluate("document.documentElement.dataset.theme"), "dark");
    assert.match(await evaluate("document.querySelector('meta[property=\"og:image\"]').content"), /^https:\/\//);
    assert.equal(await evaluate("document.querySelectorAll('main h1').length"), 1);
    assert.equal(await evaluate("[...document.querySelectorAll('.site a[href^=\"#\"]')].every(a => document.querySelector(a.getAttribute('href')))"), true);
    const downloads = await evaluate("[...document.querySelectorAll('.site-download-grid a[class]')].map(a => a.href)");
    assert.equal(downloads.length, 2);
    assert.match(downloads[0], /\/releases\/download\/v0\.20\.2\/Capsule-0\.20\.2-arm64\.dmg$/);
    assert.match(downloads[1], /\/releases\/download\/v0\.20\.2\/Capsule-0\.20\.2-x64-setup\.exe$/);
    assert.equal(await evaluate("Boolean(document.querySelector('.app'))"), false, "Desktop shell leaked into marketing document");
    // Every scene is one labelled picture that nothing can focus, with one control beside it.
    const scenes = await evaluate(`[...document.querySelectorAll('[data-scene]')].map((scene) => ({
      name: scene.dataset.scene,
      label: scene.querySelector('[role="img"]')?.getAttribute('aria-label') ?? '',
      sealed: scene.querySelector('.stage-canvas').inert && scene.querySelector('.stage-view').getAttribute('aria-hidden') === 'true',
      focusable: scene.querySelectorAll('[role="img"] :is(a, button, input, textarea, [tabindex])').length,
      controls: scene.querySelectorAll('button').length,
    }))`);
    assert.deepEqual(scenes.filter((scene) => scene.label.length < 40 || !scene.sealed || scene.focusable || scene.controls !== 1), []);
    await capture("public-desktop");
    // The hero plays once in view, and one far down the page has not started.
    const hero = "a request, start to commit";
    const phase = (name) => evaluate(`document.querySelector('[data-scene="${name}"]').dataset.phase`);
    const press = (name) => evaluate(`document.querySelector('[data-scene="${name}"] .stage-control').click()`);
    const center = (name) => evaluate(`document.querySelector('[data-scene="${name}"]').scrollIntoView({ behavior: 'instant', block: 'center' })`);
    const picture = (name) => evaluate(`document.querySelector('[data-scene="${name}"] .stage-canvas').innerHTML`);
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    await center(hero);
    await waitFor(`document.querySelector('[data-scene="${hero}"]').dataset.phase === 'playing'`);
    assert.equal(await phase("comparing two agents"), "idle", "A scene plays before it is seen");
    await waitFor(`document.querySelector('[data-scene="${hero}"] .stage-canvas').dataset.beat`);
    // Pause holds the frame, and Play goes on from it.
    await press(hero);
    assert.equal(await phase(hero), "held");
    assert.match(await evaluate(`document.querySelector('[data-scene="${hero}"] .stage-control').getAttribute('aria-label')`), /^Play animation/);
    await pause(100);
    const held = await picture(hero);
    await pause(700);
    assert.equal(await picture(hero) === held, true, "The scene moved while paused");
    await press(hero);
    await waitFor(`document.querySelector('[data-scene="${hero}"]').dataset.phase === 'playing'`);
    await pause(700);
    assert.equal(await picture(hero) === held, false, "The scene did not go on after Play");
    // Out of sight, a scene stops. In sight, each one starts by itself.
    for (const { name } of scenes.slice(1)) {
      await center(name);
      await waitFor(`document.querySelector('[data-scene="${name}"]').dataset.phase === 'playing'`);
      await waitFor(`document.querySelector('[data-scene="${name}"] .stage-canvas').dataset.beat`);
    }
    assert.equal(await phase(hero), "idle", "The hero went on playing out of sight");
    // The board is the shortest story: it ends by itself and can be replayed.
    await center("the board");
    await waitFor("document.querySelector('[data-scene=\"the board\"]').dataset.phase === 'done'", 12_000);
    assert.match(await evaluate("document.querySelector('[data-scene=\"the board\"] .stage-control').textContent"), /Replay/);
    await press("the board");
    await waitFor("document.querySelector('[data-scene=\"the board\"]').dataset.phase === 'playing'");
    assert.equal(await evaluate("document.querySelectorAll('footer a[href=\"/privacy\"]').length"), 1);
    // Renderer-only operations must not pretend to succeed in the sample bridge.
    assert.match(await evaluate("window.capsule.sendMessage({}).then(() => 'unexpected success', error => error.message)"), /sample workspace/);
    assert.equal(await evaluate("document.querySelectorAll('.agent-strip svg.agent-mark').length"), 6);
    window.setContentSize(390, 844);
    await waitFor("[...document.querySelectorAll('.stage-view')].every((view) => view.dataset.layout === 'compact')");
    await evaluate("document.querySelector('.site').scrollTo({top:0,behavior:'instant'})");
    await capture("public-mobile");
    assert.equal(await evaluate("document.querySelector('.site-shot').getBoundingClientRect().top < innerHeight"), true);
    assert.equal(await evaluate("document.querySelector('.site-hero a[href=\\\"/docs\\\"]').textContent"), "Quickstart");
    assert.equal(await evaluate("document.querySelector('.site').scrollWidth <= innerWidth"), true, "Mobile page overflows horizontally");
    await center(hero);
    await capture("public-mobile-preview");
    await evaluate("document.querySelector('.site-header-download').click()");
    await waitFor("location.hash === '#download' && document.querySelector('#download').getBoundingClientRect().top < innerHeight");
    await capture("public-downloads");
    await evaluate("document.querySelector('.site-source summary').click()");
    assert.equal(await evaluate("document.querySelector('.site-source').open"), true);
    await evaluate("document.querySelector('.site-copy').click()");
    await waitFor("/Command copied|Select and copy/.test(document.querySelector('.site-source [role=status]').textContent)");
    assert.equal(await evaluate("document.querySelector('.site').scrollWidth <= innerWidth"), true, "Expanded source command overflows mobile");
    window.setContentSize(320, 740);
    await waitFor("innerWidth === 320");
    assert.equal(await evaluate("document.querySelector('.site').scrollWidth <= innerWidth"), true, "Narrow mobile page overflows");
    window.setContentSize(1440, 1000);
    await waitFor("[...document.querySelectorAll('.stage-view')].every((view) => view.dataset.layout === 'wide')");
    // Reduced motion shows each scene finished and still, with nothing to pause.
    await motion("reduce");
    await waitFor("[...document.querySelectorAll('[data-scene]')].every((scene) => scene.dataset.phase === 'still')");
    await center("the board");
    const still = await picture("the board");
    await pause(600);
    assert.equal(await picture("the board") === still, true, "A scene moves with reduced motion");
    assert.equal(await evaluate("document.querySelector('[data-scene=\"the board\"] .stage-canvas').getAnimations({ subtree: true }).filter((item) => item.playState === 'running').length"), 0, "Something still animates with reduced motion");
    assert.equal(await evaluate("[...document.querySelectorAll('.stage-control')].every((control) => control.offsetParent === null || getComputedStyle(control).visibility === 'hidden')"), true, "A still scene offers a control");
    await motion("no-preference");
    // The sample workspace: the real app over made-up projects.
    await window.loadURL(`${origin}/?showcase=1`);
    await waitFor("Boolean(window.capsule?.listProjects && document.querySelector('.showcase-preview'))");
    const sample = await evaluate(`(async () => {
      const bridge = window.capsule;
      const projects = await bridge.listProjects();
      const [thread] = await bridge.listSessions(projects[0].id);
      const reply = (await bridge.listMessages(thread.id)).find((message) => message.role === 'assistant');
      const git = await bridge.gitStatus(projects[0].id, thread.id);
      const patches = await Promise.all(git.files.map((file) => bridge.gitScopedDiff(projects[0].id, 'uncommitted', file.path, thread.id)));
      return {
        projects: projects.map((project) => ({ name: project.name, directory: project.workingDirectory })),
        replyStart: reply.content.split('\`')[0].slice(0, 60),
        changed: git.files.length,
        filesWithoutPatch: git.files.filter((file, index) => !patches[index].patch.includes('+++ b/' + file.path)).map((file) => file.path),
      };
    })()`);
    assert.equal(sample.projects.every((project) => project.directory.startsWith("/Users/you/code/") && project.name !== "capsule"), true, `Sample projects are not all made up: ${JSON.stringify(sample.projects)}`);
    assert.ok(sample.changed > 0, "The opened sample thread has no changes to review");
    assert.deepEqual(sample.filesWithoutPatch, [], "A changed file in the sample has no diff of its own");
    await waitFor(`document.body.textContent.includes(${JSON.stringify(sample.replyStart)})`);
    assert.ok(await evaluate("new Set([...document.querySelectorAll('.thread-agent')].map((node) => node.innerHTML)).size") >= 2, "The sample sidebar shows only one agent");
    assert.equal(await evaluate("Boolean(document.querySelector('.update-button'))"), false, "Sample workspace shows an update control");
    assert.equal(await evaluate("[...document.querySelectorAll('.composer-preflight')].every(n => n.offsetParent === null)"), true, "Sample workspace shows pairing advice");
    assert.doesNotMatch(await evaluate("document.body.textContent"), /Completion not reported/);
    await capture("public-sample");
    for (const slug of ["privacy", "security", "terms"]) {
      await window.loadURL(`${origin}/${slug}`);
      await waitFor("Boolean(document.querySelector('.policy-body h1'))");
      assert.equal(await evaluate("Boolean(document.querySelector('.app'))"), false);
      await capture(`public-${slug}`);
    }
    for (const slug of ["features", "about", "updates", "roadmap", "resources", "faq", "support"]) {
      await window.loadURL(`${origin}/${slug}`);
      await waitFor("Boolean(document.querySelector('.site-page-heading h1'))");
      assert.equal(await evaluate("document.querySelectorAll('main h1').length"), 1);
      assert.equal(await evaluate("Boolean(document.querySelector('.app'))"), false);
      assert.match(await evaluate("document.title"), /· Capsule$/);
      await capture(`public-${slug}`);
      window.setContentSize(390, 844);
      await waitFor("innerWidth === 390");
      assert.equal(await evaluate("document.querySelector('.site').scrollWidth <= innerWidth"), true, `${slug} overflows mobile`);
      await capture(`public-${slug}-mobile`);
      window.setContentSize(1440, 1000);
    }
    assert.deepEqual(errors, []);
    console.log("Showcase regressions passed");
    server.close();
    app.exit(0);
  } catch (error) {
    console.error(error, errors);
    server.close();
    app.exit(1);
  }
});
