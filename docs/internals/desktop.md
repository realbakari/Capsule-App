# Desktop product spec

Keep this file in lockstep with the app. If you change a user-visible flow, update the matching section here in the same change. Architecture lives in [ARCHITECTURE.md](../../ARCHITECTURE.md). ACP harnesses live in [harness.md](harness.md).

Capsule is a workspace, not a clone of any other agent product. Quality bars elsewhere are allowed; product copy, comments, and docs must not name those products.

---

## Workspace reload and waiting turns

Draft restoration runs before the newly selected composer paints, so it cannot replace text typed immediately after switching projects.

An empty, untruncated text preview identifies the empty file and offers
the existing editor when permitted. Action menus with no selection focus
their first option. Escape dismisses the top layer before its parent.

View → Reload refreshes the workspace document without reusing cached assets.
A main-frame navigation clears readiness until the replacement renderer is ready.
Repaint on load and readiness. The preload provides an opening status and a Reload
button after eight seconds if the workspace has not mounted. The workspace error
boundary handles render failures. Smoke verification checks actual frame pixels
after reload and exercises close and reopen on macOS.

A tool paused for approval shows Awaiting approval. Keep the command in the
decision card. Announce an agent question distinctly from a permission request.
On a paired iPhone, suppress the jump action while the decision is in view.

## Public landing page

The public site (cpcl.dev) lives in `features/landing/`. It is dark only,
graphite and off-white like the app, and every colour is a token on `.site` in
`landing.css`: ground and three surface steps, three hairline strengths, three
text levels (each at least 4.5:1 on the ground), add/delete/warn, and the
illustration greys (`--art-*`). The app's own token names (`--text`,
`--text-muted`, `--border-color`, …) are aliased there because the policy body
is styled in `styles.css`. `main.tsx` forces the document to the dark theme on
public routes, so first paint and overscroll match the page. Type is the
system sans with tight tracking for headings and the mono stack for labels; no
serif, no web fonts.

The home page pairs a left-aligned headline and download actions with a
short overview of the path from planning to a pull request and a release link. **Download Capsule** jumps to the
installers and source command. **Quickstart** opens the guide at `/docs`.

Desktop, Board, iOS and Review share a checkout example. The Board sample lets visitors mark a task done, see two dependent tasks start, and reset the example. The tabs support arrow
keys, Home and End and link to the relevant guide. Desktop embeds the
read-only sample above 899px. iOS shows a simulated phone request with a
reset and a path from Allow once to Review. Review reads the same sample
patch as the desktop bridge, with a file selector. No tab pairs a device.

The agent strip reuses the renderer's provider marks. Two local examples
let visitors try **Keep changes** or **Undo** on a cart fix and try an approval followed by
Keep or Reject. Neither runs a command or changes a checkout. Six tasks
link to their guides. The release summary and downloads use the same
published version as the changelog.

The features-page tour uses illustrations from `Illustrations.tsx`.
Each has one image role and no focusable controls. Its feature links
include Skills, the paired mobile app and Simulator. The FAQ owns
the full list of setup questions.

Motion stays inside the preview when a tab or file changes. The compact
thread reveals steps in order. Disclosures expand in place with
`::details-content` and `interpolate-size`; the tour's highlight slides
between tabs (measured, placed without motion the first time); the copy button
cross-fades to a check; buttons scale to 0.96 on press; link arrows nudge on
hover. All of it stops under `prefers-reduced-motion`.

Site disclosures carry a class (`site-summary`) because `styles.css` draws a
chevron on any bare `<summary>`.

The public site also has `/features`, `/about`, `/updates` (Changelog),
`/roadmap`, `/pricing`, `/resources` (Guides), `/faq` (Questions), and
`/support`. Titles are plain names. A shared shell owns the header (Features,
Docs, Changelog, Pricing, Source, Download), a menu button below 860px, and
the footer on every page, including policies. The tour uses keyboard-accessible
tabs; below 640px the five tabs share the row. Guides filter by category and
search, with an empty state that resets. The roadmap lists Available, Preview,
In development and Ongoing without dates. Pricing separates the free MIT
workspace from agent usage.

The site is served at `https://cpcl.dev` (`SITE` in `landing/site-content.ts`;
`index.html` carries the same origin for the home page). `build-public-pages.mjs`
gives each page its canonical URL, `og:url` and `og:image` on that origin, and
writes `sitemap.xml` and `robots.txt`. Pages keep the shell's dark
`data-theme`, so nothing flashes light before the stylesheet loads.

The documentation at `/docs` starts with a quickstart. The build reads
`docs/user/*.md` in the order defined by `scripts/user-guides.mjs`.
Add each new file to one group. Markdown is rendered with HTML disabled.
Local guide links resolve under `/docs`, with named headings for deep links.
Guide pages have previous and next navigation, a desktop section index and
a collapsible topic list on small screens. Copy page and code controls,
the active heading and keyboard search run in a standalone module.
The search index loads only on demand. No guide needs the desktop bundle,
the demo workspace or a connection to a running host.

The production build renders the marketing, policy and guide pages to HTML using the
same React components, with route-specific titles and descriptions and absolute
asset URLs. Hosting rewrites resolve these files, so direct and trailing-slash
URLs work without a catch-all route. The desktop entry stays unprerendered;
the public sample app remains isolated. Policy Markdown is converted before
the shared page renderer emits the final policy HTML.

## Shared channels

Relay emoji avatars retain their published glyph and color across messages,
mentions, member lists and thread stacks. Author, mention and member names open
a keyboard-accessible profile dialog with identity copy and external-agent host
explanation. Channel and thread composers share selection-aware Markdown
formatting and a searchable common-emoji picker. No host management or local
channel-triggered execution is implied by these controls.

**Channels** in the library navigation and **Shared channels** in the command
palette open a relay workspace independently of local conversations. A compact
directory contains community origin, search, joined filtering and creation.
It replaces the project sidebar in this view, without unmounting local work.
The titlebar offers Back to conversations and toggles the channel directory.
Browse opens a focus-contained native dialog searching loaded names and descriptions.
The introduction remains above history with browse, create and membership actions.
Connection details, refresh limits, Remember, Disconnect and Forget live behind **Connection
options**, not above the transcript. The relay integration boundary and limits
are documented in [channels.md](channels.md).

The channel header shows name, description, membership and a member stack.
Messages use relay profile pictures (initials on failure), compact author rows,
and collapse consecutive posts from the same author. Separate agent labels and
day separators stay. Threads, members and mentions share the same profile image.
No generated identities or substitute avatars are used. Reply, reaction and copy
controls appear on hover or keyboard focus, remaining visible on touch. React
opens a quick-reaction strip; counts stay as pills under the message and toggle
the same reaction. Mentions open a compact people list anchored to the composer.
Threads, members and settings use a side-by-side pane without dimming on wide
layouts. Thread width, stars, mutes and read markers are local to this device.
Narrow layouts hide the main channel while the auxiliary pane is open.
Create uses a native modal dialog with focus
containment and restoration. `⌥↑` / `⌥↓` walks the visible directory. Header
search filters only the loaded message window.

The composer grows with text, has an explicit-identity searchable mention
picker triggered by @ or its toolbar button, and a separate bottom toolbar with
mention on the left and circular send on the right. Duplicate names expose
shortened public identities. Settings use grouped details and spacious action rows.
Arrow keys navigate suggestions; Enter/Tab selects; Escape dismisses. Selected
names retain their identity only while the inserted token survives editing.
Tagged, unambiguous names render as inline prose chips, never inside code or links.
Enter sends, Shift–Enter inserts a line, and
IME confirmation does not send. Channel/root drafts and pending-send admission
live in a view-owned observable store, not in individual composers. Remounting
cannot resubmit a pending post; success clears only the submitted revision.
Both picker entry points prevent Enter from implicitly submitting the form.
Identical polling snapshots and callback changes do not acknowledge unread again.
New polling results preserve a reader's position unless already near the end;
**Latest messages** returns to the bottom. Members can invite or explicitly
confirm removal of existing identities; relay permissions are authoritative.
Channel settings show relay-reported visibility, type, archive state and ID,
without inferred presence or ownership. Name/description edits, archive/unarchive,
leave and delete use explicit controls. Archive/leave require confirmation;
deletion additionally requires typing the channel name. Missing metadata stays unknown.

Shared-channel reads and writes are unavailable to paired previews. Message
action bars in both channel and thread feeds offer **Run with Capsule** on
joined channels. Its native dialog selects a project and an agent (listed by
display name only) and explicitly starts a Supervised conversation through the
existing runtime route. Permission details sit behind an expansion before
starting. The dialog then shows the agent's name and a plain status
(`channelJobStatus` in `ChannelJobs.tsx`: Working, Needs your approval, Done,
Stopped and so on), Open conversation, Stop and an editable result preview with
explicit Share reply to thread. User-facing copy says "agent", never "harness"
or "route". Admission is deduplicated in main, not by the mounted dialog.
Focus returns to the action on close; stale polls cannot replace an action's
response. There is no agent provisioning, hosted runtime,
or implicit repository access from other members. Manual connection-scoped run links
are not durable; project conversations are.

Both channel and thread composers expose **Connect an agent**. Its
native dialog (**Channel agent**) selects a project and an agent, explains automatic reply publication and
Supervised permissions, and requires explicit enablement. The collapsed control
shows the destination, project, Ask Capsule / Chat only selector, latest active
run, Open conversation, approval access, Stop and errors. Ask Capsule sends
the reserved `@capsule` prefix without notifying unrelated hosted agents.
Bindings and thread contexts persist; Pause is available in the same control.
Only the connected identity's new addressed messages execute, including those
sent from its other clients while the desktop is connected. Other channel
members cannot invoke the local harness. See the channel adapter for restart,
queue and bounded history semantics.

Remember on this device is available only with protected credential storage.
Saved URL/key pairs are restored on opening Channels after restart. Disconnect
stops the current connection without deleting saved details; Forget removes
them. A connected user can save without entering their key again. Failed
restores retain the saved URL and offer reconnect/forget; keys are never sent
back to the renderer. Temporary credentials stay available if a save fails,
with a visible warning rather than a false saved indicator.

## Conversation typography

Markdown prose uses a 1.65 line-height, .85em paragraph spacing and 600-weight
emphasis. List markers inherit the prose color. Existing user text-size settings
remain authoritative; this changes layout, not stored messages. Dark/light,
narrow/wide and enlarged-text fixtures exercise Markdown independently of
which runtime carried a turn.

## Colour and theme tokens

Every colour in the app's stylesheets comes from `packages/ui/src/tokens.css`,
which defines the dark and light values. A translucent wash or border is
`color-mix(in srgb, var(--text) N%, transparent)`, so the same rule reads as a
light wash in dark theme and a dark one in light theme; a fixed white or black
belongs only on surfaces that are always dark or always light (the simulator's
screen, an embedded page, text over an image). The shadcn-style tokens such as
`--border` and `--muted` hold bare HSL channels and are only valid inside
`hsl(var(--x))`; use `--border-color` and `--text-muted` as colours.

Icons in the shell come in three sizes: 12px inside rows and chips, 14px in
buttons and 16px in navigation. `icons.tsx` draws 12px ones with a heavier
stroke (2.25) so they stay readable.

Text has three levels: `--text`, `--text-muted` and `--text-faint`. With the
default palettes even the faint one reaches 4.5:1 on the canvas, the sidebar,
menus and sent messages, and on hovered and selected rows of the first two
(`theme.test.ts`), so quieter text needs a lighter weight or smaller size, never
opacity.

Scales live in the same file: type (`--text-3xs` .625rem up to `--text-xl`,
with `--text-ui` .875rem as the default for UI text and `--text-message`
.875rem at line-height 1.625 for replies), corners (`--radius-xs`
to `--radius-2xl` and `--radius-full`), control heights (`--control-h-xs` to
`--control-h-lg`), stacking layers (`--z-sticky` up to `--z-toast`), overlay
motion (`--motion-overlay`, `--enter-scale`, `--press-scale`), one focus ring
(`--focus-ring` with `--focus-offset` or `--focus-offset-inset`), and surfaces
for sent messages (`--surface-message`) and wells (`--surface-sunken`). Every
popover and menu shares one surface rule at the top of `styles.css`, which the
surface regression checks across themes; dialogs end on a footer band.

Overlays enter with an ease-out fade from `--enter-scale` and never animate
`all`. Dialogs grow from the middle of the window. Popovers grow from
their trigger: each placement path (`useAnchoredPopover`, `HeaderPopover`)
writes `originToward(trigger, panel)` as an inline `transform-origin`, over
`--motion-instant`. Menus (`.menu-select-pop`, `.action-menu`) and search
palettes (`.palette`) open many times a day, so they appear without animation.
Every key cap shares one rule beside the menu rules in `styles.css`; menu rows
print their shortcut as plain text. Menu rows take `--radius-xs`, which is
`--popover-radius` less the panel's 0.25rem padding, so a highlighted row sits concentric in the panel.

Close-up rules, each checked in both themes:

- A prompt bubble has a hairline of the text colour, so it keeps its edge over
  any backdrop. A prompt sits closer to its answer than to the turn before it.
- Every block in a reply (paragraph, list, table, code, quote) is 0.8em from the
  next. A table column keeps its longest word, then the table scrolls.
- A field is at least `--control-h-md` tall, and a button beside it matches.
- A sticky header stays opaque on hover. `.file-diff` uses `overflow: clip`,
  since `hidden` would stop its header sticking.
- Over a backdrop the conversation fades out above the composer by its own mask.
- A confirmation that covers several things lists them (`ConfirmState.items`).
- Increase Contrast strengthens lines and quiet text in `tokens.css`.

