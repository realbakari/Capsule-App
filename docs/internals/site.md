# Public website

The site at `https://cpcl.dev` is built from the desktop renderer. The home page,
the guides, the policies and the sample workspace share its React components. The
source is `apps/desktop/src/renderer/src/features/landing/`.

## Look

- **The site is dark only.** `main.tsx` forces it on public routes. The colour
  tokens sit on `.site` in `landing.css` and alias the app's names, because
  `styles.css` styles the policy text.
- Fonts are the system's. No web font loads.
- Text keeps at least 4.5:1 contrast, and motion stops under reduced motion.
- A disclosure on the site uses the class `site-summary`. `styles.css` draws a
  chevron on any bare `<summary>`.

## Pages

| Address | Page |
| --- | --- |
| `/` | Home, with five animated scenes |
| `/?showcase=1` | The sample workspace. No page links to it; the tests load it |
| `/app` | The web app, which connects to someone's own computer |
| `/features`, `/about`, `/updates`, `/roadmap`, `/resources`, `/faq`, `/support` | Marketing pages |
| `/privacy`, `/security`, `/terms` | Policies |
| `/docs`, `/docs/<guide>` | The user guides |

There is no pricing page. Capsule is free, and `apps/desktop/vercel.json` redirects
`/pricing` to `/faq`. The file sits there because the host builds from that folder.
One at the top of the repository is not applied, and nothing reports it. One
shell, `SiteShell.tsx`, owns the header and footer of every page.

## Build

`scripts/build-public-pages.mjs` prerenders the marketing pages, policies and
guides. It also writes the canonical links, share metadata, sitemap and robots
file from `SITE` in `site-content.ts`. The home page is not prerendered,
because its `index.html` is also the desktop shell. It shows no scene until
JavaScript runs.

- The guides come from `docs/user/*.md`, in the order given by
  `scripts/user-guides.mjs`. **The build fails when a guide is in no group**, so
  a new file cannot go missing from the site.
- HTML inside a guide is disabled.
- No guide needs the desktop bundle to be read.
- Build the pages again after a change to a policy, because the published copy is
  the prerendered one.

## The animated scenes

`scenes/` holds the five scenes: a request through to a push, a review note that
becomes a fix, the board, an approval on an iPhone, and two agents compared.
`/features` reuses the last four. `stage/` is the player, under its own MIT
licence.

- **A scene shows only what the app does.** Its labels and order match the real
  interface, so change the scene when the interface changes.
- A scene plays once when 40% of it is visible, ends on its poster and offers
  Replay. It starts again after it leaves the screen, unless the visitor paused
  it.
- Reduced motion shows the poster, with no controls.
- Below 720px each scene uses its own phone design, not a smaller copy.
- The player and scripts load separately from the main bundle.

## The sample workspace

`?showcase=1` runs the real renderer with invented data.

- **`demoBridge.ts` connects to nothing and rejects every write.** The sample
  cannot run a command or pair a device.
- It must answer every read the app makes on load. A new read without an answer
  shows as an error.
- It leaves `remoteMode` unset, so the sample does not look like a paired
  device.
- Its projects and conversations are original and generic.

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
- Do not advertise a feature before it ships. Shared-channel routing is not
  announced.
- `scripts/showcase-regressions.test.mjs` checks the page's structure. It does
  not prove that a deployment worked.
- Analytics rules are in
  [Browser control and product measurements](./web-access-and-analytics.md#analytics-boundary).
