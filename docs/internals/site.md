# Public website

The site at `https://www.cpcl.dev` is a set of finished documents. Every page can be
read before any script runs, and React wakes only the animated scenes. The source
is `apps/desktop/src/renderer/src/features/landing/`. It borrows the app's icons
and agent marks, and nothing else from the renderer.

## Look

- **Light and dark.** The page follows the system until someone uses the button in
  the header. The choice stays in that browser, and a small script in the head
  applies it before the first paint. Colours are `light-dark()` tokens in
  `landing.css`.
- Fonts are the system's. No web font loads.
- Text keeps at least 4.5:1 contrast, and motion stops under reduced motion.
- A section rises into place as it is scrolled to, where the browser can do that in
  CSS alone. The headline does not move, because it is what a visitor waits for.

## Pages

| Address | Page |
| --- | --- |
| `/` | Home, with six animated scenes, channels first |
| `/features`, `/updates`, `/faq`, `/support` | Marketing pages |
| `/use/<name>` | Answers to a search, such as how to run agents in parallel |
| `/privacy`, `/security`, `/terms` | Policies |
| `/docs`, `/docs/<guide>` | The user guides |
| `/app` | The web app, which connects to someone's own computer |

The pages under `/use` are for someone who searches for a job and does not know
Capsule. They are in `UsePage.tsx`. Each is worth reading without the app, says only
what the guides it links to say, and names no other product but the agents. The
changelog is `RELEASES` in `site-content.ts`.

There is no pricing page. Capsule is free. `apps/desktop/vercel.json` redirects
`/pricing`, `/about`, `/roadmap` and `/resources` to the pages that cover them. The
file sits there because the host builds from that folder. One at the top of the
repository is not applied, and nothing reports it. One shell, `SiteShell.tsx`, owns
the header and footer of every page.

## Build

`scripts/build-site.mjs` writes `apps/desktop/out/site`. `buildPages` makes
everything except the web app, needs no other build, and takes under a second. The
web app is copied from the desktop renderer, so the whole script runs after
`pnpm build`.

- `site.tsx` lists the pages and writes each head: title, description, canonical
  address, share picture, and the facts that search engines read.
- `site-facts.ts` holds those facts as one schema.org graph for each page. Its nodes
  name each other by `@id`. The app is described on the home page alone. Ratings and
  dates that nobody can vouch for are left out.
- `site-text.ts` writes the files for readers that are not a browser:
  - `<page>.md` for every page, and `index.md` for the home page. Guides and policies
    use the Markdown they were written in. `page-markdown.ts` reads the others from
    their React elements, so a page's words are written once.
  - `llms.txt`, the list of those files with what a model needs to know first, and
    `llms-full.txt`, all of them in one.
  - `updates.xml`, the changelog as RSS, `sitemap.xml` and `robots.txt`.
- A request for a page with `Accept: text/markdown` is redirected to its Markdown.
  `vercel.json` does this, so it works on the host and not in a local build. It has to
  be a redirect: the host reads a rewrite only when no file answers, and a page is one.
  Text copies are `noindex`, so a search finds the page.
- Where there is no page, the same request gets a 404 in Markdown from `api/missing.js`,
  the one function the host runs. A file cannot do it: the host sends `404.html` as HTML.
- The site has no public API, so it publishes no OpenAPI description. `llms.txt` says so.
- The build also writes the search index of the guides and `404.html`.
- `sitemap.xml` gives a date only to the home page and the changelog, which change with
  a release. The host builds from a shallow clone, so Git cannot say when a guide
  changed, and a wrong date makes a crawler ignore all of them.
- A new address also needs a rewrite in `vercel.json`. A test compares the two.
- The guides come from `docs/user/*.md`, in the order given by
  `scripts/user-guides.mjs`. **The build fails when a guide is in no group**, so
  a new file cannot go missing from the site. Each has a line for the overview, and a
  title and description for its search result.