Toasts enter by dropping in 0.5rem and leave by rising 0.25rem over
`--motion-fast`. The stack holds a removed toast for that fade whatever removed
it (its timer, a button, Escape, ⌘Z); the leaving copy is `inert` and hidden
from assistive tech.
A toast replaced under the same key is an update and does not fade a copy.
A toast's timer runs only while the window is visible and focused
(`visibilitychange`, `focus`, `blur`), the pointer and focus are outside the
stack, and the toast is not expanded; a resumed timer has at least 1.5s left.
The store (`lib/toasts.tsx`) keeps `visible` (at most `TOAST_LIMIT`, 3) and
`waiting`. A full stack drops its oldest toast with the least at stake (undo,
then any action, then an error or standing toast, then plain news); a newcomer
with less at stake than everything on screen waits and is promoted when a slot
frees. A toast takes an `action` and an optional `secondaryAction` (drawn as a
quieter button before it). An error toast has a **Copy error** icon button
(title and detail). When the title's ellipsis or the detail's three-line clamp
cuts text, **Show more** expands the toast in place (detail scrolls past half
the viewport) and **Show less** folds it.
Slow requests share one `slow` notice that lists every request still waiting,
named by what the person waits on (`requestLabel`: "the agent", "Git", "the
conversation", "GitHub", …), never by bridge method. Reads Capsule makes on
its own are not watched (`BACKGROUND` in `slow-requests.ts`: `gitStatus`,
which runs on focus, on `git-updated` and with Review). A failed background
status read keeps the last good status and lands in `gitError`, shown under
Changes in Conversation details with a dot on the list icon; it never becomes
the thread's notice.

Settings › General's Notifications card opens with **Notify me**, a preset
select over `notifyRunComplete`, `notifyApprovals`, `notifyLongCommands`,
`bounceDockOnAttention` and `dockBadge` (`NOTIFICATION_PRESETS` in
`ConfigurationSettings.tsx`). No preset is stored: the select shows the preset
the switches match, or a disabled **Custom**. Those five switches sit under
the card's Advanced fold; In-app notifications
(`inAppNotifications`) and Notification sound stay visible, outside the
presets.

Thread notices follow one table, `noticeChannels(kind, focus, settings, quiet)`
in `@capsule/shared` (`notices.ts`). Focus is `thread` (that thread is in the
chat view of a focused window), `app` (the window is focused, elsewhere) or
`background`. `thread` gets nothing; `app` gets a toast if `inAppNotifications`
is on; `background` gets a desktop notification if the kind's switch is on,
with `silent` from `notificationSound` and a Dock bounce (macOS) or taskbar
flash (Windows) from `bounceDockOnAttention`. The per-kind switches gate only
the desktop notification, so "Only in the app" keeps toasts. `quiet` (a
snoozed or settled thread) drops everything but a decision. Copy comes from
`runNotice`, `approvalNotice` and `longCommandNotice`, shaped by `toastText`
and `desktopText`: the thread title leads, then what happened and its detail
(a failure's first line, a usage limit's reset time, the question, the action
awaiting approval).

The main process decides the desktop half (`notifyThread` in `main/index.ts`)
and the renderer the toast half (`features/triage/BackgroundActivity.tsx`),
each passing its own focus to the same table, so a focused window never gets
both. The renderer hears of settled runs from run frames, of approvals from the
pending list, and of long commands from a `long-command` state command main
sends. Opening a thread dismisses its toast. When the table draws no toast for
another thread (in-app notifications off, a settled thread, a background
window), `BackgroundActivity` writes the same title and detail to its own
polite `role="status"` live region (`.sr-only`, `data-background-announcer`),
a fresh node per announcement so a repeat is read again. Snoozed threads and
the thread on screen are never announced there; a drawn toast speaks through
its own live region instead, so nothing is read twice. `DesktopNotices`
(`main/desktop-notices.ts`) holds desktop notifications for `BURST_MS` and
sends a burst as one (`coalesceNotices`: latest notice per thread, most urgent
first, click opens the most urgent), closes a thread's older notification when
a newer one goes out, and closes one once every thread it names has
`lastViewedAt` after it was sent. The menu bar menu is built as data by
`trayMenuTemplate` (`main/tray-menu.ts`): a status line, up to eight waiting
threads with project sublabels, New Conversation, Recent (six active threads by
activity, minus those listed), Show Capsule, Settings… and Quit Capsule;
accelerators are shown, not registered. The Dock badge and the menu bar extra both
read the latest run per thread (`listLatestRunStates`), so an old failed turn
is not counted as waiting.

The sidebar footer carries no update text. `UpdateButton` (in
`features/shell/`) is one round icon button at the right end of the footer row,
drawn only while an update needs a decision or is on its way; idle, checking
and development builds draw nothing. It stays mounted then, because the update
toasts come from it, and Settings › About and the palette still check. The
footer has no Gateway dot either: a healthy connection says nothing, and the
titlebar shows its button when the connection drops (never in direct runtime
mode, where the palette's **Connect Gateway** entry is left out too).
`updateButtonView` in `lib/updates.ts` maps the
merged update status to its glyph, action and tooltip: a spinning refresh while
preparing a restart, download arrow with a dot (available), a
progress ring (downloading), and a circular arrow with a check badge
(downloaded). The available, downloading and downloaded states sit on a filled
round surface. A failed background check draws nothing; a failed download or
restart keeps its offer and says "Click to retry". Toasts come only from
`updateOutcomeToast`, for a check, download or restart the user started (an
error, or "You're up to date"), and from `updateDownloadedToast` when the status
moves into `ready-to-install`, with a **Release notes** action to
`releaseNotesUrl(status)`: the merged status's `url`, which main fills with the
release page for `latest` (`releasePageUrl` beside `UPDATE_REPO`) when the
GitHub fallback check has not supplied one, else https://cpcl.dev/updates.
Before `quitAndInstall`, `Updater.install` calls `recordInstall(latest)`, which
writes `update-install.json` (`{ from, target }`) to userData. The next
packaged launch reads and deletes it (`takeNotAppliedUpdate`); when `from` is
still the running version and `target` is not (`notAppliedVersion`), the
`Updater` starts with `notApplied`, carried on the merged status until another
install starts. `UpdateButton` shows `updateNotAppliedToast` once with
**Retry**, the button reads "Capsule X didn’t install. Click to try again." and
About says the same; Retry checks and then downloads (`retryInstall` in
`useUpdates`) before the usual restart offer. The restart confirm names the version.

`installUpdate` in main waits instead of refusing when `desktopHasWork()`: it
sets `installWhenQuiet`, reported as `waiting` on the merged status, and
`installOnceQuiet` tries again a few seconds after a run ends, because a queued
follow-up starts right behind it. `installUpdate(false)` stops waiting. Idle
shells are ended by `prepareInstall`; busy ones still refuse.

**Opening the workspace.** The window is created before the engine starts and
before the login shell is read, so neither holds it back. `startEngine` keeps one
promise every `handle` call waits on. When it fails, `discardEngine` closes what
was opened and `startFailed` is set. `retryStartup` is registered with plain
`ipcMain.handle`, since anything behind the failed promise can only repeat it.
Channels marked `withoutWorkspace` (update status, check, download, install and
diagnostics) answer without an engine. A pending migration first runs
`VACUUM INTO capsule.sqlite.before-update`. The main window runs with
`sandbox: true`, so its preload cannot import Node modules; the home folder
arrives through `additionalArguments`.

A development
build is `development` on the merged status from the first read (main seeds
`Updater` as unavailable when it cannot install): the button is not drawn;
About's button is disabled and gives the reason. The button is not rendered on a paired
device (`api.isDesktop === false`), since checking, downloading and installing
are write channels that act on the host.

**Interface size.** `ZOOM_STEPS` in `main/window-state.ts` (80 to 150 percent)
backs Zoom In, Zoom Out and Actual Size, and is saved with the window's frame.
macOS draws the traffic lights at a fixed size, so main moves them with
`trafficLightPosition` and the renderer divides their inset by `--window-zoom`,
which the `zoom` event sets. Coordinates sent to a native menu are scaled by
`popupPoint`. Pages in the built-in browser follow the window.

**Radio rows.** `moveRadioFocus` (`lib/radio-focus.ts`) gives a row of
`role="radio"` buttons one Tab stop with arrows, Home and End. Moving does not
choose, since choosing writes a setting.

**Unsent text.** Drafts and open queued edits are stored per project and thread.
`forgetDrafts` removes them after a thread or project is deleted; an archived
thread keeps its own.

**Close Tab.** `⌘W` dispatches a cancelable `capsule:close-tab` in the page
(`useCloseTab`): a focused terminal closes its tab, asking first when it is busy,
and focus in the side panel closes the panel. Main closes the window only when
nothing took the event or the page does not answer within a second. The window
closes from main, so its own close checks still run.

`TooltipLayer`, mounted once in `App`, gives every element with a `title` a
styled tooltip on hover or keyboard focus. It holds the `title` aside while
the tip shows so the native one does not appear too, and draws a trailing
shortcut such as "(⌘J)" as a key. The first tip waits and fades in; moving to
the next control while one is up shows it at once with no entrance
(`data-instant`). The tip joins the control's `aria-describedby`, next to any
description it already had; only the key does when the text repeats the name, and
a control named by its `title` alone keeps that name while the tip shows. It is
placed in a layout effect, so it never paints at the
wrong position first.

`scripts/check-css-tokens.mjs` runs in `pnpm lint`. Besides colours it fails
on a font size under 0.9rem or a corner radius of 4px or more written as a raw
number, and on a declaration whose parentheses do not balance. It fails on a `var(--x)`
that nothing defines and that has no fallback, on a channel token used as a
colour, on `--focus-ring` used as part of another outline, and on any rise in raw colour literals over the count recorded in
`scripts/css-colour-baseline.json`. After removing raw colours, run it with
`--update` to lower the recorded count; it refuses to raise it.

## Shell

New profiles default to Direct execution and do not attempt a Gateway connection
on startup. Settings → Agents owns the runtime selector, **Where agents run**
under New conversations → Advanced (ACP and native session transports); Settings → Gateway presents the optional connection. Saved defaults
and existing conversation routes are preserved. The readiness display uses
actual connection state, never just the presence of a Gateway adapter.
Shell indicators describe the optional Gateway without calling local agents
offline. Harnesses shows Gateway recovery only for a Gateway-routed selection;
ready local agents remain startable without that connection.
The settings search and section reset target Agents for the runtime preference.
Local Claude Code readiness checks its separately installed ACP adapter. New
local Codex sessions check the CLI itself and use native app-server; legacy ACP
threads retain their adapter. Copilot, Gemini and Grok use their CLI's ACP
commands; native Muse is included in the direct-capable list. Sidebar approval badges use
their own styling and cannot inherit conversation-card spacing.

Native Muse reasoning defaults appear in the shared Agent settings surface in
the composer and Harnesses. Unknown, pending and rejected values remain
distinct; accepted native settings apply to future turns. Paired viewers cannot
write them. Usage's **Limits** section displays provider subscription observations through
the read-only cached `providerUsage` channel. It labels stale/clock-skewed/reset
observations, preserves failed reads with a warning, selects rather than merges
conversation sources, and clears closed sources. Its one-minute timer ages the
display only; it never polls the CLI or provider. Reconnection and dedicated
`provider-usage` invalidations refresh the snapshot without reloading workspace
state.

Folder selection, file mentions, and attachment labels accept Windows and Unix
separators. The renderer normalizes only derived display/mention strings;
attachment validation still receives the original native path.

```
┌ Sidebar ┐┌ Titlebar ──────────────────────────────── Inspector toggle ┐
│         │├ Conversation / other views ┐┌ Inspector (optional)        ┤
│ Projects││ Transcript                 ││ Launcher / Files / Review … │
│ Threads ││ Composer dock              ││                             │
└─────────┘└────────────────────────────┴──────────────────────────────┘
```

- Graphite and off-white, both slightly warm: `#1A1917` and `#F8F7F4` by default.
  A saved palette that still holds an earlier default moves to these
  (`RETIRED_DEFAULTS`); a customised one is kept. No purple. No app mark in the
  titlebar. Readable text is never under 11px (`--text-3xs`).
- Surface steps are small. The dark palette lifts raised surfaces about 3% off
  the canvas (`appearanceCssVars` `elevatedMix`), borders are about 8% white,
  and `--bg-active` (pressed, selected) sits 3% above `--bg-hover`. Popovers
  share a 10%-of-text hairline and a long soft shadow (`--shadow-raised`).
- No rule under the titlebar or the sidebar header; the transcript fades out
  under the header with a 1.25rem top mask on `.conversation`. The breadcrumb
  shows the project muted and the conversation in full text.
- The transcript column defaults to 46rem. Replies render at 90% text colour;
  code blocks in a reply sit on a faint fill with no frame or header band in
  dark (`--reply-code-bg`, `--reply-code-border`).
- 52px titlebar is an Electron drag region. Interactive controls must be **no-drag children of the titlebar**, not `position: fixed` overlays. Fixed siblings are swallowed by `-webkit-app-region: drag`.
- Centered chat column. Glass composer dock. The agent and model picker uses a quiet resting state with hover and keyboard focus feedback. Send keeps its press feedback without scaling under Reduce Motion. Inspector closed until opened (`⌘\`, the command palette, or the titlebar control). Width persists as `capsule.inspectorWidth`.
- Sidebar and inspector resizing share a pointer-owned interaction. Release
  applies the final coordinate even without a move; cancellation, lost capture,
  window blur, hiding and unmount remove its listeners. Inspector restore and
  dragging share the 340–1080px limits, with room reserved for the conversation.
- A persisted failed turn owns its inline error. A normalized duplicate IPC
  notice is suppressed at the top, including after dismissal. Notice-only
  failures and unrelated notices remain visible. Dismissal keys include the
  thread, run, and error so a later attempt is not silently dismissed. Failed
  sends keep their existing draft/attachment recovery. Exact cancellation
  acknowledgements are filtered from displayed history without deleting records.
- At narrow widths, titlebar actions shrink before the project/thread breadcrumb;
  composer controls wrap inside their own row instead of overlapping Attach or
  Send.

---

## Sidebar

- **Group conversations → Filter projects…** narrows every conversation grouping and message search to the selected projects. The filter is saved in guarded localStorage (`capsule.sidebarProjects`) until cleared. Opening an excluded thread adds its project to the filter. Board and global search keep their own scope. The project picker supports search, arrow keys, Enter and Escape.

- **Recent** is the default list: one flat list across projects in two sizes.
  What waits on you comes first, in one tray (`.sidebar-waiting`): each
  conversation there (`.thread-ask`) has its title, what to look twice at, its
  request or question in full up to eight lines, then its project, how many more
  requests wait and the agent's mark. It only tells: answers stay on the card in
  the conversation. Every other conversation is one line (`.thread-quiet`): its
  project's mark, title, pull request, pin, agent's mark, and status or age, pinned first and
  then by latest turn. The preview and the row's description name the project,
  agent, branch, automation and why a turn failed. A comparison stays one row in
  the quiet list even while a candidate waits. Hover actions take the status's
  place. Work in flight or waiting on a decision stays in the
  list whatever its shelf says; the rest of what is snoozed or settled waits in a
  shelf below (`.sidebar-shelves`), and the **Projects** shelf keeps every
  project's row, menu and new-conversation button within reach.
- **Group conversations** switches between Recent, project, status and tag
  grouping. The validated, local-only `capsule.sidebarGrouping` preference falls
  back to Recent on invalid or denied storage. Status groups use the
  existing all-project latest-run summaries: Needs you, Working, Ready for review,
  Other conversations, then folded Snoozed and Settled shelves. Each active thread
  appears once, with project-name context. Completed with a result is
  reviewable, not verified; unread is its own state (see Thread triage). Live groups are
  uncapped; settled groups show 20 rows plus expansion, keeping selection visible.
  Pinned rows precede recency/ID ordering; drag reorder is project-mode only.
  Projects nobody has dragged come first, newest created first, so editing one does not move it.

- Project rows are a four-column grid: chevron, icon, title, status. Thread rows
  have three (`sidebar-rows.css`): one lead slot, title, status, so a title
  starts under its project's icon and list labels, Show more, shelves and the
  rename field line up with it (`--sidebar-title-inset`; a project's own rename
  field uses `--sidebar-project-title-inset`). The lead slot holds the unread
  dot, else the pin, else the worktree mark. A pinned row with news shows the
  dot at rest and its Unpin button on hover or focus. A quiet row in Recent leads
  with its project's mark and keeps the pin beside its status. Hover actions sit outside the grid. Project rows
  show a discovered or user-selected icon when one is available.
  The engine caches icon data for 60 seconds (missing icons for 5 seconds),
  bounded to 128 entries and 16 MiB. Changing a project's icon or root clears
  the cache, as does deleting a project. Warm workspace reads do not reopen icons.
- Rows show the **project or thread name only**. A card adds its project and branch. Do not put folder paths under rows or in the titlebar.
- Collapsed project status prioritizes waiting approvals, then working turns,
  then failures, independently of thread order. A collapsed project also shows
  how many conversations it hides (`.project-hidden-count`).
- The sidebar titlebar carries a compact Capsule wordmark, the hide control,
  and Back / Forward over visited places (`⌘[` / `⌘]`, also in the
  palette; the tooltips name the current keys through `withShortcut`). A place
  is (project, conversation, view), so Back from Settings or the board lands on
  the conversation under it. Changes are recorded by effect in
  `navigation-history`, bounded to 50 places; a move made by Back or Forward is
  not recorded as a new place, and archived or deleted conversations are
  pruned. Mouse buttons 3 and 4 (a `mouseup` listener in the workspace) and the
  macOS three-finger page swipe (`BrowserWindow` `swipe` in main, sent as the
  `history-back` / `history-forward` state command; left is back) travel the
  same history. Two-finger swipes stay wheel events for the sidebar swipe.
- Lists sort by activity, `threadActivityAt` in `lib/sidebar.ts`: the latest
  run's start or finish from `listLatestRuns`, else the thread's creation.
  `session.updatedAt` is a record stamp that every rename, pin, title
  regeneration and setting moves, so nothing orders or labels by it. The row's
  age, its preview, Recent, By tag, By status, a project's settled tail and the
  palette all read activity.
- The sidebar publishes the thread ids it drew, in document order, after every
  render (`publishSidebarOrder` in `lib/session-cycle.ts`, read from
  `[data-thread-id]`). `⌃Tab` / `⌃⇧Tab` and `⌘1`–`⌘9` (`go-to-conversation-N`,
  Control elsewhere) walk that list, so they skip folded projects, closed
  shelves and rows past Show more. Settings replaces the list with its
  sections, so the last list drawn stays in force. Holding the primary modifier
  alone for 200 ms (`useJumpHintsHeld`) shows each of the first nine rows'
  current binding in place of its age. The model picker numbers its own rows
  with the same keys while focus is inside it; the workspace skips the jump
  then, and the hints hide.
- Off macOS, a shell keeps Control chords: `inShell` and `reachesShell`
  (`lib/keybindings.ts`) let through only terminal bindings, toggle-terminal,
  chords with Shift or Alt, and `Ctrl+Tab`.
- Picking rows (`lib/thread-selection.ts`) is sidebar state on the desktop only:
  primary-modifier click, Shift-click over `readSidebarOrder`, Shift with the
  arrows, Escape to let go. A selection drops threads that leave the list. With
  two or more picked, the row menu comes from `features/triage/bulk-actions.ts`:
  actions run one after another and share one toast with one Undo, failures are
  named, and Delete inspects each worktree before its one confirmation.
- New conversation reuses a blank one (`blankConversation` in
  `lib/workspace-selection.ts`) with the same project, agent, route, workspace,
  permissions and turn mode. Drafts, queued work, runs, messages, a pin, a tag
  or a given name rule it out, and so does a worktree over a day old, whose
  branch starts from an older base.
- When the selected thread changes, its project unfolds and its row scrolls
  into view; folding the project that holds the open thread still sticks.
  Recent keeps the open thread listed past its cut. Folded projects
  (`capsule.sidebarFolded`) and each project's Show more depth
  (`capsule.sidebarShowMore`) persist in guarded localStorage.
- Sidebar search is a list: `↓` / `↑` move a highlight through the drawn thread
  rows and then message hits (`useMessageSearch`, shared with the palette:
  `api.search` after 150 ms, keeping the last results until new ones arrive),
  `Enter` opens the highlight or the first result, `Esc` clears. A message hit
  opens its thread through `findInThread`, which selects it and opens
  `ThreadFind` seeded with the query. Find state carries the thread it belongs
  to, so selecting another thread closes it without an effect racing the seed.
  Text is folded for case and accents (`foldText` in shared, registered in SQLite
  as `capsule_fold`). `searchMessages` stops at its limit and leaves archived
  threads out, and both lists say so. `search()` no longer loads runs; the empty
  `runs` field stays for clients that decode it.
- Search with nothing found says so, and shows how many more matches a folded
  project holds. The sidebar edge is a separator: drag it, or focus it and use
  the arrow keys. The width is saved on release.
- `F2` or a double-click on a project's row renames the project; a click on a
  control inside the row does not.
- Focus: a dialog or menu returns focus to what opened it
  (`lib/focus-return.ts`). Escape closes only the top layer. Panel keys and
  palette commands used from Settings or Board return to the conversation.
- Rename: `F2` on a focused row, double-click, or the menu. Enter during IME
  composition (`isComposing` / key code 229) does not save. One save runs at a
  time; the field always closes and keyboard saves return focus to the row.
  `renameSession` never rejects: an empty title or a failed write becomes a
  notice and the old title stays. The titlebar field follows the same rules.
- Unpinning (row glyph, menu or palette, all through `pinSession`) shows an
  **Unpinned** toast with Undo, which re-pins and restores the previous order
  with `movePinnedSession` (`restoredPinOrder`).
- The toolbar is one row: search, the **Group conversations** `MenuSelect`
  as an icon, Add project, and New conversation (a pen icon,
  `NewConversationButton`, whose tooltip is only its name and shortcut). New conversation's context menu holds New temporary
  conversation and From a GitHub issue…; the palette lists both too. A
  read-only viewer gets neither Add project nor New conversation.
- Project rows keep their pull request, new conversation (pen,
  `createTask(projectId)`, expanding the project) and `···` controls in one
  `.project-actions` cluster at the row's end. Folded away the buttons take no
  width, so only a pull request count, once read, holds space; hover or focus
  opens them side by side. They used to be three absolutely positioned buttons
  at the same spot, so `···` covered the other two.
- Unpinned worktree threads without news show a small branch glyph in the lead
  slot; the row's preview names the branch.
  Search and project rows are flat by default;
  the active thread has a muted background. Settled, unpinned threads have no glyph.
- Hover or focus replaces the row's status column with at most one triage
  action and the overflow menu, without navigating: Settle on a ready or
  failed row, Return to active on a settled one, Wake now on a snoozed one, and
  none while a turn works or waits on a decision. A read-only viewer gets only
  the menu. The title gives up 1.5rem per action. Pin and archive live in the
  menu; a pinned row's pin glyph is an Unpin button that shows the pin-off
  glyph on hover. The agent mark sits before the age, and ages are
  right-aligned in a fixed 1.75rem column so they end in one line. Snoozed and
  Settled shelf headers put their count and a chevron that turns when folded
  at the row's end, in the age column.
  Delayed, portaled previews show full thread titles, project names, and recency,
  then one line each for what the row only marks or hides on hover: the agent,
  Paused, Working, a question, an approval, Failed or the wake time, Unread,
  Pinned, the worktree's branch and its pull request. The row's
  `aria-description` carries the same facts. Marks that hide on hover have no
  `title` of their own, and the preview closes while the pointer is on a control
  inside the row, so one popup shows at a time;
  project previews show conversation counts and the working folder. Escape,
  scrolling, resizing, collapse, and menus dismiss previews.
- Project mode includes six recent active conversations across projects, ordered
  by activity. Search and status mode omit this duplicate navigation list.
  Each project initially shows three settled threads, alongside all pins and
  live work. Both lists expand in batches and have a Show fewer control.
  A selected older thread remains visible beyond its project's settled preview.
- Active threads are indexed by project once per session snapshot. Status groups
  are calculated only in status mode. Previews read existing metadata without I/O.
- Hide with the traffic-light-adjacent control or `⌘B`. Width animates to 0; do not `display: none` the sidebar or the swipe-back target disappears.
- Both normal and Settings sidebars are `inert` while collapsed. Close any
  portaled menu and transfer focus to the visible titlebar toggle when needed.
  Thread-row keyboard handlers ignore events from nested action buttons.
- A project-name search retains that project's active conversations. A
  thread-name search filters its children instead of implying the project is empty.
- Two-finger swipe left on the sidebar hides it. A rightward swipe or drag from the left edge shows it (`useSidebarSwipe`).
- `···` opens an in-app **portaled** action menu (the sidebar `backdrop-filter` creates a stacking context that traps `position: fixed` descendants). Right-click uses the native Electron menu (`capsule:showContextMenu`).
- Project menu: rename, new conversation, change folder, **add folder**, open folder, copy path, delete.
- Thread menu: Mark unread / Mark as read, Settle / Return to active, Snooze… /
  Wake now (desktop only), rename, pin, Copy branch name
  (worktree threads), Keep / Tags… / Pause or Resume, open/copy folder when one
  exists, Apply to local checkout (the open worktree thread only), Export as
  Markdown…, Copy as Markdown, Share read-only link…, Hand off…, archive,
  delete. The sidebar row, its context menu, the titlebar menu and the
  palette's "This conversation" group share one action list
  (`features/triage/session-actions.ts`); a read-only viewer keeps only the
  copy items. Copy as Markdown goes through `threadMarkdown`, the same text
  Export writes.
- Archiving offers a ten-second Undo toast and Cmd/Ctrl-Z outside text inputs
  and dialogs. The palette's **Archived conversations…** opens a page of every
  archived thread (with its project) where choosing one opens it, and typing a
  name finds one from the first page; there is no separate History view. An
  archived thread is read only: `ArchivedBar` (Restore, Delete…) stands in for
  the composer, turn actions are gone and `sendBlockReason` refuses a send.
  Restore preserves messages and runtime identity; paired devices cannot archive
  or restore. `archiveInactiveSessions` leaves unread threads alone.
- Header popovers and model menus clamp to viewport edges and flip above their
  anchor when needed. Resize and scroll recompute placement without moving focus.
- A settled turn folds every row between its prompt and its last assistant
  message (tool groups and interim progress messages alike) under one
  `TurnTranscript` toggle: "Worked for {d}" or "You stopped after {d}", with the
  end time available on hover. Trailing tool updates after the final answer
  join this fold when no other messages or notes follow. Verification renders at the foot of that fold. No
  details row follows a turn that answered. A turn that was stopped or ended
  without a reply folds its work the same way, and with no work to fold it is one
  line: "You stopped this turn." `RunSummary` "Turn details" stays as its own row
  for failed or blocked runs, and completed ones that left neither work nor reply. Live runs add details only when they have work beyond
  inline tool rows. The live line (`TurnStatusLine`) is the last row of the
  running turn: a pulse, the current step's name and the turn's clock, opening to
  that step's details. The step it names is left out of the rows above
  (`current`). A waiting request replaces it until resolved, unless Stop needs to show recovery controls. `RunEventLog`
  ("What the agent reported") mounts only for a failed or blocked run; a turn
  that went fine has no event log in the transcript.
  Adjacent repeats with matching type, stream, truncation and text collapse
  within each visible page. Expanding restores all timestamps. The stored
  events and pagination cursors remain unchanged. Projects without artwork
  use a tinted initial in the sidebar, with the same name hash as on iOS.
- When a saved diff is unavailable, file activity comes from operation events
  and legacy tool reports. Chat text and approval prompts never count as
  edits. A read of a dirty file remains a read.
- `turnTranscript` (`lib/turn-timeline.ts`) also yields `note` rows
  (`WorkNote`, drawn by `WorkNoteRow`): `reasoning` from `thinking` events,
  one row per uninterrupted stretch, only once the run has settled (the live
  steps card owns it while running) and never when `reasoningSummary` is
  `hidden`; it renders as a closed "Thought" row whose body mounts on open.
  `decision` from the engine's `approval.resolved` (only rows carrying
  `data.decision`; a runtime's own frame of that type is ignored) and
  `question.answered`: "Denied: …", "Not answered", "Answered: <answer>". An
  allowed request adds no row, since the step it allowed is already there. `compaction` from `compaction` events,
  consecutive frames merged; it renders as a `CompactionDivider` outside the
  Worked-for fold. `notice` from `notice` events: one quiet line per cause, left
  out of copied replies. A `waiting` notice adds no row; `TurnStatusLine` shows it
  until the next output.
- `BackgroundWork` draws the same status line between turns, naming what the
  agent still runs, with **Stop** (hidden for the read-only viewer).
- A tool step shows a red `exit N` for a non-zero `details.exitCode`. Output
  split into `output` and `outputTail` renders head, an italic "… N lines not
  kept …" marker, then tail, with "Showing the first H and last T lines" under
  it; Copy copies those three parts. A later output snapshot replaces the
  earlier head, tail and count together.
- A message's `.who` caption (time, copy, rate, edit, branch) is hover/focus
  chrome, always shown on touch; a steer tag stays visible. Its time and the
  Worked-for end time use `formatStamp` (time today, "Yesterday 10:42", the
  short weekday within six days, then a short date with the year only when it
  differs) in a `<time>` element whose title is `formatFullStamp`. User prompts
  fold behind "Show full message" (`LongPrompt`) only when the prompt is at
  least twice the 11rem folded height (`shouldFoldPrompt`), so a fold always
  hides as much as it shows.
- A turn whose prompt is `/compact` or `/context-compact` renders as a
  `CompactionDivider` keyed to its run's status, never as a bubble and reply.
  A compaction the agent did inside a turn renders from its `compaction` event
  as "Context compacted automatically" (or "Compacting context" while a
  Gateway `phase: "start"` frame is the latest).
- Code blocks (`CodeBlock`): Copy copies `fenceText` (the source without the
  fence's closing newline; thread find searches the same text). **Wrap** is a
  per-block `aria-pressed` toggle setting `data-wrap="false"` (`white-space:
  pre`, sideways scroll inside the block). **Type in terminal** appears only
  when `MarkdownBody` gets `onTypeCommand` (MessageBody passes it only when
  `api.isDesktop === true`) and `terminalCommandFrom` accepts the block: a
  closed `sh`/`bash`/`zsh`/`fish`/`shell`/`console`/`terminal` fence of one
  line, at most 1,000 characters, no C0/C1 controls or bidi overrides, with a
  leading `$ ` dropped. It calls `requestTerminalCommand` and opens the dock,
  which types the command into a fresh shell without Return.
  `terminalInput` is a write channel no paired scope holds, so the remote
  viewer never draws the control.
- Inline code becomes a file chip only when it ends in a known file extension.
  Branch names, folders and owner/repo pairs stay plain code.
- Pinned threads sort by `sessions.pin_order` (schema v9) and can be reordered
  with drag and drop. Unpinning clears the order value.
- The folder-plus control adds a local project. The adjacent Git control opens
  repository cloning; clone is delegated to
  `git clone --progress -- <url> <destination>` with no shell, and a project row is
  inserted only after it succeeds. The dialog names the clone with an `id`: main
  sends `clone-progress` state events for it, and `cancelClone(id)` ends that
  clone's own process group. A dialog closed over a running clone hands over to a
  keyed notice and no longer switches project. GitHub refusing a sign-in is tried
  once by the other protocol. A leftover folder is named, never deleted.
- The titlebar carries the project's mark and name, the conversation's name (a
  menu), three controls (details, terminal, panel),
  and the connection dot only while the Gateway is down. It has no Stop: the
  composer's Stop button and Esc, the palette's **Stop the running turn** and
  the running turn in Conversation details cover it. Workspace controls live
  in **Conversation details** (`SessionDetails` in `SurfaceBar.tsx`): the
  folder row with Reveal in Finder, the Open in split
  button (see Open in below; its list ends with Open in Terminal, the system's
  terminal app, apart from the dock's toggle), the branch (`BranchRow`: a filterable menu of
  local branches, then `GitStatus.remoteBranches` under **Remote**, which
  `checkoutBranch` turns into a local tracking branch with `checkout --track`,
  and a **Create branch <prefixed name>** row through `gitCreateBranch`; a
  branch in `checkedOutElsewhere` opens the thread whose folder is that
  worktree, or is disabled naming the folder; any paired device sees the name
  only, since every branch change is a write channel), `ProjectActionsControl`
  and `CommitControl` as rows, and Initialize Git. Their menus open from inside the popover;
  `HeaderPopover` treats a popover or dialog opened after it as its own, so
  clicking there does not close it, and Escape closes only the topmost layer.
  A paired browser sees the details but not these rows.
- The conversation name is a menu (`ThreadTitleMenu`): the same actions as its
  sidebar row, with rename in place, so they stay reachable with the sidebar
  collapsed.

---

## Folders

Project and thread paths containing spaces remain unchanged in the UI. Local
Gateway spawn uses a private alias internally; live cwd tuning is refused by
the engine instead of mutating the project while a thread is bound. Local spawn
does not tell the user to move the project. Remote Gateway errors explain
the need for a host-side path/alias without changing the selected runtime route.

A project is one or more real folders.

| Role | Stored as | Used for |
|------|-----------|----------|
| Primary | `projects.workingDirectory` | cwd, git, AGENTS.md, new chats, ACP `--cwd` |
| Extra | `projects.extra_folders` JSON (schema v6) | Additional file access in Files / preview / read / write |
| Thread worktree | `sessions.working_directory`, `workspace_mode`, `worktree_branch` (schema v8) | Isolated cwd, git, files, commands, and ACP `--cwd` |
| Project icon | `projects.icon_path` (schema v9) | Optional custom local image; otherwise common project icon paths are discovered |

Helpers: `projectFolderList`, `addFolderToProject`, `removeFolderFromProject`, `makePrimaryFolder` in `@capsule/shared`.

- Inbox (`name === "Inbox"`) is the projectless container. Default disk root is `~/Documents/Capsule`, with a dated per-thread subfolder. `⌘O` on Inbox **creates a new project** rather than rewriting Inbox.
- Composer chip shows the folder **basename** and opens the native directory picker. Extra-folder management is the project `···` menu and the Inspector Files root chips — not a second path in the header.
- Engine file APIs take an optional `root` that must already be attached. Git stays on the primary folder.
- A worktree conversation uses its own folder as the active primary root. File
  picker (`⌘P`), `@` mentions, Inspector, Terminal, Git, saved actions, and ACP
  spawn all resolve against it. Extra project folders remain available.
- Worktree creation uses `git worktree add -b` below the app data directory by
  default. Settings → Source control → Worktree location selects a host-local
  parent (`worktreesDirectory`) for new worktrees, still namespaced by project
  and session IDs. The main process validates absolute paths and rejects drive
  roots, including symlink aliases. Existing session paths are not migrated;
  cleanup uses the recorded path, not the current setting. The source-control
  section reset clears the override, and Settings search indexes the control.
  Switching modes is allowed only before messages, runs, or a live harness.
  Clean worktrees are removed with their conversation; dirty worktrees are
  retained and named in the engine log.
- **Worktree base.** `createWorktree(repo, dest, branch, { baseRef, upstream })`
  in `@capsule/filesystem` resolves the base, then runs `git worktree add
  --no-track -b <branch> <dest> <commit>` on the resolved commit, so the remote
  default never becomes the branch's upstream. The default is
  `origin/HEAD`, else `origin/main` or `origin/master` when present, else
  `HEAD`. A remote-tracking base is fetched with a refspec
  (`+refs/heads/<b>:refs/remotes/<r>/<b>`, 15 s timeout) unless this process
  fetched it in the last 5 minutes; a failed fetch falls back to the local copy
  and the result's detail says so. Refs from the renderer pass
  `parseGitRefName` (`@capsule/shared`, check-ref-format rules minus revision
  syntax) at the IPC boundary. `sessions.worktree_base_ref` records the base
  and `projects.default_worktree_base_ref` the project choice (schema v130,
  null = default).
- `listWorktreeBases` (read channel) returns the default, `origin` presence,
  the current branch and up to 80 local and remote branches by commit date.
  It never fetches. `setSessionWorktreeBase` (write) runs `git reset --keep` in
  an empty thread's worktree, refused when the tree is dirty or the branch has
  commits no other branch or remote has. The composer shows **from <base>**
  (a searchable `MenuSelect`) only for a worktree thread with no messages and
  no active run, and not on a paired viewer. The project page has a
  **Worktree base** row using the same picker with "" meaning follow the
  default. Worktree setup is Capsule's, so direct and Gateway threads differ
  only in who later runs the agent in that folder.
- **Pull request threads.** `startPullRequestThread` (write) fetches
  `+refs/pull/<n>/head:refs/capsule/pull/<n>` from `origin`, then fetches the
  head branch; if `origin/<head>` is the same commit the PR is same-repository
  and the branch is named `<head>` with that upstream (when the name is free),
  otherwise `<prefix>/pr-<n>` (`-2`, `-3` when taken) with none. Worktree target
  creates the session through `createSession` with that base and branch; local
  target refuses a dirty tree, switches to an existing branch of the same name
  when no worktree holds it, else creates one. The thread opens with
  `pullRequestDraft` as its draft. Entry points are the PR list row (hover
  **Work on this**) and the detail **···** menu, both hidden when
  `api.isDesktop === false`. `gh` is not used for the checkout.

A project row in the sidebar carries `ProjectPullRequests`: a button that
opens a popover of the project's open pull requests (`listPullRequests`, behind
the main process's TTL cache). Lists are read only when opened and kept for the
session; the row shows a count once one is known. Choosing a row selects the
project, opens Review (`changes`) and raises `requestReviewPullRequest`
(`lib/review-commands.ts`), which the Inspector takes once it shows that
project. Hidden on a paired viewer (`api.isDesktop === false`).

The same **···** menu offers **Fix failing checks** and **Address review
comments** when there is something to act on. Both come from
`lib/pull-request-prompts.ts` (`fixChecksPrompt` over `checkRuns`,
`addressReviewPrompt` over `activity`, sanitised with `sanitizeUntrusted` and
capped at eight items) and draft through `onSteerAgent` like the menu's other
prompts. Checks are linked, not quoted: no log is fetched.

### Apply to local

A worktree thread can land its work on the project's own checkout
(`applyWorktreeToLocal(sessionId) -> ApplyResult`, `undoApplyToLocal(sessionId,
undoRef)`, and the read `worktreeApplyStatus(sessionId)`; the first two are
write channels). The git work is in `@capsule/filesystem` `apply-to-local.ts`.

- **Change set.** The worktree's whole state (`readWorktreeRevision`, a private
  index with `add -A`) diffed from the merge-base of the checkout's HEAD and the
  worktree's HEAD, as one `--binary --full-index -M` patch. Committed, unstaged
  and untracked work, deletions, renames and binaries all ride in it.
- **Landing.** `git apply --3way` runs against a private index seeded from the
  checkout's current files (then `update-index --refresh`, or every file reads
  as modified). The real index is never written, so the changes arrive
  unstaged; conflicts leave standard markers and are read from the private
  index's unmerged entries. A patch git refuses outright is rolled back from the
  snapshot and nothing is recorded.
- **Refusals.** A merge, rebase, cherry-pick or revert in progress, or unmerged
  entries in the real index, refuse up front with that reason. A dirty checkout
  is allowed: untouched paths apply cleanly, overlapping ones go through 3-way.
  The thread's own turn, or an agent working in the checkout, also refuses; the
  checkout takes the restore lease, so open terminals and saved actions there
  refuse too.
- **Undo ref.** Before writing, the checkout's files (tracked and untracked) are
  committed as a parentless commit at
  `refs/capsule/apply-undo/<session>/<epoch-ms>`. The commit message is
  `capsule-apply-to-local`, a blank line, then JSON `{at, files, paths,
  conflicts, branch}`; `paths` includes rename sources. Undo restores only
  `paths` from that tree through a private index seeded from the current
  files, so paths the apply created are removed and other edits stay. A
  successful undo deletes the ref. Deleting the thread deletes its refs.
- **Record.** No database column: the newest undo ref for the session is the
  record. Conversation details shows **Applied to local · Undo** while that ref
  exists and no run of the thread started after its `at`.
- **Surfaces.** Conversation details (Environment section, under the branch),
  the titlebar name menu (`apply-to-local`, disabled with the reason as its
  title), and the palette (`Apply worktree to local checkout`, disabled with the
  reason). All three read one status from `ApplyToLocalProvider`, refreshed on
  thread, turn and Git status changes. A clean apply shows a bottom toast with
  file count and Undo (10 s); conflicts open a dialog listing the files with
  **Open Review** (the project folder's Review, by leaving the thread for the
  project's draft), **Ask the agent to resolve** (a new local thread on the same
  agent, sent a prompt naming the files and branch) and **Undo apply**. Failures
  show an alert toast that stays until dismissed. Hidden on paired devices.
- **Routes and agents.** Git only, so the same for direct and Gateway threads
  and every harness.

---

## Inspector

The titlebar's `SurfaceBar` holds the same three controls everywhere, as the words
Details, Terminal and Panel, or as icons when the header is 44rem or narrower
(their accessible names stay the same). Left to right: **Conversation details** (a
`HeaderPopover`: folder and branch (a paired device also says it is reading
this computer), changes, whose line counts are the button that opens Review,
tags once there are any, and `BackgroundTasks`, left out when nothing runs: running project actions,
each with its elapsed time, a stop button, and, for actions, the last twelve
lines of output when expanded; it polls action runs only while open), the **terminal** toggle for the bottom dock (left off a paired viewer, which has no shell), then
**Toggle panel**. The panel shows one surface at a time; there are no tabs. Its
header starts with **Switch panel**, a menu of every surface `offered` on this
machine: Review, Browser, Simulator (a Mac desktop only), Files, Side chat (once
the conversation has a message), Agents and
Compare (a comparison thread only). The browser and simulator, which draw their
own header controls, show it as an icon. Keep computer awake lives in Settings
only, on by default; `AwakeHold` lets go a minute after the last work ends, and at
once when turned off or quitting. The empty panel lists only what `applies`: `Surface.inList` is either
always or a predicate over `SurfaceState`. **Review** leaves the list for a
folder known not to be a repository. **Simulator** joins it when the folder looks
like an app it can run (`looksLikeMobileApp` over the top-level names Files
already lists: `*.xcodeproj`, `*.xcworkspace`, `Package.swift`, `project.yml`,
`Podfile`, `ios`, `eas.json`) or a simulator is attached to the thread
(`capsule.simulator.attached:<threadId>`). `surfaces.ts` is the one table of
surfaces (label, icon, keymap command and `blockedBy`); a surface that cannot
open is disabled with its reason. The workspace's `inspectorTab` is the only
record of the surface; the panel derives it.

Each surface has one header row: its title (Files with the open path, Git with
the branch, Browser with the URL, Agents) or its own controls, then
the tree toggle for Files, maximize and close. A surface portals controls into
that row through `InspectorHeadSlot`; the simulator puts its Edit / Device /
View menus there. Opening the panel with no surface chosen (`⌘\` on a fresh
window) shows the chooser under **Open a panel**: one centred column of at most
20rem (`launcher.css`), 2rem rows of icon, name and key, with what the panel is
for in the tooltip. A row that cannot open shows its reason in place of the
key. The chooser offers only
the surfaces that apply (`applies` in `surfaces.ts`): one the bar draws
conditionally appears only when its condition holds, so a folder that is not a
repository has no Review row, a web project no Simulator row, and Compare
needs a comparison thread.
- **Files** is a split: preview on the left, expandable tree on the right. Folders expand **in place**. There is no navigate-into-directory / `← ..` stack and no `dir` current-path state.
  Complete Markdown files open in `MarkdownBody`. The preview/source
  controls are local to the file view. Line jumps, truncated reads and editing
  use source. A rendered selection carries the path and visible text without
  guessing its original line range.
  **Follow agent** (`settings.followAgent`, off by default; the header's
  pointer toggle, Settings › Appearance and the palette) runs
  `useFollowAgent`: while the conversation's turn is queued, running, waiting
  or needs approval and Files is on screen, each new read or edit path from
  `latestAgentFile` (`@capsule/shared`; reported locations, else
  `rawInput.file_path`/`path`; searches, commands and failed calls ignored)
  expands its parent folders and previews it. A path outside the open folder,
  or a preview being edited, is skipped. Any navigation by hand (tree click,
  folder toggle, root switch, search, a file opened from chat) pauses following
  for that run; a status line offers **Pause** / **Follow again**, and the next
  turn follows again. It reads events, so it works the same on the Gateway and
  direct routes and for every harness that reports tool locations; a harness
  that reports none leaves Files alone. Read-only paired viewers do not get the
  toggle, since it writes settings.
  Below 480 CSS pixels of actual panel width, the tree becomes full-width
  navigation rather than a translucent preview overlay. Opening a file shows its
  preview; the tree toggle returns to navigation. Maximizing uses the measured
  width, not the saved drag width. Empty previews stay within their own pane.
  Root listings never borrow another folder's rows while loading or failing.
  Leaving Files, closing its tab or unmounting the inspector invalidates pending
  preview requests so their completion cannot reopen the panel.
- Click a file to preview it. Images render as `data:` URLs (`img-src 'self' data:`). Text is highlighted and can be edited with conflict-aware save. Binary files show a notice. Mention / Open / Edit live on the preview bar.
- **Row menu.** Right-click a tree row, or press Shift-F10 or the context-menu
  key on a focused one. The items come from one table, `ROW_ACTIONS` in
  `features/shell/file-row-actions.ts`, filtered by row kind and host:
  Open (preview; files only), Mention in composer, Open in *favorite* (or
  Open with default app), Reveal in Finder / File Explorer / file manager by
  `api.platform`, Copy path, Copy relative path (relative to the folder the
  tree shows). `useFileRowActions` runs them through the workspace as it is at
  the moment of the click and returns one stable object, so the memoized tree
  does not redraw on workspace updates. A pointer gets the native menu
  (`showNativeContextMenu`, `ActionMenu` as the fallback); the keyboard gets
  `ActionMenu` anchored under the row and focused, and Escape returns focus to
  the row. The row is marked `data-menu-open` while its menu is up.
  Open in calls `openInApp` with `settings.openInFavorite` (or `default`)
  directly, not through `useOpenIn`, so using it never changes the favorite.
  Reveal is the write channel `revealInFolder(projectId, sessionId?, path?)`:
  the engine's `resolveOpenTarget` containment, then `shell.showItemInFolder`.
  A paired viewer has neither item; Open, Mention and the copies stay.
- **Drag to the composer.** Rows are draggable. `dragstart` (delegated on the
  list) writes `application/x-capsule-path` as `{ root, path }` plus the path as
  `text/plain` for other targets. The composer accepts that type on dragover
  and, on drop, mentions the row through `mentionFile`, with the same
  `fileRowMention` rule as the menu and the preview bar's Mention: a row in an
  extra folder is mentioned under that folder's name.
- Text previews render through `CodeLines` (`features/shell/CodeLines.tsx`,
  tokens from `highlightLines`, which cuts a multi-line token at each break).
  Each source line is an inline span that ends in its own `\n`, so the code
  element's text is exactly the file's text: selection offsets, `rangeForLine`
  and copy never see the numbers. The number is a `::before` from `data-line`,
  absolutely placed at its static position and pulled into the block's left
  padding, so it takes no width in the flow and a wrapped line continues under
  its code. A final newline does not draw an empty numbered line.
- A requested `path:line` (`requestedFile.path`, parsed with
  `splitPathAndPosition`) becomes the preview's `line`: the band behind that
  line is measured from the rendered range and scrolled to once per request
  object, after the band for that request exists, so a second request for the
  same file re-scrolls. The gutter number is marked with `data-target`. A line
  past the text (`lineSpan` fails) draws no band and shows a note that says
  whether the file ended or the preview was truncated.
- Hidden tree names: only `.git` and `.DS_Store` (`sortTreeEntries`). Ignored
  entries are listed and dimmed instead. `listFiles` goes through
  `FilesystemAdapter.listForTree`, which asks `git check-ignore --stdin -z`
  (`packages/filesystem/src/ignored.ts`) about the listed paths and sets
  `FileEntry.ignored`. Answers are cached per folder and name set for
  `FILE_INDEX_TTL_MS`, because the tree polls visible folders every 5 seconds.
  Outside a repository the fallback is `UNINDEXED_DIRECTORIES`, the set the
  file index already skips. `sameListing` compares `ignored` too.
- **Tree header and rows** (`FileTree.tsx`). One header row: **Refresh files**
  (reloads the root and every expanded folder, and reruns an active search), a
  **Search files** field, and an expand/collapse-all toggle. Expand all sets
  `expandingAll` in the Inspector; an effect opens each listed non-ignored
  folder as its listing arrives, capped at `EXPAND_ALL_LIMIT` (200) because every
  open folder is polled. Closing any folder, collapse all, or a scope change
  ends it. Search hits from `searchFiles` are laid out with `searchTree` as a
  tree with every ancestor open; folders closed during a search reopen on the
  next query. `⌘F` with focus in `.panel-file-tree-pane` sends
  `FILES_FIND_EVENT` (from the workspace's `find-in-thread` action) to focus
  the field. Rows are 28px (`1.75rem`) with `--radius-md`. Folders carry a
  chevron only. Files carry `FileTypeIcon`, inline SVG chosen by
  `fileKind(name).icon` (`lib/file-kind.ts`) and coloured with theme tokens
  (`--syntax-*`, `--yellow`, `--green`, `--red`, `--text-*`), so both themes
  follow. The same table keeps the two-character `label` used by inline file
  chips. Arrow keys walk rows in DOM order (`walkTree`). The list is
  a `role="tree"` with one Tab stop: the row last focused, else the open file,
  else the first row, set on the nodes after each render so moving focus does
  not redraw the tree. Down in the search field enters the list. A changed file
  shows its status letter; a folder with changes inside shows only a dot
  (`file-tree.css`).
- **Review** opens with a scope bar: a select of **Uncommitted / Staged /
  Unstaged / Branch changes** or **Turn N · prompt excerpt** (turns of this
  thread with a `checkpointRef`, numbered among all the thread's runs, newest
  first). Turn scope replaces the branch
  header, PR list, file list and commit form with a read-only banner whose
  button returns to uncommitted changes; the breadcrumb shows "Turn N". The other
  scopes read top to bottom: scope row, **Changed files (N)** (a `details` fold,
  closed until opened), the diff, the pull request row, and `.review-foot`,
  which holds the commit form and `ReviewGitActions` pinned to the pane's foot
  (`review-panel.css`). A file is therefore listed once: its diff header carries
  Copy path, Open in editor and, for Uncommitted and Unstaged on the host,
  **Stage** (only while something in it is unstaged) and **Discard**, passed to
  `ReviewDiff` as `headerTools`. The fold keeps the same two for files the diff
  leaves out and for the other scopes. The diff
  is `ReviewDiff`: every file, paged, with per-hunk actions where the
  scope allows them and per-file **Viewed** checkboxes. One row
  (`review-diff-bar`) totals the scope ("N files +A −D"), counts "N of M
  viewed" and ends in **Jump to file** and **Collapse/Expand all** as labelled
  icons and the **View** menu (`ReviewViewMenu`, a `HeaderPopover` of
  checkboxes): **Side by side**, **Wrap long lines**, **Ignore whitespace** and,
  when the diff has any, **Hide test files**. View shows a dot, and its
  accessible name says what, while whitespace or tests are hidden. The pager
  takes a row of its own past ten files. The layout starts from
  `settings.diffLayout` only when the pane is at least 640px wide
  (`reviewSplit`), and a choice in the menu lasts while the pane is mounted.
  `PullRequestList` is a closed `details` row, **Open pull requests (N)**, that
  stays as it was left for the window's life; search and sort appear only above
  eight pull requests, a failed read and its **Retry** stay outside the fold,
  and a folder without a GitHub remote says so on the row.
  File headers use `FileTypeIcon`, the same glyph as Files. Clicking a changed
  file narrows it to that file with an **All files** chip; each changed-file
  row shows `+added −removed` and one status letter from `changeStatus`
  (`??` reads as U, a conflict as !), with staged or not in its title. The
  branch shows only in the panel breadcrumb; the action row in the foot
  (`ReviewGitActions`: Pull or Rebase onto when behind or diverged, Push /
  Publish, Pull request / **Merge #N**, which reads the pull request again and
  confirms its base, method, checks and conflicts, then passes the `url` and
  `headCommit` it asked about, so the host refuses if the branch moved) is left off a paired viewer. States: a skeleton
  while loading, an error sentence with **Try again**, "no earlier
  checkpoint" for a first turn, and empty per scope ("No uncommitted changes",
  "No changes besides whitespace", "This turn changed no files"). Turn scope's
  read-only wording lives in its banner only; Branch and Commit say it in the
  scope select's tooltip. Branch and Commit add an **against** base select; files the read
  left out are listed under "N files not shown" (see Review below).
- **Review** is git status, stage / discard / commit, diff, push, open-PR
  discovery, and PR creation via local `git` + `gh` when present.
- **Commit, push, pull.** `gitCommit` takes a `GitCommitScope`: `{ staged: true }`
  commits the index as it is and refuses when nothing is staged (never
  `add -A`); `{ paths }` runs `add -A -- paths` then `commit --only -- paths`,
  resets those paths to HEAD after a hook's `git add` reached only the
  temporary index, and unstages what it added if the commit fails. The header
  `CommitControl` uses `commitPlan`: staged → **Commit N staged files**, else a
  checklist (tracked, then **Untracked**), all ticked. Its label is the next
  step: **Commit & push** (**Commit** with no remote or detached), **Push N commits**, **Pull N commits**, **Pull &
  push**, **Publish branch**, **Up to date** (clean and level with the
  upstream) or **Nothing to commit** (clean, no remote or detached). A clean
  tree leaves the message and commit buttons out of the menu. `ReviewCommitForm` takes
  the staged index or every listed file and says which. Both messages are
  textareas (first line subject, ⌘Return commits). Commits wait
  `COMMIT_TIMEOUT` (10 minutes) and pushes and pulls `REMOTE_TIMEOUT`; the menu
  labels the wait from `GitStatus.hooks` (**Running commit hooks…**), and a
  hook's failure returns its output (URLs redacted on push), shown pre-wrapped
  in the menu. `syncState` reduces `upstream / ahead / behind / pushRemote` to
  one of detached, no-remote, publish, synced, ahead, behind, diverged; Push
  is disabled with `pushBlocked`'s reason, **Publish branch** pushes `-u` to
  the resolved remote (`%(push:remotename)`, else the only remote, else
  origin), and an upstream counts only when it is the same-named remote
  branch. `useGitActions` guards push and commit-and-push on
  `defaultBranch` with the confirm dialog (push there, or create
  `suggestBranch(prefix, message)` and use it); the engine
  refuses those without `toDefaultBranch` too. Creating a pull request opens
  `NewPullRequest` (`features/git-writing`), one form for the window held as
  `pullRequestForm` in the workspace. It is filled by the read channel
  `pullRequestStart`, names the new branch when on the default one, and sends
  `gitCreatePullRequest` with `exact: true`, so the words are used as they stand.
  Without `exact` the body lists the subjects of
  `commitsSince(<pushRemote>/<default>)`. `prInstructions` guide whoever writes
  and never go into a body. `useGitWriter` (`lib/git-writing.ts`) runs
  `writeGitText` for both boxes; its state is kept outside the components so a
  commit message being written survives closing the menu. `gitPull` is `--ff-only` unless
  the menu offers **Rebase onto** for a diverged branch; a conflicting rebase
  is aborted. See [Git safety](#git-safety-decisions) for refusals, Cancel and
  operations left half-done. `gitFetch` is a write channel the desktop renderer calls on
  project load and when the menu opens; main throttles it per remote (two
  minutes, ten after a failure), runs it with no prompts and
  `--no-write-fetch-head`, and the renderer re-reads status only when it ran.
  The palette's git rows come from `gitPaletteRows` (`lib/git-palette.ts`), a
  table of row, action and disabled reason (desktop only, no project, not a
  repository, then the sync state's own reason). Push goes
  through `useGitActions`, so the default-branch question applies; Pull and
  Rebase call `gitPull`; **Commit…** and **Switch/Create branch…** fire
  `OPEN_GIT_MENU_EVENT`, which `SurfaceBar` answers by opening Conversation
  details with `CommitControl` or `BranchRow` already open. No GitHub
  OAuth. Selecting a pull request keeps the reader in Capsule and opens its
  **Summary / Timeline / Code** views. Summary contains review metadata and the
  Markdown description, Timeline interleaves commits, comments, and reviews,
  and Code shows file stats plus the host patch. **Open on GitHub** moves the
  canonical URL into Capsule's Browser surface.
  Branch checkout ends its revision arguments with `--`: a stale branch name
  cannot be interpreted as a file path and discard local edits.
  The list has local title/author/branch/number filtering, update/creation sorting,
  and a refresh that bypasses the two-minute cache. It loads up to 50 open PRs;
  filters are explicitly scoped to those loaded results. Listing reads omit the
  heavyweight check rollup and reviews, so the sidebar's list says only **Open**
  or **Draft**; individual checks load in the detail view, with more than three
  settled ones folded into a count. A merged or closed pull request
  (`openPullRequest`) neither counts as open nor blocks creating the next.
  GitHub.com stacks appear as a `3/16` badge on list rows. Opening a stacked
  pull request folds every layer, base at the bottom, under **Stack 3/16**. **Merge stack**
  lands the selected pull request and every unmerged layer below it through
  GitHub's async merge, using the Review merge method from Settings, and GitHub
  rebases the rest. **Rebase stack** is offered on the top layer and rewrites
  remote branches from the bottom up without changing the local checkout. Both
  confirm the scope first. Stack membership is github.com-only; a failed stack
  read leaves the rest of the pull request visible. Stack merge and rebase are
  write channels. The current-branch **Merge #N** control asks separately.
  Empty or malformed JSON is a failed read, not an empty list. Idempotent JSON
  reads retry incomplete responses and transient 502/503/504 failures once within
  one timeout budget. Writes are never automatically retried. Failed refreshes
  retain the last successful result and show an actionable error with Retry.
  PR list and current-branch reads use per-checkout/identity backoff: 30 seconds
  for ordinary failures, 60 seconds for rate limits, exponentially capped at
  15 minutes. Explicit refresh bypasses ordinary failure cooldown, not rate-limit
  cooldown. Success and cache invalidation clear the failure state.
  A PR watch holds one in-flight operation per project and polls its owning
  conversation's checkout. Stop invalidates its generation, so pending results
  cannot dispatch repairs or merges. Ordinary status reads cannot restart a
  stopped watch; explicit PR creation or toggling watch settings can. An already
  admitted merge stays inside update/restart admission until it finishes.
  New-chat repairs inherit the watched checkout without creating a second
  worktree; the watch retains its original checkout and owner. Deleting either
  its owner or repair conversation stops it. Cleanup keeps any worktree still
  referenced by another saved conversation.
  Code's commit selector uses the read-scoped `getCommitDiff` IPC, a validated
  full SHA, and `gh api` in the thread's checkout. It does not switch branches.
  Both full-PR and single-commit diffs support split/unified display and working
  individual/all-file collapse controls. The existing bounded React-node highlighter
  colours code, and long lines wrap by default. One file-wide CSS grid keeps split
  counterparts aligned; disabling Wrap lines restores horizontal scrolling. File
  headers use flat separators and tabs use one segmented control. Line notes are available only for the
  full PR and retain old/new-side coordinates in an in-panel editor.
  Line notes are the review notes of `lib/review-comments.ts` under the key
  `pr:<address>`, shown under their lines; the summary is kept by
  `lib/pull-request-notes.ts`. Both survive a restart. `PullRequestReview` floats
  over every tab and either hands them to the composer or posts them with
  `gitSubmitPullRequestReview`, a desktop-only write. The host
  (`packages/filesystem/src/github-reviews.ts`) checks the address against the
  folder's remotes, reads the pull request again, and refuses a closed pull request,
  a moved head, a verdict on one's own, a review already begun on GitHub, or a line
  whose text changed. The review is pinned to the commit that was read, sent once
  through `gh api --input -`, and never retried: an unconfirmed post says it may
  have landed. The renderer asks for confirmation and holds one post per pull
  request, even across leaving the view. Check links
  open in Capsule's Browser. These reads work independently of the runtime route
  or selected harness and remain available to the read-only remote viewer.
  Summary, comments, and Timeline use the same host-Markdown normalization:
  hidden HTML comments disappear, presentation tags become text, and HTML/image
  badges become labelled HTTP(S) links. No untrusted HTML is injected and no
  remote image is fetched by the renderer. Fenced and inline code remain literal.
  Balanced details/summary blocks become native expandable sections; their attributes
  are discarded, nested sections are bounded to 12 levels, and code/comment ranges
  are excluded from structure parsing. Backtick and tilde code fences preserve
  shorter fences inside examples. Markdown tables scroll within the body.
  Chat, review and skill previews share a bounded Markdown token parser and an
  explicit React renderer: semantic lists, nested quotes/fences, task-state
  labels, safe links and heading levels below conversation/author headings.
  The 24-level parsing limit falls back to escaped source rather than silently
  dropping over-nested content. HTML is converted only in HTML tokens; inline
  code and Markdown destinations are not rewritten by the HTML normalizer.
  Syntax highlighting uses an explicit bundled language set with safe React
  spans, a 20,000-character per-block cutoff and a 24-entry LRU. Unsupported
  languages remain plain text; there is no automatic language detection or
  remote grammar fetch. Dedicated light/dark syntax tokens are independent of
  interface accent colors. Code typography scales with the transcript, while
  memoized fences preserve DOM and copy state when following content changes.
  Rich reply blocks are parsed by the same token parser. A `mermaid` fence is
  drawn as a diagram, a `math` fence and `$$` blocks as display math, and
  `$…$` as inline math. Both libraries are loaded on first use in their own
  renderer chunks. A fence carries whether its closing marker has arrived, so
  a streaming diagram or formula shows its source and is drawn once, when it
  closes; drawings are cached by source and resolved theme, and a theme change
  redraws (Mermaid "dark" or "neutral", strict security, SVG text labels). A
  diagram that fails to parse falls back to its code block with a one-line
  reason. Inline math opens only on a `$` followed by a non-space and closes
  on the next unescaped `$` that follows a non-space and is not followed by a
  word character; a number followed by words between two dollars is prose.
  This keeps prices and shell variables literal; code spans and fences never
  reach the math rules. KaTeX runs with `trust: false`. Markdown images:
  `data:` raster images render inline; project images in thread messages are
  read through the read-only `previewFile` channel from the thread's working
  folder and shown as data URLs (never `file://`); web images never load and
  show a placeholder whose Open button sends the URL to the Browser surface.
  Images inside links keep their label. Clicking an image or a diagram's
  expand control opens a zoom dialog with Fit and 100%; Escape closes and
  focus returns to the opener. An `html` fence offers Preview: a modal
  `<iframe srcdoc>` whose document begins with its own content policy
  (`default-src 'none'`, only inline styles and `data:` images, fonts and
  media) and whose sandbox is empty, so scripts, forms, popups and top
  navigation are off. "Run scripts" re-creates the frame with only
  `allow-scripts`; the frame stays an opaque origin with no preload and no
  network. All of this reads message text only, so it is the same on the
  Gateway and direct routes, for every harness, and in the read-only remote
  viewer (`previewFile` is a read channel).

  A closed `chart` fence is JSON read by `readChartSpec` in `@capsule/shared`:
  bar, line, area or scatter, at most 6 series (3 for scatter, where any two
  colours can meet), 60 bars, 500 points and 64 KB. It is data only; anything
  else in it is ignored. `chart-layout.ts` places everything in pixels with no
  DOM, and `ChartBlock` draws it as SVG. X values that are all numbers or ISO
  dates keep their real spacing and run forward; bars start at zero; a missing
  value breaks a line. Bars whose names don't fit lie on their side, and bars
  that print their value drop the scale. Series take `--chart-1` to `--chart-6`
  in order, never by rank. The order and both sets of steps were checked for
  colour-blind readers on each surface; some light steps are under 3:1, which
  is why the table and printed values exist. Words never take a series colour.
  The plot is one focus stop: Left and Right (Up and Down only when bars lie on
  their side) read values through a live region, Escape clears.

  An `html` fence that says `preview` is a mockup (`readMockup`: height 120 to
  640, optional title). `MockupBlock` draws it with scripts off in the same
  offline frame as the HTML preview. It gets the reader's colours only when it
  uses Capsule's variables; otherwise it keeps a white page, since it may set
  one colour and not the other. Links lose their address: the window refuses
  every frame navigation but `about:`, and a refused one would leave a blank
  frame. `standingPreamble` tells agents about all three when `visualReplies`
  is on. A chart or mockup costs no tool, server or new IPC channel, and is the
  same on both routes and in the read-only viewer.

  Decision: HTML preview uses a sandboxed offline frame, not the embedded
  Browser. The Browser guest accepts only http(s) pages, shares the
  persistent browsing partition (cookies and logins), and has full network
  access; an agent-written page there could read or send to any site the
  user is signed in to. A srcdoc frame with its own `default-src 'none'`
  policy cannot load or send anything, cannot reach Capsule's preload, and
  needs no new IPC channel. External resources not loading is the stated
  cost; the dialog says so.
  Summary comments are collapsible cards with shared newest/oldest ordering.
  Timeline groups adjacent comments/reviews without grouping across a commit;
  commit titles open the single-commit diff. Optional mergedAt/closedAt fields
  supply lifecycle events; updatedAt is never used to fabricate their timestamps.
  Thread-resolution state is not fetched or inferred; collapsed is not resolved.
  Timeline avatars sit on the event rail beside the author; heading contrast,
  wrapping and type scale are scoped to the PR reader rather than chat.
- There is no command-runner surface; its `execInProject` channel is gone (the engine method remains, behind strict command policy). **Terminal** means the bottom xterm dock, opened from the conversation header, command palette, or `⌘J`, not a navigation destination or a duplicate composer button. `PersistentTerminals` retains panes by folder; the chat host stays mounted but hidden in other views. Hide and Settings do not kill shells; closing a pane or quitting does. A tab's X asks first (`requestClose`) when `terminalIdle` says something holds the shell's foreground; an exited shell, an idle one and any shell on Windows, where idle cannot be read, close at once. A shell takes the keyboard only when someone asks for it (`focusWanted`: a tab chosen, a new terminal, a command sent, opening the dock) or when it follows the focused one that ended; resizing, another tab ending and changing folder leave focus alone. Main checks strict command policy on start and input, not just on the command runner. Existing processes are not retroactively stopped. PTYs hold a folder activity lease until exit, excluding checkpoint restore.
- Terminal dock details (`features/terminal/TerminalDock.tsx`). Tabs are "Terminal N", numbered as a pane joins the list (`nextTerminalNumber`, lowest free), never by folder name, which every tab in a dock shares; the tab's title is the shell's OSC 7 folder. A `terminalExit` with code 0 and no error closes the tab (the last one hides the dock through `onEmpty`); any other code keeps it, marked "exited N" or "stopped" for -1, so the output stays readable. The hide button is a chevron so it never reads as the tabs' close X. Height: default 280px, at least 140px, at most 75% of the window (`maxTerminalHeight`), clamped again on window resize without forgetting the stored preference; the rail is a focusable `role="separator"` (arrows step 24px, Home/End, double-click resets). xterm gets 10,000 lines of scrollback, `--mono` as its font, and all sixteen ANSI colours from the `--terminal-*` tokens, resolved through a probe element because they are `light-dark()` pairs; a `MutationObserver` on `<html>` and the colour-scheme query restyle open panes when Appearance changes. The context menu is Add Selection to Chat, Attach Selection as Context (desktop), Copy, Paste, Select All, Scroll to Bottom, Clear. Errors pass through `formatUserError`.
- **Browser** polls `capsule:listLocalServers` while open. The filesystem adapter
  reads loopback listeners with `lsof`, performs bounded HTTP/HTTPS probes, and
  returns only endpoints that answer like web apps. Selecting one opens it in
  an isolated Electron guest with back, forward, reload, address bar with search
  normalization, interactive DOM element inspection, viewport screenshot capture
  to clipboard, system-browser launch, and an options menu offering hard reload,
  DevTools, zoom controls, and cache/cookie clearing. Main process attachment policy
  strips preload, disables Node integration, requires context isolation + sandbox,
  and rejects non-HTTP(S) top-level navigation. The landing page keeps recently
  used addresses in renderer-local storage above live servers.
  Each recent address has a remove button (shown on hover or focus) that
  forgets only that entry (`removeBrowserRecent`). A main-frame load failure
  is described by `describeLoadFailure`, which names the host and maps common
  network codes (refused, unresolved, offline, timed out, reset, unreachable,
  certificate, SSL, redirect loop) to plain words, keeping an unknown code in
  brackets; the banner's action is Reload, which asks for the address that
  failed, not the last page that loaded. A rejected `loadURL` goes through the
  same wording, and an aborted load (another one replaced it) is not a failure.
  Other failures pass through `formatUserError`.
  Committed main-frame navigation updates the address and external-open target
  without resetting guest `src`. Main forces `persist:capsule-browser` on guest
  attachment, tracks guest ownership, and limits clear-data IPC to owned guests.
  Cache/storage clearing awaits the isolated Electron session operation;
  application drafts/preferences are not touched. Clear-data and registration
  are write-scoped for paired viewers.
  Screenshot copying uses the write-scoped `copyBrowserScreenshot` IPC, limited
  to registered owned guests. Main captures a NativeImage and writes image pixels
  to Electron's clipboard; capture failures never become text/data-URL fallback.
  Discovery polling is single-flight while mounted, retains the last good list
  on failure, and provides a retry. Guest registration failures are visible;
  subframe and aborted-load errors do not replace the main page. The direct
  browser navigation tool can request the first guest through `open-browser`;
  registration completes the request with a ten-second readiness timeout.
  The first page is not reloaded after registration. Gateway browser tools are
  not injected; see [harness.md](harness.md).
  Browser addresses retain at most 20 thread/project entries in memory. The
  inspector remounts the guest across owners; history entries validate URL,
  timestamp and size before rendering and strip embedded credentials.
  Public schemeless addresses default to HTTPS, loopback to HTTP. Toolbar controls
  are DOM-ready-gated, wrap at narrow widths, offer recoverable crash/load errors
  and provide fill/390px/768px preview widths (not device emulation).
  The conversation's guest stays mounted behind other panels (`inert`,
  `.inspector-browser[data-behind]`), so its page and scroll position are kept.
  Agent control is opt-in for the visible thread, revoked on hide/unmount or
  leaving Chat, and never available in the paired viewer. Main routes first-open
  readiness by thread identity. Per-process tokens, isolated-world element refs,
  bounded interaction/screenshot/diagnostic tools and transport rules are described
  in [harness.md](harness.md#embedded-browser-tools). Permission handlers deny device
  and clipboard access. Downloads are blocked, with a notice naming the file.
  The visible guest shows page dialogs (`safeDialogs` on); background pages keep
  them off, since nobody could answer. Storage still belongs
  to the shared foreground browser partition, not a per-thread browser profile.
  An **Agent control** toolbar disclosure (the shield; a dot when on) contains
  permission details and the
  background-page controls in an out-of-flow, bounded popover. Opening it does
  not reduce page height; Escape and outside clicks dismiss it. Background
  polling pauses while its parent disclosure is closed.
  **Background page** is a collapsed disclosure for explicitly starting a separate
  temporary page from the address bar. Agent access and remote sharing are separate
  switches; close is always available, including after failure. Pages survive panel
  switches, but not their 30-minute expiry, thread archive/delete or app shutdown.
  Close disposes the isolated profile's storage and connections.
  Background subresources permit WebSockets; main-frame navigation remains
  HTTP(S)-only. Grants require a direct thread and a concrete harness identity.
  Update restart
  admission asks the user to close background pages. Dock activation tests the
  main workspace window, not the count of hidden windows. The paired viewer gets
  read-only, explicitly shared snapshots here, not a webview or write channel.
- **Simulator** is the iOS Simulator surface, built on `@capsule/simulator`,
  a wrapper over Apple's `simctl`. Nothing is installed: Xcode's own tools
  list, boot, capture, configure and shut down devices. The pane polls
  `listSimulators` every five seconds while open (single-flight, last good
  list kept on failure) and, for a booted device, requests `simulatorScreen`
  frames back to back with a short gap while the document is visible and the
  stream is not paused. Main coalesces captures per device and returns a JPEG
  bounded to 1200px on its longest edge, with the framebuffer size and, when
  the touch bridge reports it, the logical point size. `simctl io screenshot -`
  writes a file named `-`, so capture goes through a private temp file.
  Every control is one typed `simulatorAction` (boot, shutdown, reveal,
  appearance, openUrl, launch, terminate, connect, tap, press, swipe, text,
  key, button) validated in main; the renderer never hands main a command
  line, and a device is always a UDID, never the ambiguous `booted` alias.
  Touch goes through Capsule's own bridge, `apps/desktop/native/simulator-bridge`:
  one XCUITest (`BridgeTests.testServe`) that serves HTTP on a loopback port
  behind a per-launch token and turns commands into public XCTest gestures
  (coordinate tap, press, press-and-drag, `typeText` on the foreground
  candidate app, `XCUIDevice.press(.home)`). The project is generated from
  `project.yml` with xcodegen and committed, and shipped under
  `Contents/Resources/simulator-bridge`. `SimulatorBridge` in
  `@capsule/simulator` builds it once per Xcode build version with
  `xcodebuild build-for-testing` into the profile's `simulator-bridge` cache
  (single-flight, log beside the products), then runs
  `test-without-building` per device with the port and token passed as
  `TEST_RUNNER_` environment, polls `status` until the runner answers with the
  screen size in points, and kills only the child it spawned. Each device
  carries a `touch` state in the inventory (unavailable, idle, building,
  starting, ready, failed). The pane sends `connect` once for an idle booted
  device, shows building and starting states in a banner, offers Retry on
  failure, and gates Home, Type and screen clicks on `ready`. Frames carry
  point size only from a ready bridge. Click and drag on the frame map through
  the rendered size to device points; under 8px of travel is a tap, otherwise
  a swipe with the pointer's duration. Shutdown stops the device's bridge; app
  quit stops them all. No third-party tool is detected or installed.
  The phone frame is always drawn for the selected device. Until the user
  attaches it, `SimulatorAttach` shows the device name, runtime and state,
  the scope of agent access and any setup problems. Successful checks live
  under **Connection details**. **Cancel** closes the panel. The setup
  surface follows the desktop theme.
  The toolbar takes no space until the device is running and attached,
  except when an active recording needs a stop control. With multiple
  devices, the device name opens a menu outside the clipped phone screen,
  grouped **Running** then **Available**, newest runtime first. Choosing one
  only selects it. Confirming with **Attach**
  boots a shut-down device, remembers the choice per thread in
  `capsule.simulator.attached:<threadId>`, and calls the write-scoped
  `attachSimulator(threadId, udid)` so main knows which device that thread's
  agent may use; the renderer repeats the call on mount so a restart keeps
  the grant. Nothing streams and no touch bridge starts before attach.
  **Detach simulator** (the Device menu and the Tools drawer) clears both.
  Layout: the pane is keyed by thread in the inspector. Its header is the
  device picker, **Edit / Device / View** menus and four zoom buttons; the
  inspector's breadcrumb row is not shown for this surface. `simulator-geometry`
  turns the device's point size (bridge-reported, else the frame at 3x or 2x)
  and the measured stage into the bezel and screen size for "fit" or a scale
  from 0.5 to 2 (1 is actual size). The screen is always drawn at the
  device's own aspect, so the image fills it and a pointer maps straight to
  points with no letterboxing. The floating toolbar is Home, Rotate (a
  clockwise quarter turn, read back with `readSimulatorSettings`),
  Screenshot (adds to the message), Record and Mark up. Mark up
  (`SimulatorAnnotator`) freezes a fresh frame, draws strokes in normalized
  coordinates and exports a PNG at the frame's size; **Add to message**
  and the camera go through the write-scoped `saveImageAttachment`, which
  accepts only PNG bytes under 25 MB, then `attachImage`, so the clipboard is
  not touched. Keys typed into the focused screen are batched for 120 ms into
  one `text` action; Return and Delete are `key` actions. Notices and the
  URL, type and apps rows sit in a dock at the top of the stage.
  Pausing the live screen shows a "The live screen is paused." notice with
  Resume in that dock. Device states are shown in plain words
  (`simulatorStateLabel`: Running, Starting, Shut down, Shutting down). The
  device picker closes on an outside click or Escape. A failed first
  inventory read shows a Retry. The Tools drawer labels privacy services and
  Dynamic Type steps in words rather than `simctl` values, and closes on
  Escape.
  `SimulatorTools` is the drawer: appearance, Dynamic Type step and increase
  contrast (`simctl ui`), rotation (bridge `orientation`, which also updates
  the session's point size), status bar clean/clear (`simctl status_bar`),
  location set/clear, push notification (`simctl push` with an APNs payload
  on stdin), and privacy grant/revoke/reset for a user app. Each is one typed
  action; the drawer re-reads `readSimulatorSettings` after every change.
  **Record** runs `simctl io recordVideo` as an owned child; stop sends it an
  interrupt, waits for exit, returns the file under Downloads and the pane
  opens it. Shutdown stops a recording first.
  Agent tools: `simulator-mcp.ts` serves `capsule-simulator` over the generic
  loopback transport in `local-mcp.ts` (same token, host, origin, body and
  concurrency rules as the browser server), offered beside `capsule-browser`
  to direct spawns. A tool resolves the thread's attached, booted device at
  call time and checks `agentSimulatorAccess`; there is no list, boot,
  shutdown or settings tool. Touch tools call the shared bridge and start it
  if needed. The bridge cache folder is keyed by Xcode build and a hash of
  the runner source, so an edited runner rebuilds.
  The chooser blocks the surface in a paired viewer ("Available in the desktop
  app.") and off macOS ("Available on macOS with Xcode."); it needs no
  project. All four channels are write-scoped. The command palette offers
  **Open browser** and **Open iOS Simulator**. The last device is remembered
  in `capsule.simulator.udid`. No agent tools are injected on either route.
- File editors capture immutable project/root/path and their own revision cell.
  Navigating flushes pending changes to that owner; late preview/listing reads
  are rejected after selection changes. Old save replies do not update a new
  document's revision or UI.

Inspector-only shortcuts (ignored while typing, do not steal global `⌘P`):

| Action | Keys |
|--------|------|
| Review | `⇧⌘D` |
| Commands | `⌃\`` |
| Close / toggle inspector | `⌘\` |

A panel crash is isolated by `ViewErrorBoundary`. Retry remounts the panel. A
compact boundary says what stopped working in the person's words (the
composer is "The message box") and keeps the raw error behind **Details**. Fast Refresh that replaces the child component type, or a change to `INSPECTOR_REVISION`, clears a stuck error.

---

## Chat

How the conversation behaves after the November review:
- **Suggested next message.** `lib/next-step.ts` derives one from the last turn's
  facts (unfinished plan steps, a failed command, changes nobody checked) with no model call. It is the
  field's placeholder, taken with Tab, dismissed with Escape, and never sent by
  itself.
- **Key warning.** `lib/composer-secrets.ts` matches only shapes providers
  reserve for credentials. It never repeats the value or blocks a send, and it
  keeps the composer from resting so the notice is seen.
- **Typing anywhere.** `lib/type-to-composer.ts` focuses the composer on a
  printable key or ⌘V only while no field, dialog or menu is listening.
- **Reply parts** (`message-tools.css`): a table's one copy button writes
  `text/html` cells and Markdown as `text/plain`, and sits in the thread's 1.5rem
  margin so it covers nothing. Closed code blocks over 40 lines fold; streaming
  ones never do. A day label opens each new day except the first loaded turn,
  whose earlier turns may not be loaded.
- **Read aloud** (`lib/read-aloud.ts`) uses `localService` voices only, so reply
  text never leaves the computer.
- **Live status.** The status line adds "quiet for Nm" from 60 seconds without
  an event, and lists running delegated tasks. The settled row adds the step
  count and failures (`lib/live-status.ts`).
- **Issue mentions** (`use-issue-mentions.tsx`) are desktop only, cached for five
  minutes, and attach the issue as fenced, untrusted text.
- **Entrance motion.** `seenMessages` (per conversation, reseeded while
  history loads) means only a message that arrives after load animates in,
  once. Switching conversations, virtualized turns returning to view and a
  turn settling never replay it.
- **Message actions.** These show on hover, on keyboard focus inside the
  message, while a copy confirms, and always under `(hover: none)`. On your
  own message they sit before the time, so the time stays on the bubble's
  edge. A finished turn's rating sits on its final reply's time row
  (`ratingRunId` on `MessageRow`, passed as primitives so the memo holds); the
  separate rating row is only for a result with no reply message.
- **Composer dock.** One height: the "Sending…" rail stays mounted inside the
  quiet inset and fades in and out, so a send no longer reflows the
  transcript. The resting state toggled by scrolling has no padding
  transition.
- **Latest.** The pill floats from a zero-height anchor above the composer.
  In a detached history window it calls `returnToLatest`. It prevents
  default on `pointerdown`, so pressing it leaves focus (and the draft's
  caret) where it was; it stays a tab stop. With several requests waiting it
  reads "N requests waiting".
- **Disclosures hold their place.** `VirtualTurns` listens in the capture
  phase for clicks on `[aria-expanded]` (not `aria-haspopup`) and `summary`
  anywhere in the scroller, records the control's offset, and calls
  `onDisclosure`, which ends following (`setStick(false)`). Every later
  layout pass, and the row ResizeObserver before paint, scrolls by however far
  the control moved, ahead of following and the reading anchor; only a jump
  (`focus`) outranks it. The hold ends on the reader's own wheel, touch,
  pointer or key input, like `landing`. No disclosure component carries its
  own scroll code. A correction that leaves the view within reach of the end
  can rejoin following through the normal scroll rule.
- **A sent turn rises.** A turn appended at the end while following, and
  still unanswered or running, is the sent turn. `.thread-end-space`, the
  last child of `.thread`, is sized so the end of the scroll puts that turn's
  row `TURN_TOP` (48px, the same place a jump lands) below the top, so
  pinning to the end shows the prompt with the reply growing beneath it and
  nothing moves until the reply fills the view. The space shrinks as content
  arrives (rows, the live run summary, request cards: a ResizeObserver on
  `.thread` refits it) and drops to zero once the turn has run and stopped
  or has a reply, so a settled thread never ends in a gap. A thread opened
  on a running turn does not rise; only a turn sent while watching does.
- **Following is decided at the scroll.** `onScroll` writes the follow
  decision to the `following` ref before `setStick` renders it, and the
  resize observers that re-pin to the end (Conversation's on the scroller,
  `VirtualTurns`' on `.thread`) read that ref. A resize landing between a
  scroll away and the render, such as a streaming row growing, used to pin
  the reader back to the end, and the follow rule then read that jump as a
  return to the latest.
- **Both ends mounted.** The first and last turns are always mounted, so
  heading navigation reaches both ends of a virtualized thread, and the sent
  turn's row is always there to measure.
- **Page keys.** `composerPageDirection` (`lib/composer-rest.ts`) gives
  `PageUp`/`PageDown` from the composer field to the transcript unless the
  field can still scroll that way, a modifier is held, or an IME is
  composing. `glideScroll` pages by the view height less 40px over 150ms
  (instant under reduced motion). It is script-driven because a native
  smooth scroll cannot be cancelled, and the pill must stop a glide that
  would carry the view away from the end it just jumped to.
- **Announcer.** `ThreadAnnouncer` is one polite `aria-live` region (no
  `role="status"`, which some screen readers treat as a status bar).
  `nextThreadAnnouncement` (`lib/thread-announcement.ts`) speaks only
  changes: the newest run going from in flight to completed, failed,
  cancelled or blocked, and requests that newly wait. The first snapshot of
  a thread is silent, so opening a thread or history loading says nothing.
  Sentences within 1.5s are joined into one write.
- **Failed turns.** These offer **Retry** (`retryPrompt`), plus **Open
  Agents** when the error reads as a sign-in failure. A failure after a
  partial reply says "The agent stopped before finishing". A turn
  interrupted by quitting says so, with **Send again**; so does a completed
  turn with no reply.
- **Requests.** `requestsFor` (`lib/thread-waiting.ts`) matches a pending
  request on its `sessionId`, so it shows in its conversation even when its
  turn is older than the loaded page. The run decides only for a host that
  sends no `sessionId`.
- **What waits below.** The scroll pill adds "· New reply" or "· Failed" when
  one arrived after the reader left the end (`threadEnd`, `waitingBelow`).
- **What was opened stays open.** `useOpened` (`lib/opened.ts`) keeps the state of
  work folds, tool steps, thoughts and long prompts in memory for the open
  conversation, so a turn unmounted far from the view returns as it was left.
- **How a turn ended.** Its fold reads "Worked for", "Failed after",
  "Interrupted after" or "You stopped after", with the time.
- **Find holds a match, not a number.** `targetIndex` keeps the chosen match
  when older messages load in front of it, and a search hit passes its message
  so find opens there. ⌘F returns to the field of an open find; from the field
  it closes find.
- **Send and Stop share a place.** Pointer clicks on the button are ignored for
  500 ms after it changes, so a double click on Send cannot stop the turn.
  Keyboard presses and Esc are not delayed.
- **Live activity, once.** With the tools shown in the reply, the card under a
  running turn holds only the files, with Discard, and a failure that belongs
  to no tool. With them hidden it holds the whole activity list.
- **Approval card.** `ApprovalCards` ends the transcript with every waiting
  request, in the order they arrived; a late one goes last, so nothing moves
  under the pointer. A card leads with a sentence that says what will happen,
  "Run `pnpm test` in app" (`summarizeRequest`, shared with the sidebar). What
  does not fit in the sentence, such as a long command, several files or a
  proposed change, follows in an inset box that scrolls past 10rem and says so.
  Then the agent and its reason, beside Deny, Approve once and a
  "…" menu (`useWiderAnswers`) with the wider answers and Deny and reply. The
  project is named only when the request is known to stay in it. `requestRisks`
  names what to look twice at (deleting files, administrator rights, discarding
  Git work, sending work out, writing outside the project): the card turns red,
  says so above the sentence, and its Approve is outlined, not filled. It only
  ever warns. No warning never means safe, no copy may say so, and it decides
  nothing. While
  the reader is scrolled up, the scroll pill reads "Approval needed" or
  "Question waiting".
  `useArrivalGuard` drops clicks, Enter, Space and digits for 600ms after a
  card appears, and restarts the wait on each, so
  a double click cannot answer the next request. When the keyboard answered,
  focus moves to the next card itself, never to one of its buttons.
  There is no separate list of requests: the sidebar marks the waiting thread
  and its collapsed project, and notifications and the menu bar open it.
  `capsule://approvals` opens the thread that has waited longest, or says that
  nothing is waiting. Each card
  locks every decision while sending and surfaces failures inline.
  Read-only devices see the operation without the decision controls.
- **Shelf note.** Under the last turn of a settled or snoozed thread,
  `ShelfNote` (`features/triage/`) says "Settled…" or "Snoozed until <time>"
  with **Return to active** or **Wake now**; a paired viewer sees the words
  without the button.
  Stop, Esc-to-stop and queue steering are likewise hidden or disabled on
  paired devices; Edit from here and the turn menu are hidden while a turn
  runs and on paired devices.
- **Agent permissions.** The Permissions popover hides this row when
  Capsule's approval setting sets the agent's own mode
  (`approvalCarrier(...).agentMode`), so the two cannot disagree.
- **Uncommitted changes.** These are a small dot button beside the branch.

Each run of consecutive tool calls inside a turn is one collapsible group.
`summarizeToolRun` in `@capsule/shared` labels it the way a person would say
it, one phrase per tool kind in the order the work happened: "Read 6 files,
ran 2 commands (1 failed), edited 3 files". File kinds (read, edit, delete,
move) count distinct reported paths, and a call with no path counts as one
file. Other kinds count calls. Failures are counted per kind, never dropped.
A step on its own is drawn as itself, with no group around it. `toolLabel` names a
step by its `purpose` (the agent's own description of a command or delegated
task), else its command, else the tool with its file or words, in the tense of
its status: "Editing", then "Edited". Steps carry `details.changes`
(`tool-changes.ts`, bounded per step): the row and its group total the lines
added and removed, and opening it draws each file with `FileDiff`. Files a shell
command changed are not attributed to it, because agents do not report them. An
expanded command shows
its text behind a `$` prompt with a copy control, then its output. A user
message's hover actions are Copy, **Edit from here** and the turn menu
(`TurnMenu`, **Turn actions**), which holds **Continue in a new conversation**,
which starts a thread in the same project with that prompt as the draft.

Usage limits: `usage-limit.ts` recognises a limit stop in a failed run's
error and parses a reset time from relative waits ("in 2 hours and 15 min",
"retry after 90 seconds"), clock times ("resets at 3pm", rolling to
tomorrow when past) or an ISO timestamp. The conversation shows a limit banner
with **Resume at reset** (a `schedule` follow-up op carrying runId, prompt,
the prompt's attachments and time), **Retry now** (an `add` op) and, in the
desktop app, **Continue with another agent** (`openHandoff(id, { otherAgent:
true })`, which preselects the first ready harness other than the thread's). A pending
resume shows above the error with Cancel. The engine's `FollowUpService` moves
a due resume into the queue on its 30 s tick. With `autoResumeOnLimit` it
schedules a limit stop itself, once per run, at least a minute out, and stops
after three limit stops in a row with a `blocked` reason the queue shows.
`detectUsageLimit` lives in `@capsule/shared` so both sides parse alike. The context meter card gains **Compact
conversation**, which runs the agent's advertised `compact` command through
`runAgentCommand`, says why it is unavailable otherwise, and notes a likely
expired prompt cache after five idle minutes.

**Restore, Redo and Fork** are one model, in `@capsule/core`'s `branching.ts`.
A restore is `{ target: runId; scope: "files" | "conversation" | "both" }`
(`restoreToTurn`, write-scoped). Files rewrites the folder from the target's
checkpoint; conversation hides every message from the first one after the
target's last message, with the runs they belong to; both does the two.
**Edit from here** (`rewindSession`) is a conversation restore cut at the
chosen prompt, to the newest kept run, that also returns the prompt and its
attachments for the composer; with `restoreFiles` the folder goes to the
removed run's own base snapshot, which every turn records as it starts. Runs
from before that was recorded use the newest kept run's checkpoint, and the
restore refuses when that run has none rather than reach past it to an older
one, which would also undo it. All
refuse while a run in the thread is
live, and the files half keeps the folder guards described under checkpoints
below.

Before changing anything a restore records a RedoPoint (see "RedoPoint
storage" below). A conversation restore closes a live harness session and
clears `openclawSessionKey`, `directSession` and the harness state, recording
`carryOver`: the route, the direct session's saved configuration, and
`replayTranscript` when turns remain. `redoRestore` (write) reverses the newest
point while no message or run is newer than it: it rewrites the folder from
the point's snapshot, re-inserts the parked rows, and puts back a direct
session's identity (its native session outlives the process, so the next turn
resumes the session that remembers the restored turns). A Gateway session was
closed for good, so a Gateway thread instead gets `replayTranscript` and the
whole transcript on its next prompt. `redoPoint` is a read channel; a new turn
(`sendMessage`) discards every point of its thread with their snapshot refs.

`compareCheckpoint(runId)` (write, because it records a snapshot ref) captures
the folder now at `refs/capsule/checkpoints/<session>/compare/latest` and returns
`previewCheckpoint(now → checkpoint)`, the shape `turnDiff` returns, so the
restore dialog reuses `SavedTurnDiff` with the patch.

`forkSession({ sessionId, runId, workspace: "same" | "worktree" })` (write)
creates "<title> (fork)" with `forkedFrom: { sessionId, runId }`, copying every
row before the cut (messages, runs, events, contracts, artifacts, approvals,
policy decisions) under new ids with the original timestamps. Each copied
run's checkpoint ref is copied to the fork's own namespace, so either thread
can be deleted without breaking the other's diffs. With `worktree` the engine
creates a worktree and restores the target checkpoint into it; copied runs
record that folder. The fork copies harness, ACP mode, model and permissions and
gets `carryOver` from the original (route plus `replayTranscript`): no
harness clones a live session at an older turn. Forking a fork at a turn it
copied resolves `forkedFrom` to the root original (matched by the copied run's
timestamp and prompt), so all threads sharing that turn form one group. A
fork's copied runs predate the fork, which is how the shared-folder restore
guard tells them from work done since.

On the next prompt after `replayTranscript` the engine prefixes the kept
transcript (user and assistant text, newest 48 KB) in a
`<conversation-so-far>` block, records a "Carried the earlier conversation"
lifecycle event, and clears the flag. The mock runtime records the event but
is not handed the block, because it reads scenario tokens from the prompt.

`forkBranches(sessionId)` (read) returns `ForkBranchGroup[]`: per fork point
the anchor run in this thread, the branches (original first, then forks by
creation) with title, fork time, own-worktree flag, turns since the fork point,
latest status and archived flag, and this thread's index.

UI: each message with a run gets a turn menu (branch icon) in its hover
actions: Fork from here, Fork into a new worktree, Restore files…, Restore
conversation…, Restore both…. The changed-files card's **Restore this turn…**
opens the same dialog with Files selected. The dialog (`RestoreDialog`) shows
the three scopes as radios with a reason on any that cannot apply (no
checkpoint; latest turn), **Compare** with a file/line summary and the diff,
the Redo note, and errors inline. After a restore or Edit from here, a
`RedoBanner` above the composer says what happened and offers Redo and
dismiss; the palette has **Redo last restore** and **Fork conversation from
last turn**. Under the anchor turn (folded or not), `BranchSwitcher` shows
"Branch n of m" with previous/next buttons, a listbox of branches (arrow keys,
Home/End, Enter, Escape) and, in a fork, **Back to original**. None of the turn
menu, dialog, banner or palette actions render for a paired viewer; the
switcher does, because switching threads is a read.

**Import and handoff.** `Session.origin` (written once, column `origin`) says
where a thread came from: `{ kind: "import", agent, nativeSessionId,
continuation: "resume" | "replay", reason? }` or `{ kind: "handoff", sessionId,
fromHarnessId? }`. `ThreadOrigin` renders it as a note at the top of the
thread: "Imported from Claude Code" with what the next message does, or
"Continued from <title>" with a link back and, until the first prompt, the
summary under a disclosure.

`listImportableSessions(projectId)` (a write-scoped channel: it shows first prompts of terminal sessions that are not in Capsule yet, which a read-only peer must not see) returns `ImportListing`: the
sessions whose recorded folder is the project's, newest first, each with
agent, title, first prompt, turn count, last activity, the continuation an
import would get, and `importedAs` when a thread already exists; plus whether
each agent's history folder exists. `importSession({ projectId, agent,
nativeSessionId })` (write) creates the thread with the prompts and final
replies as messages and returns it; importing the same session again returns
the first thread. `ImportSessionsProvider` owns the dialog and a per-project
listing cache. Entry points: the project menu (**Import sessions…**, disabled
without a folder), the palette (**Import sessions from Claude Code or
Codex…**). An empty thread does not advertise importable sessions; the
listing is read when the dialog opens. The dialog filters by agent, says up front whether
imports resume or replay and why, and notes missing histories and unsupported
agents.

`handoffDraft(sessionId)` (read) returns `{ summary }`; `handoffSession({
sessionId, harnessId, summary })` (write) creates "<title> (continued)" in the
same folder with `carryOver.brief` and the handoff origin. `HandoffProvider`
owns the dialog: an agent `MenuSelect` (this thread's agent first by default)
and an editable summary textarea. Entry points, all labelled **Hand off to a
new conversation…**: the context ring's card, the thread menu (titlebar and sidebar
row), and the palette. A paired viewer gets neither feature: the providers
report a disabled reason off the desktop, and the menus and palette hide or
disable the items.

Sending during a running turn enqueues instead of refusing. The engine owns
the queue: `FollowUpService` keeps up to 20 follow-ups and one scheduled resume
per conversation in the settings table (`followups:<sessionId>`), and sends the
first follow-up 1.5 s after any run in that conversation ends, whichever thread
is on screen and with the window closed. `getFollowUps` is a read channel and
`updateFollowUps` (add, remove, move, schedule, cancel-resume, replace,
release) is a control channel; every change emits `follow-ups-updated`. The
remote bridge passes `release` through and treats `replace` like `add`: a
paired device may name only files it uploaded, so it can rewrite a queued
prompt's text but not one that carries this computer's files. A send refused
before its turn is on record puts the prompt back first with a `blocked` reason
and retries every 30 s, five times at most; after that, or once a try has
recorded a failed turn, the prompt goes back with `held` set. While it is being
sent the prompt is kept under `followups-sending:<sessionId>`. That key is
removed in the transaction that inserts the run and its message, so quitting in
between neither loses the prompt nor sends it twice. Board drafts clear
`pendingStart` in the same transaction.

A run that ends `cancelled`, `failed` (usage limit included) or `blocked` with
follow-ups waiting sets `held` on the queue ("Paused after the turn was
stopped." and so on), and `drain` sends nothing while it is set. Each run counts
once, however often its end is announced; a run cut off by a quit holds the
queue at the next start. Only the
person releases it: `sendMessage(input, "person")`, which the `sendMessage`
IPC handler passes and nothing else does, lifts the hold when the
turn is admitted and puts it back if admission throws; a `release` op (Resume
queue, a row's **Send now**, Retry now on a limit stop) lifts it and can move one
prompt to the front. Automations, channels, hook follow-ups and the queue itself
send as `automatic` and never release it. A due scheduled resume enters the
queue first, marked `resumeOf`, and goes even while the rest stays held. It is
dropped instead when its run is no longer the conversation's latest. A
completed run does not release a hold.

Between Send and the run being on record the agent is starting
(`turnStarting`); a message sent then queues as it would during the turn.
Steer, Retry and Send again act once however often they are pressed.
`QueuedPrompts` above the composer row lists the queue as compact
rows, with no explanatory paragraph: Steer (route permitting, a running turn,
and text only, since `steerHarness` carries no files or skill), Send now (held
and idle), move, edit and remove, the `held` reason with **Resume queue**, and
the `blocked` reason inline ("On hold: …"). Its region label carries the count.
The arrows are left out for a single row and otherwise appear on hover, focus
and touch screens. Text the person wrote is never replaced silently: leaving the
conversation during an edit, editing another row, removing the row being edited,
a follow-up the queue refuses after more was typed, and a command put into a
composer in use all move it to Stash and say so. Stashing waits while an
attachment is still being added.
Shift keeps its own meaning while a suggestion menu is open: `⇧Tab` switches
Plan and `⇧↑`/`⇧↓` select text. A menu closed with Esc stays closed until the
next `/`, `@` or `$`. A paste with both words and a picture goes in as words
(`pastesAsText`).
Edit is in place: `editQueued` sets `queuedEdit` (draft-scoped) holding the
row's original and the draft it set aside, fills the composer from the row,
and the composer shows **Editing queued message** with Cancel and an **Update
queued message** primary that sends a `replace` op keeping the row's id and
slot. Esc or Cancel restores the set-aside draft, and while editing the draft
store keeps the set-aside draft rather than the edit. If the row leaves the
queue before the save, an untouched edit just ends; a changed one stays as the
draft and the set-aside draft goes to Stash. A read-only paired device sees the
rows without controls, and its placeholder already says it can only read; a
control pairing can tidy the queue but not steer. A queue an older build left in
`capsule.queue:<sessionId>` moves to the engine the first time its thread
opens. `↑` in an empty or caret-at-start prompt recalls earlier user prompts
(newest first, steers and repeats skipped); `↓` walks forward and restores
the original draft; typing ends the walk. Inside a recalled prompt the arrows
step history only from its first logical line (`↑`) or last (`↓`); a soft-wrapped
single line counts as one line.

Composer edits Capsule makes (a menu pick, a recall step, a saved-prompt fill,
a stash restore) go through `editDraft`, which selects the range and runs
`document.execCommand("insertText")` (or `delete`) so the field's undo history
records them; setting a controlled value would empty it. Where the command is
refused (read-only field, a value React has not committed) it falls back to
`setDraft`. The renderer regression `composer-keyboard-regressions.tsx` checks
`execCommand("undo")` after a pick and after a recall in Electron's Chromium.

Composer keys: the textarea carries `aria-autocomplete="list"`,
`aria-haspopup="listbox"`, `aria-expanded` for the `/`, `@`, `$` menu and
`enterKeyHint`. `detectTrigger` leaves a `/` word that contains another `/` or
`\` (a path) and a `$` amount (`$5`, `$10k`, `$1,200.50`) alone. Enter with an
open menu and nothing to pick (no match, or file results still loading with no
`@` source matching) sends. `⌘Enter` sends and `⌘⇧Enter` sends and continues
in a new conversation, in either send-key mode. A coarse pointer, or a narrow
paired viewer, makes Return insert a line (`enterKeyHint="enter"`); the send
button and `⌘Enter` send. Esc closes, in order, the stash, the menu and a
queued edit, then stops the turn; a window `keydown` listener notes when an
Escape was `defaultPrevented` by anything, and Esc-to-stop waits 600 ms after
that and ignores `repeat`. A key the keymap already handled
(`defaultPrevented` at the capture listener) is not handled again by the
composer. The keymap's composer-context `composer-other-action` (`alt+enter`)
calls `sendFollowUp("queue" | "steer")`, the opposite of the primary, and
`steer-first-queued` (`cmd+alt+enter`) steers `queue[0]` or, with no turn
running, releases it; both reach the composer as `KEY_COMMAND_EVENT`. The
primary shows a clock for queue and an arrow for steer and send, and its
tooltip names `composer-other-action`'s effective keys. Drags onto the
composer are intercepted only when `dataTransfer.types` includes `Files` (or a
Files-tree row); dragged text reaches the textarea. Send, queue and steer are
disabled while `useContextResolver().pending` has an unresolved `@` source or
`!` command, and the tooltip and a notice on Enter name it.

The `/` menu ranks with `rankGrouped` (lib/composer-rank.ts): exact name,
prefix, word start, substring, letters in order, then description, with each
group kept together and led by the group holding the best match. `$` uses
`rankMatches` over installed skills. A direct-route session's
`availableCommands` join the menu under the agent's name, minus names Capsule
already uses; one without an input hint runs through `runAgentCommand` on the
desktop, one with a hint (or on a paired device) is inserted as `/name `. The
Gateway route reports no list, and `runAgentCommand` says so rather than
suggesting `/`.

Draft settings: `PromptDraft.settings` (`harness` per agent id, `approval`)
persists the draft's `draftHarnessConfigs` and `draftApproval` with its text
while the conversation has no messages, and the draft-key effect restores them,
so they survive a thread switch and a restart. `⌘F` (`find-in-thread`, also in the
palette) opens `ThreadFind` above the transcript. `thread-find.ts` turns each
message into the text of its rendered blocks by walking the same markdown-it
tokens `MarkdownBody` renders (sharing `markdownRuns`, `tokenTree` and the
alert/task markers), so virtualized and folded messages count too; a parity
test renders Markdown both ways and requires equal blocks. Every
case-insensitive occurrence is a match, and a match never spans two blocks.
Mounted matches are painted with the CSS Custom Highlight API
(`::highlight(capsule-find)`, current one `capsule-find-current`), never by
rewriting the DOM: `collectTextSegments` reads a message row's `.body`
(`[data-message-id]`), skipping code bars, task marks, images, diagrams and
typeset math, and `alignSegments` pairs blocks by text so a block the page does
not show as text leaves only its own matches unhighlighted. Enter /
Shift+Enter walk the matches; typing selects the first match at or below the
view; ⌘G and ⇧⌘G walk them too. The current match's message is revealed: an
unmounted turn is scrolled to through `VirtualTurns`' `focus` prop, a closed
**Worked for** fold opens through `TurnTranscript`'s `reveal` prop, and a
folded `LongPrompt` opens on a `beforematch` event; then the range is scrolled
into view. A `MutationObserver` repaints as rows mount and replies stream. It
searches loaded messages only; while `hasOlderMessages` is true it says "Searching loaded messages" and
offers **Load older** (`loadOlderMessages`). `⇧⌘J` (`jump-to-prompt`, also
**Jump to a prompt…** in the palette) opens `PromptJump`: the thread's loaded
prompts from `promptIndex` in `@capsule/shared`, newest first, numbered in
thread order, filtered by every typed word. It has no button of its own; the
minimap below is the on-screen way between prompts, and one navigation widget
is enough. Arrows move, Enter or click scrolls through the same `focus` prop
with `flash`, which outlines the turn for 1.6 s (`turn-flash`) and then clears.
When older history is not loaded, the list offers **Load earlier prompts**.

`TurnMinimap` is a `nav` ("Conversation turns") in the transcript's left
gutter, vertically centred on the scroller and mounted beside it in a
zero-height anchor like the jump-to-latest pill, so it never scrolls with the
thread. Its model, `turnMinimap(turns)` in `turn-minimap.ts`, gives one tick
per turn that opens with a prompt; a compaction turn renders as a divider, so
it has no tick and counts toward the turn before it (`tickOf`). Ticks are
buttons labelled "Turn N: <prompt>", spaced 8 px apart until the rail runs out
of height, with a roving `tabIndex` so the rail is one tab stop. On scroll and
resize, `minimapView` measures the mounted `[data-virtual-turn]` rows: a tick is
lit (`data-in-view`) while any of its turn is on screen, and the current tick
(`aria-current="location"`, a little wider) is the first prompt starting below
the 24 px read line, else the turn crossing it. **Previous turn** and **Next
turn** step from the current tick; Next is disabled at the very bottom. Hover or
keyboard focus shows a preview of the prompt and the turn's last reply. A wheel
over the rail scrolls the transcript. A click jumps through `jumpToPrompt`, so
an unmounted turn is mounted and scrolled to like any other jump. The
rail shows only with two or more ticks, a scroller that overflows, and a gutter
of at least 48 px, which hides it in narrow panes and on phones. It reads
nothing over IPC, so a paired viewer gets it unchanged.

A jump ends following the latest (`locateMessage` sets `stick` false), and
`VirtualTurns` aims at the focused turn in the same layout pass that unfolds
it, then holds it as the anchor (`landing`) until the reader's own wheel,
touch, pointer or key input. Keeping the old view still first would raise
`scrollTop` near the bottom, which the follow rule reads as a return to the
latest. Each later remeasure re-aims the smooth scroll instead of assigning
`scrollTop`, which would cancel it.

Conversation details shows `+added −removed` from Git status when the checkout
is dirty, as a button that opens Review; pull requests are created from Commit &
push or from Review. The panel's title menu offers every surface; keep-awake-while-running is a Settings switch.

The composer is one box: the prompt, then one footer row. Left: attach.
Right, in order: a **Plan** chip only while plan mode is on; a Permissions
chip only on a started conversation whose approvals differ from the project or
app default; the `AgentModelPicker` trigger, which reads agent glyph, model and
the current effort in a muted span ("Opus High"); dictation and the primary
button. Nothing else by default.

The picker is one popover (`AgentModelPicker.tsx`, 36rem wide via
`useAnchoredPopover`'s width argument) in three columns and a footer row. With no
models to list (`noModels`) it drops the search, the favorites star and the
reasoning column, says why in the list, and focus starts on the rail. The rail
sets `data-tooltip-side="start"`, so its tips open beside it:

- **Rail** (`.agent-model-rail`): a favorites star, a hairline, up to four
  agents (`railAgents` in `lib/model-picker.ts`: the current one, then ready
  ones, recently used first among each) and **…** for the full agent list with profiles and **Manage
  agents**. The selected agent is marked by a 3px accent bar at the button's
  right edge, not a filled tile. An agent `agentReadinessReason` calls
  unavailable is titled "<Agent>: Unavailable. <harness detail>"; an agent a
  live thread cannot switch to is disabled.
- **Models**: search with a hairline that turns accent on focus, then one-line
  rows (agent glyph, name, a check on the current one). The star and the Plan
  and Act buttons appear on row hover or focus and stay once chosen; Plan and
  Act take no width until then. The first nine enabled rows carry `⌘1`–`⌘9`
  badges and those keys pick them while the picker has focus. **Show more**
  toggles models the agent marks `isLegacy`; a search always covers them, and the
  current model is always listed. `shownModels` matches each search word on its
  own, and Enter in the search box takes the first row. Closing the picker by any
  route resets the search, favorites and agent list. The
  foot of the column (`.agent-model-footnote`) holds the sign-in hint and
  **Retry**, **Open Agents** or **Set up harness** when they apply. Capsule
  knows no per-model minimum versions, so it carries nothing else.
- **Reasoning**: a header with "Reasoning" and the current model's name, then
  the effort option as `ChoiceRows` (one radiogroup, a check on the current
  row). Effort is direct-route only because `setHarnessConfig` refuses Gateway
  sessions, so on the Gateway route the column says "Effort isn't adjustable on
  the Gateway route." A direct agent that reports none says so; while draft
  discovery runs it says it is loading.
- **Footer**: only `PermissionsMenu`, right-aligned, reading the approval
  preset's icon and name with a chevron, and only once the conversation has a
  message. Before that the row under the composer has the same control, so it is
  offered once.

`PermissionsMenu` opens a 18rem popover (`.permissions-pop`): a **Permissions**
heading, the presets as an icon-only radiogroup (lock for Ask, shield-check for
Auto, shield-off for Full; `APPROVAL_ICONS`), then the shown preset's name and
`approvalOptionDetail`. Hover or focus previews another preset's text; every
preset's text is laid out in one grid cell with only the shown one visible, so
a preview never changes the popover's height, and `useAnchoredPopover` keeps
the side it chose for as long as the popover is open (a window resize chooses
again), so content cannot flip it under the pointer. The direct route's
reported **Agent mode** and **Agent permissions** follow as labelled
`ChoiceRows`: Claude Code's and Codex's modes are permission modes, so they sit
with approvals rather than with effort. The same component is the started
thread's chip and the permissions entry in the row under a new conversation.

Plan mode, **Compact conversation**, **Agent commands** and
`CapabilityDetails` are not in the picker: plan mode has the chip, `⇧Tab`,
`/plan` and the palette; compact has `/compact` and the context card; agent
commands have the `/` menu, which the palette row opens through
`INSERT_COMMAND_EVENT`; capabilities are in Agents.

Keyboard: Up and Down move within the rail, the model list or a `ChoiceRows`
group; Right from a model reaches the Reasoning column's tab stop, Left comes
back to the current model; Tab cycles inside the popover; Escape closes the
innermost popover and restores focus to its trigger. The picker ignores pointer
and Escape events that belong to a nested popover (`.menu-select-pop`,
`.permissions-pop`). Search and the permissions segment take focus only once
`useAnchoredPopover` has placed the popover, since a hidden element cannot.
Its trigger lists the reachable setting labels in `data-settings` ("Reasoning
effort", "Permissions"); `openComposerControl` (⇧⌘P, ⇧⌘M, ⇧⌘E) presses a
composer control carrying that `aria-label` or `data-setting` when one is
drawn, otherwise opens the picker and, a frame later, opens the Permissions
trigger or focuses the effort group's current row. It says "This agent does
not offer…" when the label is absent.

A read-only paired viewer sees the same picker with model rows and rail
disabled, stars read-only, effort rows `aria-disabled` with "Change agent
settings on the desktop.", and the approval segments `aria-disabled` with
"Change approvals on the desktop."

The approval preset (Ask, Auto, Full) works on both routes, for a draft as
well as a live thread. Each menu row is the preset's summary plus, when the
route does not carry it exactly, a caveat sentence from `approvalOptionDetail`,
and the agent mode that matches it where known. A draft keeps its choice in
`draftApproval` and creates the thread with it. Approvals are hidden for an
agent with no runtime route and read-only for a paired viewer. Approvals and an
agent's reported permission option are different settings: Approvals is what
Capsule answers on the agent's behalf, the agent's option is what the agent
asks about. Both live in the Permissions popover; **Agent permissions** keeps the agent's
own names and is hidden when Approvals already sets the agent's mode.

`composerPrimaryAction` (`lib/composer-primary-action.ts`) decides the one
primary button: Send; Queue follow-up or Steer this turn while a turn runs and
the draft has content (steer when `followUpBehavior` is steer, no attachment or
skill, and `canSteerTurn`); Stop only while a turn runs and the draft is empty;
Run command for a `!command`. There is no separate steer input and no
compact-before-send mode: the context meter's **Compact conversation** and
`/compact` are the ways to compact. The context ring renders whenever usage is reported, neutral below warn
(`contextTone` colours it from there). `.composer-tools` on the dock's left holds
attach, the Plan chip only while plan mode is on, and the permissions chip only while
it differs from the default (a new conversation's row always has it); a started conversation's context row shows
`.composer-branch-status` (branch and changed count, opens Review). The resting
pill hides `.composer-tools`. The placeholder is
`composerPlaceholder`: "Describe the work, in a line or a page" before the first
message, "What’s next?" after it, and "What should happen after this?" or "What
should change now?" while a turn runs, never a key glyph. `.composer-key` buttons
after attach insert @ and / (the / on a new line when the draft has text, since the
menu opens only at a line's start); they go when the row is 24rem or narrower.

The `/` menu holds only conversation actions: `/new`, `/init`, `/model` (opens
the picker), `/plan`, `/compact` (when the agent offers it), `/stash`, saved
prompts, skills, and the repository's own commands. Navigation (panel,
terminal, folder, Agents, Settings) is the command palette's, and
choosing an agent is `/model`'s.
Attach and send share the controls row in the expanded layout at both narrow
and wide widths. In compact mode those actions share the prompt line; the
workspace row remains entirely below the glass surface. Geometry is tested in the
real renderer rather than inferred from CSS selectors. A selected skill keeps
the expanded composer visible so hidden context cannot be submitted unnoticed.
Composer geometry is covered at 320, 360, 640 and 900 CSS pixels, in both themes
and at 16/20px root text sizes. The empty expanded field remains 3.5rem; its
growth cap comes from CSS rather than a fixed pixel constant. Narrow docks
reduce padding, not text size, and drop the effort after the model name. The
glass uses `--composer-radius` (1rem), resting or expanded, and its border
does not change on focus.
Reading older messages rests that box to a single prompt line (attach and
send on the same row) so the dock shrinks instead of covering the
transcript. Focus does not expand it; the live edge, a multiline draft,
attachments, or an open picker does. Layout height from rest must not
rejoin live-edge following on its own. Only scrolling up leaves the live
edge: content that grows under a still view, or an approval card that takes
room from it, keeps following.

An empty conversation centers its project-aware heading and composer as one
unit. After the first turn, the composer returns to the bottom dock so the
transcript remains the primary reading surface.

HTTP and HTTPS links in rendered Markdown open the Inspector's embedded Browser
surface. Option-click opens the system browser, and the link's context menu
(native, with `ActionMenu` as the fallback) offers Open, Open in system browser
and Copy link (`link-actions.ts`). The system browser is `window.open`, which
the main window's `setWindowOpenHandler` hands to `shell.openExternal` for web
and mail addresses only, so no IPC channel is involved. A paired device has no
browser panel: a link opens a new tab there, and the menu drops the
system-browser row. Non-web schemes keep the platform handler fallback.
File chips inside a link belong to that link and cannot also activate a local
file. Emphasis scanning is linear for unmatched marker runs and uses bounded
nesting rather than recursive tails. Task plans accept an empty replacement;
unfinished tasks in ended turns are labelled Incomplete, not Running.

Review has one scope select (`ReviewScopeBar`): Uncommitted (HEAD to working
tree, the default), Staged, Unstaged and Branch (merge base with a chosen
base, else `origin/HEAD`'s branch, else local `main`/`master`, to the working
tree; untracked files included) from `DIFF_SCOPES` in `@capsule/shared`, then
the branch's own commits (Commit scope, `GitDiffOptions.commit`, first parent
to commit, or the empty tree for a root), then one **Turn N** per checkpointed
run of the thread, read through `turnDiff`. `gitReviewTargets` (read) returns
`ReviewTargets`: local and remote-tracking refs, the resolved base, and up to
100 commits since the merge base (`git log`, newest first). The **against**
select beside the scope sets the base per project in local storage
(`capsule.reviewBase.v1`, `setReviewBase`); a base that stops resolving falls
back to the default branch in `reviewBase` on the engine side. The commit pick
is per thread for the window's life and falls back to the newest commit.

Every git scope reads through `readReviewPatch` (`packages/filesystem/src/
review-diff.ts`), which never fails because a change is large. New files join
the diff as `git add --intent-to-add` entries in a copy of the index under
`GIT_INDEX_FILE` (mtime copied so racy entries stay racy, split index written
whole, sparse checkout off), with `--find-renames`, so a file moved outside
Git pairs with its old path; the real index is never written. New files are
sized first and taken smallest first: over 1 MB is `too-large`, past 200 files
or 8 MB of new-file bytes is `limit`. The diff is read through `gitExcerpt`
with a 16 MB budget; on truncation the patch is cut at the last whole file and
`--name-only` lists the rest as `limit`. Those come back as
`ScopedDiff.omitted`, which `OmittedFiles` lists (20, then "N more files not
shown") with **Show** (a path-scoped read, through `onShowFile`) for `limit`
and **Open in editor** (`openInApp` with the favorite or default) for both. The
kind of scope is per project in renderer local storage (`lib/review-scope.ts`);
the turn picked is per thread for the window's life, falling back to the
newest checkpointed turn (`reviewSelection`). One renderer, `ReviewDiff`,
serves every scope. With no file selected the
scope's whole diff shows; a file row narrows it. A path-scoped read loses
rename detection, so a staged rename shows as an added file when selected.
Uncommitted, Staged and Unstaged hunks carry Keep / Unstage / Reject, built by
`hunkActions` from the scope's table: each action is at most one `git apply`
on the index and one on the working tree. An Uncommitted hunk is split by line
overlap into its staged part (old-side lines of the `--cached` diff) and
unstaged part (new-side lines of the index diff): Keep stages the unstaged
part, Unstage reverses the staged part, Reject reverses the hunk in the working
tree and the staged part in the index. A hunk patch never changes a mode and
renames only with `hunkPatch(..., { move: true })`: Keep on a file renamed in
the unstaged diff (old path still in the index) carries `rename from/to`, so
staging any hunk stages the move; a pure move (no hunks) gets a file-wide Keep
and, in Staged, an Unstage that reverses the move. Reject never moves. A
created or deleted file is one whole-file hunk. `gitApplyHunk`
(write) runs `git apply --check` on every part before applying any and
reverses the index part if the working tree then refuses, so a stale hunk
returns git's reason, shown on that hunk, and leaves the repository unchanged.
Success refreshes the diff without unmounting it and refocuses the hunk at the
same position. Turn, Branch and Commit are read only. File headers carry
**Copy path** and **Open in editor** (`FileDiff` `headerActions`, shown on
hover or focus-within, always on touch); binary files show a Binary chip
instead of counts. **Hide test files** in the View menu (`isTestPath`, per thread for the window's
life) filters files that look like tests. Line notes: `FileDiff`'s gutter
**+** (`onAddComment`) opens a `NoteEditor` under the line (`lineNote`); notes
live per thread in `lib/review-comments.ts` for the window's life, and so do
unfinished ones and unsaved edits, so folding a file, turning a page or
starting another note loses nothing. A note keeps its line's text and shows
inline only where path, side, number and text all match (`linesOf`; an
unchanged line counts as the new file's, from either column). Otherwise the
tray says **Not in this diff**, keeps an unfinished note open, and the block
quotes the line. There are Edit and Remove on each and a `NotesTray` that counts them, and **Add to message**
appends `reviewCommentsBlock` ("Review comments:" then `- path:line — note`)
to the composer draft through `setDraft` and clears them. A paired viewer gets
no gutter **+**, no notes tray and no Open in editor. Hunk headings are focusable when
they carry actions: `j`/`↓`/`↑` move, `k` keep, `u` unstage, `x` reject. The
command palette has one entry per scope. A paired viewer reads every scope
(`gitScopedDiff`, `gitCheckHunks` are reads) and sees no hunk actions. Both
runtime routes and every harness are the same here: Review reads the
checkout, not the agent.
The saved-turn diff in a turn's changed-files card offers Reject per hunk only
on the conversation's newest settled run, and only on hunks for which
`gitCheckHunks` says the reverse still applies (at most 200 checked); a
rejected hunk then reads Rejected.

Review diff identity includes old path, new path, status and occurrence. A
file-to-symlink replacement's delete/add blocks at one path collapse separately.
Stack actions validate against all repository remotes and use explicit remote
owner/repository API paths. Their completion refreshes the current selection,
not the PR selected before the request; partial failures also invalidate cache.
Remote command failures map to safe guidance rather than displaying raw output
that may contain authentication URLs.

For a selected coding harness, the composer shows a short readiness reason and
blocks send before spawn when the selected route, folder, or CLI login is known
to be unavailable. `harnessPreflightReason` returns `FOLDER_REQUIRED`,
`GATEWAY_CONNECTION_REQUIRED`, or `agentReadinessReason(harness)` ("<agent> isn't
installed.", "isn't signed in.", "can't start."); the preset's diagnostic
`detail` stays in the Agents view. **Check agent** (which runs Doctor) and
**Open Agents** are linked from that notice. Doctor reports the first failing check's label ("still can't start:
…") or a success toast. A live ACP
session bypasses the spawn preflight.
Direct readiness does not require Gateway/acpx. Harnesses and the composer use
the same route decision. Engine admission and renderer submission guards refuse
overlapping turns. Steer is shown only for an active turn on a route that supports it, never merely
while a send is awaiting acknowledgement. Send-and-new-thread advances only on
acceptance; read/refresh failure after acceptance cannot recreate the sent draft.
A first message selects the thread it creates as soon as `createSession`
returns, inside `flushSync`, then finishes the send through `latest`, the
newest render's scoped setters: scoped state belongs to a selection, so the
pre-selection setters are dead once the thread is on screen. The live run and
message listeners keep only frames for the selected thread, so selecting late
dropped the turn's first frames. A rejected first message goes back into that
thread's empty composer, or to Stash if the composer is in use. During a turn,
`send()` holds the submission key and clears the composer before awaiting, so a
repeated Enter cannot steer or queue twice; it steers only when
`canSteerTurn` (lib/harness.ts, shared with `QueuedPrompts`) allows, so agents
that cannot steer queue without a notice (a paired device with conversation control steers like the desktop), and `continueToNew` opens a new
thread after the message is queued or steered. A Stop the agent does not
confirm shows a toast whose **Close agent** calls `closeHarness`.
Direct permissions become persisted approvals with approve-once/deny callbacks;
session-wide approval is refused. Completion, Stop, Close, and output-budget
failure cancel pending requests rather than recording a user denial. Cancelled
approvals leave the conversation; late decisions cannot
reopen them. Unsupported live options fail before local persistence and their
errors reach the UI.

Capability details use the current session key as well as the thread ID. A
direct agent reporting false or no HTTP MCP support shows browser tools as
unavailable, explains why they were not attached, and preserves manual browsing.
Model configuration snapshots replace previous choices, including removals.
**Agent settings** renders reported select and boolean options in Harnesses;
the composer's picker shows only effort and the permission-like options. Values wait for the transport's accepted state, and failure
of either the setting or follow-up refresh must release the pending UI. Provider/
process changes remount the controls. Restorable direct identities also govern
composer readiness after restart, even if the new-thread default is Gateway.
Capabilities are not in the composer. There is no catch-all tools menu: file
mentions are `@`, skills `$` or `/`, the prompt stash `⌘S` or `/stash`, agent
commands the palette. Tools and tool
servers remain agent-owned; capabilities distinguish reported session
configuration from individual tool selection.

Menu, header, capability, context and sidebar preview surfaces share semantic
background, foreground, border, radius and raised-shadow rules. Dialogs use a
separate shared radius and modal shadow on the same theme-aware surface. Explicit
Light and System-following-Light use identical elevation tokens. Recents reuses
the project thread-row renderer, including selection, keyboard navigation and
quick actions, with distinct preview IDs and no pinned drag reordering there.

Git projects expose **Local / Worktree** in the composer's workspace row while
the conversation is new (no messages, no run). The row is plain text on the
page background: no tray, border or negative margin, and no changes dot. Once
the conversation has started only the status line stays in it (`:empty` hides
the row otherwise); Conversation details carries folder, branch and changes.

The paperclip and file drop attach real local files, not only file mentions.
The filesystem adapter revalidates up to eight files at 50 MB each. Message
metadata is persisted as `messages.attachments` JSON (schema v9), while the
runtime prompt receives a clearly-delimited list of exact paths. An empty text
prompt is valid when at least one file is attached.
Direct delivery additionally materializes negotiated native image and embedded
text/blob blocks with lower protocol bounds (2 MiB/file, about 3 MiB raw total,
4 MiB encoded request). The general attachment-picker limit is not the transport
limit. Failing direct delivery produces an explicit failed run. No binary prompt
copies are stored in SQLite. See [harness.md](harness.md#direct-sessions).
Paste/drop paths come from Electron `webUtils.getPathForFile` through the
preload, not the removed `File.path` property. Remote attachment attempts show
a desktop-only error and cannot invoke the host file picker or send.

Unsent composer text and attachment metadata are saved in renderer-local
storage under a project/session-specific key. Prompt stash is also local: `⌘S`
stores the current draft; `⌘S` on an empty composer or `/stash` restores or removes one of the 20 most
recent entries, and sending clears only the active draft. Stale paths are
reported by main-process validation when a restored draft is sent.

Files Capsule saved itself (pasted images and text, phone uploads, all under
`attachments/` with a UUID in the path) are removed with the last conversation
that uses them (`AttachmentFiles`). Deleting a conversation or project collects
its files first, then keeps any that a message, queue or restore point still
names. The window is asked about drafts and the stash (`draft-references.ts`);
with no answer the files stay. Only regular files whose real folder is inside
`attachments/` are removed, and nothing sweeps the folder at startup.

When a stash exists, the composer shows a bookmark with the saved count beside Attach. The picker searches prompts, project names, skills and filenames. Arrow keys and Enter restore a selection without sending it. A nonempty composer requires saving or clearing its draft first. Deleting a saved entry requires confirmation. The read-only viewer has no stash button.

Usage lives in its own view (`features/library/UsageView.tsx`), reached from the
sidebar rail and the palette's **Usage** entry, ordered by the
question it answers: **Limits** (`ProviderQuota`), then **Tokens**, then **Your
results**. Ranges are Today / 7 / 30 / 90 days (default 7, remembered in
`capsule.usageWindowDays`); the main process counts a range from local
midnight, so the one-day range is labelled Today, not "24 hours". One
**Refresh** rereads both the transcript summary and the cached limit snapshot.
The pure view model is `usage-model.ts`: `dailySeries` fills idle days so the
chart's x-axis is real time, `niceCeiling` gives round y ticks, and
`limitTone` / `pacePercent` / `resetText` drive the limit meters (amber at
80%, red at 100%, words alongside colour; a pace tick where even use would be,
weekly windows taken as seven days). Tokens show three tiles (Today, range
total, Requests with sessions), a per-day column chart
(today in the accent, others de-emphasised, hover tooltip, **Daily figures**
table as the non-hover path; hidden for Today), ranked bars by agent, by
project and by token type on one baseline, and a model table capped at fifteen rows plus a
"N more models" total. While a range loads the previous figures stay, dimmed
via `aria-busy`. Transcript tokens carry the label "From transcripts on this
computer", and a line naming the agents counted (`PROVIDER_LABELS`) and saying
other agents' transcripts are not read yet; limits carry "Reported by running
agents". Direct Claude, Codex and Muse sessions report limits; tier and each window are optional. The card's agent name comes from
the report's `providerId` through `harnessDisplayName`. Its header gives the
report's age, with the source conversation and exact time in the tooltip; the
exact time is a visible line only when the report is stale, failed or from a
skewed clock. The pace tick is explained in the window's tooltip and the bar's
`aria-valuetext`. With no report it
says **No limits reported**, which agent reports them, and that other agents do
not (the footer note shows only beside a report).
**By project** comes from `UsageSummary.byProject`: each transcript record keeps
the folder it ran in (Claude's `cwd` per line; Codex's `cwd` from
`session_meta`/`turn_context`, carried forward like the model), and
`engine.usageSummary` maps folders to project ids with `projectOfFolders`
(deepest prefix wins, over project folders, extra folders and every
conversation's working directory, so worktrees count toward their project).
Unmatched folders collapse to the `""` key, shown as Other folders; no path
leaves the main process. `projectRows` names the six largest and folds the rest.
An older host without `byProject` simply omits the section. No price table is shipped: prices are not in the
transcripts.
Transcript discovery honors inherited `CLAUDE_CONFIG_DIR` and `CODEX_HOME`
before the default home directories. Home-relative paths expand locally;
other relative paths report an error rather than guessing a project's cwd.
The async summary returns at most two unavailable-source names for directory,
stat or transcript-read failures. Missing CLI directories remain normal empty
sources. Usable totals stay visible with a partial-coverage warning; a failed
read is not cached as success. No transcript paths or contents enter the notice.

The composer uses one searchable agent/model picker with an agent rail and
device-local favorites. Only explicitly reported legacy models are grouped.
A live conversation cannot change agents. A compact primary rail and All harnesses
list keep harness names and setup status reachable without a tall empty panel.
An open picker keeps the composer expanded and anchored. Local model discovery
uses the installed CLI for native Claude as well as Codex. It does not require
starting a conversation or installing an ACP adapter for either native route.
Existing ACP conversations retain their original adapter. Other supported local
CLIs expose their own ACP model and setting reports, including legacy model
selectors; no shared vendor model list is substituted. Local model discovery
runs automatically for the selected harness without a Start button or a Capsule
conversation. Loading, retry, setup and agent-default states remain compact.
Draft settings are scoped by draft and harness, then applied before the first
prompt. Model changes reset dependent draft settings. Native model/effort/policy changes apply to
the next turn; direct settings persist with the session identity. Stale status
from a different session key cannot supply controls. Busy and browser-viewer
controls cannot mutate configuration. The old workflow-mode dropdown, direct
Agent-managed placeholder, default-mode settings and narrow options menu are
removed; saved conversation modes remain readable. The agent, attachment and
send controls stay visible. Folder, workspace mode and branch sit in a quiet
row beneath a new conversation's prompt. Menus keep sentence
case. Git workspace selection includes the folder chooser, and its label and
the branch label collapse to named, tooltip-equipped icons below 28rem.
Menus clamp to the viewport,
support arrow/Home/End keys and restore trigger
focus on selection or Escape. Unavailable rows remain readable without dispatch.

Run activity distinguishes submission, running, pending cancellation, failure and
completion. The renderer deduplicates cancellation requests per run and shows
Stopping until that request settles; this is transient window state, not a
persisted runtime status. Eight seconds into an unsettled Stop, `TurnStatusLine`
says "Not responding to Stop" and offers Force stop (`forceStopRun`, a control
channel, so a control pairing has it too), with copy chosen by route: direct
ends the process, Gateway closes the agent's session, and a thread with no ACP
session gets "Stop waiting". The 30-second unconfirmed-stop toast offers the
same action. Verified requires a passing check whose evidence belongs
to the displayed run. Merely folding a finished work log never earns a success
badge. Raw run events and session diagnostics remain expandable.
During a run the clock and current action appear once above progress. The
composer meter owns context usage. Live file shortcuts disappear while the
full list is open. Settled file summaries show the count and line totals.
The native disclosure reveals file rows and restore options. **View diff**
opens saved changes directly, independent of the disclosure.

### Composer dictation

Dictation uses a packaged macOS Swift helper over bounded JSON lines.
macOS packaging runs the full application build, including native helper
compilation, before collecting resources and signing; it must not call the
renderer bundler directly and omit those resources on a clean checkout.
The helper checks `supportsOnDeviceRecognition` and sets
`requiresOnDeviceRecognition` before capture, with no online fallback.

Its `--dictate` mode captures free text with a 120-second cap, partial
results as `{"type":"partial"}` lines, a coarse `level` meter, punctuation on
macOS 13 and later, and the system locale when it supports on-device
recognition (US English otherwise). Errors carry a `settings` pane
(`microphone`, `speech`, `dictation`) so the composer can open the right page of
System Settings through `openDictationSettings`, which accepts only those three.
`DictationHelper` (`main/dictation-helper.ts`) owns the native processes and
allows one capture at a time. Main bounds a pending line at 32 KiB, since every
partial repeats the transcript; the final text is capped at 8000 characters.
System sleep and shutdown cancel capture. A helper that macOS aborts before it
reports listening (an app copy without a speech usage description, such as the
development Electron) is reported as needing the installed app, not as a crash.

`getDictationStatus` is a capability check that never opens the microphone, for
Settings › General › Voice. It, `startDictation`, `finishDictation`,
`cancelDictation` and `openDictationSettings` are classified as writes,
registered with `ipcMain.handle` only after
checking that the sender is the desktop window's main frame, and are absent from
the remote handler map. `startDictation` resolves a `DictationOutcome`; expected
failures are values, not rejections. Partial text and levels go to the sender
alone as the `dictation` event, which `isRemoteEvent` keeps off the wire.
Navigation, a renderer crash or destroying the sender cancels capture.

In the renderer, `useDictation` (`features/conversation/Dictation.tsx`) anchors
on the selection at start (`lib/dictation.ts`), replaces the anchored span with
each partial, keeps the prompt read-only, disables Send, and handles Escape and
Enter in a window capture listener so neither reaches the stop-turn or send
paths. A thread change cancels without writing the draft. The status row above
the prompt shows starting, listening (dot, level, elapsed clock, a countdown in
the last 15 seconds), finishing and error states. The mic button sits after
Attach and hides in the resting dock unless recording. `⇧⌘L` (`dictation` in
`lib/keybindings.ts`) dispatches `TOGGLE_DICTATION_EVENT`; ⇧⌘D was taken by
Review, and ⌥ chords arrive as composed characters on macOS. Remote viewers and
non-macOS builds keep the button and explain the reason on click.

Decisions: dictation streams into the draft rather than a separate preview, so
the person edits one thing; the cap is two minutes because a prompt longer than
that is better typed or pasted, and a bounded session keeps the microphone from
staying open by accident.

Review search uses a scoped search-field surface rather than native browser
input chrome. Search/sort and commit controls share a 2.25rem minimum height;
branch actions wrap on narrow panels. The commit form owns its draft, admits
one submission at a time and clears only after success. Its workspace key
prevents a previous folder's response from clearing another draft. PR actions
use the shared SVG icon set and portaled, keyboard-dismissable popover; clipboard
success is reported only after the write resolves. Harness catalog rows expose
selection through a check, border and aria-pressed, distinct from hover. Sidebar
icon slots remain flex-centered instead of being overwritten by SVG block rules.

Diagnostics exposes bounded process-local timings: 200 recent samples, 20
slowest, and fixed-label aggregates for event handling, Git process/queue time
and local preview reads. Samples contain no paths, prompts, output or arguments;
export is explicit. Event timing excludes browser paint and agent latency.
Non-zero Git probes count as failures even when absence is expected. Host and
renderer timings are separate; this is diagnostic evidence, not freeze prevention.

A settled turn renders `TurnPlan` under its prompt: the run's last plan
snapshot (`tasksFromRunEvents`), with `PlanMark` drawing each state as its own
shape (filled check, ring with dots, dashed ring) so state does not rest on
colour. A running turn does not render it; `ComposerTasks` (which uses the same
`PlanMark`) is the live view.

Replies render fenced code, headings, bullets, task lists, italics,
strikethrough, links, inline code and GitHub-style pipe tables. A backtick
path such as `github-stacks.ts` becomes a labelled chip that opens the file.
A line that is only bold is a section heading. A wide table scrolls inside
the message rather than widening the transcript column.
The conversation title has a hidden level-one heading; each rendered message
has a hidden level-two author heading (including steering and attachment-only
messages). Reply headings remain below those boundaries. Hidden labels are
nonselectable and do not change copied message text or visible layout.

ACP `plan` updates and todo-writing tools become a **Tasks** card above the
composer: current step, `n/m complete`, and a list that opens only when
asked, since the closed line already names the step. Empty plan
payloads stay off-screen. The card is in the composer column so it does not
cover the transcript. Plan entries are sanitised and capped.

A running turn shows elapsed time, not just that it is running: a turn can go
for minutes and "working" alone gives no way to tell a slow one from a stuck
one. Activity rows sit tight under the reply they belong to. The row shows
icons for the kinds of work in that group — read, edit, search, command,
fetch, and the rest — taken from the ACP tool kind when the agent reports
one, otherwise from the title. Expanding the row repeats that icon on each
step. A generic wrench is only the fallback. Turns that
touch, create, or modify files surface interactive file chips (`[+] Created`,
`[~] Modified`, `[-] Deleted`) directly in the run summary and `TurnFilesCard`,
linking immediately to file previews or diffs in the Inspector.

Move and mode-switch events retain their reported tool categories. Live activity
prioritizes a running step, then waiting/stopping, ahead of historical failures;
earlier failures remain a separate count. The active category leads the bounded
icon summary, with an overflow count for additional categories. A collapsed
group still exposes the active step; selecting it opens that step's details in
one action. Completion does not remount an already-open detail panel.

Each inline tool step has a keyboard-operable disclosure with bounded literal
command/output previews, truthful missing-data and truncation labels, copy controls,
and reported file locations scoped to the run's working directory. Details mount
only when opened. Nested output and group scrollers contain overscroll; nested
scroll events cannot change timeline following. Both runtime routes normalize the
same display facts; no raw image data or arbitrary JSON is rendered as prose.

Quitting asks about running turns even when no window is open. A crashed
workspace reloads once; if it crashes again within 60 seconds Capsule asks
instead. A window that was maximized maximizes when it is first shown.
Startup is owned by the profile-lock winner. Quit cancels pending window reveals,
waits for in-flight startup before cleanup, and publishes a closing state rather
than a retryable load error. Deep-link routes wait for renderer readiness. IPC waits
for the complete engine startup, not merely construction of the engine object.
The main-window reference is released on `closed`, not the cancellable `close`
event. Event delivery checks both window and web-contents lifetime; closing the
desktop never disconnects the app-owned engine subscriptions or paired viewers.
On macOS the workspace can reopen from the Dock or tray while services remain
running, and quit runs cleanup even when no desktop window remains. Cleanup has a
12-second deadline. The final quit runs from a later task than the one Electron
asked from, never inside its `before-quit` microtasks, because a re-entrant quit
there is recorded as cancelled after the windows have closed. If Electron has
still not quit five seconds later, Capsule exits. SIGTERM takes the same path as
Quit. The macOS
startup smoke test closes a loaded workspace, emits an engine event to a remote
subscriber, reopens the workspace, then closes it again before normal quit.
Search ranks exact conversation titles first, then recent activity, consistently
in the palette and the search API without changing sidebar pin order.
`rankPalette` matches each query word on its own, in any order, against the
label (fuzzy) or the start of a keyword word; a thread's keywords are its
project name. Ties go to the more recent entry (`recency`), and a small boost
(2 points, halving daily) lifts recent threads among near-equal matches. When
nothing matches, a second pass forgives one edit per word (two from eight
letters) through `nearMiss` in shared `fuzzy.ts`. Every Settings catalog row is
a search-only **Settings** entry that opens the row through `revealSetting`, and
each project other than the current one has a search-only **New conversation
in** row.

### Command palette

`Palette.tsx` builds every row as a `PaletteEntry` (`lib/palette.ts`): label,
group, optional `keywords`, optional keybinding `command` id, `disabledReason`,
`searchOnly` (hidden until the person types), `keepOpen` (opens a nested page)
and `run`. `rankPalette` ranks with `fuzzyScore` from
`@capsule/shared`: the best subsequence alignment, first letter on a word start,
bonuses for word starts and consecutive runs, an affine gap cost, shorter labels
winning ties, then input order (threads are pre-sorted by recency). Groups
follow their best row, so the top row is always the best answer. Keywords match
only by word prefix and rank below any label match; they are not highlighted.
Group caps (8 recent threads with no query, 30 with one, 20 projects) apply after
ranking. Message hits from `api.search` are appended unranked.

With no query `rankPalette` lists what can run now: `searchOnly` and disabled
entries are left out, and each group is emitted once, in first-appearance order.
`Palette.tsx` sorts entries by `GROUP_ORDER` first, so a builder may return its
rows in any group order without the list repeating a header. Typing brings
disabled rows back with their `disabledReason` as the detail line. The
`content` option names the groups of things to open (recent conversations,
conversations, projects); on an equal score they rank below commands, so `new`
picks **New conversation** over a thread titled "New…". A leading `>` drops
those groups and skips message search.

An empty palette is short: recent conversations and `OPENING_ROWS` in
`Palette.tsx` (New conversation, New conversation in…, New temporary
conversation, Open folder, Go to file, Search in files, Review, terminal, Board,
Settings), plus rows that apply only now: Stop the running turn, Compare
candidates, Redo last restore, a waiting update and Connect Gateway while it is
down. Every other row becomes `searchOnly` there; typing finds it, and a lone
`>` lists every command that can run.

Search-only even after `>`: projects, browser sizes, Review scopes, approval
presets, the Customization group, the four Settings shortcuts, and agent
commands (`Run command: /x`). The recent-conversation
group is named "Recent conversations" with no query and "Conversations" with
one; each row carries `meta`, `compactRelativeTime(updatedAt)` from
`lib/sidebar.ts`.

The update row exists only on the desktop. `Palette` renders
`DesktopPaletteDialog`, which owns a `useUpdates` subscription and passes it to
`PaletteDialog`; a paired viewer never subscribes and has no row, matching the
sidebar's update button. The row's label is `useUpdates().label` and selecting it
calls `run()`: check, download, or the restart confirmation, with the outcome
toasted through `updateOutcomeToast`. About Capsule stays its own row and shows
the running version.

Rows that mirror a key read their chord through `command`: Stop the running
turn (`stop-turn`), Previous turn and Next turn (`previous-turn`, `next-turn`,
dispatched as `KEY_COMMAND_EVENT` for the turn rail once the conversation view
is on screen) and Focus the composer (`focus-composer`). Review and Browser
toggle like `open-review` and `open-browser`: on their own surface the row reads
"Hide Review" or "Hide browser" and closes the panel.

`SearchDialog` rows also take `meta` (right-aligned, tabular numerals) and draw a
chevron on `keepOpen` rows. With `onBack`, a Back button replaces the search
glyph and Escape goes back one page; on the first page it closes the dialog.
`name` gives a row a full accessible name and tooltip, and `summary` counts the
list in the footer. Shift with an arrow, Home or End stays with the text field.
`status` shows in the list area only while there are no rows; with rows
on screen it sits at the end of the footer, so the list does not shift.

The shortcut beside a row is `shortcutLabel(command, keymapFrom(settings))`,
the same registry the key handler and the shortcuts sheet read, so a rebound key
shows up here too. The dialog has a fixed height (`palette.css`) so typing does
not resize it. `SearchDialog` gained `matches` (highlight runs), `keepOpen`, a
`className` and `onBack` (Backspace on an empty field) for nested pages.

"This conversation" maps `useSessionActions().items(session)` to palette rows
with longer labels, and adds Settle and go to next
(`useThreadTriage().settle(id, { advance: true })`) and Restart agent session.
Rename dispatches `requestRename(id)` (from `ThreadTitleMenu`), which opens the
titlebar's in-place field; the palette switches to the chat view first and
dispatches on the next task so the field is mounted. Restart is the existing
close-and-respawn path: `closeHarness` (skipped when already closed), then
`spawnHarness` with the thread's `sessionId`, `harnessId`, `acpMode`,
`modelOverride` and permission profile. The engine picks the route from the
thread, so it covers both routes and every harness; on direct mode the host
resumes via `session/resume` or `session/load` when the agent offers one. It is
disabled for a thread with no `harnessId`, while spawning, and in a paired
viewer. Only the mock route was exercised end to end.

In a paired viewer, write rows are disabled with a reason, so they are absent
from the empty list and explained once typed; copy rows stay live. Starting a
conversation uses the same `readOnly` reason as the rest of the workflow rows,
so a device paired with control can start one.

Adding commands: write a group builder returning `Entry[]` in `Palette.tsx` and
spread it into the root list. Give it a keybinding `command` id when one exists.

Decisions: the first letter must start a word, because unanchored subsequences
let three letters match most labels through the middle of a word. "New
conversation in…" is a nested page, not inline rows, so projects do not double
up in results. Rename uses the titlebar field rather than the sidebar row,
because the titlebar is on screen even when the sidebar is collapsed.

Every turn keeps its prompt and answer on screen however old it is; only its work
folds. Older pages load as the reader nears the oldest message, with the button
left for a failed read. Activity rows
that failed render as an error in both the transcript and the inspector.

The composer footer shows how full the harness's context window is, read from
the `usage updated: <used>/<limit>` status frames the harness already sends.
It warns at 75% and turns critical at 90%; below that a meter people learn to
ignore is worse than none.

### Drafts, long messages and text direction

`lib/draft-recovery.ts` queues draft writes for 300 ms and flushes them when the
window hides, loses focus, switches conversation or the app quits. Chromium
writes local storage to disk on its own schedule, so the renderer then calls
`flushStorage` (a write channel, accepted only from the desktop window's main
frame), and shutdown flushes once more. An open queued edit is saved apart from
the draft and restored to Stash at the next start.

`listMessagePage` cuts very long messages. `messageText` (a read channel) returns
one message whole; `share-scope.ts` limits a share link to messages of its own
conversation.

A failed turn is told once: `threadError` gives the banner when nothing was
said, and `stoppedEarly` the line under the turn when part of a reply arrived.
Turn numbers are left out while earlier turns are not loaded, because a count
from the first loaded turn would change.

Markdown blocks set `dir`: `rtl` when their first prose letter is from a
right-to-left script, otherwise `auto` (`blockDirection` in `MarkdownBody.tsx`).
`auto` alone skips parts with their own `dir` and counts inline code as words.
Code is always `ltr`.

### RedoPoint storage

`restore_points` (migration 21) holds one row per restore: target run, scope,
the edit flag, the folder snapshot ref
(`refs/capsule/checkpoints/<session>/redo/<point-id>`, captured inside the
folder lock just before the rewrite) and its folder, the agent identity the
restore dropped, and `parked_rows`: the hidden messages and runs with their
events, contracts, artifacts, approvals and policy decisions, as whole JSON
rows per table. Parking moves rows out rather than flagging them in place
(a `hiddenByRestoreId` column), because a flag would have to be honoured by
every query that reads a transcript, a run, run history or search, and one
missed query would show a hidden turn. Raw rows also carry any column a
later migration adds. Redo re-inserts parents before children; deleting the
thread deletes its points, and its snapshot refs sit under the thread's
checkpoint prefix so `deleteCheckpoints` takes them too.

Each finished turn captures the worktree as a hidden Git ref under
`refs/capsule/checkpoints/<session>/turn/0/<run-id>` (legacy refs use a turn number), so the changed-files card can
offer **Restore this turn**: the project folder goes back to how that turn left
it. Capture uses a throwaway index, so a half-staged change is untouched, and
writes a parentless commit that appears in no branch and no `git log`.
Snapshot-only index commands and ref updates retry known lock-contention or
disappearing-file failures at most twice, after 100 and 200 ms. A numeric Git
exit is required; process start failures, timeouts and unknown errors are never
retried. Restore and other workspace mutations do not use this retry helper.
Restore also uses a private index (`git restore --worktree`), preserving the
real staging area. Canonical folder activity excludes admitted turns, active
runs, checks, saved actions and PTYs during restore, including overlapping parent
and nested project folders and aliases. New local writes are
refused while restoring. This is not a lock on external editors or processes.

Changed-files outcomes are mounted inside their owning transcript turn, keyed
by session/run/checkpoint, rather than in a conversation footer. New prompts
persist their `runId`; legacy history uses explicit reply run ids or an
unambiguous matching prompt/time window. Project and session scope are checked
before rendering, and turns far from the view unmount their outcome until scrolled back.
The in-flight work log uses only the active run's events, never an older
checkpoint or Git status counts. Completed outcomes load their own saved diff;
a successful empty diff does not fall back to events. When no pair of saved
snapshots exists, only that run's write events may provide a file list, without
borrowing current worktree counts. The raw checkpoint-to-worktree helper is
not a turn-diff fallback. Restore targets the card's own run after confirmation,
and the card expands its immutable saved diff in place. Current-file discard
stays in Review, not on a historical card.

### Saved-file previews and turn details

Finished-file rows open an ephemeral saved-diff preview on hover or focus.
`TurnOutcome` initially requests only the saved file summary. Hover/focus and
file selection request the owning checkpoint pair through `turnDiff` with a
literal relative path, never current repository status or live file contents.
The pair is the run's checkpoint and the previous checkpointed run's in the
same folder. Every ending captures one (`captureTurnCheckpoint` runs on
completion, Stop and Force stop, the output limit, a send that never reached
the agent, and startup recovery of a turn cut off by a quit), so a stopped turn
cannot leave the next turn's diff claiming its changes. A run with no earlier
checkpoint snapshots the folder at admission, overlapped with agent startup and
awaited before the prompt goes out, at `threadSnapshotRef(session, "base",
runId)`; `turnDiff` uses that when there is no previous checkpoint.
A folder that `git status` reports clean is captured as `HEAD^{tree}` without
hashing its files. A capture that fails is tried once more with a two-minute
limit. If that fails too, the run gets a `snapshot` event with the reason, and
`turnDiff` rejects with it rather than reporting that there is no snapshot. A
folder without Git reports nothing. Every ending in a folder also emits `state`
with `git-updated`, so Git views reread.
The filesystem adapter caps each patch at 512 KiB and metadata commands at
1 MiB, stops its Git child at the output limit, and keeps complete records only.
The list is capped at 2,000 files; omitted rows/counts and partial patches are
explicit. Unknown/binary line counts stay absent. `SavedDiffPreview` scans
file boundaries for an exact current or
renamed path and parses only a bounded prefix (48,000 characters, 84 patch
lines, 600 displayed characters per code line). Numstat counts come from
the saved outcome, not the excerpt. Binary, metadata-only and missing text
states are explicit. One portal per card stays within the viewport, supports
pointer traversal, keyboard focus/Down Arrow and Escape, and is disposed when
the owning snapshot changes. Selecting a file opens that file's paged saved
diff; the bounded all-files view remains available. These reads use the existing
read-only turnDiff channel on both runtime routes and paired viewers. Late
responses are discarded after owner changes; no unbounded patch cache is kept.
Re-entering the same active row preserves the preview owner, loaded patch and
code nodes instead of starting another lazy read. Position updates are deduplicated.
The preview scroller is keyed by file path so switching files resets both axes;
unrelated renders preserve the current file's scroll and focus. A memoized excerpt
uses one intrinsic grid for all hunks, with digit-sized sticky line-number gutters
and opaque backgrounds. Short and long lines share the same painted width.
Hover panels are capped at 360px high and clamped to the available viewport.
Saved, unified, split and raw diffs share theme-aware code and change tokens;
scrollbar corners do not introduce an unthemed white square.
Scroll dismissal applies only to ancestors of the file row, not independent
Inspector/terminal scrollers; focus-driven scrolling keeps keyboard previews anchored.

Sent image attachments use `messageImage(messageId, index)`, a read-only channel
whose source path comes only from persisted attachments. The engine reopens a
regular, non-symlink file with a 20 MiB read limit. Main returns at most a
320×180 raster thumbnail / 128 KiB data URI, never the original full image over
IPC. Nearby message rows request it lazily and discard it on unmount. Missing or
undecodable files retain an explicit fallback and open action.
Clipboard image writes use exclusive UUID-named files with owner-only file
permissions, so concurrent pastes cannot overwrite each other.

Conversation activity, paged diagnostics and verification share one
`RunSummary` expansion per run. The collapsed summary still reports the actual
run/check state. Details mount on first expansion and remain hidden rather
than unmounting on collapse, preserving in-progress checks and form inputs.
The summary is keyed to its run so those details cannot follow a new turn.
Gateway recovery appears once inside the composer, following the selected
runtime route (including an existing thread's pinned route). It is absent for
direct agents and the mock runtime. Connection errors are caught inline with
retry, while distinct folder, login and installation blockers remain visible.

The transcript also interleaves compact invocation groups with assistant
segments. `turnTranscript` joins by owning run and tool ID, retaining the first
observation position when an update arrives. Inline work is capped at 100 tools;
truncated history is labelled. Message/plan/error frames are not tool counts.
Each group expands independently; missing completion is not converted into
success. On settlement, `TurnTranscript` folds work under an elapsed-time
disclosure, leaving the last assistant segment visible and failures signposted.
The live clock is above progress, not below it. Diagnostics and verification
remain in the separate owning run's **Turn details** expansion.

First-prompt titles are local previews of the first nonempty line, bounded at
72 Unicode code points with a word boundary when possible. First-message lookup
is a single bounded database row, with an attachment-name fallback. Automatic
naming only applies before the first user message; custom names survive sends.

### Windows host preview

The Windows x64 NSIS target is explicitly unsigned. macOS signing and
notarization remain required. Windows keeps the native window caption and snap
controls; the renderer removes the macOS traffic-light inset. Shell commands
use PowerShell, PTYs use native ConPTY, and external terminals open at the
requested cwd without interpolating its path into a command. The process
adapter handles npm command shims and terminates only captured child trees.
No WSL agent bridge is provided. See the release verification contract in
`updating.md` and user-facing limits in `../user/windows.md`.

### Verification receipts and workspace ownership

Completed turns (not stopped ones) render a collapsed `TurnVerification` disclosure only when the
run's project has a saved action or the run has evidence (or a check in
progress); otherwise it renders nothing. It lists saved project actions from the run's project, shows the
command before explicit execution, and supports cancel, rerun, and evidence-only
recheck only when a receipt exists. **Add check** saves an action on that owning
project through the existing `updateProject` IPC; it never executes on save.
The only action is preselected, never automatically run. **How this is
checked** says where checks run and shows the turn's folder; snapshot hashes
and stored requirement rows are not drawn. Receipts share the owning
turn's activity expansion with its work log.
A completed turn with neither a saved reply nor result shows a missing-reply
notice. ACP activity counts deduplicate updates by run plus tool call id, while
retaining failure status and the latest readable detail. Completion and verification are independent: prose and custom
requirements never produce an objective pass. Missing evidence is unverified,
not a failed agent run. The receipt is explicitly local-only for both routes.

Migration 12 persists `working_directory`, `revision` (cwd, HEAD, tree), and
`verification` on runs. Capture uses asynchronous Git with a temporary index.
Follow-up sends wait for a pending capture in that cwd. Revision checks reject
newer work before starting a saved action and compare again after it exits.
The check holds the repository queue, records bounded output, and is cancelled
on shutdown. The pending receipt is unverified, so interrupted checks do not
become passes on restart. `verifyRun` and `cancelVerification` are write IPC;
read-only viewers can read receipts through run records but cannot execute.

Renderer state is owned by a selection token containing project, thread and
resolved folder. Scoped setters reject old responses even after A → B → A.
Git, messages, older pages and global run refreshes also use request versions:
an earlier response cannot replace a newer result. Notices, confirmations and
draft setters cannot spill into another selection.

Native Git status, diff, checkpoint and worktree helpers run asynchronously.
`inRepository` serializes composite operations by canonical Git common
directory, including linked worktrees. Concurrent identical reads share one
answer; a queued write invalidates that sharing before a later read. There is
no time-based cache of Git status. A composite push/create-PR operation keeps
its lock through both steps. External Git processes are not governed by this
queue; Git's own locking and pre/post revision checks remain necessary.
Git children disable optional locks; status line counts use `diff-index -M`
rather than porcelain `diff`, which can refresh the real index. Status and
its counts run with `core.checkStat=minimal` (size, mode, whole-second
mtime). A cloud-synced folder (iCloud's Desktop & Documents with Optimize
Mac Storage) changes ctime and inode when it offloads a file, so Git's
default check re-read and hashed every such file, each read waited on a
download, and since these reads never write the index the next poll did it
all again: a 21,000-file checkout went from a 30 s timeout to 0.3 s. Line
counts are left out when a changed tracked file is offloaded (`isOffloaded`:
macOS, size above zero, no allocated blocks), give up after 10 s, and never
fail the status; untracked offloaded files are not read in-process, where a
blocked read would hold a libuv thread. When status itself fails and the
index or a pack is offloaded, the error says so (`OFFLOADED_DATABASE`). A
Git child stopped at its time limit reports `` `git <op>` took longer than
N seconds and was stopped `` instead of Node's bare command line. The branch
list comes from `for-each-ref refs/heads`; `git branch` reads each branch's
commit. Required locks
for writes remain enabled. Polling must leave index bytes and staged content
unchanged.

Inline tool steps expand only when readable input, output or file locations
exist. Command previews use the bounded syntax renderer; output stays literal,
muted and independently scrollable. Native command, file-change and MCP text
results use the shared bounded details reader; opaque binary blocks are omitted.
Named Markdown file links invoke the existing scoped Files read path instead
of an external opener. Drive-path separators survive parsing, labels remain
intact, and network shares/unsafe schemes are not activated. Review-relative
links remain web links. No new IPC or paired-device write capability is added.

File indexing uses asynchronous Git reads with a shared in-flight scan and a
30-second cache. Invalidation prevents older scans from repopulating the cache.
Content search uses the thread's owned cwd and filesystem-read policy; it reads
four files at once, at most 400 KB each, excludes binary and escaping symlink
targets, and retains at most three hits per file and sixty overall. A failed
repository listing does not fall back to a walk that bypasses its ignore rules.
Git marks match a file's whole path: `GitStatus.prefix` says where the folder
sits in its repository, so a changed `docs/README.md` never marks the root one.
The Files pane memoizes roots, sorting and indexed Git marks; editor keystrokes
do not rebuild the tree. Content-search results open the selected preview.

The shared run channel carries both run records and run events. Live events
include an optional session routing hint; older stored events remain scoped by
the requested run. The renderer batches at 50 ms or 128 frames, flushing terminal
records immediately. It merges frames by ID instead of re-reading workspace,
messages and event history per frame. Completed records refresh artifacts only.
Snapshot reads reconcile with frames received during the read; older loaded
message pages survive reconnects. Both runtime routes feed this same path.

Live run events are retained in a window of at most 1,000 records and 2 MB.
`listRunEventPage` is a named read-only IPC channel: 200 events per page, moving
backwards by timestamp and insertion-order cursor. The database bounds legacy
message/data columns before JSON decoding. New diagnostic payloads are compacted
before persistence and publication (8,192 message characters; bounded data
strings, depth, entries and nodes). This does not truncate authoritative agent
replies or replace artifacts. Truncation and earlier-history markers are visible;
recent activity counts must not be presented as whole-run totals. Each turn has
a lazy, replace-in-place event log under **What the agent reported**, mounted
only for failed or blocked runs. Event-only file evidence
uses the recent page and discloses incompleteness instead of loading entire runs.

Failed sends use draft revisions as well as selection ownership. If typing or
attachment changes occurred after submission, preserve the new draft and stash
the failed prompt separately. The demo bridge implements the paged log too.

Diff rendering is explicitly paged, not virtualized: ten files per list page
and 160 rows per expanded file, with a 640-line initial expansion budget.
Collapsed files do not prepare or highlight their bodies. Split pairs and
review-note line/side references retain their original coordinates across pages.
Raw diff previews also page at 160 lines. Saved-diff reads that fail or lose a
required checkpoint throw actionable errors rather than returning an empty patch;
the turn outcome offers Retry without substituting current repository changes.

Git porcelain and numstat use NUL separators; renames and quoted UTF-8 paths
remain exact. File operations use literal pathspecs. Hunk lines are consumed by
their declared counts before interpreting headers, so SQL `--` and `++` lines
cannot become file headers. Current review combines HEAD-to-worktree changes
with untracked-file patches (or staged/new files before the first commit).
More than 200 new files or a combined patch over 16 MB requires individual
review. PR cache identity includes checkout, branch, refs and remotes; stale
background results cannot repopulate another identity. Merge revalidates the
current branch's PR and passes its explicit URL to the GitHub CLI.

Browser attachment effects follow the mounted guest, not its initial URL.
Home-to-same-address navigation reconnects listeners and tool registration.
A page that asks for a window of its own (`disposition` `new-window`, what a
"Sign in with" button does) gets one from `browserPopups`, so the result reaches
`window.opener`. It keeps the guest's sandbox and partition, stays on HTTP(S),
opens nothing itself, and closes with its page; one at a time per page. It has no
address bar, so its title always starts with the site. Any other new-tab request
is denied as a window: main sends `browser-open-tab` and the panel opens the
address as a tab, at most twenty from links, so the page that asked keeps its
place. Background pages open no windows. Other schemes are denied and never
forwarded to the system browser. Popup enablement is a string attribute because
React drops a boolean on the custom element. Browser snapshots independently
bound text, titles, links and labels in guest and main, with a 96 KB UTF-8 result
limit and visible truncation. Password values remain excluded.

Preview reads use an asynchronous nonblocking descriptor, validate that it is a
regular file, check image/text size limits before allocation, and bound reads
against growth. Save conflict checks fail closed if the original revision can
no longer be read. Local action stop retains process ownership and folder lease
through `stopping` until exit, with TERM-to-KILL escalation on its owned group.
Late callbacks cannot remove a replacement action's handle.

Remote-access transitions are serialized and generation-checked; a superseded
start is stopped before its handle is exposed. Stop failure retains ownership
and reports the actual listener state. Reset defaults uses the normal engine
settings path and awaited desktop side effects, not just database persistence.
Both Gateway and catalog tokens are excluded from settings serialization;
legacy copies migrate to the secret store before their database keys are removed.

The desktop pins Electron 43.4.1. Native SQLite and terminal modules must be
rebuilt for this runtime; renderer and startup fixtures use isolated profiles.
Quit defers Electron exit until owned cleanup settles, with a 12-second desktop
deadline and one idempotent shutdown request. Further IPC calls are refused
during cleanup. Direct-process closes, checkpoint writes and cancelled checks
settle before the database closes; other providers' Gateway processes remain
outside Capsule's ownership. Failed or timed-out cleanup is logged, including
failures arriving after the deadline. Confirmation still precedes stopping an
active turn, and update-triggered quits use the same cleanup path.
Persisted navigation IDs are hints: startup resolves them against the project
and session indexes before issuing scoped skill, Git, file or history reads.
A thread must belong to the selected project; a missing thread with no active
fallback is cleared. An explicitly opened archived thread remains readable.
Failed bootstrap does not mark the workspace ready or render a misleading empty
sidebar: it exposes an error and retry action without resetting stored data.
Superseded refresh errors cannot change the current selection's startup state.
The startup smoke check can seed from `CAPSULE_SMOKE_SEED_DATABASE` using
SQLite `VACUUM INTO`. Only the throwaway copy loses its settings. Smoke mode
uses the mock runtime and profile-owned task directory, and skips host settings
side effects; it must not connect copied sessions to live agents. The check
requires the renderer's post-bootstrap paint acknowledgement as well as loaded
HTML, and fails on workspace initialization errors. Renderer fixtures separately
exercise stale selections, startup failure and retry, and normal send flows.
After that acknowledgement, smoke mode requests normal Quit and requires its
cleanup marker and successful process exit; a forced timeout is never a pass.
CI checks the built workspace; the release job repeats that check against the
packaged executable via `CAPSULE_SMOKE_EXECUTABLE` before uploading artifacts.

Main owns resource sampling every five seconds, sharing one in-flight async
process-table read. History is bounded to fifteen minutes and a point limit.
The renderer does not launch process-table commands while typing or rendering.


- Timeline of turns: user on the right, assistant markdown full-width, collapsed tool rows, a changed-files card scoped to each turn's saved result.
- Do not dump Artifacts or a second “run result” copy of the assistant reply.
- Composer: actual file attachments, `/` commands, `@` file mentions, `$`
  skills, prompt stash, permission profile, folder chip, Terminal.app.
- Mock runtime is first-class in explicit test mode (`autoConnect: false`), never a silent production fallback. Prompt tokens: `[approval]` (a command in backticks is what it asks to run; without one it asks to edit a file), `[question]` (the agent asks multiple-choice and free-text questions), `[fail]`, `[verify]`, `[multi]`, `[long]`, `[buzz]`, `[tool]`, `[visual]` (one of each chart, a mockup and a chart that is wrong), `[work]` (a slow run of reads, commands and edits with file paths, one command failing).

### Project actions

Saved actions live in `projects.project_actions` JSON (schema v8): id, name,
command, and optional preview URL.

Running one is the workspace's `runProjectAction(action)`, the only path: the
Conversation details split button (`ProjectActionsControl`), the palette's
**Run project action: …** rows (search-only) and an `action:<name>` key binding
all call it. It records the action as the project's last
(`lib/project-actions.ts`, `capsule.lastProjectAction.v1` in local storage, a
per-device `{ [projectId]: actionId }`), opens the chat view and the terminal
dock, opens the preview URL if set, and hands the dock a
`{ kind: "run", command, tab: { key: "<project>:<action>", label: name } }`
request through `lib/terminal-requests.ts`, the same queue that types a sign-in
or code-block command (`{ kind: "type" }`). The split button shows the
remembered action while it still exists, else the first.

The dock writes an action as Control-U, the command, Return, so it runs at once
over a cleared prompt. It reuses a tab whose `Pane.action` is the request's key,
whose shell has not exited and whose reported folder (OSC 7, when the shell
sends it) is still the dock's cwd, the active tab first, but only once
`capsule:terminalIdle` says the shell holds its terminal: main compares the pty
shell's pid with its tty's foreground process group (`ps -o tpgid=`); Windows
always answers busy. Otherwise it opens a tab named after the action, numbered
`dev 2` beside a busy one; action tabs take no `Terminal N` number. The dock
cwd is the conversation folder, the same folder the engine resolves for the
thread. Strict sandbox refuses `terminalStart` and `terminalInput`, so the
split button and palette rows are disabled with that reason. A paired viewer
gets no dock, Conversation details hides the action row there, the palette rows
say **Available in the desktop app**, and `runProjectAction` refuses with a
notice; `terminalIdle`, like every terminal channel, is a write.

The headless runner (`startInDirectory`, `engine.runProjectAction`) is left
for actions marked `runOnWorktreeCreate`, which the engine starts when it
creates a worktree, with no dock to run in. It sets `CAPSULE_PROJECT_DIR` and, in a
worktree, `CAPSULE_WORKTREE_DIR`. With `waitBeforeFirstTurn` the first turn waits for
it (`setup-wait.ts`); a failure asks **Run it again** or **Continue without it** and
sends nothing until answered. The wait is kept in memory, so a restart does not
block a conversation. It keeps bounded combined output in
memory for **Background tasks** and exposes list / stop IPC channels; process
groups are terminated on Stop, pause, project or conversation deletion, and app
shutdown. Checks (`@diagnostics`, turn verification) use `runInDirectory`,
which captures output for the result.

The header and project screen share an asynchronous action editor. Saving
disables repeat submissions and keeps the entered values visible on failure;
only an acknowledged save closes it. Preview URLs accept HTTP(S) and bare
host/port addresses. Oversized commands and action lists are rejected by the
engine before persistence, rather than silently shortened or dropped.
Both action menus treat repository-declared actions as shared. Saving a local
action or a verification check stores only local additions and actual
overrides, so future changes to shared commands continue to take effect.

### Skill directory requests

Catalog Retry increments the fetch request, and a failed refresh preserves
the last catalog. Installed matches use IDs or source URLs, never names alone.
The catalog and detail controls both load a nonempty document before saving;
the engine also rejects empty instructions through every IPC entry point.
Undeclared skill versions use an empty database field and deserialize as
absent; the original non-null schema does not require a fabricated version.
Attachment waits for persistence, and late install replies cannot navigate a
different project, thread, or detail selection.

Each Files view owns a `SkillFiles` reader. Refresh invalidates old folder and
preview reads; file selection publishes only the newest response. Errors and
loading states are separate for the root, each directory, and the selected
preview. `SKILL.md` is preferred over the first alphabetical file. No global
skill files are modified. These library controls are shared by both runtime
routes and all harness presets. Existing remote write-channel checks remain
authoritative; a denied operation stays visible as a recoverable UI error.

The paired renderer waits for the socket's authenticated `ready` frame before
sending queued requests. Disconnects reject pending calls and discard their
queue; reconnection never retries writes without a caller. Socket identity
guards reject late callbacks from an older connection. Invalid JSON fails
pending calls with a readable connection error instead of stranding them.
Authenticated reconnects emit a connection notification to resnapshot the
workspace and selected thread. Outbound frames and socket backlog share an
8 MiB byte budget: oversized results fail by request ID, while oversized events
or backlog unsubscribe and close with 1013. Requests are never replayed as a
side effect of reconnecting, and read-only authorization is unchanged.

---

## Settings

Headings, hints, cards and plain lists on a Settings page share the page
title's left edge; only text inside a card is inset. A section does not repeat
the page title.

Settings writes are serialized. New values and client credentials are published
only after persistence succeeds. Settings, derived policies, Inbox binding and
automatic archive changes share one SQLite transaction. Secure-store changes
snapshot the stored values and compensate on a rejected write; ambient tokens
are not written back as rollback values. A failed compensation explicitly asks
the user to re-enter credentials. This protects against reported write failures,
not a process or machine crash between the secure store and SQLite commits.

Settings takes over the sidebar: the section list, a search box, and Back.
The panel shows one section with a `Settings / <Section>` breadcrumb and, for
sections that own settings, a menu (`SectionMenu`, the three dots) with
**Restore defaults**, which resets only that section. For Appearance it also clears `theme`, `themeOverrides` and
`statusLine`. It is off in safe mode. Keychain-backed tokens are never reset by it.

Settings has one text line on each side: titles, labels, notes and buttons all
start and end `--settings-edge` in from the column, and only a box reaches past
it, by its own padding and border. Menus and lone fields share one width,
`--settings-field`, so they form a column, and a fold's chevron sits at the far
end of its row.
A settings section (a `.card` inside `.settings-body`) is a 1rem semibold
heading, then its rows in one rounded box with hairlines between them. The box
is pure CSS over sibling runs: a `.setting` or `.settings-advanced` with no
such sibling before it rounds the top, one with none after it rounds the
bottom, so text or a picker between rows starts a new box. A row is
`SettingRow` in `features/settings/controls.tsx`: the label (`.setting-label`,
0.875rem medium) and its source chip, the description under it (0.75rem,
muted, at most 42rem), the control on the right. `AdvancedRows` folds rows
nobody needs on first read into a closed `<details>` labelled **Advanced** at
the foot of the box; its `summary` names switches in it that act without
asking (pull request automation). `FoldedSection` folds a whole section to one
2.75rem row with its name and what it holds now, such as "2 tags". Diagnostics
keeps the process monitor and local performance in one, and the monitor samples
only while that is open. Route internals live only there (**Where agents run**
under Agents → New conversations; Gateway connection details, the Gateway
agent list and API keys under Gateway).

Searching the sidebar matches a setting's title or the words someone would
type instead, including a renamed row's old name ("review delivery" finds
Send check fixes to). Each result names its section. Picking one calls
`revealSetting(title)` (`features/settings/reveal.ts`): the section mounts,
the row is found by its label, a `data-reveal` title or a folded section's
name, every enclosing `<details>` opens, the row
scrolls to the middle and pulses twice (a steady ring under reduced motion).

| Section | Owns |
|---------|------|
| General | Notifications (Notify me, sound; per-kind switches, Dock bounce and badge under Advanced); Chat (send key, follow-ups, follow agent in Files); Conversations (resume after usage limits, continue after a restart, archive inactive, confirm before deleting or archiving); System (launch at login, menu bar, keep awake, download updates; simulator access under Advanced); Voice (`VoiceSettings`: speech-recognition availability from `getDictationStatus`, the dictation chord, and buttons that open the Microphone, Speech Recognition and Keyboard panes through `openDictationSettings`; a paired device sees only `dictationUnavailableReason`); saved prompts; tags; usage reports. Voice, saved prompts, tags and usage reports are folded |
| Appearance | One **Theme** card: Light / Dark / System tiles drawn in the theme each uses, then the themes (a list per appearance with swatches, live preview on hover or arrow-key focus, Escape or leaving reverts, click or Enter chooses; a closed **Import and share** row holds pasting a share string, importing a file, copying either chosen theme and opening the themes folder; a `.json` can be dropped anywhere on the Theme card (a Capsule theme or an editor colour theme with `colors`/`tokenColors`, mapped by `editorThemeToCapsule` in `@capsule/shared` and saved as a Capsule theme; dropped files reach main as `{ from: "dropped", text, name }`, never a path); contrast pairs under 4.5:1 behind a disclosure); Backdrop (None and five scenes with hover preview; opacity, dim and blur as one slider per row, then fit for an image; Choose image…, Reset, a one-line desktop-only note for images; over an image, muted and faint text are lifted toward the text colour and transcript text and icons get a soft page-colour halo, except inside sent messages and code; over any backdrop, code blocks and inline code sit on the page colour with a hairline); under a folded **Customize colours** row that counts each side's changes, per-theme accent / background / foreground (a Customize layer over a non-built-in theme; a translucent token shows flattened over the page by `themeColorOver`), translucent sidebar, contrast; one Interface font (writes both palettes) and one Code font for both themes (a built-in choice writes both palettes and clears `customCodeFont`; Another font… names one), transcript size / width, code text size (`codeTextSize` s/m/l sets `--code-scale` 0.9/1/1.15, multiplied into `.msg-code`, `.diff-view`, `.file-diff-body` and `.file-preview-code`), terminal font size (`terminalFontSize`, one of `TERMINAL_FONT_SIZES` in px, default 12, applied to open xterm panes with a refit), with live type previews |
| Agents | New conversations (default agent, workspace, permissions, web search; sandbox and where agents run under Advanced); Replies (thinking); folded: Plan mode, profiles, response style, permission rules. **Open Agents** sits in the header, with the file that set `agentOverrides` |
| Gateway | URL, token in Keychain, status with connect / disconnect; connection details and API-key guidance under Advanced (agent readiness lives in the Agents view, not here) |
| Projects | Inbox folder; create, delete, attach primary folder, choose or reset project icon |
| Source control | Tooling; worktree location; Diffs (layout, files, whitespace); Pull requests (draft, merge method, watch and fix, where check fixes go, auto-merge, settle merged; watching until merged and PR instructions under Advanced); Commits and branches (branch prefix, force-with-lease; commit instructions under Advanced) |
| Skills | skills.sh token for the catalog |
| Shortcuts | keybindings.json — see below |
| Devices & access | Remote access (reach, address, pairing link, phone code); Paired devices (one row per pairing, Revoke, Revoke all); connected devices and share links (`ShareSettings`) |
| Diagnostics | Troubleshooting (versions, Gateway state in words, Copy diagnostics, Recent log), customization doctor, process monitor, local performance |
| About | App icon squircle, version, copyright, copy version info |

**Devices & access** owns remote access: off, this computer, or this
network. It shows the address and a Create link button that mints a single-use
pairing link. When Capsule was launched with `--remote` (or `CAPSULE_REMOTE`),
`remoteStatus` sets `heldByLaunch`; the reach select then shows the live reach,
is disabled, and says it holds until quit, because `RemoteAccessLifecycle.follow`
ignores the setting for that launch. **Paired devices** is its own card: one
setting row per pairing, named by `deviceLabel` (browser and system read from a
user agent, which is also what the pairing page now sends; older raw labels are
read the same way), with access in words (Read only, Conversation control,
Phone, encrypted), last activity, and expiry when under a week away. Revoke ends
one; with two or more, Revoke all ends every one after a confirmation, through
the existing `remoteRevoke` per device. A
paired device receives `read` by default. An explicitly issued `control` pairing
can create supervised conversations, send text, stop runs and answer approvals
once. Control requires loopback or an explicitly configured same-host HTTPS
proxy. Every channel is classified in `packages/shared/src/ipc-scopes.ts`;
unclassified channels are denied, and the socket checks scope before dispatch.
Revocation disconnects existing sockets and removes subscriptions immediately;
absolute session expiry closes them too. Every request, event and delayed reply
rechecks authorization. JSON primitives, malformed RPC shapes, oversized frames,
invalid pairing bodies and malformed URL encodings fail closed. UI tests use a
hidden, isolated renderer with network requests blocked, never the live profile.

Below the pairing link, **Phone** has a Pair a phone button. It shows a QR code
(dark modules on a fixed light tile in both themes) with a live five-minute
countdown, a Copy link button, and New code. The code pairs the mobile app over
the pinned TLS listener with `read` + `control`, so it is offered on This network
too. Paired devices label phone pairings "Phone, encrypted". On This computer
the phone listener binds 127.0.0.1 and the code carries that host, so the row's
hint says only a simulator on this Mac can use it. On This network, when HTTP
control is unavailable, the Browser link permission hint points to Pair a phone as
the encrypted way to get control. See [mobile.md](mobile.md).

Agents uses a two-pane catalog/detail layout. Installed and ready entries sort
first; a turned-off agent stays listed as "Turned off". Selecting one shows
store controls, project dedication, **Show this agent**, **Launch options**
(binary path, extra arguments, environment; open when any is set, and saying
when the agent runs through the Gateway that they do not apply), Doctor
output, start, and open sessions with Open and Close. Sessions start
persistent in the current project's folder; there is no folder bar or
session-lifetime picker. Model and permissions belong to the composer, so the
detail repeats neither. **Advanced** holds per-session Refresh status and
Cancel turn, `CapabilityDetails` ("What Capsule can change on this session")
and `HarnessSessionDiagnostics`. The empty state is per route: direct says no
agents were found on this computer, Gateway names the Gateway. Missing or
signed-out CLIs cannot start until readiness becomes usable.

Harness status is cached by session id, not as a global chat notice. Both the
composer model picker and Agents' Refresh status may refresh that cache;
neither renders the raw response in the conversation or changes the draft.
Raw status remains available in a bounded, collapsed **Session diagnostics**
disclosure under Agents' Advanced, reset when the selected session changes. Stored full
ACP status reports are filtered from assistant history at render time without
deleting records; user-pasted reports and agent explanations are preserved.

---

## Skills Directory

Keyboard navigation includes collection cards. Returning to the full list
restores focus to the originating collection. A manual catalog refresh
bypasses the cache for one request. Results belong to the trimmed query
and a failed request clears its installation targets. Featured artwork
uses the same provider resolution as the rows.

`features/library/SkillsDirectory.tsx`, opened from the palette's **Skills**
and the app menu (⇧⌘S), or from Settings → Skills → Open skills library. Two tabs: **Installed** and **Marketplace**. There
are no packs and no Plugins tab; plugins live in Settings → Plugins, and the
skills a plugin brings appear in Installed.

- **Installed collections** filters the installed list by plugin source.
  Local plugin logos are restricted to bounded PNG or SVG images inside
  the plugin directory. The desktop uses offline marks for web-only icons.
  The phone receives only installed IDs, names, descriptions, status and
  provider names. It requests the list per thread on opening and reconnect.
  Browser clients retain the full skill list for inspection.
- **Installed** has one count (`lib/skill-library.ts`,
  `skillLibraryRows`): every `status: "installed"` skill from
  `engine.listSkills`, which reads the global roots (`~/.agents/skills`,
  `~/.codex/skills`, the Claude config directory's `skills`,
  `~/.config/opencode/skills`, `~/.gemini/config/skills`, the skill directories
  of local plugins in `~/.gemini/config/plugins`, and `global_skills`,
  `builtin/skills` and `builtin/contrib/skills` under `~/.gemini/antigravity`), the conversation folder's `.claude/skills`
  and `.agents/skills`, plugin skill folders, and the catalog installs stored
  in the database. Discovery reads real `SKILL.md` documents and deduplicates
  symlinked installs by canonical path. Sorted by name; a query ranks with
  the composer's `rankMatches`. A row is one button (name, description) that
  opens the detail; it shows `skillSource` only when another installed skill
  has the same name, and a check when it is the draft's attached skill. Rows
  use aligned icon and text columns. Up and Down move between rows, Down
  from the search field enters the list. The refresh icon beside the tabs
  re-runs `refresh()`, which rescans the folders.
- **Detail** is a dialog that takes focus, closes on Escape and returns focus
  to the row. The header names the source and, for a skill on disk, its
  folder. Tabs: Instructions (shared Markdown renderer, frontmatter removed),
  SKILL.md (raw), Files (installed only; read-only Skills IPC lists and
  previews files under the selected skill root, canonical-path containment
  prevents traversal and symlink escapes). Actions: **Attach to message**
  (sets the draft skill and returns to chat) or **Remove from message** when
  it is already attached; **Uninstall** only for a catalog install;
  **Install** and **Install and attach** for a catalog entry.
- **Marketplace**: a live catalog from the skill repositories on GitHub;
  names from the repository listing, descriptions from `SKILL.md`
  frontmatter, the repository beside each name. Each row opens the detail
  and has a **+** action (or an Installed mark). The first six results
  populate Featured. Topic sections expand in place and search returns a
  flat ranked grid. Both layouts collapse to one column in narrow panels. Partial-source errors
  collapse behind a summary. No account is needed. The catalog is cached on
  disk because unauthenticated GitHub allows 60 requests an hour for the
  whole machine; a failed refetch serves the last good page with the reason
  attached. The refresh icon beside the tabs forces a refetch and shows the
  fetch time. Links route into Capsule's embedded Browser.
- Catalog persistence uses atomic replacement. Persisted pages are validated as
  unknown input before restoration or stale fallback; malformed pages are misses,
  not startup failures.
- **skills.sh**: optional. Every skills.sh endpoint answers 401 without a Vercel OIDC token, so the catalog reads GitHub unless a token is set in Settings → Skills. With one, skills.sh results merge in ahead of the GitHub ones and carry install counts.
- **Installing** fetches the skill's `SKILL.md` and stores it. A skill without that text is refused rather than saved. Catalog ids are always `owner/repo/name`.
- **Paired device**: the list, detail and attach work; Browse shows that
  installing happens on the host and does not fetch (`searchSkillCatalog`
  and `fetchSkillDetail` are write-classified); Install and Uninstall are
  disabled with that reason.

### How an attached skill reaches the agent

Only an explicit `skillId` on the turn attaches a skill; no mode selects one.
`engine.sendMessage` appends `[Active Skill: name]`, then `Skill folder:
<dir>` for a skill on disk, then the `SKILL.md` text, to the prompt it sends.
That one string goes to `direct.send` on the direct route and to
`runtime.sendMessage` on the Gateway route, so every harness gets the same
text. It is not the agent's own skill mechanism: supporting files are not
uploaded, and a Gateway agent on another machine cannot open the folder it
is told about.

On start, `pruneStoredSkills` deletes stored rows that cannot be attached:
ids without a `/` (the bundled sample skills earlier versions seeded) and rows
without instructions (the Gateway plugin list earlier versions copied in).
The Gateway's `plugins.list` is no longer read as skills.

Permissions are Capsule-native and mapped onto Gateway acpx (see [harness.md](harness.md)):

- Auto / Full → `permissionMode=approve-all`
- Ask → `deny-all` (refuse; never fake a prompt)
- Capsule Approvals only if OpenClaw forwards `session/request_permission`

---

## Global shortcuts

The defaults are `KEY_COMMANDS` in `@capsule/shared`, which main also reads to
check `keybindings.json`. The renderer lays the file's entries over them and
matches presses, sequences included, with the shared chord matcher
(`lib/use-keymap.ts`). Settings → Shortcuts reads and writes the file through
`capsule:keybindings:set`, keeping comments. The page is one card per
`KEY_COMMAND_GROUPS` entry (General, Go to, Conversation, Composer, Workspace)
plus Your bindings for `command:`/`action:`/`profile:` entries, each row a
`.setting` with label, the command's optional `description`, its own conflict
lines (from `keymapConflicts`) and its keys on the right. Recording one key or
two in a row checks the result first: a key the menu owns is refused on the row,
and keys another command holds in that context wait for **Use it here** or
**Keep both as they are**, since a bind takes the sequence from its holder.
Unbind shows on hover or focus; Reset shows on a row marked Changed. Search
matches name, id, description and the keys as written (`cmd+shift+d`) or shown
(`⇧⌘D`, `Ctrl+Shift+D`); Record keys to find matches by keystroke prefix. Add a
binding takes an action, a `/command`, a project action, and a context. Commands
marked *menu* are declared by the application menu, which receives the key
before the web contents does, so they are shown fixed; a user binding that
starts with a menu key is struck through and explained on its row.

Matching is per platform (`chordMatchesEvent(chord, event, mac)`). On macOS
`cmd` is ⌘ only and `ctrl` is Control only, so ⌃A, ⌃E, ⌃F and ⌃P stay text
editing; before, `cmd` also matched Control and ⌃E settled the conversation from
the composer. Elsewhere `cmd` and `ctrl` are both Control and the Windows key
never matches. Option chords read `event.code` only on macOS, because Control
with Alt is AltGr on Windows layouts and must keep typing (`ó`, `@`); the live
matcher now receives `event.code`, which it did not before. `menuOwnedKeys(mac)`
lists each platform's menu accelerators (Control+Shift+I, F11 and Control+Y
are the menu's off macOS), and `keymapConflicts(bindings, mac)` treats
`cmd+k` and `ctrl+k` as one key off macOS. Display goes through
`chordSymbols(chord, mac)`: ⌃⌥⇧⌘ on macOS, `Ctrl+Alt+Shift+K` elsewhere.
`shortcutLabel` falls back to a menu command's fixed keys, so the palette and
tooltips show ⌘N, ⌘, and ⌘K too; `withShortcut(label, id, bindings)` builds a
tooltip from the effective keys (sidebar toggle, back and forward, new
conversation, dictation, the minimap's step buttons).

The application menu does not list renderer commands. On macOS a menu item's
accelerator always registers (Electron's `registerAccelerator: false` is
Windows and Linux only), so a View menu entry for ⌘B would take the key from the
renderer's context-aware matcher and from keybindings.json.
While a sequence waits, a pill near the bottom of the window shows the first
chord and "… waiting for the next key" for up to 1.5 s. The shortcuts sheet
(`⌘/`) shows effective bindings, sequences and custom actions included, and
leaves out bindings the menu would take. On a paired device the screen is read
only.

Surfaces that carry a keymap context: the composer (`composer`), the side panel
(`panel`), its Review pane (`review`), the terminal dock (`terminal`) and the
command palette (`palette`).

**Search in files** shares `SearchDialog` with the palette and file picker.
It needs a folder and two trimmed characters. Arrow keys, Home and End keep
the active result visible, Retry returns focus to the field, and Enter opens
the selected path and line. Matches are grouped under their file's path; a row
is the line of code with the match marked and its line number at the right, and
its accessible name carries the path. The footer counts matches and files, or
says "First 60 matches" when the list was cut. Each preview includes up to 160
characters near the match. Closing clears the query.

| Action | Keys | |
|--------|------|---|
| Settings | `⌘,` | menu |
| Command palette | `⌘K` | menu |
| New conversation | `⌘N` | menu |
| Open / attach folder | `⌘O` | menu |
| Mention files from disk | `⇧⌘O` | menu |
| Search files to mention | `⌘P` | rebindable |
| Search in files | `⇧⌘F` | rebindable |
| Toggle sidebar | `⌘B` | rebindable |
| Toggle inspector | `⌘\` | rebindable |
| Toggle Review / Browser (`open-review`, `open-browser`; again on the same surface closes the panel) | `⇧⌘D` / `⇧⌘B` | rebindable |
| Previous / next turn (`previous-turn`, `next-turn`, via `KEY_COMMAND_EVENT` to `TurnMinimap`, which steps from its current turn even when the rail is hidden) | `⌥⌘↑` / `⌥⌘↓` | rebindable |
| Stop the running turn (`stop-turn`; a notice when nothing runs or the device only reads) | `⌘.` | rebindable |
| Focus the composer (`focus-composer`; bare key, so never fires while typing in a field) | `⇧Esc` | rebindable |
| Choose model / permissions / effort | `⇧⌘M` / `⇧⌘P` / `⇧⌘E` | rebindable |
| Next / previous conversation in the sidebar's drawn order | `⌃Tab` / `⌃⇧Tab` (written `ctrl+tab`) | rebindable |
| Go to sidebar row 1–9 (`go-to-conversation-1` … `-9`) | `⌘1`–`⌘9` (written `cmd+1`; Control elsewhere) | rebindable |
| Stash prompt | `⌘S` | composer-local |
| Send | Enter or `⌘Enter` per Settings | |

---

## What this app does not include

- Monaco
- Capsule-owned ACP JSON-RPC server or bundled Claude Agent SDK
- GitHub OAuth (local `git` + `gh` only)
- Messaging-channel protocols (Gateway owns those)

When a limitation is lifted, delete it here and in ARCHITECTURE.md §9 in the same change.

Public onboarding starts at `docs/user/getting-started.md`. README and policy
pages distinguish actual routes, local verification, optional signing, browser
traffic and global skill discovery. Regenerate public policy pages after changes.

### Agent setup notice

When the picked agent's readiness is `needs_login` or `missing_cli` and that is
why the composer cannot send, the composer shows `AgentSetupNotice` instead of
the plain preflight row. `agentSetupNotice()` (lib/harness-preflight.ts) splits
the state into a title, the command quoted in the preset's `loginHint` (no
backticks reach the UI) or the install detail, and a kind (`sign-in`, `config`,
`install`). Other send blocks (paused, read-only, no folder, Gateway) keep the
plain row. The row sits on the composer's own surface with a small amber mark,
not a tinted slab.

**Sign in** opens the sign-in dialog (below). A `missing_cli` notice whose
agent has a store offer adds **Install** with inline progress. When the dialog
cannot read any method, its fallback **Type it in the terminal** hands the
preset's command to the dock through `lib/terminal-requests.ts`, typed, never
run.
**Check again** calls `doctorHarness`, which clears the cached binary and login
lookups, then refreshes the workspace; a still-signed-out answer is shown inline
rather than as a toast. Both routes: the CLI being signed in is the one on this
computer for direct mode and for the local acpx bridge alike. A paired device
gets no actions (Doctor is a write, the terminal is local-only), only the
command.

### Agent store, sign-in and first run

The contract is `@capsule/shared/agent-setup.ts`; main's halves are
`main/agent-store.ts` (over `@capsule/harness` store) and
`main/agent-sign-in.ts`. All eight channels are write channels.

**Store controls** (`features/harness/AgentStoreControls.tsx`) render one
`StoreRow` union per preset (`agent-store-model.ts`): none, user (a copy on
PATH, or the agent's binary path override: "Installed by you · vX" (the path is in its tooltip and the agent header), and
when it is behind either **Update to vX** behind a confirm that quotes the
command, or the command with a copy button when Capsule cannot run it),
unavailable (the reason as text),
offer (**Install** with version and "from the ACP registry" or "from npm"),
installed (**Update to vX** when newer, **Remove** behind a confirm), busy
(phase and bytes from `agentInstallProgress`) and failed. One store per window
(`agent-store.ts`) holds entries and progress, so an install started from the
composer also shows in Agents and first run. Agents lists featured presets even
when they are not installed. "How to install" shows only when the store cannot
install that agent. `pendingUpdates` lists every agent that is behind (one per
copy, turned-off agents skipped); `AgentUpdatesPill` in the sidebar footer shows
an agent icon with a count badge (accessible name "Update N agents") once there are any, ten seconds after launch at the earliest
(its first list reaches the network), and its confirm names each update and
runs the ones Capsule can run, in turn. It is not drawn on a paired device.

**Sign-in dialog** (`SignInDialog.tsx`) is one `Phase` union: loading, choose,
waiting (an `agent` method running ACP `authenticate`; "Finish signing in in
your browser"), review (a `terminal` or `cli` method's exact argv and env),
starting, running, signed-in and failed. **Run** starts
`agentLoginTerminalStart`, never on mount, so a StrictMode double effect cannot
start a login twice; `login-stream.ts` buffers output that arrives before the
xterm attaches. Exit 0 runs `doctorHarness` and shows **Signed in**; non-zero
offers **Try again**. **I'm signed in** re-checks without waiting for an exit.
**Sign out** appears when `canSignOut`. On the Gateway route `agent` methods are
absent and the dialog says why. Method names and descriptions are single-line
and capped. The login terminal carries `data-keyboard-passthrough`, which
`useModalFocus` respects, so Tab and Escape reach the program; the dialog's own
Close still works.

**First run** (`features/onboarding/FirstRun.tsx`) opens when
`settings.firstRunDone` is false, there are no projects besides the Inbox, and
the window is the desktop app. It is one page, not a wizard: **Agent** (featured presets with
store controls, Sign in and Check again, or Open Agents for a state fixed there) and **Folder** (Open a folder, Clone a
repository, or the chosen folder with Choose another). Above the folder choices,
`suggestProjects` (engine, `core/project-suggestions.ts`) lists folders with at
least three sessions in the last 30 days in the Claude Code and Codex histories
that import reads, grouped by repository root (a linked worktree counts for its
main repository), excluding existing projects, home, temporary folders and
Capsule's own data and worktrees. Only file names, times and each session's
recorded `cwd` are read. All are chosen; **Add N projects** creates each, skips a folder that has
a project by then, carries on past one that fails and names it, and shows
"Adding 2 of 5". Closing is blocked until it ends, so a failure is never hidden.
The conversation then starts in the most recently active one added, and a select
lists the others.
**Bring in their recent conversations** imports up to ten sessions per project
from the last 30 days. `suggestProjects` is not a read channel, since it names
host folders beyond the project list. An agent installed in a terminal appears
without Check again through `recheckMissingBinaries` (see harness.md). Only a project with a
folder counts; the Inbox does not. **Start a conversation** needs a folder and
nothing else. A missing agent is finished from the composer's setup notice, so
it never gates the first message. `firstRunAgent` (`setup-progress.ts`) picks
the agent the conversation starts with: the selected agent if it is a ready
preset, otherwise the first ready featured preset, then any ready one. A
selected Gateway or mock agent is left alone. While first run is open the
composer's agent follows that pick, and the footer says "Starts with X".
Finishing sets `firstRunDone` and, when the pick differs, `defaultAgentId`.
Without that, a restart would put the composer back on the catalog's first
agent, which may not be installed. It then creates a conversation in the folder
and focuses the composer. Picking a folder moves focus to Start. Notifications
are not a step, since they default to on; one line points at Settings. **Set
up later** and Escape set `firstRunDone` and close. Profiles that already have
projects never see it. **Set up Capsule** in the palette reopens it at any
time.

**Setup checklist** (`SetupChecklist.tsx`) replaces the sidebar's bare "No
projects yet". It reads "Finish setup · n/2", for an agent that is ready and
a folder that is added, and each line reopens first run. Its one mark
(`pending`) lives in `localStorage` (`capsule.setupChecklist`), a per-device
convenience. Dismissing it clears the mark and sets `firstRunDone`. A paired
viewer sees text only, because install, sign-in and first run are write
channels.

**Empty thread** (the `empty-thread` block in `Conversation.tsx`). A project
with a folder asks "What needs doing in X?", with or without a selected
thread. With no thread, the composer is a draft and send creates the thread.
With no folder it asks "What should we work on?", and `EmptyThreadFolder` says
why a folder matters. A named project gets **Attach folder** for itself. With
no project, or the Inbox, it gets **Open a folder** and **Clone a repository**,
each becoming a new project. The copy reads `sendBlockReason`. When the picked
agent needs a folder it says so, and when it does not (a Gateway agent) the
folder is optional. A paired device gets the words without the buttons.

### Dialogs opened from a popover

Menus and header popovers sit above dialogs (`--z-menu` over `--z-palette`) so a
menu opened inside a dialog shows. A dialog opened *from* a popover (New
action… in the conversation details popover) would then sit under it, and
closing the popover would unmount the dialog it owns. Instead, a body-level
popover that comes before an open `.palette-backdrop` in document order is
`visibility: hidden` and comes back unchanged when the dialog closes. The app
root's confirm dialog precedes every popover, so it is matched separately by
its `alertdialog` role; it opens no menus of its own.

### Composer context and thread agents

The skill chip's **Change** opens a tabbed picker of installed skills and project files. Its listbox uses
option IDs, active-descendant navigation and Escape dismissal. Explicit search
supports multiword queries. Skill selection is a single structured draft field,
scoped and persisted with draft/stash attachments, not duplicate `$name` prose.
File selection validates the exact path in the thread folder through the existing
attachment channel. Debounced search rejects stale responses; no new IPC is added.

Inspector **Agents** and the palette’s Show thread agents entry default to the latest turn's
events. A selector opens earlier loaded runs through `listRunEventPage`, retaining
one bounded page with independent loading, error and partial-history states.
Delegated tasks lead. The latest turn has no card of its own, because the
conversation shows it; an earlier turn adds a **Primary agent** card below.
Reads are scoped by project/thread/run and never replace the live event window.
Only structured delegation inputs create task rows. Rows retain
spawn order, partial history and last-reported states after the parent ends;
a value the agent did not report (usage, activity, status) is left out of the
row rather than printed as "not reported". It is not a child-session orchestrator or workflow graph.
At most 100 delegation rows are shown from the bounded event window. Internal
subagents may be absent when a harness or route does not publish telemetry.
The inspector has an Agents-specific icon and context strip. Scoped loading and
error states distinguish missing telemetry from an empty report. Background
tool completion reads **Started in the background**, not proof that the child
finished. Closed threads display their recorded runtime route rather
than the current harness default. Card borders and typography are explicitly
scoped so generic inspector heading rules cannot restyle the empty state.

### Capsule commands

The composer's `/` menu lists Capsule commands (`commands:list`) first under
a **Commands** heading, each with its argument hint, description and a source
badge (`project`, `user`, `plugin`, `from claude`, `from codex`); the built-in
items then sit under **Capsule**. With no command matching, the menu looks as
before, without headings. Choosing a command inserts `/name ` so arguments
can follow. Sending a draft that starts with a `send: review` command calls
`commands:expand` instead, puts the expansion and its `@` files in the
composer, and shows any problem as a notice; a status line reads "Expanding
/name for review…" meanwhile. A paired device sends it instead.

The palette has a **Commands** group, "Run command: /name", which puts
`/name ` in the composer of the open conversation. Text already there goes to
Stash first, with a notice saying so.

**Settings → Skills → Commands** lists each command with its path, source,
"review first" and its shell state ("runs shell", or "shell waits for trust"
in yellow for an untrusted project). It opens the user's and the project's
commands folders through `config:openFile`, folds problems into an expansion,
shows a one-line example when there are no commands, and has a switch for
each of other tools' folders, which writes `commandSources` to the user file.
The menu, palette and card re-read the list on `config-updated`.

### Draft admission and inspection

Failed durable prompt writes use an in-window recovery map: at most 32 drafts
and 8 MiB of estimated UTF-16 JSON, without evicting another unsaved draft.
Warnings distinguish temporary recovery from a full map; full-map edits must be
copied before navigation. Successful writes remove the temporary entry.
Attachment preparation reserves slots synchronously per draft scope before
clipboard writes or validation. Send cannot pass a pending reservation; accepted
results merge against the latest attachment state. Late completions cannot attach
to another draft. PR steering appends through a functional draft update.

Large pastes (32 KiB–2 MiB UTF-8) use desktop-only `saveTextAttachment`: private
UUID-named files, exclusive creation, a 2 MiB byte limit, no caller-selected path.
The channel is write-scoped for paired viewers. Direct conversion requires the
reported embedded-context capability; unsupported routes/payloads remain inline.
Shift–Cmd/Ctrl–V bypasses conversion. Failed conversion uses prompt-stash recovery;
selection and caret update only when the original draft revision still matches.

File mentions, skills and stash have their own keys (`@`, `$`, `⌘S`) and `/`
entries; agent commands are in the command palette and capabilities in
Agents, leaving Attach and Send as the only direct actions. They use
normal turn admission with no draft attachments or skill, never an independent
queue or agent loop. The current draft is preserved on success and rejection.
See [harness.md](harness.md) for report ownership and protocol limits.

File-open requests carry project, thread and root rather than consulting the
inspector's last folder. File-filter state is keyed by root and query, with
loading/retry states and no stale interactive rows. The tree's retry callback is
stable so editor keystrokes do not invalidate its memoization. Image previews
offer a native modal with fit, 100%, bounded zoom, pointer/keyboard pan and focus
restoration. The original source is not rewritten.

Approval notifications fire only while the window is unfocused, like
completions. **Long-running commands** (Settings → Notifications, on by default,
10 s to 5 min, default 30 s) notifies when a command an agent ran without a
person approving it, under Auto or Full, is still running past the threshold;
see "Approval presets" in docs/internals/harness.md.

Desktop completion notifications deduplicate terminal run IDs in a bounded
4,096-entry set before checking focus/preferences. Later checkpoint or metadata
events do not re-notify a recent settled turn.

Usage scanning caches at most 256 files / 200,000 complete records. Per-file
identity includes device/inode/size/mtime. Byte offsets advance only across LF,
with CRLF and split UTF-8 preserved. A valid non-newline tail is provisional and
reparsed without committing its model state. Incremental Codex reads restore
the last complete model context. Lines are bounded to 8 MiB; aggregates compute
date extrema iteratively. These bounds do not cap the entire selected history.

### In-app updates

Both About surfaces and their clipboard summary read the running version from
main's update status (`app.getVersion()`), never a UI literal or the latest
release tag. A failed local read shows an unavailable state and disables copy.
The packaged desktop and root release versions must match before packaging;
internal workspace-package versions are not the desktop version.
About groups Copy and Check/Download/Restart buttons in one wrapping row, with
status and a secondary Release notes link beneath. Development installation
limits do not replace release-check errors in the status projection.

Sidebar, About and Settings share the same status/action hook. It subscribes
before the initial snapshot and ignores older responses. Main owns six-hour
checks (15-minute failure retry), canonical status and action reservations.
Compatible releases download automatically unless disabled in General settings;
restarts require an explicit confirmation. Native installation is admitted only
after turns, checks, Inspector commands, restores, IPC writes and PTYs finish
and pending checkpoint writes settle. A shared local/remote write reservation
blocks new work throughout native staging, while status and history stay
readable. Failed or timed-out staging releases admission without registering
a future quit callback. Stale preparation completions cannot install a retry.
Failures retain download/restart retry state and details rather than silently
redirecting to a release page. See [Update delivery](updating.md).

### Scoped state and bounded history

History loading/error state uses the same selection scope and request generation
as message pages. Empty welcome UI appears only after a successful read; retry
errors stay with the selected thread. Refreshes retain already visible messages.
Timeline following resets on thread selection and virtual rows are keyed by
thread so a previous scroll anchor cannot reposition a different conversation.
Message and code copying share an acknowledged, retryable clipboard control
with bounded feedback timers and stale completion guards.

Command and file discovery share `SearchDialog`: grouped, scroll-bounded rows,
combobox/listbox semantics, keyboard selection, focus containment/restoration,
and recoverable asynchronous actions. Queries are debounced and stale replies
are discarded. File results are scoped to project, active checkout and query;
the checkout is passed through the file-search bridge. Desktop-only commands
are labelled unavailable in paired viewers. Search errors do not masquerade as
empty results. Pointer selection requires nonzero movement, so layout-generated
hover events cannot replace a keyboard choice during scrolling or resizing.

Saved turn diff base selection uses a single checkpoint-only SQL projection,
scoped to session and recorded cwd. Equal timestamps use insertion order.
Migration 18 indexes that lookup; it does not hydrate historical prompts/results.
Atomic editor replacement preserves existing regular-file permission bits,
including executable/private modes, unless the caller explicitly sets a mode.
The temporary file is exclusively created beside the target before rename.

Startup cancels interrupted `approval_required` runs alongside running, waiting
and queued runs, and cancels persisted pending approvals whose callbacks no
longer exist. Closed harness sessions cannot leave an orphan approval blocking
the next message or an update restart. Agent prose about errors is not a run
failure signal: lifecycle outcomes own completion and failure on both routes.
Machine-read local diffs force canonical prefixes and disable terminal colors,
including metadata-only, empty-file and binary previews.

Transcript retention is separate from event batching. The selected display
window retains at most 300 messages / 4 MiB of estimated UTF-16 text and metadata.
Message-page SQL selects a 65,536-character excerpt and an explicit truncation
flag without modifying stored text. Virtual turn rows use stable IDs, measured
heights, overscan, and focus/selection pinning. Prepending preserves the reading
anchor; viewport-only updates must not restore an earlier scroll position.
Once older-page navigation evicts newer rows, live replies stay in storage until
Return to latest. That action replaces the window only after a successful read.
Run receipts retain the visible time range plus 100 recent summaries (700 maximum).
Recent/live merge maps also have a 1,000-record ceiling. These are display bounds,
not deletion, provider token accounting, or an OS-wide memory guarantee.

Submission ownership captures draft revision before project/thread creation.
The revision covers prompt, attachments and skill. Promotion to a newly created
thread uses an in-memory handoff as well as best-effort storage. Failed submissions
use a recovery result that distinguishes durable Stash from temporary memory.
Steering admits one pending request per thread and clears only its submitted
revision; its independent draft store refuses new entries at 32 drafts / 2 MiB.

File drafts retain their exact project/root/path and base revision independently
of the preview component (32 dirty files / 16 MiB). Failed writes do not retry on
navigation. Explicit retry and overwrite remain separate actions. Recovery text
can be copied even if the original file is no longer readable. It is not durable
across renderer shutdown. Directory caches belong to one workspace identity and
refresh visible expansions on a five-second cadence; failure is not emptiness.
Diff reads capture a workspace/branch request generation before I/O.

PTY flow uses one sequenced frame in flight. The renderer sends readiness ACK 0,
then acknowledges each frame only from the terminal emulator's write callback.
Main pauses at 256 KiB, resumes at 64 KiB, and stops its owned shell at a 2 MiB
hard limit instead of dropping ANSI fragments. Exit waits for queued output to
drain. `terminalAcknowledge` is a write channel, denied to read-only viewers.
The dock retains 1,000 scrollback lines per pane, eight panes per folder and
16 folder docks; main permits at most 16 active/draining shell flows. Local
`chat.commit` and `terminal.render` timings share the existing bounded diagnostic
ring and contain no paths, commands or output.

Terminal links come from one hand-rolled `registerLinkProvider` per pane
(`features/terminal/terminalLinks.ts`, pure parsing in `lib/terminal-links.ts`).
It joins `isWrapped` rows into a logical line, finds `http(s)` URLs and
path-shaped tokens there, and maps each match back to a 1-based, end-inclusive
buffer range, so hovering any row of a wrapped link underlines all of it. A path
is a link only if it names a file (an extension, or a `:line`) and resolves,
against the shell's folder, inside `conversationFolderRoots` (shared with Files,
so the root handed to `openFile` is one Files accepts). A click hands
`openFile` the path with its `:line:column` suffix (`fileReference`), the form
Files reads a line from; content-search hits do the same with their line. The shell's folder is
the dock's cwd until the shell reports another through OSC 7. Local hosts go to
the thread's Browser via `setBrowserUrl` + `openInspector("browser")`; other
URLs, and `⌘`-click on any URL, go through `window.open`, which main's window
open handler restricts to web and mail schemes. The hint is an in-dock element,
not a native tooltip, so it can say which click does what.

Selecting text shows **Add to chat** under the selection's end once the drag
ends. It, `⌘L` (`attachCustomKeyEventHandler`; `Ctrl+Shift+L` elsewhere because
`Ctrl+L` clears the shell), and the native context menu all call one
`addToChat`: `terminalSnippet` fences the selection under the tab's name, keeps
the last 200 lines or 12,000 characters with a note, and `insertBlock` puts it
into the workspace draft at the composer's caret. A caret of 0 on a composer
that was never focused is read as "no choice" and the block is appended. No new
IPC: terminal data is already a local-only event, so a paired viewer never sees
output to link or select, and `terminalStart` is a write channel it cannot call.

Decisions. A plain click stays inside Capsule and `⌘`-click leaves it, for
every link kind, so selecting text over an external URL never opens a browser.
A drag that starts and ends on one link counts as a selection, not a click.
Paths outside the conversation's folders are not links at all rather than links
that fail. Files opens at the top of the file; the `:line` is shown in the hint
and kept for when the preview can scroll to a line. The selection colour is mixed
on a canvas into an opaque colour because xterm cannot parse the translucent
`rgb(… / a)` surface tokens and fell back to a dark fill in light mode. The dock
refits on a `ResizeObserver` of its pane box, not window resize, because opening
the side panel narrows it.

Ownership renderer regressions exercise delayed first-thread creation, failed
storage and a 1,000-turn scroll/prepend fixture with fewer than 60 mounted rows.
Unit tests independently assert retained byte/count ceilings, receipt ownership,
draft conflict handling and PTY acknowledgement ordering.

Message pagination converts SQLite's numeric `contentTruncated` expression to a
boolean before IPC. The transcript uses an explicit conditional with a null
fallback, so an older main process sending numeric false cannot print a stray
zero. Actual message text, including a one-character `0`, is preserved.
Agent prose around direct tool/reasoning boundaries appears as separate message
rows in the same turn; a segment boundary is not run completion. Saved run
results retain blank-line separation between those messages. Where the agent
supplies ACP message IDs, changes in identity separate consecutive replies
without requiring a tool call; repeated IDs keep token chunks contiguous across
tool activity. Older agents keep the fallback boundaries. Reported model lists
accept flat or grouped options, retaining at most 32 choices per selector.

Workspace refresh reads one latest-run summary per visible thread. Selected
conversations use `listRunPage`: keyset pagination by creation time
and ID, 100 rows by default and at most 200. Result bodies are omitted and
`hasResult` preserves answer presence without retaining whole histories. The
new IPC channels are explicitly read-only for paired viewers. Full run details
remain available by ID; this is not a deletion or archive policy.

Harness status is keyed by thread, harness, live session key, effective cwd and
closed state. A response can publish only while that identity and request are
current. Repeated reads share a pending request; a forced refresh cannot be
overwritten by its predecessor. Project skill IDs include their canonical root.

Sidebar titles, empty messages, section labels, Show more and rename fields
share a title inset. DOM tests cover 220–352px widths and enlarged text.

Filesystem reads validate type and size on the descriptor actually read, with
nonblocking/no-follow opens, bounded allocation and a post-open identity check.
Path resolution checks canonical containment, including existing parents of
new files. Previews, configuration, icons, search and untracked-file statistics
reuse this reader. These checks reject static symlink escapes and detected
replacement races; they are not an OS sandbox against an adversary concurrently
renaming parent directories, and do not constrain a coding CLI's own file access.

### Shared-channel consistency

At widths up to 48rem the thread excerpt truncates beside the close button.
Day markers scroll with the transcript so they leave the first visible message clear.

Initial relay-status loading and failure occupy a centered, width-bounded
state inside the Channels pane. Long errors wrap; failures replace the loading
announcement and offer retry without overflowing narrow windows.

Channel and thread drafts retain their explicit Chat only/Ask Capsule destination.
Both composers synchronize saved route configuration without replacing that
choice. Loaded search includes replies; the opening unread divider survives
acknowledgement and manual catch-up clears unread activity. Preferences are
relay/identity-scoped, while reactions share a connection-owned observable store.
Selected-message local runs expose persistent status and explicit failed-attempt
retry. Saved channel harnesses can be retired without deleting conversations.
Channel dialogs and popovers use the workspace surface tokens. Profile biographies
and handles are displayed as bounded published text, not verified capabilities.

### Public showcase

The home page embeds a same-origin `?showcase=1` iframe instead of mounting
the desktop shell into its own document. The sample subtree is inert.
The iframe is laid out at 1180×720 and scaled to the column. A compact
version of the same turn covers it until load and replaces it below 900px.
The desktop sample stays mounted while switching tabs at desktop widths.

`demoBridge.ts` returns shaped read results and rejects unsupported writes. It
does not connect to a Gateway or agent. It answers every read the app makes on
load, so nothing in the picture is an error: `updateStatus` (an error there
showed as a bubble in the sidebar footer), thread groups, follow-ups,
commands, fork branches and ratings. Tool steps carry a call id and a
`completed` status, so the turn reads “Ran 1 command · Completed” rather than
“Completion not reported”, and `gitDiff` returns the sample's real diff.
`remoteMode` is unset, which keeps the composer read-only without the paired
device banner; `landing.css` hides the composer's pairing advice inside
`.showcase-preview` only, since it addresses a paired device, not a reader of
the website.

Download URLs are pinned to an explicitly published version (`RELEASE` in
`site-content.ts`), independent of the workspace package version. Update that
version only after verifying the release assets. Unreleased channel routing is
not advertised. Provider data handling is distinguished from local workspace
storage. Static HTML includes search and social metadata plus a no-script
download link.

`scripts/showcase-regressions.test.mjs` exercises the real public entry point
in an isolated Electron profile with external traffic blocked: the dark
document, the sample at desktop width with no update error, pairing advice or
unreported completions, the phone illustration, mobile overflow, unsupported
writes and policy routes. It is a DOM check, not a deployment or a
live-harness verification. The renderer's landing regressions check overflow,
section targets, disclosures, the clipboard paths, the tour's keyboard
handling, guide filtering, that illustrations are labelled images with nothing
focusable, and that no site disclosure is a bare `<summary>`.

# Remote access and usage reports

Settings → Devices & access → Remote access serves the existing renderer. Read-only is
the default pairing permission. Conversation control adds new supervised/local
threads in existing projects, text prompts, stopping runs and once-only approval
decisions. The permission explanation warns that agents can edit files and run
commands under their existing permissions. Plain LAN HTTP cannot issue control
grants; phone codes are the exception, over the pinned TLS listener described in
[mobile.md](mobile.md). The paired browser shows its connection/permission banner and a local
Disconnect action; host settings list devices with Revoke. Remote settings,
terminals, local file attachments and channel identities remain host-only.

Settings → General → Help improve Capsule offers an unchecked usage-report
switch. The data categories and US destination are under the card's
**What a report contains** fold, one click from the switch. Turning it off
drops pending reports and removes the installation identifier. The card shows
queue size, last delivery and sanitized errors. The five-second poll skips
overlapping requests. A successful refresh clears a read error and leaves a
failed save visible until the next attempt. Browser clients cannot consent
on behalf of the host. Settings search includes analytics/privacy and browser
pairing/control. See [implementation](web-access-and-analytics.md) and
[user documentation](../user/usage-reports.md).

## Shortcuts sheet and new chords

`lib/keybindings.ts` stays the one table: it gained Open Review (⇧⌘D), Open
Browser (⇧⌘B), next and previous conversation (⌃Tab, ⌃⇧Tab, in the order the
sidebar drew, from `lib/session-cycle.ts`) and Keyboard shortcuts (⌘/). Shortcuts owned by a
surface rather than the registry are listed in `FIXED_SHORTCUTS` so
`ShortcutsSheet` can show them. The sheet opens from ⌘/ or the palette through
`SHOW_SHORTCUTS_EVENT`, and uses `useModalFocus` like the other dialogs.

## Simulator: agent banner, device keys, setup

`lib/simulator-activity.ts` reads the running turn's own steps from the last
20 seconds for `simctl`, `xcodebuild`, `xcrun` or a simulator tool, and the
pane shows a banner while that holds. It names the device only when a step
contains its UDID or name. This is inferred, not reported by the agent, and
covers both runtime routes because it reads run events. With the screen
focused, ⇧⌘H, ⌘→ and ⌘S press Home, rotate, and add a screenshot.
`SimulatorSetup` replaces the empty state, and on a Mac without Xcode the
unavailable state too, with steps derived from the inventory poll.

## Picker shortcuts, context advice, instruction files

⇧⌘P (Permissions), ⇧⌘M (model) and ⇧⌘E (effort) are registry commands that
click the composer's own control, found by its accessible name or
`data-setting` (`lib/composer-controls.ts`), so both runtime
routes and every harness get the same behaviour as a click; a missing,
disabled or off-screen control produces a notice instead of nothing. The model
picker's failed state names the agent's `loginHint` and offers **Open Agents**
when the failure is a sign-in. The context card adds advice and **New
conversation** at the warn and critical tones. `ProjectInstructions` reads the
known instruction files through the read-scoped `readFile` channel and flags
files over 200 lines.

## One name per thing, one heading per page

The user-facing name for the agent catalog and its harness records is
**Agents**; "harness" stays in code. Each panel surface's header carries its own
name, a menu of the others, and the body starts with
content. The titlebar reads **Settings / Section**. **Open settings.json** and **Restore {Section}
defaults** sit in the section's "…" menu, and restoring says what it resets; Shortcuts can restore too, since its section
now owns `keybindings`. Settings search matches section names and the words
people type (model, terminal, dark mode). The sidebar's grouping menu offers
**Recent**, **By project**, **By status** and **By tag**; Recent replaces the project tree
rather than repeating it underneath.

## Narrow screens and paired browsers

Below 640px (`lib/narrow.ts`, kept in step with the CSS block) the sidebar is a
drawer over the conversation with a scrim: it starts closed, closes when a
conversation or view is picked, and its open state there is never saved as the
desktop preference. A paired browser sets `data-platform="browser"`, which drops
the inset reserved for window controls. A read-only viewer's composer says
"Read only on this device", shows the whole reason, and offers no Doctor or
Agents buttons it cannot use. Sidebar rows show their agent's mark after the
time, and Approval and Failed carry icons.

## Goal row

`GoalRow` sits over the message field, above the task list, in the same card. Closed
it is one line: how the goal stands, the goal, the check count and its actions. Opened
it shows the whole goal and the last check. A blocked goal shows why without being
opened. Resume and Edit appear only when no turn runs; Stop stays in the composer.
A read-only viewer sees the row without actions. The message that set the goal is
labelled **Goal** and shown without its command; checks are work notes in the turn.

## Side chat

A side chat is a temporary session whose `origin` is `{ kind: "side", sessionId }`.
`SideChats` in core owns it: one per conversation, held in memory, ended when its
parent is archived or deleted. It takes the parent's harness, model, effort and
folder, but always the strict permission profile, and drops any configuration that
names a mode, sandbox or access level, so full access never carries over.
`sideChatContext` gives the agent the parent's messages on the first question and
only what is new on later ones, including the running turn. The session is left out
of `listSessions`, the latest runs and search, so no list, count or board has to
know about it.

In the renderer, `lib/side-chats.ts` holds the state per connection, so an answer
arrives with the panel closed. `SideChatWatch` announces it, or a waiting approval,
with one toast that opening the panel clears. `/side` and `/btw` are read in
`Composer.submit`; a project command of the same name wins. A desktop notification
about a side chat opens its parent with the panel showing. The iPhone app has no
side chats, so `phoneApprovals` keeps their requests off phone connections.

## Launcher keys and Settings navigation

Each surface in `surfaces.ts` has a one-letter `key` (R Review, B Browser, M
Simulator, F Files, S Side chat, A Agents, C Compare). While the panel's launcher shows,
pressing it opens that surface unless the surface is blocked or the key was
typed into a field; the row shows the letter, with the global shortcut in its
tooltip. Settings sections carry an icon and sit under group headings (Runtime,
Code, App).

## Display preferences and behaviour settings

`timeFormat`, `toolCallDisplay`, `diffLayout` and `diffFileState` are read by
memoized components through `lib/display-prefs.ts`, which the workspace sets
during render; the transcript is keyed on the first two so a change redraws it.
`confirmDelete` gates conversation deletion only (projects always confirm);
`confirmArchive` adds a confirm before archiving. `followUpBehavior: "steer"`
sends text-only follow-ups during a run through `steerHarness`, is the default, and falls back
to the queue when the route refuses. Whitespace-insensitive diffs and worktree
cleanup beyond deleting a conversation are not built.

## Full-height panel, browser tabs, narrow titlebar

The panel is a sibling of `.workspace`, not inside it: it runs the window's
full height and its header sits in the titlebar's row as a window drag region
with its controls exempt. `available()` in `Inspector.tsx` measures the window
less a docked sidebar. In a window of 1100px or less the panel floats at a fixed
width below the titlebar, so the surface buttons stay reachable, and has no
resize rail. Surfaces in `HEAD_SLOT_TOOLS` (Simulator, Browser) draw
their own controls into that header through `InspectorHeadSlot`.

The Browser's header holds its tabs, a new-tab button and its actions; back,
forward, reload and the address share one row below. Page width is the
device-size button in the header. Tabs keep an address and title each and one live page: switching
loads the tab's address, so in-page state does not survive a switch, and links
that open a new window are not routed into tabs yet. Menus over the live page
drop `backdrop-filter`, which composited wrongly with the webview layer.

With the sidebar collapsed the titlebar adds back and forward beside the sidebar
toggle.

## Board

The board (`view === "board"`, `features/board/`) is a view over threads, not
a second store. Opt-in: the sidebar grouping menu offers **Board** after Recent,
By project, By status and By tag, and the palette has **Board** and **New board
card**. Picking a grouping while the board is open returns to the
conversation. The home screen is unchanged.

- **Data.** A card is a `Session`. A draft carries `pendingStart` (prompt,
  `dependsOn`, `autoStart`, `createdAt`, and `error` when a start was refused
  before a turn was recorded). `doneAt` is set by the person's **Mark
  done** or **Settle** and cleared by **Reopen**, **Return to active** or a new turn. Both persist on the sessions table
  (migration 20) and are written only by `updateSessionBoard` and `updateSessionTriage`, so a turn
  updating its thread from an older copy cannot undo a done mark.
- **Columns.** `groupBoardCards` / `boardCardState` in `@capsule/shared/board`
  derive Draft, Queued, Running, Needs you, Review and Done from the thread and
  its latest run summary. A draft waiting on a card whose latest turn failed
  (not a contract verdict, whatever text it left) or was cancelled is Needs you with
  `blockedBy`. Review is "the agent finished and nobody has marked it done";
  uncommitted changes and pull requests are not read. Threads with no turns and
  no `pendingStart` are left out.
- **Chaining.** `BoardService` in core starts every draft whose `autoStart` is
  on and whose prerequisites all have `doneAt`. It runs on engine start
  (restart recovery), after Mark done or Settle, and after create, link and edit. A run
  ending never triggers it. The pending prompt is cleared before the send, which
  goes through `sendMessage` exactly as the composer does, so the thread's
  harness, route, model and workspace mode apply. A refusal before a turn was
  recorded puts the prompt back with `error`, which also stops auto-start until
  someone presses Start. Sending by hand clears `pendingStart`. Deleting a
  thread prunes it from every `dependsOn`; a card left with no prerequisites
  waits for a person. Links that close a loop are refused. Draft threads are
  never auto-archived.
- **Card.** A group with one button, its title; a click elsewhere on it opens the thread too. Agent glyph, branch badge for a worktree only, project name in
  All projects, elapsed time (live while running), the latest step from the
  latest run's events via `activityFromEvents` (polled every 4 s while running,
  at most 40 cards; a finished turn shows the first line of its reply), and the needs-you reason. Drafts show their prompt's first
  line and **After …** links. Actions: **Start** / **Start anyway**,
  **Depends on** (checkbox menu), **Mark done** (Review, or a failed card),
  **Reopen** (Done).
- **Linking.** ⌘-click card A, then ⌘-click card B: B waits for A. The **Depends on** menu is portalled so a scrolling column cannot clip it. A banner
  says what the next ⌘-click does; Esc cancels. B must be a draft. The first
  link on a draft that waited on nothing turns auto-start on; the menu's last
  row toggles it (`edit` op).
- **Keyboard.** One tab stop for the board; arrows move within and across
  columns (skipping empty ones), Enter opens the thread.
- **New card.** Title (optional, defaults to the prompt's first line), prompt,
  project (when there is more than one), agent (project default or a harness),
  workspace (own worktree by default, or the project's own default), depends on,
  and auto-start (shown once something is picked). ⌘Enter submits. Once there is
  text a click outside does nothing, and Escape or × keeps it in memory for the
  next opening. Cancel discards it.
- **Not supported.** Dragging cards between columns: the column follows from
  links and runs, so a drag would have no real state to change.
- **Routes and harnesses.** The board starts turns through the normal send path,
  so direct and Gateway threads, and every harness, behave as they would from
  the composer; a harness that cannot start fails that turn and the card shows
  it in Needs you.
- **Remote viewer.** `createBoardCard` and `updateBoardCard` are write
  channels: read and control peers cannot call them, and the board hides every
  write control when `api.isDesktop === false`.
- **Agent-created cards.** An agent calls `create_task` / `start_task` /
  `list_tasks` on the `capsule-tasks` MCP server (see
  `docs/internals/harness.md`). `AgentTasks` in core scopes each call to the
  calling thread's project and creates cards through `BoardService.createCard`
  with `origin: { kind: "task", sessionId }`, written once at creation. The card
  shows **Created by <thread>**; the thread's `ThreadOrigin` note links back.
  `agentTaskStart` in `@capsule/shared` is the rule: unless
  `settings.agentTaskAutoStart` lists the project, a card is a draft with
  `autoStart: false` even when chained, and `start_task` is refused. When
  listed, a card with no dependencies starts at once and a chained one
  auto-starts. An agent may start only cards it created. The per-project switch
  is **Agent tasks** in the board toolbar (project scope, desktop only), which
  also says which routes and harnesses get the tools. It writes through
  `updateSettings`, so no new IPC channel exists; MCP calls never reach the
  renderer.

## Plan mode chip, handoff and favorites

The composer row holds `TurnModeChip` just left of `AgentModelPicker`, and only
while the next turn is a plan turn: Act is the unmarked default, so there is no
permanent chip. The chip reads **Plan ×**, pressing it returns to Act, and its
tooltip is the registry's label and detail (see `docs/internals/harness.md`).
An unenforced plan turn draws the chip with a dashed border. Below a 28rem
composer it keeps only its icon, as the permissions chip does. `⇧Tab` in the
prompt and `/plan` toggle it;
`⇧Tab` runs after the suggestion menu's Tab branch so Tab still picks a
suggestion. A thread with no session keeps a draft mode in `lib/turn-mode.ts`
and passes it to `createSession`. The palette offers **Switch to Plan mode** or
**Switch to Act mode** and **Next favorite model**. The Permissions popover's
Agent mode rows drop the plan choice (`withoutPlanChoice`), and disappear when
the agent's only other choice is the act mode.

`PlanHandoff` renders **Act on this plan** and **Keep planning** under the
latest completed plan turn. Act
switches the thread to Act (applying the Act model) and sends
`ACT_ON_PLAN_PROMPT`. Keep planning stays in Plan and focuses the prompt. Both
are hidden from a read-only viewer and from a running turn.

Under the model list, **Use <model> for** has one **Plan** and one **Act** button
for the chosen model. They save it in `settings.modeModels[agentId]`; pressing a
chosen one clears it. A row shows only a plain Plan or Act mark when its model
is saved for that mode. Favorites moved from the
window's `capsule.model-favorites` storage into `settings.favoriteModels`
(`[agentId, modelId]` keys); the old key is imported once on the desktop and
removed. `⌥⌘M` (`cycle-favorite-model`) dispatches `CYCLE_FAVORITE_MODEL_EVENT`;
the composer, which knows the agent's reported models, moves to the next
favorite in starred order, wrapping and skipping unreported ones. `⇧⌘M` is
Choose model. Option chords match on `event.code` because Option changes
`event.key` (`⌥M` is `µ`).

Settings → Agents → **Plan mode** has **Start in Plan mode** and **Plan and Act
models**, which lists saved per-agent choices with Clear. Models are chosen in
the picker, not here, so Settings never spawns an agent to list its models.

## Composer context sources

`CONTEXT_SOURCES` in `@capsule/shared` (`composer-context.ts`) is the one
registry of what the composer can attach besides files: kind, `@` keyword,
label, what resolving it touches (`read`, `network`, `command`) and which
surfaces offer it (`mention`, `palette`, `context-menu`, `bang`). The `@` menu
and the chips read that table rather than keeping their own lists.

- **One shape out.** Every source resolves to a `ResolvedContext`: a bounded
  Markdown document (`CONTEXT_BYTE_LIMIT`, 200 KB, cut by `clipText` in
  `text-budget.ts`), a file name, and a `ContextAttachment` (kind, label,
  1.6 KB excerpt, detail). `attachContext` in the workspace saves it through
  `saveTextAttachment`, which now takes an optional name and writes
  `attachments/<uuid>/<name>.md`, then attaches it like any file. The
  `context` field rides on `MessageAttachment` so a restored draft keeps its
  chip. The engine re-validates attachments at send and drops the field, so a
  sent message shows the plain file name.
- **Pure builders.** `threadToMarkdown` (prompts, steers and each run's last
  assistant message, newest kept first under budget, with an omitted count) is
  the export a later Markdown-export feature reuses. `diffToMarkdown`,
  `selectionToMarkdown`, `commandToMarkdown`, `diagnosticsToMarkdown`,
  `urlToMarkdown`, `lineRange`, `parseBangCommand`, `detectCheckCommand` and
  `initPrompt` sit beside it.
- **Where each resolves.** `@thread` reads `listMessages` and `@diff` reads
  `gitScopedDiff` (`branch` or `uncommitted`), both read channels; only the
  attachment save is a write. `@url` is `fetchUrlContext`, `@diagnostics` is
  `runDiagnostics` and `!command` is `runComposerCommand`: three new channels,
  all write-scoped. `fetchUrlContext` reaches the network and the other two run
  a command in the conversation's folder.
- **@url safety** (`packages/core/src/url-context.ts`). http and https only, no
  credentials, a ten-second deadline, a 1 MB read cap and three redirects. Every
  resolved address must pass `publicNetworkAddress` (the profile-image rule
  from `@capsule/buzz`), checked in a pinned `lookup` so there is no second
  resolution. Single-label, `.local` and `.localhost` names are refused.
  Loopback is allowed only when the typed host is `localhost`, `127.0.0.1` or
  `[::1]`, and a redirect cannot turn a public request into a loopback one.
  HTML becomes text with a regex pass that drops scripts, styles, navigation
  and forms, prefers `<main>` or `<article>`, and keeps headings and list items.
- **Commands.** `runComposerCommand` and `runDiagnostics` call
  `runContextCommand` (`packages/core/src/context-commands.ts`): the same
  `runInDirectory` the engine's other captured commands use, under the folder
  activity lease and `assertLocalCommandsAllowed`, so strict sandbox blocks
  them. `!` stops at 60 s and diagnostics at 180 s; output keeps its last
  64 KB. This is not a command-runner surface: there is no panel, only an
  attachment chip.
- **Diagnostics are the project's check.** No LSP exists. `findCheckCommand`
  picks the action with `check: true` (new on `ProjectAction`, editable in the
  action dialog and in `capsule.json`), else the `typecheck`, `lint` or `check`
  script, run with the package manager its lockfile names. None found is a
  result (`{ status: "none" }`), shown as an error chip linking to the project
  screen, not an exception.
- **Chips.** `ComposerContext.tsx` owns `ContextChip` (preview on hover and
  focus, pinned on click, Escape closes), `PendingChip` (spinner, then an error
  with an optional action; dismissing a pending one discards its late result),
  `ContextPicker` (thread, diff, url) and `TemplateForm`. Pending state resets
  when the project or conversation changes, and the workspace's draft scope
  drops a result that lands after a switch.
- **Selections.** `lib/selection-share.ts` keeps one reader per surface
  (terminal, file, browser) and remembers the surface touched last, because
  opening the palette moves focus. The terminal reads xterm's selection; the
  file preview maps a DOM range or textarea offsets to `path:start-end` and
  keeps its last selection across the focus change; the browser asks its
  webview. Right-click on a selection shows a native menu with **Copy** and
  **Send selection to thread**; the palette offers the same. In the terminal that entry sits in the pane's one menu, beside
  **Add Selection to Chat** (which quotes into the draft instead).
- **`/init` and templates.** `/init` sends `initPrompt(found)` through
  `sendPrompt`, which leaves the draft alone. The project screen's **Write /
  Refresh AGENTS.md** button and the palette entry draft it in a new
  conversation instead. `INSTRUCTION_FILES` moved to `@capsule/shared`. Saved
  prompts parse through `normalizePromptTemplates` from `capsule.json`
  `prompts` and from the `composerPrompts` setting (the only settings key this
  adds, edited in Settings › General › Saved prompts). `templateVariables` and
  `fillTemplate` handle `{{name}}` and `{{name:a|b}}`.
- **Routes and harnesses.** Context is an attachment, so it follows the
  attachment rules: the direct route sends it as an embedded text resource and
  needs an agent that reports `embeddedContext`; otherwise the turn is refused
  with the existing message. The Gateway route passes the file path in the
  prompt's attached-files block. No harness gets special handling.
- **Remote viewer.** `@` sources and `!` are hidden or refused when
  `api.isDesktop !== true`, the selection menus are not registered, and the
  palette entry is disabled. The three new channels are writes, so read and
  control peers cannot call them. Templates and `/init` are plain prompts and
  stay available to a control peer.

## Export, share links and presence

- **Export.** The thread menu (title bar and sidebar row) has **Export as
  Markdown…**, **Copy as Markdown** and **Share read-only link…**; the palette
  has the same three. Export opens a dialog with two checkboxes (tool activity,
  changed files; off by default and remembered in local storage) and **Copy** /
  **Save as…**. Save goes through main's save dialog (`exportThreadMarkdown`),
  defaulting to the thread title in Documents. Copy uses `threadMarkdown` and
  the clipboard, falling back to the copy command on a non-secure browser
  origin. A result toast sits bottom-centre.
- **Formatter.** `threadExportMarkdown` in `@capsule/shared/thread-markdown.ts`:
  title, header list (agent, model, project, UTC start, turn count), `## Turn N`
  with the prompt quoted, final reply verbatim, steers as quotes, attachment
  names only, failed or stopped turns noted, a run result used when no reply
  message carries it. Tool activity is a `<details>` list; changed files come
  from `turnDiff(summaryOnly)`. It keeps the same messages as the composer's
  `threadToMarkdown` (`finalMessages`), which stays the budget-capped version
  written for an agent.
- **Share dialog.** Lede naming what the link exposes, the current reach in
  one line, an expiry pill group (1 hour, 1 day, 7 days, Never; default 1 day),
  **Create link** (copies and shows the URL once with **Copy link**), and the
  thread's active links with **Revoke**. With browser access off it shows a
  notice with **Turn on for this computer** (sets reach to loopback) and
  **Remote access settings**, which opens Settings › Devices & access at that row,
  and no Create button.
- **Settings › Devices & access › Paired devices** gains **Connected now**
  (device, thread it is viewing, since) and **Share links** (thread, expiry,
  Revoke) under the paired devices.
- **Presence.** A pill after the thread name in the title bar: "Also open on
  iPhone", "Open from a share link" or "N viewers", with each device and its
  connect time in the tooltip. Hidden when no remote device is on the thread,
  and on paired browsers. Below 760px only the icon shows.
- **Share-link viewer.** `#share=` opens the normal renderer over the socket
  with `remoteMode: "share"`; the banner reads "Shared conversation · Read
  only" with no Disconnect, and the composer is read-only. The server
  allowlist is the boundary; the renderer hides nothing for safety.
- **Routes and harnesses.** Export and sharing read Capsule's own records, so
  they behave the same for Gateway and direct threads and for every harness.
- **Remote viewer.** Export to file and share links are desktop-only entries
  (disabled in the palette, absent from menus). Copy as Markdown works for
  paired and share-link viewers.
## Best-of-N and Compare

One prompt on two to four agents, compared side by side (`features/best-of-n/`).
The home screen is unchanged: nothing appears until a new conversation in a
Git project.

- **Data.** `ThreadGroup` (`@capsule/shared/best-of-n`) holds the prompt, the
  candidates (session id, agent, model) and `winnerSessionId` / `decidedAt`.
  Each candidate is an ordinary worktree thread with `Session.groupId`, titled
  "<prompt> · <agent>[/<model>]". Migration 24 adds `sessions.group_id`,
  `thread_groups` and `run_ratings`, a table nothing reads or writes any more. A fork of a candidate is not a candidate.
- **Run on….** In the composer's context row, only for a new conversation in a
  Git project on the desktop. A popover lists agents (ready first; Muse left
  out); one that cannot start is disabled with its readiness reason, except
  Gateway-offline under the test runtime. Picking adds a candidate row with an
  optional model field; the same agent may be picked twice. Two or more picks
  turn send into **Run on N agents**, and the agent picker, Plan chip, approvals
  chip and single-agent preflight give way to the picked agents' marks; the
  **×** beside the trigger clears them.
  The palette's **Run on several agents…** opens the picker in the untouched new
  conversation, or a new one. That untouched placeholder thread is deleted once
  the comparison starts, so it does not linger empty in the sidebar.
- **Compare surface.** Panel surface `compare` (More, launcher key C),
  offered only when the selected thread has a `groupId`, with the one header
  row (maximize, close) every surface has. Summary: prompt (3 lines), agent
  count and working count, "Kept <agent>", and a **Candidates / Same file**
  switch. One card per candidate: agent glyph, model or "Default model" (the
  route is not drawn: it does not change what a candidate is judged on), phase badge with elapsed time (live while working),
  Changes (files, +/− from the Branch diff scope), Checks (verification state),
  Usage (reported tokens and cost, or "Not reported"), the reply excerpt or the
  failure reason, then **Open conversation**, **View diff** (Review on that worktree
  in Branch scope), and **Keep this one** (disabled with the reason from
  `keepBlocker`). Data is one read, `compareThreadGroup`, refetched on run
  events (debounced) and after every write. Loading shows skeleton cards; a
  read error says so.
- **Same file.** A file select (files changed by most candidates first) and one
  column per candidate with that file's Branch-scope diff in `FileDiff`, or
  "Not changed by this agent". It stays because a comparison usually comes down
  to how each agent changed the same few files.
- **Keep.** `keepCandidate` applies the worktree (Apply to local) and records
  the winner only if something landed; the outcome uses Apply to local's toast
  or conflict dialog through `useApplyToLocal().showOutcome`. Undo apply clears
  the winner. Afterwards the summary offers **Set aside the others…**, a
  confirmed step that archives the other candidates and removes their worktrees
  after saving them; refused while any is still working. An archived card shows
  **Restore**, which brings back the thread and its worktree.
- **Sidebar.** In By project, a group folds into one row (prompt, a status line
  such as "3 agents · 1 working" or "Kept Codex", agent glyphs, and a Compare
  quick action). It expands to the candidate rows, named by agent and model, and
  starts expanded when the
  open thread is a candidate. By status and Recent list candidates as threads.
- **Routes and harnesses.** See [harness.md](./harness.md#best-of-n-candidates).
- **Remote viewer.** `listThreadGroups`, `compareThreadGroup` are reads;
  `startBestOfN`, `keepCandidate` and `setAsideCandidates` are writes. A paired
  device sees the sidebar group and Compare, with no Run on…, Keep, Set aside or
  Restore controls.
- **Not on the board.** The board's New card makes one thread; a group of N
  with chains has no defined meaning there, so it is not offered.


## Browser inspect mode and device sizes

The Browser toolbar has an inspect toggle and a device-size menu, both hidden
off the desktop (`api.isDesktop !== true`) because they change the page or the
draft.

- **Inspect.** `elementPickerScript()` (`features/shell/browser-inspect.ts`) runs
  in the page through the webview's `executeJavaScript`. It outlines the hovered
  element with a tag-and-size badge and resolves on click with an
  `InspectedElement` (selector, outer HTML cut at `INSPECT_HTML_LIMIT`, the
  `INSPECT_STYLE_PROPERTIES` computed styles, rect, URL, title), or null on Esc.
  The selector comes from `cssSelectorFor` in `@capsule/shared`, inlined into the
  script by its source text, so it must stay self-contained (a test rebuilds it
  from `toString()`). The renderer re-reads the answer with
  `readInspectedElement` because the page controls it, attaches
  `elementToMarkdown` through `attachContext` as a `element` context chip
  ("Page element"), then calls `captureBrowserElement(webContentsId, rect)`. Main
  clips the rect to the visible page (scaled by page zoom), captures it, saves a
  PNG attachment and returns its path, which the composer attaches as an image.
  An element off screen yields no image and the toast says so. Esc in Capsule
  also cancels; the page handles Esc when it has focus.
- **Device sizes.** `BROWSER_DEVICES`: Responsive (fills the panel, emulation
  off), iPhone 393 × 852 @3x, iPad 820 × 1180 @2x, Desktop 1440 × 900 @1x. The
  frame sizes the webview to the device's CSS size and scrolls when the panel is
  smaller; `emulateBrowserDevice(webContentsId, id)` sets the view size, pixel
  ratio and screen mode with `enableDeviceEmulation`, or
  `disableDeviceEmulation` for Responsive. The view size must be passed
  explicitly: with an empty one the guest keeps the viewport it had before. It
  is reapplied when the guest is replaced. The button shows the fixed size;
  for Responsive it is the icon alone, and the tooltip names the measured
  frame size. The user agent and touch input are not
  emulated.
- **⋮ menu.** Find on page, Hard reload, Open/Close DevTools (the label reads
  `isDevToolsOpened()` when the menu opens), zoom, **Clear cache** and **Clear
  cookies and site data**. The zoom percentage is the reset button. Opening in
  the system browser lives only on the address bar's arrow, sending a selection
  only on the page's context menu and the palette, and the local-servers page
  is reached with a new tab. The address input selects its text on focus.
  `normalizedBrowserUrl` treats several words, or one word with no dot or port
  that is not a local name, as a web search.
- **Palette.** "Inspect element in browser" and "Browser size: …" open the
  Browser panel and queue a `BrowserCommand` (`lib/browser-commands.ts`) that a
  mounted page takes on mount or on the event.
- Both new channels are write-scoped. The old Page width select is gone; device
  sizes replace it.

## Thread lifecycle: pull request marks

- **Data.** `Session.pullRequest` (`ThreadPullRequest` in
  `@capsule/shared/thread-pull-request`) is the last pull request read for a
  worktree thread's branch, stored in `sessions.pull_request` (migration 26) and
  written only through `setSessionPullRequest`, so a turn's `updateSession`
  never puts back an older reading.
- **Where readings come from.** `gitStatus(projectId, sessionId)` and the pull
  request watch's poll record what they already read. A reading that did not land
  (`pullRequestKnown` false) changes nothing; a landed "no pull request" clears
  the mark. No new polling. Local-mode threads never get a mark.
- **Badge.** `pullRequestBadge` derives one state: merged, closed, checks failing,
  draft, open, in that precedence. `ThreadPullRequestMark`
  (`features/threads/ThreadMarks.tsx`) renders it in the row's meta, before the
  time or status, with the state in words as its title.

## Thread lifecycle: pause and resume

- **Why a hidden ref, not a WIP commit.** A WIP commit lands on the branch an
  open pull request is built from; a push (the user's or a watch-and-fix turn's)
  publishes it, and unwinding it on resume means a reset that can drop what
  landed meanwhile. `savePausedWorktree` (`@capsule/filesystem/pause-snapshot`)
  writes `refs/capsule/checkpoints/<thread>/paused/latest`: a commit of the
  folder's tree (untracked included, ignored excluded) whose second parent holds
  the staging area's tree. No branch, file or index changes.
- **Resume** (`restorePausedWorktree`): unchanged folder, no-op; folder clean at
  the paused head (or removed, then re-added on its branch), `read-tree --reset -u`
  the snapshot tree and `read-tree` the index tree, exact; anything else, the
  folder is kept and so is the ref. The ref goes when the thread is deleted,
  with its checkpoints.
- **Processes.** `ThreadPauses` (`core/thread-pause.ts`) stops the thread's own
  running project actions. The main-process handler then stops embedded
  terminals whose recorded cwd is inside the worktree (`terminalFolders`). Only
  PIDs Capsule spawned are signalled. Stopped actions are not restarted.
- **State.** `Session.paused` (`ThreadPause`), `sessions.paused` (migration 27),
  written only by `setSessionPaused`. `sendMessage` refuses a paused thread, and
  the composer shows the reason. Pause refuses while a turn runs.
- **Routes and agents.** The agent's session is not touched, so direct and
  Gateway threads behave the same, for every harness.
- **Surfaces.** Row and titlebar menus (`useThreadActions`), palette "Pause
  conversation" / "Resume conversation", a Paused status in the row. Both
  channels (`pauseSession`, `resumeSession`) are write-scoped and the entries are
  hidden on a paired device.

## Thread lifecycle: tags

- **Data.** `Session.tags`, canonical and sorted (`normalizeTags` in
  `@capsule/shared/thread-tags`), stored as a JSON array in `sessions.tags`
  (migration 28) and written only by `setSessionTags`. A JSON column, like the
  other per-thread extras, because tags are read with the thread and a global
  rename touches few rows; `rewriteTags` walks the threads once.
- **Grouping.** `SidebarGrouping` gains `"tag"` ("By tag"). `groupThreadsByTag`
  makes one group per tag plus the untagged, cross-project, newest first; groups
  show 20 with Show more. Rows render with a per-group preview id so a thread in
  two groups keeps unique ids.
- **Search.** `parseThreadQuery` lifts `#name` / `tag:name` out of a query. The
  sidebar pre-filters threads by those tags in every grouping and matches the
  rest as text; `searchSessionTitles` (palette) does the same. Message search is
  unchanged.
- **Surfaces.** Row and titlebar menus "Tags…" open `TagsDialog`;
  Conversation details has a `TagEditor`; Settings, General, Tags renames and
  deletes. `setSessionTags`, `renameTag`, `deleteTag` are write channels and the
  editors render read-only chips on a paired device.

## Thread lifecycle: temporary threads

- **Storage.** `TemporaryThreads` (`core/temporary-threads.ts`) owns a second,
  in-memory `CapsuleDatabase` with the same schema. The engine's `repos` is a
  proxy over the file's repositories: a routing table sends each call that names
  a thread, turn, message or per-thread setting (`followups:<id>`) to memory when
  that thread is temporary, lists merge both stores, and everything else goes to
  the file. Rows read from memory carry `Session.temporary`; nothing in the file
  does. The memory store mirrors the thread's workspace and project rows for its
  foreign keys.
- **Lifecycle.** `createSession({ temporary: true })` forces local mode (a
  worktree is a trace on disk) and `captureTurnCheckpoint` skips the thread (a
  checkpoint is a ref in the user's repository). The agent session is created as
  for any thread on either route; it is not closed when the app quits, same as an
  ordinary thread's. Fork is refused until kept. Quit drops the memory store.
- **Keep.** `keepSession` parks the transcript rows out of memory and unparks them
  into the file, with the thread, its tags, ratings and queued follow-ups.
  Restore points are not carried.
- **Surfaces.** "New temporary conversation" in the palette and in the
  `NewConversationMenu` chevron beside New conversation; a Temporary word in the
  row; `TemporaryThreadBanner` above the composer with Keep; Keep in the thread
  menus and palette. `createSession` stays a control channel; `keepSession` is a
  write channel and Keep is hidden on a paired device.

## Thread lifecycle: threads from GitHub issues

- **Listing.** `listIssues` (`filesystem/github.ts`) runs one
  `gh issue list --state open --limit 100 --json ...` when the picker opens: no
  cache, no polling, no retry. A missing `gh` is reported before spawning;
  other failures go through `listFailureReason(stderr, "issues")`.
  `engine.listGithubIssues` adds the not-a-repository and Inbox cases. The
  channel is write-scoped: issue titles and bodies are repository content a
  viewer could not otherwise read, and the list only serves starting a thread,
  which a viewer cannot do.
- **Starting.** `issueBranchName` and `issuePrompt` (`@capsule/shared/github-issue`)
  build `issue-<n>-<first words>` and a prompt whose issue text is fenced as
  untrusted (`FENCE_LABELS.githubIssue`). `CreateSessionInput.branchName` reaches
  `attachSessionWorktree`, which sanitises it, applies the branch prefix, and
  retries with the thread's suffix when the branch exists. The prompt is handed
  to the new thread's draft through `createTask(projectId, prompt, options)`, not
  sent.
- **Routes and agents.** Nothing here is route- or harness-specific; the thread
  starts like any worktree thread.
- **Surfaces.** `IssuePicker` (a `SearchDialog`) from the palette and the
  `NewConversationMenu`; both entries are hidden on a paired device.

## Thread triage, toasts and notifications

What the person did about a thread is stored apart from what its agent did.
`Session` carries `lastViewedAt`, `settledAt` and `snoozedUntil` (migration 120
stamps existing threads as read, so an upgrade does not light everything up).
The engine's `ThreadTriage` module is the only writer, through one write channel,
`triageSession(id, action)`, whose action is a typed union (`viewed`, `unread`,
`settle`, `unsettle`, `snooze`, `wake`). Triage writes its own columns and never
bumps `updated_at`, so reading a thread does not reorder the sidebar.

- **Unread** is `latest finished turn > lastViewedAt` (`isThreadUnread` in
  `@capsule/shared`). A completed or failed turn is news; running, stopped and
  cancelled are not. The thread on screen is marked read while the window has
  focus: on opening, on focus returning, and when one of its turns finishes in
  front of you. Mark unread sets the mark a millisecond before the latest finish.
  The sidebar shows a dot in the row's lead slot, ahead of a pin or worktree mark, and a bolder title;
  rows still show names only.
- **New since your last visit**: the transcript draws a rule above the first
  turn whose reply arrived after the mark that was current when the thread was
  opened. The mark is read once per opening so the line does not move while you
  read. No rule when the first turn is already new.
- **Settle** means done but close at hand; archive still means gone. It is the
  board's Done: `settle` also sets `doneAt` (not on a draft or a thread at work) and
  starts cards waiting on it; `unsettle`, `snooze` and a new turn clear both.
  Migration 144 joined the two, leaving a settled thread that a card waits on
  as it was, so an update never starts an agent. Settled
  threads fold into a Settled shelf at the end of their project (or the Settled
  group in status view). **Snooze** hides a thread until a time: presets (Later
  today, This evening, Tomorrow 9:00, Next week Monday 9:00, dropped when less
  than an hour away) or a picked time, at most a year out. One engine timer aims
  at the next wake; on waking the thread returns, and a notification says so when
  the window is in the background. A turn starting clears both shelves, and work
  in flight or a waiting decision is never shown on a shelf.
- **Settle and next** (⌘E) settles the open thread and opens what wants you most
  next: a decision, then an unread finish, then an unread failure, newest first.
  With nothing waiting it stays and the toast says so. ⇧⌘U marks the open thread
  unread. Every triage action offers Undo, also on ⌘Z.
- **Attention summary** (menu bar, Dock badge) counts a finished
  thread as ready only while unread and not shelved; a decision on a shelved
  thread still counts.
- Paired viewers see triage state but get no triage actions: the channel is a
  write.

**Toasts.** One stack (`lib/toasts.tsx`, `features/toasts/Toasts.tsx`) under the
titlebar on the right, clear of the composer. A toast has a tone (info, success,
error), an optional action and a key; a toast with the same key replaces the one
on screen, and the stack keeps the newest three. Timers pause under the pointer or
focus; errors are alerts, the rest polite status. An action marked `undo` answers
⌘Z outside text fields and dialogs. The thread notice above the transcript keeps
errors that belong to that thread; confirmations (stash, Git initialized,
simulator screenshots and recordings, browser and pull-request copies) are
toasts. A recording no longer opens a player on its own; its toast offers Open.

**Notifications.** A desktop notification's title is the thread's name; the body
is the project and what happened (Finished, Failed, Needs approval, Has a
question, Snooze ended), and clicking it opens the thread. Stopping a turn
yourself does not notify. With the window focused, another thread finishing,
failing or asking shows a toast with Open instead; its live region is what a
screen reader announces. A run first seen already finished counts when it
finished after the window opened, so a fast turn is not missed between two
updates. The Dock badge counts threads waiting on a person (decisions, failures,
unread finishes) and falls as you read rather than clearing on focus. Settings ›
General adds Dock badge and Notification sound.

**Agent questions.** Unsent answers are kept in memory by request
(`features/questions/drafts.ts`) until it ends, so leaving the conversation loses
nothing. A question the agent stops to ask arrives as a pending
approval whose `details.questions` holds `AgentQuestion`s (header, question,
options, multi-select, free text, secret). The conversation shows a question card
in place of the approval card: one question at a time with progress, number keys
pick and move focus to the choice, Enter moves on, typed text and a single choice replace each other while the text stays in its field, a secret is masked.
Don't answer declines and the agent continues on its own judgement. Answers go
back through `answerAgentQuestion` (conversation control, like approvals), are
checked against the questions, and are not written to the transcript; the run's
event log records them, with secrets hidden. The sidebar shows Question rather
than Approval, and the status line says Waiting for your answer. Per route: the
Claude direct session answers its question tool through the tool's `answers`
input; the Codex direct session answers `item/tool/requestUserInput` by question
id (it used to end the turn as an unsupported interaction). No agent takes files in
an answer, so `answersWithFiles` names each with its path, and the engine checks
every file before the request is marked answered. The Claude session then allows
`Read` for exactly those paths until the turn ends. The files are recorded in
`question.answered`, which attachment clean-up counts as a use, and share links
drop their paths (`withoutFilePaths`, for messages and queued prompts too). Generic ACP agents
and the Gateway have no question request, so a question there stays in the
agent's own reply text. The mock runtime asks two questions on `[question]`.

**Continue after a restart.** Off by default because it spends a turn the person
did not send. When on, the engine queues each thread's latest turn that the last
quit interrupted, ahead of its other follow-ups: a line saying the turn was cut off and
changes are on disk, then the original prompt and files. A command keeps its
place at the start, with the line after it. A continuation that is itself
interrupted is not queued again. Direct and local threads
only; a Gateway may still be running its turn. Archived threads and turns older
than a day are skipped.

**Development.** `CAPSULE_MOCK_RUNTIME=1` runs a built app on the mock runtime
against a throwaway profile.
## Worktree base and pull request threads: decisions

- The worktree is still created when the thread is, so the composer picker
  moves an existing, empty worktree (`reset --keep`) instead of deferring
  creation. Deferring would have changed when setup actions run and what the
  Files panel shows for a new thread.
- Staleness is per ref and in memory, not `FETCH_HEAD` age: a fetch of one
  branch says nothing about another. The first worktree after launch always
  fetches.
- The default falls back to `origin/main` or `origin/master` when `origin/HEAD`
  was never set (a remote added with `git remote add`). Only `origin` is
  consulted; other remotes appear in the list but never become the default.
- Same-repository detection compares commits rather than asking the GitHub CLI,
  so the checkout path needs only Git. A fork head is fetched from the base
  repository’s `refs/pull/<n>/head`, which needs no access to the fork. The base is
  whichever remote matches the pull request's address, with SSH host aliases
  resolved by `ssh -G`. When the fork takes changes, the branch's push
  settings name its URL; no remote is added.
- A worktree of a project that is a subfolder of its repository is made at the
  repository's top, and the thread's `workingDirectory` is the same subfolder in it.
  `worktreeTop` finds the top from the path alone. Threads stored with the top as
  their folder keep working. Checkpoints cover the working folder, so in such a
  thread they cover the subfolder only.
- Submodules are filled only where the project folder has them, from its own copy.
- PR heads land under `refs/capsule/pull/`, beside checkpoints, so they never
  appear in branch lists or the base picker.
- Success opens the new thread with its draft and a success toast naming the
  branch; the dialog shows failures inline and keeps the choice so the user can switch target and retry.

## Git safety: decisions

- **A folder in use.** `assertCheckoutFree` (`checkout-use.ts`) refuses branch
  switch, pull, and continue or abort while a turn or action works anywhere in the
  same checkout, and names it. There is no override; the person can stop it.
- **Order.** `inRepository` queues work per common Git directory. Reads may run
  beside a step waiting on a hook or the network; writes and snapshots never do, so
  a snapshot cannot catch a half-written tree.
- **Cancel.** `gitCancel` ends the process group of the commit, push or pull Capsule
  started for that folder. Once a pull starts rewriting files it is past cancelling
  and the button says so.
- **Hooks and language.** Capsule's own refs are written with hooks off. Commands
  whose output is read run with `LC_ALL=C`; ones that can run a person's hooks keep
  the person's language. Pull reads divergence from an exit code, not from text.
- **Large changes.** Paths go to Git through standard input, never as arguments. A
  checkpoint starts from the last one's index, so unchanged files are not read
  again: on 6,000 files (55 MB), 496–1,190 ms became 118–160 ms with an identical tree.
- **Half-done operations.** `readGitOperation` names a merge, rebase, cherry-pick,
  revert or `am` from Git's own files. Continue is off while a file is in conflict.
- **Nothing is deleted unnamed.** Discard and Reject move files Git has no copy of to
  the Trash. `inspectSessionRemoval` says what a worktree holds before the
  question is asked, and `removeWorktree` reads it again before acting.
- **Ending work first.** Before a worktree goes, `endWorkIn` stops its actions and
  terminals and waits up to five seconds on `FolderActivity.quiet`. The folder is
  then read again, because a program may write on its way out.
- **When Git lets go of a folder it could not empty**, it has already dropped its record
  and nothing can be done with the rest, so that goes to the Trash. Without a
  Trash, the message names the folder and the ref of the saved copy.

## Changing a pull request: decisions

- `gitPullRequestAction` is one write channel for merge, ready, close and re-run
  (`pull-request-actions.ts`). It takes the address, number and full head commit
  that were on screen. The address must be one of the folder's remotes, but need not
  be the branch checked out. State and head are read again, and a mismatch sends
  nothing. Merge also passes `--match-head-commit`.
- Each is sent once. A time-out or a 5xx says it may have happened.
- Re-run lists Actions runs by commit and re-runs only failed jobs. Checks from other
  services have no such command.
- Every action asks first. No agent tool or hook reaches the channel, and a paired
  viewer is not offered it. Closing leaves the branch.
- Review threads come from GraphQL, which says what is resolved or outdated. Replying
  and resolving are not offered.

## Find: decisions

- `⌘F` goes to the pane with focus. A pane marked `data-find-pane` that answers
  `usePaneFind` takes it; otherwise the conversation's find opens.
- Review searches the parsed diff, not the page, because most of it is not mounted.
  A match opens its page and file. Files and the conversation paint matches with
  the CSS Highlight API.
- While a file is being edited, find shows the draft as text and puts the cursor on the
  match when it closes, since a text field cannot be painted.
- Off macOS, `Ctrl+F` in a terminal stays the shell's; the menu has **Find…**.

## Reading while an agent works: decisions

- Diff pages and folds are kept by path, status and occurrence, and clamped when the
  diff shrinks. Keying them by object sent a reader back to page 1 on every
  refresh.
- The editor follows the disk while `fileDrafts` has nothing for the file.
  `keptOffset` moves the cursor with its text.
- Diff markers cannot be selected, and a side-by-side selection is held to the column it
  began in.
- Patches are read with fixed prefixes, no colour and `--submodule=short`, whatever the
  person's Git settings say.

## Open in

`features/open-in/` holds a split button (`OpenInControl`), its app list
(`OpenInPicker`, a `HeaderPopover` with `role="menu"`: arrows, Home, End,
Enter, Escape, and a letter jumps to the next app starting with it) and the
Settings › Projects card (`OpenInSettings`). The button sits under the folder
row in Conversation details (target: the conversation's folder) and in the
Files preview bar (target: the previewed file).

- `listOpenInApps(projectId?, sessionId?, path?)` is a read channel. In
  `main/open-in.ts`, on macOS it runs a JavaScript for Automation script through
  `osascript` that asks `NSWorkspace.URLsForApplicationsToOpenURL` for the
  target, `displayNameAtPath` for names, and `iconForFile` drawn to a 64px PNG
  for icons (`app.getFileIcon` returns one generic icon for every bundle).
  No native module and no list of app names. Results are
  cached per kind of target (folder, or file extension) for a minute. An app
  installed twice is listed once (`onePerApp`, by bundle id), and one that only
  exists in a build or hidden folder is left out unless it is the favorite. Capsule's
  own bundle is left out. Elsewhere the list is a `default` entry
  (`shell.openPath`) plus added programs.
- `openInApp(appId, projectId, sessionId?, path?)` and `addOpenInApp()` are
  writes. The engine's `resolveOpenTarget` resolves the path against the
  conversation's folder and the project's folders, realpath-checked with the
  same containment as file reads, and refuses anything outside or missing. The
  app must be in the catalog for that target. macOS launches with
  `open -a <bundle> <path>`; elsewhere the program is spawned with the path and
  no shell.
- Settings: `openInApps` (added paths), `openInHidden` (system apps removed),
  `openInFavorite`. Choosing an app in the list makes it the favorite.
- `⌥⌘O` (`open-in-favorite` in `lib/keybindings.ts`) dispatches
  `OPEN_IN_EVENT`; `SurfaceBar` opens the favorite, or opens Conversation
  details with the list showing. `chordKey` reads `event.code` while Option is
  held, because macOS turns ⌥O into "ø" in `event.key`.
- Paired viewer: the button and the Settings card render nothing.

Decisions. `⌘O` stays Open folder: it always opens a project of its own, or the
project that already uses that folder, and never replaces the current one's.
It is a menu accelerator and fires before
the renderer, and overloading it by context would make one chord mean two
things. The Option variant is free and sits next to it. The list is what
LaunchServices reports, which misses editors that never declared they open
folders, so adding an app by picking its bundle is first-class rather than a
fallback. A file's own handlers are listed for a file, so the list in Files
differs from the one for folders.

## Review scope, whitespace and viewed marks

- **Jump to file** searches the current diff across pages by path, including the previous path of a rename. **Unviewed** limits matches to files still awaiting review. Arrow keys move between results, Enter reveals the selected block and Escape closes the finder. Jumping preserves viewed marks. The finder uses the loaded diff on desktop and in a paired viewer.

- Turn scope reads the existing `turnDiff` channel; the git scopes read
  `gitScopedDiff`. Both take a typed `ignoreWhitespace` option that becomes `git
  diff -w` in `readGitDiff`, `readScopedDiff` and `previewCheckpoint`, and is
  part of their read-dedupe keys. Hunk actions are off while it is on: a `-w`
  patch is not what `git apply` needs. With `-w`, git drops a file whose only change is whitespace, so it
  leaves the list rather than showing an empty header. Both channels stay reads,
  so a paired viewer gets the same scopes.
- `settings.diffIgnoreWhitespace` (Settings › Source control) is the default.
  The per-thread override and the chosen turn live in a module map in
  `lib/review-scope.ts`: they last for the window's life, not across restarts,
  because reopening on an old turn would read as the current state. Every
  setter there bumps one version that `useReviewChoices` subscribes to.
- Turn numbers come from paging `listRunPage` for the thread (up to 2,000
  runs), not from the conversation's loaded pages, so "Turn 1" is the thread's
  first turn even when older messages are not loaded.
- Viewed marks are in `localStorage` under `capsule.review.viewed.v1`, keyed by
  thread then `path\0hash`, where the hash is FNV-1a over what the reader sees
  of that file's diff. A changed diff reads as unviewed; several versions of a
  path can be marked, so a turn's copy and the working tree's do not clear each
  other. Bounded to 40 threads and 1,000 marks each; every access is in
  try/catch. A refresh with an identical patch keeps the parsed files, so folds
  and the page survive the git status polling that drives uncommitted reloads.
- Decision: the old single-file raw diff in Review is gone; selecting a file
  narrows the parsed, paged view instead, so one renderer serves every scope.
- Git read failures never carry a command line. `git()` and `gitExcerpt()` in
  `@capsule/filesystem` name the subcommand (`gitOperation` skips `-c` pairs
  and global flags): a timeout reads "`git diff` took longer than 30 seconds
  and was stopped.", a silent failure "`git diff` failed with exit code N.",
  and a missing binary says Git is not installed. `readFailure` puts
  `OFFLOADED_DATABASE` ahead of Git's own words when the index or packs are
  in iCloud and not downloaded; status, the combined diff, untracked listing
  and every `readScopedDiff` scope go through it.

## Quote, scroll position, queued edit, folder drop

- **Selection toolbar** (`QuoteSelection.tsx`) floats over a selection that lies
  inside one assistant message (`.msg.assistant`): Quote, Comment, Copy and Ask
  in new conversation. Quote and Comment insert a Markdown quote at the composer
  caret through the same paragraph insertion the terminal's Add to chat uses,
  with a cut word completed (`wholeWords`, never inside code); Copy is exact. A
  selection across turns gets no toolbar. Desktop only.
- **Reading position** per thread is the turn at the top of the view plus the
  offset into it (`lib/turn-anchors.ts`, 64 threads, module memory). A thread
  left following its latest turn has no entry and opens at the bottom.
- **⌥↑** in an empty composer takes the last queued follow-up back to edit.
- **Folder drop**: folders dropped on the sidebar become projects (an existing
  one opens instead); files are refused with a reason. Desktop only, since it
  needs local paths.
- **F6 / ⇧F6** move focus between sidebar, conversation, composer and side
  panel (`lib/regions.ts`), skipping hidden regions.
- **Browser tabs** share one page. `TabNavigations` (`lib/browser-tabs.ts`)
  gives an address or title to the tab that began the navigation, from the
  page's own events, so moving on before a tab loads keeps its address.
- **Line endings.** An editor field turns every ending into a newline. Files
  records the file's ending on open and puts it back on save
  (`lineEnding`, `withLineEnding` in `lib/file-save.ts`).
- **Discard on a turn's file card** resolves the shown path against the git
  status (`changedFiles`) and asks once through the same discard as Review. No
  match, or more than one, says so instead of guessing.
- **Find on page** in the Browser uses the webview's own `findInPage`, so no
  channel is added. A focused page receives ⌘F itself; main catches it with the
  guest's `before-input-event` and sends `browser-find` to this window only. ⌘F
  with focus elsewhere in the browser pane finds on the page instead of in the
  thread.
- **Slow requests**: the workspace wraps its bridge once (`lib/slow-requests.ts`).
  A call still pending after 8 s shows "Still waiting on <request>…" until it
  settles; overlapping calls on one channel share one notice. Calls that wait
  on the person (file pickers, menus, dictation, voice, the updater's own
  progress) and terminal traffic are not watched. The wrapper proxies an empty
  object so a frozen bridge's property rules never apply to it.
- **Reopen the panel** (⇧⌘T, palette) brings back the side panel on the surface it showed when it was closed.
- **Project order**: dragging a project row onto another sets `projects.sort_order` for every project (migration 121, write channel `reorderProjects`). Projects never placed sort first, newest first. Only in project grouping with no search; not on a paired viewer.
- **Viewed marks** also apply to a pull request's diff, keyed by the pull request's URL and each file's diff, so a new push to a file clears its mark. Not on a single commit's diff.
- **Window title** reads "Capsule (n)" while n threads wait on you (the Dock badge's count, minus the thread on screen); window switchers and screen readers pick it up.

## Settings files in the interface

`lib/workspace.tsx` loads `config` (`capsule:config:getEffective`) and
`configDiagnostics` (`capsule:config:getDiagnostics`) for the selected project
on selection and on the `config-updated`, `settings-updated` and
`projects-updated` state events, and replaces `settings` with the snapshot's
user-level settings. `projectSettings` is the open project's merged settings;
new-thread defaults, `diffLayout`, `diffFileState`, `toolCallDisplay` and the
reasoning display read it. `setConfigValue` writes one key to one layer and
shows the returned snapshot at once. The pure rules live in
`lib/config-view.ts`.

Settings rows pass `setting="<key>"` to `SettingRow`, which draws a provenance
chip (user file, project, project (local), capsule.json) that opens the file,
and a reset arrow that removes the key from that file. Theme, Runtime and the
Gateway URL draw `SettingSource` themselves. With a project open, sections
that hold a `both` key show **Save to** (You, This project, This project only
me); rows show that layer's merged values, and user-only rows say on hover
that they save to the user file. The section header has **Open
settings.json** (or `settings.local.json`) beside the section's menu, and
save errors show under the header in every section.

Settings → Diagnostics opens with the **Customization** card: sources in
precedence order with state, keys, parse error and Open or Create; problems;
trust with Trust or Revoke; safe mode with its restart; and the run log with
stderr on expand. `problemCount` badges the sidebar's Settings button and the
Diagnostics nav item. Typing `@modified` in the settings search lists rows a
file sets.

Below the titlebar, `CustomizationNotices` shows **Safe mode: customizations
are off.** with **Restart normally** (`capsule:app:restart`), and a notice
when a settings file breaks, once per mistake, with **Open file**. Above an
open thread, `TrustNotice` says how many things an untrusted project wants to
run, lists them on request, and offers **Trust this project** and **Not
now**. The sidebar's project menu gains Trust or Revoke trust for the open
project. The palette has Open user, project and project local settings, Open
keybindings file, Reload customizations, Trust or Revoke, Restart without
customizations or Restart normally, and Show customization problems.

A paired device reads all of it, and the snapshot reloads there on the same
events, which the remote bridge maps from their channel names to the keys the
renderer listens on. Opening files, Save to, reset, Restore defaults, reload,
trust and restart are hidden there, or disabled in the palette.

### Permission rules, hooks and always-allow

The request card shows **Deny** and **Approve once**. **More
options** reveals **Deny and reply**, which declines before focusing the
composer. Escape closes the options.
The operation uses plain text in an isolated code block. Control characters
and bidi marks are made visible. A separate preview can expand, and a
truncation warning stays outside the disclosure.

On desktop, **Allow for this conversation** sends `approved_session` for
supported threads. Direct threads explain why that choice is unavailable.
`AlwaysAllow` shows the suggested rule before saving it to the trusted
project's local file or the user file. Saving a rule precedes a separate
one-time approval. The controls are absent on paired devices, in safe mode
or when one-time approval is unavailable. If the save succeeds and the
answer fails, the card calls out the saved rule.

Settings → Agents has **Permission rules**
(`PermissionRulesCard.tsx`), a collapsed card: deny, ask and allow lists with
each rule's file, allow rules waiting for trust, **Remove** for rules in the
user or local file, and an add row (list, rule, save to) that checks the
rule's syntax as it is typed. Settings → Diagnostics' Customization card
gains **Hooks** (`HooksList.tsx`) above Recent runs: each hook's event and
matcher, on or off, command or URL, file, and its last run. The palette has
**Open user settings**, which is where they live. A blocked prompt reaches the composer as the
send's error, so the notice above the thread reads **Blocked by hook:** and
the draft is restored. Work-log lines `approval.auto`, `hook.context` and
`hook.follow-up` are recorded on the run and show under **What the agent
reported** when the turn fails or is blocked.

## Themes and the conversation backdrop

`applyAppearance(settings, themes)` in `lib/appearance.ts` applies the chosen
theme for the resolved appearance (stylesheet, then palette-derived variables,
then the theme's tokens and overrides) and the backdrop variables, and removes
inline variables the previous theme set. Previews from the Appearance screen
use the same path and are never written to local storage or the window frame.

The backdrop draws on `.conversation-backdrop`, the first child of the
conversation column, behind the transcript and composer only. Scenes are
defined in `features/appearance/backdrop.css` from tokens; none animates. Over
a backdrop the composer's fade and corner masks in the page colour are hidden,
since they would draw bands of it. Over any backdrop, `.main` redefines
`--reply-code-bg`, `--reply-code-border` and `--inline-code-bg`, and `.body code`
takes the same base: page colour at 88% (`--backdrop-surface`) with the usual
tint and a hairline, because the dark theme's 4% fill let a scene or picture
show straight through code that has no text halo. `backdrop-regressions.tsx`
checks that fill and edge in both themes. A paired browser follows the host's
theme and scenes, and draws no image.

Scenes are written through `backdropWithScene` from `@capsule/shared`, shared
by the Backdrop card, the palette's **Backdrop: <scene>** entries and **Clear
backdrop** (`scene: "none"`). It drops `scene` and `image` from every settings
layer, including `light` and `dark`, so the pick is what draws, and keeps fit,
opacity, blur and dim, so off and on again restores the tuning.

`prefers-reduced-transparency: reduce` (tokens.css) forces `--glass-opacity`
to 100%, `--glass` to `--surface-0` and the sidebar to its solid fill, with
`!important` because the theme sets those on the root inline.

## Profiles, response styles and MCP servers

**Profiles.** The composer's agent menu (`AgentModelPicker`) lists the
snapshot's profiles under **Profiles**, above **Agents**, in its **…** view,
each with its colour dot and one line from `profileLine` (agent, model,
effort, permission label, worktree). Choosing one calls the workspace's
`startWithProfile`, which creates a conversation with `profileId` and
selects it, as **New conversation with** a profile does in the palette, a
`profile:<id>` key binding, and **Start** in Settings → Agents → Profiles
(`ProfilesCard.tsx`). That card also has **New profile**, **New <project>
profile**, **Duplicate** and **Open file** per row, and the profile files'
problems behind an expansion. When a thread with a profile is selected, the
composer takes the thread's agent and mode, since it sends both with every
message. The titlebar shows `ThreadProfileChip` after the thread title:
the profile's dot and name, or its id if the file is gone.

**Response style.** Settings → Agents has a **Response style** card under
Profiles: a select over the snapshot's styles (built-ins, then files marked
yours or project), writing `style` to the user file, and a **Personal
instructions** path field writing `personalInstructions`. The older
`outputDetail` setting has no control; the select shows the style it stands for
until one is chosen.

**Tools (MCP).** A Settings tab under Agents (`McpServersSettings.tsx`).
Each configured server shows its name, Local command or HTTP, the file that
defines it as a source chip, the command line or URL, and its state for the
next direct conversation (`mcpStatusText`). With a project open the switch
is **In <project>**, writing the project's local file; **Turn off
everywhere** (or on) writes the user file, for a server defined there and
not switched in the project. Without a project the switch is **On**. **Test**
shows the tool count, the first twelve names and the time, or the error with
what the server printed behind an expansion. Servers waiting for trust are
listed in an open expansion. **Where these servers reach** is a collapsed
table from `mcpDelivery`: per agent, local command and HTTP on direct, and
Gateway threads, which never get them. The empty state shows an
`mcpServers` example with `${env:NAME}` and **Copy example**. The palette has **MCP servers**.

A paired device sees all three read-only: the lists come with the config
snapshot, and Test, the switches and profile files are write channels. A
device with conversation control can start a thread from a profile.

## Status line and automations

**Status line.** `features/status-line/StatusLine.tsx` sits at the end of
the composer's workspace row (`.composer-context`), right-aligned and
shrinking before the folder and branch controls. With `statusLine.items` it
shows each chosen item with a value, separated by dots (the agent item adds
"Gateway" only for a Gateway thread; the latest turn is in words, not its raw
status, which the command still reads), with warn and
critical tones for context and limits over 75% and 90% and a failing PR or
run. With a command it shows the command's latest output for the thread:
named ANSI colours map to the theme's red, green, yellow, blue and text
tokens, `#rrggbb` is kept, and bold, dim, italic and underline apply. Under
1000 px only the first line shows; the full text is the tooltip. A failed
command dims the last line and adds "status line failed". Nothing shows
when nothing is configured, so the default composer is unchanged.

Settings → Appearance has a **Status line** card (`StatusLineSettings.tsx`):
checkboxes for each item with up and down buttons to order the chosen ones,
a preview drawn from sample values (or the live line when a command is
set), the command and refresh fields with a Save button and a note that
only the user file can set a command, and **What the command reads** behind
an expansion. Edits build on each other and save in order. When a plugin sets
the line the card says so and never copies the plugin's command into the user
file; when the project's file sets it the card is read only. The palette has
**Status line**.

**Automations.** Settings → Automations (`features/automations/
AutomationsSettings.tsx`, under Code in the nav) lists each automation:
name, source chip, command if any, an On/Paused switch, **Run now**, the
schedule in words, next run, Inbox for the user's own, the prompt in two
lines, the last run with **Open thread**, a skipped note, a **Missed
while closed: N** notice with **Run now** and **Dismiss**, and **Edit**, which
opens the file the entry is in (not for a plugin's). Above the list,
**New automation** and **Open settings.json**. New automation opens an inline
form: name, message (a `/command` works), when (weekdays, every day, every
week on a day, at a time; every hour; every 5 to 30 minutes), where threads go
(Inbox, or the open project's local file) and, in a Git project, its own
worktree. `scheduleRule` in `@capsule/shared` builds the RRULE and the form
reads it back with `describeRRule` and the first run, counting an interval
from now as the scheduler does. `automationFromDraft`
validates it in the form and again in `Engine.createAutomation`, which writes
it on through `addAutomation`; nothing opens a file. Schedules the form does not
offer, and profiles, are written by hand: **Write one by hand** (collapsed)
holds the example. The card has no heading of its own; the page names it. The
empty state points at New automation; automations
waiting for trust are listed in an open expansion; **How automations run**
is collapsed. The palette has **Automations** and **Run automation <name>**.

In the sidebar, a thread an automation started shows `AutomationChip` under
its title: a clock and "Automation", with "Automation: <name>" on hover.
Until the desktop opens it, the row is bold with a dot.

On a paired device the line, the list and the marks are visible; the
switches, Run now, Dismiss, New automation and the status line fields are
disabled, since each is a write channel.


## Plugins

Settings → Plugins (under Code, after Automations) shows the panel
(`features/plugins/PluginsPanel.tsx`):
**Install from folder…**, **Install from zip…**, **Load folder for
development…** and **Validate plugin folder…**, a Git address field with
**Inspect**, then the installed list. Each row has the name, version, a
**dev** tag for a development folder, the author, an On/Off switch (off and
explained while the plugin has an error), the description, a "Needs …" line
for missing required options, and **What it adds** behind an expansion: the
plugin's problems, its contents, its options form with **Save options**,
**Let this plugin approve requests** (only for a plugin with a
PermissionRequest hook), **Open folder** and **Uninstall** (or **Remove**
for a development folder, which leaves the folder). The empty state shows a
minimal manifest.

The install screen (`PluginInstallDialog.tsx`) is also the Validate result.
It names the plugin, author and source (the path or address on one line,
the full text on hover), the description, "Update from x to y" when it
replaces one, the rights notice when anything in it runs, problems, and the
contents: hooks with event, matcher and command line; commands with a
"! runs shell" tag and each span; MCP servers with "starts a program" or
"URL" and the line; the status line; themes with appearance and backdrop;
profiles, styles and skills. A form for its options follows. The buttons
are Cancel and the install verb, or Close in Validate and when it has
errors. Closing discards the staged copy.

In Diagnostics' Customization card, Recent runs show a run's stderr through `MessageBody`, or
`DiffView` when `isUnifiedDiff` (`lib/run-output.ts`) says it is a patch. The palette has **Install plugin from folder**, **Install plugin from
zip**, **Validate plugin folder**, **Load plugin from folder
(development)**, **Turn on/off plugin <name>** and **Plugins**; the first four
open Settings → Plugins and start there (`plugin-intent.ts`).

On a paired device the list, contents and options are visible and every
button and switch is disabled, since each is a write channel. Safe mode
lists none.

## Recovery and keeping work

- **Ending terminals.** Reload, closing the window and Quit ask first when a shell is running a program
  (`busyTerminals`, `terminalsPrompt` and `confirmQuit` in `main/quit-prompt.ts`). `before-quit` learns the
  count asynchronously, then quits again. Windows cannot tell whether a shell is busy, so it never asks.
- **Dialogs cover the workspace.** While `modalOpen()` is true, global shortcuts and F6 do nothing behind it.
- **Drafts.** `KeptMap` (`lib/kept-map.ts`) keeps small drafts in window storage, oldest out first: commit
  messages by folder, and Review notes by conversation. Browser tabs are kept in memory by conversation.
- **Fresh diffs.** `fileRevision` in the workspace moves on after `git-updated`, `files-updated`, a refresh and
  window focus. Review and the open file read again when it does. A failed read keeps the last diff and says so.
  An edited file is never replaced; `FileSaveCoordinator.hurry` saves it when the window loses focus.
- **Git results.** `gitFailure()` is read right after an action returns false, so a form shows its own reason,
  not an older one. `commitPlan` returns `conflicts` for unmerged files, since Git refuses any commit then.
- **Ages.** `RelativeTime` shares one 30-second clock that stops while the window is hidden.
- **Dragged settings.** `useSettled` shows a colour or contrast at once and saves when the drag pauses.
