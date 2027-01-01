// Opens the built website as a visitor would, in an isolated profile. `--part` says which of its checks to run.
const { app, BrowserWindow, session } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const root = option("site-root"), part = option("part");
const TAGS = "https://www.googletagmanager.com/gtm.js?id=";
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".png": "image/png", ".json": "application/json" };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const asked = path.resolve(root, `.${decodeURIComponent(new URL(request.url, "http://localhost").pathname)}`);
    const file = path.extname(asked) ? asked : path.join(asked, "index.html");
    if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file)) { response.writeHead(404).end(); return; }
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const outside = [];
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    const cancel = /^https?:/.test(details.url) && !details.url.startsWith(`${origin}/`);
    // Tag Manager, on the home page, is the one thing asked for elsewhere. It is not fetched here either.
    if (cancel && !(details.url.startsWith(TAGS) && new URL(window.webContents.getURL()).pathname === "/")) outside.push(details.url);
    done({ cancel });
  });
  const window = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const errors = [];
  window.webContents.on("console-message", (event) => { if (event.level === "error" && !event.sourceId.startsWith(TAGS)) errors.push(event.message); });
  const evaluate = (script) => window.webContents.executeJavaScript(script);
  const send = (method, params) => window.webContents.debugger.sendCommand(method, params);
  // A small hosted Mac loads slowly and draws few frames, so a fade or a smooth scroll can take it many seconds.
  async function waitFor(expression) {
    for (const end = Date.now() + 20_000; Date.now() < end; await pause(50)) if (await evaluate(expression)) return;
    throw new Error(`The site did not reach: ${expression}`);
  }
  let media = {};
  const set = (features) => { media = { ...media, ...features }; return send("Emulation.setEmulatedMedia", { features: Object.entries(media).map(([name, value]) => ({ name, value })) }); };
  const open = (address) => window.loadURL(origin + address);
  const resize = async (width, height = 844) => { await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }); await waitFor(`innerWidth === ${width}`); };
  /** What reaches past the page's own width, so a failure names it. */
  const fits = async (what) => assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth ? "" : [...document.querySelectorAll("main *")].filter((node) => node.getBoundingClientRect().right > innerWidth + 0.5).slice(0, 5).map((node) => node.tagName + "." + (node.getAttribute("class") ?? "")).join(", ") || "the page"`), "", `${what} is wider than the window`);

  const scene = (name) => `document.querySelector('[data-scene="${name}"]')`;
  const phase = (name) => evaluate(`${scene(name)}.dataset.phase`);
  const press = (name) => evaluate(`${scene(name)}.querySelector(".stage-control").click()`);
  const center = (name) => evaluate(`${scene(name)}.scrollIntoView({ behavior: "instant", block: "center" })`);
  const picture = (name) => evaluate(`${scene(name)}.querySelector(".stage-canvas").innerHTML`);
  const plays = (name) => waitFor(`${scene(name)}.dataset.phase === "playing" && ${scene(name)}.querySelector(".stage-canvas").dataset.beat`);

  const parts = {
    async home() {
      // Without scripts the page is whole: words, pictures and links, and no control that does nothing.
      await send("Emulation.setScriptExecutionDisabled", { value: true });
      await open("/");
      await send("Emulation.setScriptExecutionDisabled", { value: false });
      // The first screen settles in.
      await waitFor(`![...document.querySelectorAll("main :is(h1, h2, p)")].some((node) => getComputedStyle(node).opacity === "0" && node.getBoundingClientRect().top < innerHeight)`);
      assert.deepEqual(await evaluate(`[document.querySelectorAll("main h1").length, document.querySelectorAll("[data-scene]").length > 4,
        document.querySelector(".site-theme").offsetParent, document.querySelector(".site-copy").offsetParent]`), [1, true, null, null]);
      await open("/");
      await waitFor("!document.querySelector('.site-theme').hidden");
      const downloads = await evaluate("[...document.querySelectorAll('.site-download-grid a.site-btn')].map((link) => link.href)");
      assert.equal(downloads.length, 2);
      assert.match(downloads[0], /\/releases\/download\/v0\.28\.0\/Capsule-0\.28\.0-arm64\.dmg$/);
      assert.match(downloads[1], /\/releases\/download\/v0\.28\.0\/Capsule-0\.28\.0-x64-setup\.exe$/);
      assert.equal(await evaluate("document.querySelector('.site-hero .site-btn-primary').href"), downloads[/Windows/.test(await evaluate("navigator.userAgent")) ? 1 : 0]);
      assert.equal(await evaluate("Boolean(document.querySelector('.app')) || 'capsule' in window"), false, "The app reached the public page");
      // Each download counts once, under its own system, and following any other link counts nothing.
      assert.deepEqual(await evaluate(`(() => {
        addEventListener("click", (event) => event.preventDefault());
        for (const link of document.querySelectorAll(".site-download-grid a.site-btn, .site-header-download")) link.click();
        return dataLayer.filter(([command]) => command === "event").map(([, name]) => name);
      })()`), ["download_mac", "download_windows"]);

      // Light and dark follow the system until the reader chooses, and the choice is kept.
      const ground = () => evaluate("getComputedStyle(document.documentElement).backgroundColor");
      const toggle = () => evaluate("document.querySelector('.site-theme').click()");
      const LIGHT = "rgb(251, 250, 248)", DARK = "rgb(13, 13, 12)";
      const becomes = (colour) => waitFor(`getComputedStyle(document.documentElement).backgroundColor === "${colour}"`);
      await set({ "prefers-color-scheme": "dark" }); assert.equal(await ground(), DARK);
      await set({ "prefers-color-scheme": "light" }); assert.equal(await ground(), LIGHT);
      await toggle(); await becomes(DARK);
      await open("/features"); assert.equal(await ground(), DARK, "The chosen theme was lost on the next page");
      await waitFor("!document.querySelector('.site-theme').hidden");
      await toggle(); await becomes(LIGHT);
      assert.equal(await evaluate("localStorage.length"), 0, "Going back to the system's theme left a choice behind");
      await set({ "prefers-color-scheme": "dark" }); await becomes(DARK);

      await resize(390);
      await open("/");
      await waitFor("[...document.querySelectorAll('.stage')].every((stage) => stage.querySelectorAll('.stage-view').length === 1 && stage.querySelector('.stage-view').dataset.layout === 'compact')");
      for (const width of [1280, 900, 390, 380, 320]) { await resize(width); await fits(`Home at ${width}`); }
      await resize(390);
      assert.equal(await evaluate("document.querySelector('.site-shot').getBoundingClientRect().top < innerHeight"), true, "The first phone screen shows no picture");
      const menu = "document.querySelector('.site-mobile-nav')";
      await evaluate(`${menu}.querySelector("summary").click()`);
      assert.equal(await evaluate(`${menu}.open && ${menu}.querySelector('a[href="/docs"]').offsetParent !== null`), true);
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
      assert.equal(await evaluate(`!${menu}.open && document.activeElement === ${menu}.querySelector("summary")`), true, "Escape left the menu open, or lost the focus");
      // This asks where the link leads. How smoothly the page gets there took a hosted Mac over twenty seconds.
      await set({ "prefers-reduced-motion": "reduce" });
      await evaluate("document.querySelector('.site-header-download').click()");
      await waitFor("location.hash === '#download' && document.querySelector('#download').getBoundingClientRect().top < innerHeight");
      await set({ "prefers-reduced-motion": "no-preference" });

      await evaluate("document.querySelector('.site-source summary').click()");
      await fits("The build command");
      const said = "document.querySelector('.site-source [role=status]').textContent";
      await evaluate("window.copied = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { copied = text; } } }); document.querySelector('.site-copy').click()");
      await waitFor(`${said} === "Command copied."`);
      assert.equal(await evaluate("copied === document.querySelector('.site-clone code').textContent"), true);
      await evaluate("navigator.clipboard.writeText = async () => { throw new Error('no'); }; document.querySelector('.site-copy').click()");
      await waitFor(`/Select and copy/.test(${said})`);
    },

    async scenes() {
      await open("/");
      await waitFor("[...document.querySelectorAll('.stage')].every((stage) => stage.querySelectorAll('.stage-view').length === 1)");
      // Every scene is one labelled picture that nothing can focus, with one control beside it, and fills its column.
      const scenes = await evaluate(`[...document.querySelectorAll("[data-scene]")].map((scene) => {
        const [fit, drawn] = [".stage-fit", ".stage-canvas"].map((part) => scene.querySelector(part).getBoundingClientRect());
        return { name: scene.dataset.scene, label: scene.querySelector('[role="img"]').getAttribute("aria-label"),
          sealed: scene.querySelector(".stage-canvas").inert && scene.querySelector(".stage-view").getAttribute("aria-hidden") === "true",
          focusable: scene.querySelectorAll('[role="img"] :is(a, button, input, textarea, [tabindex], h1, h2, h3)').length, controls: scene.querySelectorAll("button").length,
          filled: fit.width > 0 && Math.abs(fit.width - drawn.width) < 1 && Math.abs(fit.height - drawn.height) < 1 };
      })`);
      assert.equal(scenes.length, 6);
      assert.deepEqual(scenes.filter((item) => item.label.length < 40 || !item.sealed || item.focusable || item.controls !== 1 || !item.filled), []);
      const [hero, flow] = scenes.map(({ name }) => name);
      await center(hero); await plays(hero);
      assert.equal(await phase(scenes.at(-1).name), "idle", "A scene plays before it is seen");
      // Pause holds the frame, and Play goes on from it.
      await press(hero); assert.equal(await phase(hero), "held");
      assert.match(await evaluate(`${scene(hero)}.querySelector(".stage-control").getAttribute("aria-label")`), /^Play animation/);
      await pause(100);
      const held = await picture(hero);
      await pause(700); assert.equal(await picture(hero) === held, true, "The scene moved while paused");
      await press(hero); await waitFor(`${scene(hero)}.dataset.phase === "playing"`);
      await pause(900); assert.equal(await picture(hero) === held, false, "The scene did not go on after Play");
      // Out of sight a scene stops. In sight each one starts by itself.
      for (const { name } of scenes.slice(1)) { await center(name); await plays(name); }
      assert.equal(await phase(hero), "idle", "The hero went on playing out of sight");
      // The agents' picture goes round: a second branch follows the first by itself.
      await center(flow);
      await waitFor(`${scene(flow)}.querySelector(".stage-canvas").dataset.beat === "branch 2"`, 20_000);
      // One that ends can be replayed.
      await open("/features");
      await waitFor(`${scene("the board")}`);
      assert.equal(await evaluate("document.querySelectorAll('[data-scene]').length"), 7);
      await center("the board");
      await waitFor(`${scene("the board")}.dataset.phase === "done"`, 14_000);
      assert.match(await evaluate(`${scene("the board")}.querySelector(".stage-control").textContent`), /Replay/);
      await press("the board"); await waitFor(`${scene("the board")}.dataset.phase === "playing"`);
      // Reduced motion shows each scene finished and still, with nothing to pause.
      await set({ "prefers-reduced-motion": "reduce" });
      for (const address of ["/features", "/"]) {
        await open(address);
        await waitFor("[...document.querySelectorAll('[data-scene]')].every((scene) => scene.dataset.phase === 'still')");
        await pause(300);
        assert.equal(await evaluate("document.getAnimations().filter((item) => item.playState === 'running').length"), 0, `Something on ${address} still moves with reduced motion`);
        assert.equal(await evaluate("[...document.querySelectorAll('.stage-control')].every((control) => control.offsetParent === null || getComputedStyle(control).visibility === 'hidden')"), true, "A still scene offers a control");
      }
    },

    async pages() {
      await set({ "prefers-reduced-motion": "reduce" });
      const pages = [...fs.readFileSync(path.join(root, "sitemap.xml"), "utf8").matchAll(/<loc>https:\/\/[^/]+([^<]+)<\/loc>/g)].map(([, address]) => address);
      assert.ok(pages.length > 45);
      await resize(390);
      for (const address of pages) { await open(address); await fits(`${address} on a phone`); }
      await resize(1280);
      for (const address of ["/features", "/faq", "/updates", "/support", "/privacy", "/docs", "/docs/quickstart"]) { await open(address); await fits(address); }

      for (const theme of ["dark", "light"]) {
        await set({ "prefers-color-scheme": theme });
        await open("/use/claude-code-app");
        assert.deepEqual(await evaluate("[...document.querySelectorAll('.site-screenshot img')].filter((image) => image.offsetParent).map((image) => image.dataset.for)"), [theme], "The screenshot does not follow the theme");
      }

      await open("/faq");
      const answer = "document.querySelector('.site-question-list details')";
      assert.equal(await evaluate(`${answer}.open`), false);
      await evaluate(`${answer}.querySelector("summary").click()`); assert.equal(await evaluate(`${answer}.open && ${answer}.querySelector("p").offsetHeight > 0`), true);
      await evaluate(`${answer}.querySelector("summary").click()`); assert.equal(await evaluate(`${answer}.open`), false);

      // The documentation: every guide in one menu, a search that works from the keyboard, and copying.
      await open("/docs");
      const guides = pages.filter((address) => address.startsWith("/docs/"));
      for (const list of [".guide-tree", "main"]) assert.deepEqual(await evaluate(`(${JSON.stringify(guides)}).filter((address) => !document.querySelector('${list} a[href="' + address + '"]'))`), [], `A guide is missing from ${list}`);
      await waitFor("!document.querySelector('.guide-search').hidden");
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))");
      const field = "document.querySelector('.guide-dialog input')";
      await waitFor(`document.querySelector(".guide-dialog").open && document.activeElement === ${field} && document.querySelector(".guide-dialog nav a")`);
      const search = (words) => evaluate(`${field}.value = ${JSON.stringify(words)}; ${field}.dispatchEvent(new Event("input"))`);
      await search("second opinion");
      assert.ok(await evaluate("document.querySelectorAll('.guide-dialog nav a').length") > 0);
      await search("zzzz");
      assert.match(await evaluate("document.querySelector('.guide-dialog [role=status]').textContent"), /^No matches/);
      await search("permissions");
      await evaluate(`${field}.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
      await waitFor("location.pathname.startsWith('/docs/') && document.querySelector('.guide h1')");
      assert.equal(await evaluate("document.querySelectorAll('.guide-tree [aria-current=page]').length"), 1);
      await waitFor("!document.querySelector('header > .guide-copy').hidden");
      await evaluate("window.copied = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async ([item]) => { copied = await (await item.getType('text/plain')).text(); } } }); document.querySelector('header > .guide-copy').click()");
      await waitFor("copied.startsWith('# ' + document.querySelector('.guide h1').innerText) && document.querySelector('header > .guide-copy').textContent === 'Copied'");
    },
  };

  let failure;
  try {
    // The settings need a page to hold them, and stay for the next one.
    await window.loadURL("about:blank");
    window.webContents.debugger.attach("1.3");
    await set({ "prefers-reduced-motion": "no-preference", "prefers-color-scheme": "light" });
    await resize(1280, 900);
    await parts[part]();
    assert.deepEqual([errors, outside], [[], []], "A page reported an error, or asked for something from elsewhere");
    console.log(`Site regressions passed: ${part}`);
  } catch (error) { failure = error; console.error(error, errors); }
  server.close();
  app.exit(failure ? 1 : 0);
});