- HTML inside a guide is disabled. A guide has four parts of its own instead: a
  `title="…"` on a code block, a `prompt` block with a Copy button, `> [!NOTE]`,
  `[!TIP]` and `[!WARNING]`, and `<!-- figure: name -->`, a drawing from
  `Figures.tsx`. An unknown figure fails the build.
- A sample prompt has no button that opens Capsule, because an App link can never
  write or send.
- **Copy page** on a guide copies its `.md` file.
- **`guide-examples.test.ts` reads every settings, rule, schedule and command example
  with Capsule's own readers**, so one that no longer works fails the tests.
- Each page's content policy allows its own scripts and the theme script by hash.
  An inline script added anywhere else does not run. The home page also allows
  Google Tag Manager and Analytics. A Custom HTML tag or Custom JavaScript variable
  made in Tag Manager is refused.
- A click on a home page download button is the event `download_mac` or
  `download_windows` in Google Analytics. Downloads from the other pages are in
  GitHub's totals only, because Google is not loaded there.
- `downloads.yml` writes GitHub's totals to the `stats` branch each day, with a chart.
  GitHub keeps only the current number, so a day that is missed cannot be filled in.
  The Windows number includes updates, because the updater fetches the installer.
- `share/` holds what a shared link shows, each 1200 by 630: the home page, the guides,
  and one for each page under `/use`. Each is the page's headline over its picture, in
  dark. Take one again when either changes.
- `pictures/` holds smaller copies of `assets/screenshots`, one for each theme.

## The animated scenes

`scenes/` holds nine. The home page has a request through to a pull request, twelve
agents on one branch, a channel where agents hand over work, another agent taking
over at a limit, two agents compared, and a review note that becomes a fix.
`/features` drops the first two and adds a team, the board and an approval on an
iPhone. `stage/` is the player, under its own
MIT licence.

- **A scene shows only what the app does.** Its labels and order match the real
  interface, so change the scene when the interface changes.
- A scene ends on something finished: an email, a page, a corrected line. The page the
  agents work on is a made-up shop in `shop.tsx`, which is light in both themes.
- The document carries the scene's poster, the one frame that tells the story by
  itself. It is also what stays under reduced motion or if the script never arrives.
- A scene plays once when 40% of it is visible, rests on its last frame and offers
  Replay. It starts again after it leaves the screen, unless the visitor paused
  it. The twelve agents loop, and take back what they added before they start over.
- Below 720px each scene uses its own phone design, not a smaller copy.
- The player and scripts load only when a scene is near.
- A line's signal is `Wire`. Its lengths need units: the browser drops a unitless
  `calc()` in `stroke-dashoffset`, and the signal then never appears.

## The web app

`/app` is the same renderer, started by `features/hosted/`. It connects the
browser to the Capsule on someone's own computer. There is no relay, account or
server of ours in the path.

- **It is off until someone allows it in Settings.** The computer then accepts
  one origin, `https://www.cpcl.dev`, with no variant of it. `cpcl.dev`
  redirects there, and preview deployments are refused.
- **A link never connects by itself.** The page takes the link out of the
  address, shows which computer it names, and waits for **Connect**.
- A session paired from the web app works only from there, and a session paired
  from the computer's own page works only from that page.
- Control needs loopback or the HTTPS address. An address on the network is
  plain HTTP, which a secure page cannot reach.
- **Whoever can publish the site can change this page's code.** Treat a deploy
  as a security change. The page's content policy is in
  `scripts/web-app-policy.mjs`, and `apps/desktop/vercel.json` sends the same text.
- The page and the computer can be different versions. They compare
  `HOSTED_PROTOCOL`, and a mismatch sends the person to the computer's own page.

## What the site may claim

- `RELEASE` in `site-content.ts` pins the version behind the download buttons.
  Change it only after checking that the release's files exist.
- Do not advertise a feature before it ships.
- `scripts/site-regressions.test.mjs` builds the pages and opens them: the theme
  button, the scenes, search, links, and what each head says. It does not prove
  that a deployment worked.
- Analytics rules are in
  [Browser control and product measurements](./web-access-and-analytics.md#analytics-boundary).
