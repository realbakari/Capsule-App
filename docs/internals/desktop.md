# Desktop product spec

What the desktop app must keep doing, and why. It covers `apps/desktop`: the main
process and the React renderer. Update this file in the same change as the
interface. If the two disagree, fix one of them.

Paths that begin with `features/` or `lib/` are under
`apps/desktop/src/renderer/src/`, and paths that begin with `main/` are under
`apps/desktop/src/`.

**Contents**

- [Layout](#layout), [Look](#look), [Input and accessibility](#input-and-accessibility)
- [Window and startup](#window-and-startup), [Quitting](#quitting), [Updates](#updates)
- [Sidebar](#sidebar), [Search and find](#search-and-find), [Palette and shortcuts](#palette-and-shortcuts)
- [Transcript](#transcript), [Content in replies](#content-in-replies)
- [Composer](#composer), [Queue and drafts](#queue-and-drafts), [Context and attachments](#context-and-attachments)
- [Requests and permissions](#requests-and-permissions)
- [Going back, forking and moving a conversation](#going-back-forking-and-moving-a-conversation)
- [Triage and notices](#triage-and-notices), [Board](#board), [Best-of-N](#best-of-n), [Other kinds of conversation](#other-kinds-of-conversation)
- [Side panel](#side-panel): files, browser, simulator, terminal
- [Settings](#settings), [First run and agents](#first-run-and-agents), [Skills and customization](#skills-and-customization)
- [Channels](#channels), [Usage](#usage), [Menu bar](#menu-bar), [Other Mac apps](#other-mac-apps), [Paired devices](#paired-devices)
- [Limits and recovery](#limits-and-recovery), [Development](#development), [Not included](#not-included)

**Companion documents**

| Subject | Document |
| --- | --- |
| Diffs, commits, pull requests, worktrees, checkpoints, checks | [review.md](./review.md) |
| Agent processes, routes, presets, plan mode, goals | [harness.md](./harness.md) |
| Settings files, commands, rules, themes, plugins, automations | [config.md](./config.md) |
| The phone app | [mobile.md](./mobile.md) |
| Channels | [channels.md](./channels.md) |
| Browser access, share links, analytics | [web-access-and-analytics.md](./web-access-and-analytics.md) |
| Update delivery | [updating.md](./updating.md) |
| The public website | [site.md](./site.md) |

## Layout

```
┌ Sidebar ┐┌ Titlebar ─────────────────┐┌ Side panel (optional) ┐
│ Search  ││ Transcript, 46rem column  ││ Launcher, Files,      │
│ Threads ││ Composer                  ││ Review, Browser …     │
│         ││ Terminal dock (optional)  ││                       │
└─────────┘└───────────────────────────┘└───────────────────────┘
```

- **The titlebar is 52px and is the drag region.** Interactive controls must be
  no-drag children of it. A fixed sibling placed over it never gets the click.
- The titlebar holds the project, the conversation's name with its menu, and
  three controls: Details, Terminal and Panel. It has no app mark and no Stop.
  A connection button appears only while the Gateway is down, and never when
  agents run directly.
- **Details leads with the state of the work**, which opens Review, then lists facts.
  A name on the left and its value on the right read as one phrase ("Run Dev
  server"), without icons, and every value starts on one edge (`DetailRow.tsx`). A
  long path loses its beginning and keeps the folder's name. A row with nothing to
  say is left out.
- **The sidebar collapses by animating its width to 0**, never with
  `display: none`. It is `inert` while collapsed. It is 16rem wide, from 15 to 22.
- **The transcript is one centred column**, 46rem wide (`--chat-max`). The glass
  composer sits below it in the same column.
- **There is one side panel**, and it shows one thing at a time. It stays closed
  until someone opens it. It runs the
  full height beside `.workspace`, with its header in the titlebar's row.
- The panel is 340 to 1080px wide, 520 by default, and leaves the conversation at
  least 480. In a window of 1100px or less it floats over the conversation, so
  opening the terminal there closes it, and a terminal under it counts as hidden.
- A drag to resize belongs to one pointer. Release applies the last position, and
  a cancelled or lost pointer removes the listeners. Without that, a resize could
  continue with no button held.
- **Below 640px the sidebar is a drawer** (`lib/narrow.ts`, kept in step with the
  CSS). Its state there is never saved as the person's preference.
- At narrow widths the titlebar's controls shrink before the names do, and the
  composer's controls wrap in their own row.

Two CSS facts cause most layout faults here:

- The sidebar's `backdrop-filter` traps fixed children, so its menus are drawn
  in a portal. A menu over a live page drops its own `backdrop-filter`.
- Menus sit above dialogs (`--z-menu` over `--z-palette`), so a menu inside a dialog
  shows. A dialog opened from a popover would then sit under it, and closing the
  popover would unmount the dialog. The popover becomes `visibility: hidden` instead.

Windows uses its own caption buttons and snapping, with no inset for traffic
lights. Its shell is PowerShell over ConPTY. The installer is unsigned NSIS, and
WSL is not supported. Paths accept both separators for display, but attachment
checks always get the original path.

## Look

Colours, type, corners, control heights, layers and motion all come from
`packages/ui/src/tokens.css`.

- **Graphite `#1A1917` and off-white `#F8F7F4` are the defaults. No purple.** A
  saved palette that holds an older default moves to the new one
  (`RETIRED_DEFAULTS` in `packages/shared/src/appearance.ts`). A customised one
  stays.
- A translucent colour is `color-mix(in srgb, var(--text) N%, transparent)`, so
  one rule works in both themes. Fixed white or black is for areas that are always
  dark or always light, such as the simulator's screen.
- `--warn` holds bare HSL channels, valid only inside `hsl()`.
- **Never quiet text with opacity.** The three levels, `--text`, `--text-muted`
  and `--text-faint`, all reach 4.5:1 (`theme.test.ts`). Quieter than faint needs a
  lighter weight or a smaller size.
- Readable text is in rem and never under 11px (`--text-3xs`, .6875rem).
  Interface text is `--text-ui` and replies are `--text-message`, both .875rem.
- Icons are 12px in rows and chips, 14px in buttons and 16px in navigation.
- Differences between surfaces are small. No line is drawn under the titlebar.
  The transcript fades out under it instead.
- All popovers and menus share one rule at the top of `styles.css`, and a
  regression checks it across themes.
- Review keeps its scroll per scope, turn, pull request and commit (`reviewPlace`).
  One not seen before opens at the top.
- `menu-search.ts` decides what a branch menu's search finds. Every branch menu uses
  it, because Enter on no match creates a branch.
- `unchanged-lines.ts` brings in lines the patch leaves out, from the same diff read again
  with every line (`whole`). That works for staged, committed and saved versions of a file,
  not only the one on disk. Those lines take no notes: a note belongs to a line of the patch.
- `hunk-place.ts` words a hunk's heading (**Lines 20–22**, then the function Git
  found). Git's own `@@` line is only its tooltip. A hunk at the top of a file has
  no heading unless it has controls, and a file's `+0` or `−0` is left out.
- A switch that is off is an outline with a quiet knob. A blocked icon button
  fades, and its tooltip gives the reason.
- **What a fold opens on stays inside its box.** `.advanced > :not(summary)` gives every
  child the summary's own inset and the last one a bottom margin. A log that runs edge
  to edge opts out by name. Check a new fold open, not only closed.
- A checkbox, radio or slider has no outer margin of its own, so it lines up with the
  text above it. The chosen one in a group is the filled one, in both themes.
- Row actions that wait for the pointer take the place of the row's counts. They hold
  no empty space while hidden.
- `.file-diff` uses `overflow: clip`, because `hidden` stops its header from
  sticking.

`scripts/check-css-tokens.mjs` runs in `pnpm lint`. It fails on:

- a font size under 0.9rem or a radius of 4px or more written as a raw number
- a variable that nothing defines
- more raw colours than `scripts/css-colour-baseline.json` records. Run it with
  `--update` after removing some. It refuses to raise the count.

### Motion

- Overlays ease out from `--enter-scale` and never animate `all`. A dialog grows
  from the middle, and a popover from its trigger (`originToward`).
- **Menus and search palettes appear with no animation**, because people open
  them many times a day.
- **A change between light and dark happens in one frame.** `applyAppearance` marks the
  page `data-switching`, which stops every transition. Without it, controls that ease
  their colours stayed light for about 0.1 s on a dark page.
- Send has press feedback that does not scale under reduced motion. Every other
  movement stops too.
- `prefers-reduced-transparency` makes glass solid. Increase Contrast strengthens
  lines and quiet text.

### Words

- The interface says **agent**. "Harness" and "route" stay in the code.
- A confirmation that covers several things lists them (`ConfirmState.items`).
- An action that is unavailable says why, in its tooltip or its row.
- Fixtures and copy use original, generic examples.

## Input and accessibility

- **Escape closes only the top layer**, and focus returns to what opened it
  (`lib/focus-return.ts`). While `modalOpen()` is true, global shortcuts and F6 do
  nothing.
- **A held key is one press.** `ignoreHeldKeys` is installed in `main.tsx` before
  anything is drawn. It drops a repeated Enter or Escape, except in a terminal or the
  simulator screen, and except Enter in the text field it was pressed in. A
  field that picks from a list uses `picksWithEnter`, which also leaves Shift, `⌘` and
  IME confirmation alone.
  With nothing typed, Enter closes a searchable menu and keeps its value.
- F6 moves between regions (`lib/regions.ts`), the terminal on screen included. There
  `Ctrl+F6` sends F6 to the program instead.
- In a radio row, moving does not choose (`moveRadioFocus`), because choosing
  writes a setting.
- An Enter that confirms IME text never sends a message or saves a name (`saveOnEnter`).
- `TooltipLayer`, mounted once in `App`, styles every `title`. A control named only
  by its `title` keeps that name while the tip shows.
- `ThreadAnnouncer` is the one polite live region for a conversation. Its first
  snapshot is silent, so opening a conversation does not read it all out. It has no
  `role="status"`, which would announce twice. **Read replies to a screen reader** adds
  the finished reply, up to 900 characters. It is off by default.
- When an action takes a sidebar row away, focus goes to the row now in its place.
- Text direction is set per block with `dir`. Code is always left to right.

## Window and startup

- **The window opens before the engine starts and before the login shell is
  read.** Every `handle` call waits on one start promise.
- `retryStartup` is registered with plain `ipcMain.handle`. Anything behind the
  failed promise would only repeat the failure.
- Channels marked `withoutWorkspace` (updates and diagnostics) answer without an
  engine, so a broken profile can still be reported or updated.
- **A pending database migration first runs `VACUUM INTO
  capsule.sqlite.before-update`.** An open file is never copied.
- The main window runs with `sandbox: true`. Its preload cannot import Node, so the
  home folder arrives through `additionalArguments`.
- **A failed start shows the error and a retry, never an empty sidebar**, which
  would look like lost work. Saved ids are hints, checked against what exists.
- Runs and requests left open by the last quit are cancelled at startup. Their
  callbacks are gone, and one left behind would block the next message or an update.
- The process that holds the profile lock owns startup. Links wait until it is
  ready.
- View, Reload ignores the cache. The preload shows a Reload button after 8
  seconds without a page. A crashed page reloads once, and asks if it crashes again
  within 60 seconds.
- Zoom runs from 80 to 150 percent (`ZOOM_STEPS`). macOS draws traffic lights at a
  fixed size, so main moves them and the renderer divides their inset by
  `--window-zoom`. Points sent to a native menu go through `popupPoint`.
- `⌘W` sends a cancelable `capsule:close-tab` to the page. Main closes the window
  only when nothing took the event, or after one second without an answer.
- On macOS, closing the window keeps work running. The reference to the window is
  released on `closed`.

## Quitting

- Quit, Reload and closing the window ask first when turns or busy terminals would
  end (`main/quit-prompt.ts`). Windows cannot tell whether a terminal is busy, so it
  does not ask about those.
- A question from main always sits on a window, and quitting opens one for it. The
  synchronous dialog, and on macOS any dialog without a window, freezes main and with
  it every agent for as long as nobody answers.
- Cleanup has 12 seconds and refuses new IPC while it runs. The final quit comes
  from a later task, because macOS records a second quit inside `before-quit` as
  cancelled. The process exits 5 seconds later if it is still alive. SIGTERM takes
  the same path.
- **A Gateway that Capsule did not start is left running.**

## Updates

Delivery is in [updating.md](./updating.md). The interface keeps these rules:

- **Main owns the checks**, every 6 hours, or 15 minutes after a failure, and on waking
  when one is overdue. With an update ready, a check is silent and replaces it only with
  a newer one. If the downloaded file has gone, the download is offered again.
- **One press on Restart is the yes.** It never needs a second one: it restarts, or
  waits for turns, checks and writes and says what for. Pressing again offers
  Restart now, Don't restart or Keep waiting, and never takes the first press back.
  It asks only about a program in a terminal or a file that could not be saved.
- `update-install.json` tells the next launch that an update did not apply.
- `UpdateButton` appears only when there is something to decide. It is hidden on
  paired devices, where it would act on someone else's computer.
- A development build reports `development` and offers nothing. Versions come from
  `app.getVersion()`, and the root and desktop package versions must match.

## Sidebar

Recent is the default grouping. Requests that wait for the person come first, then
other conversations, one line each, with pinned ones at the top. The person can
group by recent, project, status or tag.

- **The waiting tray only tells.** The answer is given on the card in the
  conversation, where the whole request can be read. Opening a request keeps its
  row in full, so the list does not move under the pointer.
- **Files dropped on a row join that conversation's draft.** It opens first,
  because attaching always goes to the open conversation. `useFolderDrop` holds
  the files until then. Folders become projects wherever they land.
- **Conversations sort by `threadActivityAt`**, the latest run. `updatedAt` also
  moves on a rename or a setting, so it would reorder the list for no work.
- **A conversation that is working or waiting is never on a shelf** (Snoozed or
  Settled).
- Rows show names, never paths.
- A finished turn is "ready for review", not verified. Unread is a separate state.
- What a row hides on hover is also in its preview and its `aria-description`.
- A collapsed project shows the most urgent state inside it: a request, then work, then
  a failure.
- `publishSidebarOrder` publishes the order as drawn. `⌃Tab` and `⌘1` to `⌘9` walk
  that order, so a shortcut always matches the screen.
- New conversation reuses a blank one (`blankConversation`), except one whose
  worktree is more than a day old.
- **One list of actions, `features/triage/session-actions.ts`**, feeds the row, its
  menu, the titlebar and the palette. Add an action there.
- **A row being renamed stays in its section.** `holdThread` keeps the session and run
  it had when the rename began, so a finished turn or a request does not draw the field
  again. If the conversation is archived or deleted, the rename ends without saving.
- `renameSession` never rejects. An empty title or a failed write becomes a notice and
  the old title stays.
- Back and Forward walk the last 50 places. A place is a project, a conversation and a
  view, so Back from Settings returns to the conversation under it. Moving through the
  history adds nothing to it.
- The Projects shelf in Recent keeps every project's menu within reach, even one with no
  conversations.
- Selecting several is for the desktop only. An action covers only rows on screen,
  and has one Undo.
- Archive and Unpin have Undo. An archived conversation is read only
  (`ArchivedBar`). Archiving old ones skips any that are unread.
- A second click opens rename only on the row that was already open.
- A repository is cloned with `git clone --progress -- <url> <dest>` and no shell.
  The project is added only when it succeeds.
  `cancelClone` ends that clone's own process group. A folder left behind is named and
  never deleted.

## Search and find

- **Sidebar search** covers names and messages, 150 ms after typing stops. It folds
  case and accents (`foldText`). It leaves archived conversations out and says so. The
  palette asks for their messages too and lists them last.
- Message search uses a trigram index that only narrows
  (`packages/database/src/message-search.ts`). `searchMessages` still reads each
  candidate. **A change to what `foldText` folds needs a migration that fills the
  index again.** Until older messages are indexed, a search reads them all.
- Arrow keys move a highlight while focus stays in the field, and a live region
  names the result.
- **Search in files** needs two characters and lists 60 matches, three per file.
  It reads four files at a time and skips those over 400 KB. **Show more** asks
  again with a higher `limit` or the file named in `whole`, and a changed query
  starts short again. A pattern runs in its own context with a 250 ms limit per
  file (`search.ts`), since it runs on the main process's thread.
- **Go to file opens on Return, and ⌘Return or ⌘click mentions.** Names match by
  substring first. Letters in order, such as `fpv`, rank below every real match. The
  numbers in `app.ts:3:14` are read as a place only when no file is named that way.
  Menus that mention a file leave those out, so the line someone typed stays.
- **Find** (`⌘F`) goes to the pane that has focus (`usePaneFind`). It uses the CSS
  Highlight API, because rewriting the DOM would break React and selection.
- Find in a file begins at the top of what is on screen, or at a draft's cursor. While
  its match is in view, typing on stays at that match.
- A long file is drawn 200 lines at a time, and a part not drawn yet has a guessed
  height. Its lines measure outside it, so its own box says where it is. A jump to a
  line or match (`centerInFile`) repeats until the parts around it have their real
  height, and gives way when the reader scrolls.
- Find covers only messages that are loaded, and says so. `thread-find.ts` walks
  the same tokens as `MarkdownBody`, and a parity test holds them together.
- Review searches the parsed diff, because most of it is not on the page. Ten files are
  drawn at first and ten more each time the end comes near, which `MoreFiles` watches.
- Find holds the chosen match, not its number, since older messages can load in front.
- Changed words come from `changedWords` in `packages/shared/src/diff-words.ts`, for
  the lines the side-by-side view pairs. They get a bar, not a stronger fill: a fill
  that shows takes comments below readable contrast in some themes.
- Review's folds, page and layout, and a pull request's tab, live in `useKeptState`:
  memory for this window, because the panel unmounts the tool it is not showing.
- Review's foot is the message, then one row of actions. It is always over the code, so
  a new action joins that row.
- Late answers are dropped, and a search that failed never looks like one that found
  nothing.

## Palette and shortcuts

- A palette match starts at the beginning of a word. A match in keywords ranks
  below one in the label. An unavailable command appears only after typing, with
  its reason. `>` lists commands only.
- Add a command with its keybinding id, so its shortcut label comes from the
  keymap. Never write a shortcut into copy.
- A shortcut for a composer control presses the control itself
  (`lib/composer-controls.ts`), so it behaves the same on every route. When the control
  is missing or disabled, a notice says so.
- Defaults are in `packages/shared/src/keymap-defaults.ts`, and files are covered
  in [config.md](./config.md#key-bindings).
- `cmd` means Command on macOS and Control elsewhere.
- Option chords read `event.code` only on macOS. Elsewhere, Control with Alt is
  AltGr, which types characters.
- **Renderer commands are not in the app menu.** macOS registers every menu
  accelerator, so the menu would take the key first.
- A key sequence waits 1.5 seconds. Outside macOS, Control chords in a terminal go
  to the shell (`reachesShell`).

## Transcript

A turn is the prompt, one fold holding the work, and the last reply.

- **Every prompt and every final answer stays visible**, however old the turn is.
  Only the work between them folds. An answer that only a line such as "Done."
  follows is still the answer (`answerBeforeSignOff`, and the same rule on iPhone).
- `TurnStatusLine` shows what the agent is doing. A waiting request replaces it.
- **A missing completion is never shown as success.** `summarizeToolRun` labels a
  run of tools and counts failures.
- Files changed by a shell command are not credited to it, because agents do not report
  them. Chat text and approval prompts never count as edits, and a read of a changed
  file stays a read.
- **What an agent says is not a run's outcome.** Words about an error do not fail a run.
  Only lifecycle events do, on both routes.
- A decision note is drawn only from the engine's own `approval.resolved`, which carries
  `data.decision`. A runtime's frame of the same type is ignored.
- **Verified needs a passing check for that run.** See
  [Turn verification](./review.md#turn-verification).
- `RunEventLog` appears only for failed or blocked turns.
- **A failure is told once.** The turn owns the error, and a matching notice at the
  top is dropped. A dismissal is keyed by conversation, run and error, so a later
  failure still shows.
- Control commands and their acknowledgements never appear as messages.
- The suggested next message is never sent by itself. `useNextStep` uses Claude's own
  prediction when the direct route reported one, else Capsule's rule, which uses no
  model. The prediction is kept as a `suggestion` event on the run it follows, so it
  survives a reload.
- **An opened step is one card**, with a labelled part for what it was given and
  one for what it gave back, each with its own Copy. Nothing in it scrolls. A long
  part shows its start, or its end when the step failed, and **Show all** opens the
  rest in place. Lines that were not kept are counted where they are missing.
- Capsule's own tools are named by what they did ("Opened localhost:3000"), never
  by their server and tool names. `own-tools.ts` holds the words.
- "Nothing here yet" appears only after a read succeeded. A refresh keeps the messages
  already on screen, and a failed read says so.
- What a reader opened stays open when its turn leaves the view and returns
  (`useOpened`).
- A message animates in once, when it arrives after the conversation loaded.
- The warning about a pasted key never repeats the key and never blocks sending.
- Read aloud uses voices on this computer only. Leaving the conversation also drops
  a reading that was asked for and is still waiting for the whole reply. The first press
  after launch waits up to two seconds for the voices to be listed, and can be stopped.

### Scrolling

`VirtualTurns` draws what is near the viewport.

- The first and last turns are always mounted.
- **Following is decided at the moment of a scroll**, through the `following` ref.
  Only scrolling up leaves the end. A row that grew between a scroll and the next
  render used to pull the reader back.
- A sent message rises to 48px from the top (`TURN_TOP`), with space below it
  (`.thread-end-space`). The space goes once the turn has a reply or stops. Opening a
  conversation with a running turn does not move it.
- Opening or closing a fold holds its place in one handler (`onDisclosure`).
  Components must not add scroll code of their own, because two corrections fight. The
  hold ends when the reader scrolls, touches or types.
- Rows are keyed by conversation and by stable ids, so an old position cannot move a
  different conversation. Loading older messages keeps the line being read in place.
- A page of messages begins at the prompt that opened its first turn (`fromTurnStart`).
  A page cut inside a turn would change that turn's height once the rest arrived.
- While a reply streams, `streamingBlocks` holds back a last line that is only a list,
  heading or quote marker, and a table header with no divider yet, since each would be
  drawn as something else a moment later.
- When paging back drops newer rows, live replies stay in storage until **Latest**, which
  replaces the window only after its read succeeds.
- Long jumps use the scripted `glideScroll`. A native smooth scroll cannot be
  cancelled when the person takes over.

### Limits

| What | Limit |
| --- | --- |
| Messages held for display | 300, or 4 MiB |
| Text of one long message before it is cut | 65,536 characters |
| Live events | 1,000, or 2 MB |
| Events per page, runs per page | 200, 100 |
| Streaming updates | One batch per 50 ms or 128 frames |
| Saved diff preview in a turn | 48,000 characters, 84 lines, 600 per line |
| Title from the first prompt | 72 code points |

## Content in replies

Everything an agent writes is untrusted.

- **Images from the web never load**, because a request tells the server that the
  reply was read. Local images go through `messageImage`, which reads up to
  20 MiB and draws a 320 by 180 thumbnail. A picture attached to a message waits at
  most three seconds for its thumbnail, then attaches without one.
- **Raw HTML is never injected.** Mermaid runs in strict mode and KaTeX with
  `trust: false`.
- **An HTML preview is a sandboxed `srcdoc` frame with `default-src 'none'`.** It
  does not use the built-in browser, which has the person's sign-ins and network access.
  **Run scripts** adds `allow-scripts` and nothing else, so the page still has no network,
  no preload and an origin of its own.
- Markdown nested more than 24 levels deep shows as source.
- **Copying gives the text as it was written**, with lists, links, tables and
  fences (`reply-selection.ts`). Emphasis marks are left out.
- **A reply is shown while it is written.** Main sends `capsule:reply` with the text
  so far, the renderer keeps it outside React state (`reply-progress.ts`), and only
  the last Markdown block is drawn again. The stored message replaces it.
- **Nothing that appears on hover lies over the transcript.** An answer and a prompt keep
  a row of their own for the time and buttons. A note on the way to the answer has work
  right under it, so it has one button, in the page margin.
- **Words and the work between them keep one distance**, `--turn-gap`, the same above a
  row as below it. Steps with nothing said between them, and the steps of an opened
  group, sit closer, so they read as one list.
- **Everything between two messages is one line**, folded while the agent works and
  after (`turn-timeline.ts`, `InlineActivity`). Thoughts are in it and do not split it. It
  says what was done and whether anything failed. A request, a question and a blocked step
  never fold. A line the person opened stays open while steps arrive. A search that finds
  nothing exits 1 and has not failed.
- **What an agent read of its channel is drawn as people and messages**
  (`readChannelAnswer`, `ChannelAnswerCard`), with each agent's mark and state. The tools
  answer agents in JSON, and an answer that was cut shows only its whole rows.
- **A command's row starts at what the command does** (`commandTitle`). The shell wrapper
  and a leading `cd`, `export` or `set` are left out, and a command substitution never is.
  The opened row has the whole command, and an approval never uses this title.
- **The plan is in the conversation**, over the live line while the turn works and under
  its prompt afterwards. A plan over eight steps shows the part being worked on, and one
  that was carried out starts closed. The composer does not repeat it.
- **Show earlier steps** loads the activity of a long turn a page at a time. Until all
  of it is here, a count says "at least".
- Code in a reply is highlighted up to 20,000 characters and in the file view up to
  400,000, long files when the window is idle. The language is never guessed.
  Diagrams and formulas are drawn once, when their fence closes.
- A block whose first line names a file shows that name in place of the language
  (`fence-file.ts`), and a copy keeps the line as it was written.
- Inline math needs a `$` with no space after it, so prices and shell variables stay text.
- Inline code becomes a file link only when it ends in a known file extension. Branch
  names and `owner/repo` pairs stay code. A double-click selects the whole snippet.
- **Run in terminal types a command and never presses Return.** It is offered on
  the desktop for a shell block of one line and up to 1,000 characters
  (`terminalCommandFrom`).
- `readChartSpec` accepts 64 KB, 6 series (3 for scatter), 60 bars and 500 points.
  Bars start at zero, and a missing value breaks a line. Colours follow series order,
  never rank, and some are under 3:1, which is why the values are also printed or listed.
  A series named for an outcome (Passed, Failed, Skipped) takes that outcome's colour.
- An `options` fence (`readOptions`) is plain lines, not JSON, so it is drawn while it
  is written and still reads well where nothing draws it. **Choosing an option never
  sends.** A read-only viewer sees the options without the buttons.
- A mockup is 120 to 640px tall and has no scripts. Its links lose their address, since
  the window refuses the navigation and would leave a blank frame.

## Composer

The row under the text holds the agent and model picker, with Plan beside it while
the next turn is a plan. The row under the composer holds the workspace and, at its
end, permissions.

- **No box inside the box.** What the composer has to say is a `composer-note`: a
  line in `composer-notes`, above the message, with one divider under them all. It
  has no fill or frame, its actions are words, and a dot marks a warning or an error.
  Queued messages, files and skills sit on the same surface. Only pictures, Send and
  Stop have a shape of their own.
- **There is one primary button** (`composerPrimaryAction`): Send, then Queue or
  Steer while a turn runs and there is text, then Stop when the composer is empty.
  A draft that starts with `!` makes it Run command.
- **Quotes are drawn above the text, never as `>` lines in it.** The draft stays one
  string: `splitQuotes` reads its head, `Quotes` draws it and the field edits the rest, so
  saving, queueing and recalling need nothing extra. The agent gets the Markdown. ⌫ at
  the start of the text removes the last quote, and ⌘Z right after puts it back.
- Send and Stop share a place, so the button ignores the pointer for 500 ms after it
  changes. A double click must not stop a turn that just began.
- **Escape closes the stash, the menu and a queued edit, in that order, then stops
  the turn.** Stop waits 600 ms after an Escape that closed something else, and
  ignores a held key.
- **`PermissionsMenu` keeps one place**, before and after the first message. It
  reads stronger when a started conversation differs from the default. It is
  absent while several agents are picked, since each keeps its own.
- The agent's own permission mode is a row inside that menu. It is hidden when the
  approval choice already sets the mode, because two controls would disagree.
- **Models are listed only as the agent reports them.** There is no built-in list
  to go stale. Effort is in the picker, and only on direct routes. A model that reports a faster
  speed offers it under the effort with its cost, and the closed picker names it
  while it is on.
- **A started conversation cannot change its agent.** A new agent means a new
  conversation or a handoff.
- The workspace menu offers **Current checkout**, **Worktree** and
  **Change folder…** before the first message. After it, the row shows the branch
  and the number of changed files, and opens Review.
- Plan shows only while it is on, because Act is the unmarked default. `⇧Tab` and
  `/plan` switch it. The rules are in [Plan mode](./harness.md#plan-mode).
- **Readiness is checked before an agent starts.** `AgentSetupNotice` types a sign-in
  command and never runs it.
- The context meter warns at 75 percent and turns critical at 90. It uses numbers
  the selected agent reported, so it is hidden after a switch until the new agent
  reports its own. An imported conversation starts with the size
  [its log ended on](./harness.md#imported-sessions-per-route).
- **Compact works before a saved Claude or Codex session is running.** Both keep
  `/compact` in every session, and sending it reopens the session
  (`compactCommandFor`). Any other command waits until the agent has listed it.
- The `/` menu lists the commands of a running agent on this computer, on every
  direct protocol. It leaves them out while another agent is picked, because the
  next message would go to that one.
- On a touch keyboard Return adds a line, and the button sends.
- `/` leaves a path alone, and `$` leaves money alone: `$5`, `$10-$20`, `$3/1M`, `$5/mo`.
- `/` and `$` draw the best 40 skills that match. Typing more finds the rest.
- Text that Capsule inserts goes through `editDraft`, which uses `execCommand`.
  Setting the value would empty the field's undo history.

Dictation runs on this computer only, with no fallback to a service. It stops after
five minutes or 8,000 characters, and when the computer sleeps. One capture runs at a
time. Its helper is a packaged Swift binary, so only a full build includes it.

- `DictationRow` covers the composer's controls instead of adding a bar, so the message
  does not move when dictation starts. **Done** sits where **Send** was, and Stop stays.
- The shortcut dictates into the message, unless the focused field is marked
  `data-dictates`, as the side chat's is.
- The loudness is a ref that `VoiceTrace` reads as it draws. As state it rendered the whole
  composer eight times a second.
- `followVoice` measures against the speaker's recent peak, so a quiet voice still shows.
- The helper uses `DictationTranscriber` (macOS 26) when the system language has its model,
  and `SFSpeechRecognizer` otherwise, which can drop what came before a pause. The newer
  one is compiled in only with a macOS 26 SDK, so releases are built on `macos-26`.
- The helper gets names as its first line of input: those in the conversation (`namesIn`),
  then up to 1,000 file names. The recognizer ignores names that come after the first
  sound it reads, so the audio waits for them, 500 ms at most. Files are sent with their
  extension: a bare `FirstRun` turned "the first run" into code.
- A recognizer that breaks partway keeps what it heard. Cancelling after five seconds
  offers **Put back**. Ending waits 300 ms, so the last word is not cut.
- The microphone starts on press, not click. Letting go after 600 ms finishes, and a
  shorter press keeps listening. With reduced motion the trace is a still level meter.

## Queue and drafts

By default a message sent during a turn steers it (`followUpBehavior`). It is queued
instead when it carries files or a skill, or when the route refuses to steer. **The
engine owns the queue** (`FollowUpService`), so it runs with the window closed.

- A person can add up to 20 per conversation. What the agent never read comes back
  whatever the count, so nothing is lost. The next one
  goes as soon as a run ends.
- **A run that was stopped, failed or blocked holds the queue, and only a person
  releases it.** Automations, channels and hooks send as `automatic` and never lift
  the hold. A follow-up written for a success may be wrong after a failure.
- A message being sent is kept under `followups-sending:<id>`. The transaction that
  records its run removes that key, so quitting neither loses it nor sends it twice.
- A send refused before its turn is recorded returns to the front and retries every
  30 seconds, up to five times.
- A paired control device can tidy the queue. It cannot rewrite a queued message
  that carries this computer's files.
- A send, steer or retry acts once, however often it is pressed.

**Text a person wrote is never replaced silently.** When something else must take its
place, it goes to the Stash, which holds 20, and the composer says so. A failed send
keeps the draft and its attachments.

- The text being typed lives in `DraftContext`, apart from the workspace, so a keystroke
  does not draw the conversation again.
- Drafts are saved every 300 ms and flushed on quit. They are kept per project and
  conversation, up to 32 drafts or 8 MiB for recovery. Deleting a conversation
  deletes its draft, and archiving keeps it.
- A send clears only the revision it sent, so text typed meanwhile stays.
- A first message selects its conversation as soon as `createSession` returns.
  Later, and the first events of the turn would be missed.

## Context and attachments

`CONTEXT_SOURCES` in `packages/shared/src/composer-context.ts` is the one list of
what can be attached besides files. Every source becomes a bounded Markdown document
of up to 200 KB, saved as an ordinary attachment.

- Up to 8 files, 50 MB each. Direct routes accept less, as
  [Attachments](./harness.md#attachments) says. A PNG may be 25 MB.
- Pasted text from 32 KiB to 2 MiB becomes a file.
- Attachments are deleted with the last conversation that uses them. **They are not
  swept at startup**, because a draft may still need one.
- **`@url` reaches public addresses only.** The address is checked in the same
  lookup the request uses, so a name cannot change between the check and the
  request. It allows http and https with no credentials, 10 seconds, 1 MB and three
  redirects. Loopback works only when the person typed it.
- `!` runs a command for up to 60 seconds, and diagnostics for 180. Both keep the
  last 64 KB. A strict sandbox refuses them. They are writes, for the desktop only.
- Send waits while a source is still being read, and names it. Send pressed while a file
  is still being added goes when the file is ready. It is dropped when the text changes,
  the conversation is left or the file is refused.

## Requests and permissions

`ApprovalCards` shows requests at the end of the transcript, in the order they
arrived. Rules, presets and hooks are in [config.md](./config.md#permission-rules-and-hooks)
and [harness.md](./harness.md#approval-presets).

- **A request belongs to one conversation.** `requestsFor` matches `sessionId`.
  There is no separate list of requests.
- **A new card ignores presses for 600 ms** (`useArrivalGuard`), so a click meant for
  something else cannot approve it. Each card starts its own wait.
- After an answer, focus goes to the next card and not to its button, for the same
  reason.
- **A command that takes files away says how many** (`reachText`). `commandLoss` in
  `shared` reads the command and gives nothing unless all of it is certain.
  `commandReach` in `filesystem` counts inside the project for at most a second,
  with only `git status`, `git diff` and `git clean -n`. The card asks for it over
  `approvalReach` and never waits. The count moves the buttons when it arrives, so
  it starts the 600 ms again. The Gateway route has none, because its files can be
  on another computer.
- **What would happen is laid out to be read.** `commandRows` puts each step of a
  command on its own row and leaves out only spacing. The row `requestRisks` warns
  about is the only one tinted. A proposed change is shown as its lines
  (`changesAsText`), never as the data the agent sent. The sidebar shows the row to
  look twice at, and how many more there are.
- **`requestRisks` only warns. No copy may call a request safe.** The phone app has
  the same list.
- Control characters and bidirectional marks are made visible, so a command cannot
  look like another. A notice that text was cut stays outside the fold.
- **Allow for this conversation** keeps rules, not a yes to everything. On a direct route the
  engine holds what `rulesForRequest` suggests for that one session, in memory, and gives it to
  `rulingFor` with the person's own rules. It answers what already waits and is covered. Rules
  that deny or ask, and what only the person may answer, still come first. Changing the
  approval setting drops it. It is offered only where the next such request would then pass.
- Saving an always-allow rule happens before the one-time answer. If the answer then
  fails, the card says that the rule was saved. This is on the desktop only.
- Files given in answer to a question allow reading exactly those files.
- Secret answers are hidden, and no answer is copied into the transcript.
- `capsule://approvals` opens the conversation that has waited longest.
- A read-only device sees the request with no controls.

## Going back, forking and moving a conversation

Storage and refusals are in [Restore and redo](./review.md#restore-and-redo). What
each route resumes is in
[Forks and restores per route](./harness.md#forks-and-restores-per-route).

- Restore offers files, the conversation or both, and leaves a **Redo** until the
  next turn.
- A fork copies the messages with new ids and its own refs, and keeps their times.
- A conversation replayed to a new agent is cut to 48,000 characters. It keeps
  the first request, the last one a person wrote and as many of the newest
  messages as fit. A prompt Capsule or a hook wrote has the kind `automatic`; a
  queued one that a person typed does not. A message over
  8,000 characters (24,000 for the newest) keeps its start and end. The run's
  activity says how many messages were carried.
- The Gateway sends each reply twice, so a repeated text in one turn is saved
  once. A direct agent's messages are all saved, repeats included.
- Listing sessions to import is a write channel, because it shows prompts that are
  not in Capsule yet.
- **A conversation carried to another computer is a file** (`conversation-file.ts`
  and `carried-work.ts`): gzipped JSON with the messages, the files sent with
  them and a Git bundle of what no remote is known to have. There is no account or
  server between two computers to keep it on. The runs stay behind, because their
  checkpoints are refs in the other repository.
  - Opening one is treated as opening a stranger's work: it takes no permission,
    path or id from the file, runs no hook, and copies none of the person's private
    files into the worktree. At most 200 MB goes in.
  - Both channels open a file dialog, so they are never offered to a paired device.
  - Opening the same file twice leads to the same conversation, by the id in
    `origin`.
- A handoff links the two conversations through their `origin`.
- **An export names attachments and never includes their contents or paths.** Tool
  activity and changed files are left out until the person ticks them.

## Triage and notices

`ThreadTriage` in core is the only writer of settled, snoozed and read marks. It
never moves `updatedAt`.

- **Settled** means dealt with, and **archived** means put away. A new turn clears
  both settled and snoozed. A snooze lasts up to one year.
- Unread means a turn finished after `lastViewedAt`.
- `setSessionTags` is the only writer of tags.

**One table decides every notice**, `noticeChannels` in
`packages/shared/src/notices.ts`. Main draws the desktop half and the renderer the
toast half. Both use the same table, so no event is announced twice.

- The conversation on screen gets nothing. Another one gets a toast while Capsule
  has focus, or a desktop notification when it does not.
- A snoozed or settled conversation announces only a decision it needs.
- Stopping a turn announces nothing.
- Desktop notifications within 900 ms become one (`BURST_MS`).
- One finished or failed conversation can be answered from its notification. The text
  joins the follow-up queue, which is on disk before anything is sent. If the queue
  refuses it, it goes to the clipboard. Text typed on a locked computer is held, and
  only a release from the queue lets it go: a later message does not.
  Quitting clears the notifications, since a later answer would reach nobody.
- No notification preset is stored. The select shows whichever preset the switches
  match.

Toasts:

- At most three show. When full, the one with the least at stake goes first, and one
  with an Undo stays longest. The same key updates a toast in place.
- An agent's message in a channel is a toast with `from`: a bubble beside the agent's
  mark. All of it is one button. It lasts 8 seconds, or 15 if it asks the person.
- They last 5 seconds, 8 for an error and 10 with an Undo. The timer runs only while
  the window is focused and visible and nobody is pointing at them.
- After 8 seconds a slow request is named by what the person waits on, never by a
  method. Reads that Capsule makes on its own are not watched. A failed one keeps
  the last good state.

Continuing a turn after a restart is off by default, because it spends a turn. It
applies to direct conversations on this computer that are less than a day old.
`detectUsageLimit` finds a usage limit. Automatic resume tries once per run and
stops after three.

## Board

The board (`features/board/`) is a view over conversations and stores nothing of its
own.

- A draft card is a conversation with `pendingStart`. Done is `doneAt`. Only
  `updateSessionBoard` and `updateSessionTriage` write them, so a turn saving an
  older copy cannot undo a done mark.
- **Finishing a run never starts the next card.** Only Mark done or Settle does. An
  agent that says it finished has not been reviewed.
- A start that is refused puts the prompt back and stops automatic starting until
  someone presses Start.
- Links that would make a loop are refused. A card whose links are all deleted waits
  for a person.
- A finished card shows **Mark done** on hover or focus, and always on a touch screen.
- **An empty column is narrow**, so the ones with cards fit. A board with no cards
  keeps equal columns.
- **Cards cannot be dragged between columns.** The column follows the
  conversation's state, so a drag would have nothing to change.
- **A card an agent makes is a draft**, unless `agentTaskAutoStart` lists the
  project. An agent can start only cards it made. See
  [Task tools](./harness.md#task-tools).
- The channels are writes, so paired devices see the board without controls.

## Best-of-N

One prompt runs on two to four agents, each in its own worktree
(`features/best-of-n/`). It needs a Git project and a new conversation, on the
desktop.

- Each candidate is an ordinary conversation with a `groupId`. A fork of one is not a
  candidate. Candidates are not offered on the board.
- The Compare panel appears only for a conversation with a `groupId`.
- **A winner is recorded only if something landed.** Undoing the apply clears it.
- **Set aside** archives the others and saves their worktrees before removing them.
  It is refused while one is working.
- The table `run_ratings` is no longer used.

**Run on…** also starts a team (`features/teams/`), which needs no Git project. The
Team panel holds the roster, the board and a field. A turn started by the board is
labelled **From the team**, or with its channel's name, because the person did not write it.

A review conversation (`origin.kind === "review"`) ends with **Send findings to…** in
place of **Act on this plan**, so a reviewer is never asked to make the change itself.

## Other kinds of conversation

- **Side chat.** One per conversation, in memory, ended with its parent.
  **It always has strict permissions** and drops any setting that names a mode or
  sandbox, so full access never carries over. It is left out of lists, runs and
  search. `phoneApprovals` keeps its requests off phones, which have no side chats.
- **Temporary conversation.** `TemporaryThreads` keeps it in an in-memory database,
  and nothing reaches the file. It runs on this computer with no checkpoints, and
  cannot be forked until it is kept.
- **Paused conversation.** See [Pausing a worktree](./review.md#pausing-a-worktree).

## Side panel

`features/shell/surfaces.ts` lists what the panel can show, with one key each:
Review `r`, Browser `b`, Simulator `m`, Files `f`, Side chat `s`, Agents `a`,
Compare `c` and Team `t`. Agents and Compare open from their conversation and are not
in the launcher's list. Team is offered only to a conversation on one. One that cannot open is disabled with its reason, and one that does not
apply is left out. The workspace's `inspectorTab` is the only record of what is open.

The launcher (`PanelLauncher.tsx`) is a contents page and not a menu of icons. Each entry
says what is in the panel now (`surfaceFact`), from state the workspace already holds, so
opening the launcher reads nothing. With nothing in it, the entry says what it is for. The
key is a letter of the panel's own name, underlined there, so a new panel's key must be in
its label.

**There is no command runner.** No channel exposes a general shell.

### Files

- **Path checks use the canonical path and do not follow links out of the
  folder.** This is not an operating system sandbox.
- **A save that finds a newer file on disk fails and says so.** Writes are atomic,
  and keep permission bits and line endings.
- A file with unsaved edits is never replaced by the copy on disk. Up to 32 edited
  files or 16 MiB are kept, in memory only.
- An editor belongs to one project, folder and path from the moment it opens. A late
  read or save cannot reach a different file.
- A failed save is not tried again by moving away. Retry and Overwrite are separate
  choices.
- Reads check type and size on the open file, not on its path. A coding agent's own file
  access is not limited by any of this.
- Only `.git` and `.DS_Store` are hidden. Files that Git ignores are dimmed.
- The tree checks open folders every 5 seconds, which is why Expand all stops at 200. A
  folder that could not be read is not shown as empty.
- Folders open in place. There is no step into a folder and back.
- The tree is one Tab stop, and arrow keys walk its rows. Below 480px of panel width it
  takes the full width.
- Text is read whole up to 1 MB. Above that the first 1 MB shows, and the file cannot be
  edited.
- The reading position is kept per conversation, file and view (`kept-scroll.ts`). A line
  that was asked for wins over it.
- **PDF, sound and video files are streamed, never read whole.** Main hands the window a
  random address on `capsule-media://` for one file, checks the path again on each request
  and answers ranges, which seeking needs. A PDF opens in its own page and partition with
  no preload, no permissions and no navigation. Paired devices get neither.
- **A previewed Markdown file reads its own paths** (`document-links.ts`): beside the
  document, or from the project for a leading slash. Images go through `previewFile`, only
  from inside the folder. A link opens as a full path, so it is never swapped for a file of
  the same name elsewhere, and one outside the conversation's folders is refused with a
  notice. Inline code is not a link there.
- `CodeLines` keeps line numbers out of the text, so selections, copies and offsets match
  the file.
- **Follow agent** is off by default and pauses for the turn when the person navigates. It
  depends on the agent reporting tool locations.
- Text dropped into the app reaches main as text and never as a path.

### Browser

The built-in browser opens pages from the internet, so it is kept apart from the
app.

- It uses its own partition, `persist:capsule-browser`. The preload is removed, there
  is no Node, and only http and https load.
- A focused page takes the keyboard, so main hands `⌘F` and `⌘L` to the panel's find
  bar and address, and keeps `⌘R` for the page. Commands marked `overPage` in
  `keymap-defaults.ts` go to the window, in whatever keys the person gave them. The rest
  stay with the page, because websites use the same keys: `⌘B` is bold in an editor.
- Downloads are blocked. A visible page may write text to the clipboard and go full
  screen, which fills the panel (`browser-security.ts`). Everything else is refused,
  and the person is told. A background page is given nothing, so an agent cannot
  replace the clipboard.
- **Only a person can accept a certificate** (`browser-certificates.ts`), for one address on
  this computer and one exact certificate, until Capsule quits. `wss` is covered too.
- A project action's page waits up to a minute for a server that refuses the connection
  (`awaited-server.ts`). No other page is asked for again.
- Local servers are read while an empty tab shows. Each listener is asked once per process
  and port, and one that is not a site at most five times, because every question is a
  line in someone's log. A list that could not be read says so. Actions whose preview
  port nobody answers on follow, and always open their page when started there.
- A page may open one popup for signing in, and it keeps `window.opener`. The
  `allowpopups` attribute must be a string, or React leaves it out.
- At most 20 tabs open from links.
- Up to 4 background pages run for agents, for 30 minutes, with their own storage.
- An answer from a page is untrusted and is read again (`readInspectedElement`). The inspect
  script must be self-contained, since it runs inside the page.
- The device sizes need the view's size passed explicitly, or the page keeps its old one.
  They change neither the user agent nor touch input.
- **A page that asks to stay is asked about** (`browser-leave.ts`). Staying puts the tab and
  address back. An agent is told that the page refused, and the person is not asked. Opening
  a blank tab or closing the last one does not ask.
- Tabs share one live page, so a page's own state does not survive a switch.
- An agent can use the visible page only when the person turns it on for the conversation
  in view. Hiding the browser takes it back.
- Clearing data and screenshots work only on pages Capsule registered. A failed screenshot
  never becomes text on the clipboard.
- Agent tools are in
  [Embedded browser tools](./harness.md#embedded-browser-tools).

### Simulator

macOS only, through `@capsule/simulator` and `simctl`. Capsule does not install
Xcode.

- **A simulator is named by its UDID, never `booted`**, which picks any one that is
  running.
- **Nothing streams and no bridge starts before Attach.** Attachment is per conversation.
  An agent can use only the simulator attached to its own.
- Actions are typed (`simulatorAction`) and are writes.
- The input bridge in `apps/desktop/native/simulator-bridge` listens on loopback with
  a token. It is cached by Xcode build and source hash.
- A capture goes through a temporary file, because `simctl io screenshot -` writes a
  file named `-`.
- Bridge processes that Capsule did not start are never stopped.
- The outline and the name above the phone come from the agent's own tool calls
  (`simulator-used`), and last 20 seconds after the last one. An agent that runs
  `simctl` itself is noticed from its steps instead.
- Notes have a line of their own above the phone. They never cover it or move it.
- The bridge takes the live pictures when it is connected (about 0.1 s, against 0.4 s for
  `simctl`). It also turns them: a phone's framebuffer and home screen stay upright when
  the phone is turned, and only the app lies sideways. Everything outside the bridge
  works in points as the app sees them.
- Capsule shuts down only devices it started: after an hour without use, ten minutes
  after detaching, or on quit, and never while Apple's own app is open.
- Folding an iPhone, Lock and the volume buttons have no public command, so there is no
  control for them.

### Terminal

The terminal is a dock under the conversation. Panes belong to a folder, and hiding
the dock ends nothing.

- Up to 8 panes per folder and docks for 16 folders. Each keeps 10,000 lines.
- Output pauses at 256 KiB that the page has not drawn, and resumes at 64 KiB. A pane
  2 MiB behind is stopped, because dropping part of it would break the escape codes. The
  page acknowledges a frame only from xterm's write callback.
- A shell takes the keyboard only when someone asked for it. If it ends
  before it was drawn, the next shell gets the keyboard instead.
- Exit code 0 closes the tab. Any other keeps it, so the output can be read.
- A plain click on a link stays in Capsule, and `⌘`-click leaves it, for every kind of
  link.
- xterm cannot parse translucent colours, so the selection colour is mixed first.
- Closing a busy terminal asks first. It hangs up, then ends the program on screen and
  its shell if they are still there after a second. A detached program is left alone.
  Quitting waits for this.
- **A command waits for the shell's prompt** (`PtySession.ready`), which is when the shell
  turns the system's line editing off. Before that, macOS drops part of a line over 1,023
  characters. After 20 seconds the command is not sent, and the dock says so.
- **A terminal holds a lease on its folder**, which keeps a restore from running
  under it.
- A strict sandbox is checked at the start and again on input.
- A path outside the project's folders is not made a link.
- Add to chat takes the last 200 lines, up to 12,000 characters.
- Pasted text loses its control characters, so it cannot end a bracketed paste early.
  Several lines ask first when the program has no bracketed paste, because each line
  would run.
- xterm's screen reader mode follows the system (`screenReader`, a desktop-only channel).

**Project actions** all go through `runProjectAction`. It clears the line with
Control-U, types the command and presses Return in an idle terminal. Windows
cannot report an idle one, so it always opens a new tab. Actions from a repository
are shared with others and count as untrusted until the project is trusted. An
action that runs when a worktree is made gets `CAPSULE_PROJECT_DIR` and
`CAPSULE_WORKTREE_DIR`.

**Open in** (`main/open-in.ts`) asks macOS which apps can open a file. There is no
list of app names to maintain. It is hidden on paired devices. A line goes to the app through
the command its bundle ships (`main/editor-line.ts`); without one, or off macOS, the file opens
at its top.

**Copy file** (`main/file-clipboard.ts`) puts a file on the clipboard after the same check
as Open in, that it is inside the conversation's folders. macOS takes a `public.file-url`.
On Windows, Electron cannot write the system's own list of copied files, so Windows
PowerShell does, with the path in its environment and never in the command. `copyFile` is a
write channel, and paired devices are not offered it.

## Settings

`SETTINGS_TABS` in `SettingsView.tsx` owns the order.

| Group | Sections |
| --- | --- |
| None | General, Appearance |
| Runtime | Agents, Tools (MCP), Gateway |
| Code | Projects, Source control, Skills & commands, Automations, Plugins |
| App | Shortcuts, Devices & access, Diagnostics, About |

- **Rarely used controls sit behind Advanced.** Governance stays out of the default
  view.
- `revealSetting` opens the fold that holds a setting, so search and links can reach
  it. A new setting needs an entry in the settings search, with the heading over its
  row. A row found by its heading ranks below one found by its name.
- **Saves are serialized, in one SQLite transaction.** A Keychain write is undone when
  the transaction fails. If that also fails, the person is asked to enter it again.
- A text setting saves when its field is left. A shortcut that changes the page leaves the
  field first (`leaveSavedField`), because React says nothing when a focused field goes.
- Tokens are never sent to the renderer, and Restore defaults never resets them.
- Settings that also live in a file show where the value comes from. See
  [Writing back](./config.md#writing-back).
- **Where agents run** is under Agents, New conversations, Advanced. New profiles run
  agents directly and do not contact a Gateway. Existing conversations keep the route
  they started with.
- Gateway state is described as optional. Local agents are never called offline
  because the Gateway is.
- An agent's raw status text appears only in a closed **Session diagnostics** fold.
- When remote access was turned on at launch, its setting is disabled and says so
  (`heldByLaunch`), because the setting has no effect until quit.
- `confirmDelete` covers conversations. Deleting a project always asks.

## First run and agents

Installed agents are the first section of Settings, Agents
(`features/harness/InstalledAgents.tsx`). There is no separate Agents view, and
`openAgents()` opens that section. Installing and signing in are covered in
[harness.md](./harness.md#installing-and-signing-in-agents).

- Capabilities with the same answer for the same reason share one row in an agent's
  Advanced section.
- **First run never sends anyone elsewhere.** `startProject` makes a folder from a name
  under the projectless root and runs `git init` where Git exists. A finished install
  opens that agent's sign-in. `HarnessPreset.account` says which account an agent needs,
  and holds only what its maker's own pages say.
- **Ready means known.** An agent with no `loginProbeArgs` keeps **Sign in** beside it
  until a session or a sign-in has worked (`signInWanted`), and the sign-in dialog never
  claims a sign-in that it cannot check.
- `FirstPrompts` fills the draft and sends nothing. Its row keeps its height while hidden,
  so the composer does not move.
- **First run has one leading button.** While suggested folders are ticked and there is
  nowhere to start, it adds them. After that it starts. Once an agent is ready the
  others wait behind **Set up another agent**, so the folder is in view, and with two
  ready each row is a radio.
- **First run needs only a folder.** A missing agent never blocks it. It appears on
  the desktop when there are no projects and `firstRunDone` is unset.
- It saves `defaultAgentId`. Otherwise the next start could fall back to an agent that
  is not installed.
- `suggestProjects` is not a read channel, because it names folders on the computer.
  It reads file names, times and each session's folder, never the messages.
- **A sign-in terminal starts when the person presses Sign in**, never when it is drawn. A
  component drawn twice would otherwise sign in twice. It carries
  `data-keyboard-passthrough`, so Tab and Escape reach the program.
- Capsule never reads or stores an agent's credentials.
- The Subagents panel lists only tasks the agent reported, up to 100 a turn, grouped by
  the turn that started them. Turns without any are left out. It reads the last ten
  earlier turns by itself, and further back when asked. A value that was not reported is
  left out. "Started in the background" does not mean finished. What
  the agent still runs after a reply is listed first, each with a Stop that names it by
  the agent's own id.

## Skills and customization

Settings files, commands, rules, profiles, the status line, automations and plugins
are covered in [config.md](./config.md). All of their writes are off on paired
devices.

- **Only an explicit `skillId` attaches a skill.** A skill mentioned in text does not.
- An agent may read a built-in skill by itself through `read_guide` ([review.md](review.md)).
  Nothing is attached, and the `builtInGuides` setting turns it off.
- A skill is sent as text, `[Active Skill: name]`, on both routes, so it works with
  every agent.
- The same skill found in two folders is listed once, by canonical path.
- Installing one stores its `SKILL.md` and refuses an empty file. Ids are
  `owner/repo/name`.
- The catalog is cached, because GitHub allows 60 requests an hour without a sign-in.
- Phones receive skill ids and names only.
- Automatic resume, continuation and agent tasks can spend turns, so each is off until
  someone turns it on.

## Channels

How channels work, and the rules for drawing them, are in [channels.md](./channels.md).

## Usage

`features/shell/UsageView.tsx` shows limits, tokens and results.

- **Tokens come from the agents' own transcripts on this computer.** There is no price
  table, so no cost is invented. `CLAUDE_CONFIG_DIR` and `CODEX_HOME` are honoured, and
  no path leaves main.
- Partial coverage is stated. The cache holds 256 files and 200,000 records, and a
  line may be 8 MiB.
- **Limits are what an agent last reported**, one row for each agent, and never polled.
  They stay after the conversation ends. Installed agents that report none are named, so
  a missing one does not look like a fault. The timer only ages the display.

## Paired devices

Server rules are in
[web-access-and-analytics.md](./web-access-and-analytics.md#host-boundary).

- **The host decides.** `packages/shared/src/ipc-scopes.ts` marks each channel read,
  control or write. An unclassified channel is denied, and every request, event and
  late reply is checked again. A hidden button is not a permission.
- **A new channel is a write unless it is classified otherwise.** A read that shows
  something new from the computer is not a read.
- Pairing is read only by default. Control needs loopback, an HTTPS proxy or a phone
  that pinned the certificate.
- A trusted device can send, stop, steer, choose a model, answer requests, triage,
  archive, write in channels, commit and push. It cannot edit files, discard, pull, change branch or
  change settings.
- The renderer's test for read only is
  `api.isDesktop === false && api.remoteMode !== "control"`.
- Revoking a device disconnects it at once. **A write is never sent again after a
  reconnection.**
- A share link reaches only the channels on its list on the server
  (`main/share-scope.ts`), with file paths removed. It lasts 1 day by default. The
  renderer hides nothing for safety there.
- **Terminal command** is off by default. Its card says where the command is, and
  names what stands in the way: the `PATH`, or another program of the same name. See
  [the terminal command](./terminal.md).
- Usage reports are off until the person on the host agrees. Turning them off drops
  what was waiting, and the id.

## Menu bar

- On a Mac the icon opens `MenuBarPanel` (`main/menu-bar-panel.ts`), a window under the
  icon with its own page (`features/menu-bar/`). Windows, Linux and a right-click get the
  native menu. Both are drawn from `tray-menu.ts`.
- **The panel has its own bridge** (`MENU_BAR_CHANNELS`): it reads one model and names an
  action. It has none of the app's channels. The preload stays one file, because a
  sandboxed preload cannot load a shared chunk.
- The window shows once the page has said how tall it is, so it never opens blank.
- **Requests are not answered there.** The panel cannot show a whole command, and nobody
  should allow what they cannot read.
- `LastLimits` keeps the newest report from each agent in `usage-limits.json`, since a
  report goes with its conversation. It is never polled, and a window past its reset shows
  no figure.

## Other Mac apps

- **One window takes every handover.** `QuickTaskWindow` (`main/quick-task.ts`,
  `features/quick-task/`) opens for the shortcut, and for text or files sent from another app.
  It shares `panelWindow` with the menu bar panel and
  has its own bridge (`QUICK_TASK_CHANNELS`): start a task, open what it started, dictate.
- It hides instead of closing, so a click elsewhere loses nothing. It shows once its page
  has said how tall it is. A start that fails after it was hidden brings it back without
  taking the keyboard.
- `CapsuleEngine.startTask` settles once the message is on record. From there a failure
  shows in the conversation. Before it, the empty conversation is deleted.
- **It never records out of sight.** While its page has the microphone a click elsewhere
  leaves it open, and hiding it finishes dictation and keeps the words.
- `QuickTaskKeys` registers the `quick-task` binding with macOS. Settings says when the
  keys are refused. macOS does not say when another app uses them too.
- **What macOS offers only to native code is in `native/Mac.swift`**: the Services
  message and the App Intents. It is a Node add-on in the main process, because macOS
  looks for both in the app itself. It passes JSON to `main/mac-requests.ts`, which
  checks it and does the work. Capsule starts without it if it cannot load.
- `scripts/ensure-mac-native.mjs` also writes `Metadata.appintents`, which macOS reads
  without starting Capsule. That needs Xcode, and packaging fails without it.
- **No action allows or denies a request.** Shortcuts and Siri cannot show all of one.
- The Dock bar counts steps from agents' own plans (`DockProgress`). With no plan there is
  no bar, since any other figure would be made up. It follows the **Dock badge** setting.
- A folder dropped on the Dock is created as a project like any other and is not trusted.

## Limits and recovery

- `ViewErrorBoundary` keeps one broken view from taking the window. Conversations
  stay reachable.
- A notice that work is lost is worse than a slow answer. When a read fails, the last
  good state stays and the failure is named.
- The log is `LogEntry` lines in columns: when, how bad, what about, what happened, which
  conversation, why. `ActivityLog` writes turns, approvals, updates, devices and requests
  that failed as sentences, without what was asked, answered or run. A last line other
  than “Capsule closed” means a crash, and the next start says so.
- Settings → Diagnostics shows it newest first, by day. Only the area of a problem takes
  a colour, repeats are counted, and a conversation's name opens it.
- Log entries leave this computer only through `shareableLog`, which removes secrets and
  writes the home folder as `~`. That covers a paired device and a failed start too.
- Diagnostics keeps the 200 most recent and 20 slowest timings, with no paths or
  prompts. Resource use is sampled every 5 seconds for 15 minutes.
- Icons are cached for 60 seconds, up to 128 or 16 MiB.

## Development

- `CAPSULE_MOCK_RUNTIME=1` runs without agents or a Gateway. **Mock is always chosen,
  never a fallback**, and its results are labelled.
- The mock reads these words in a prompt: `[approval]`, `[question]`, `[fail]`,
  `[verify]`, `[multi]`, `[long]`, `[tool]`, `[visual]`, `[work]`.
- Rebuild the native SQLite and terminal modules after changing the Electron version.
- The packaged smoke test takes `CAPSULE_SMOKE_EXECUTABLE` and
  `CAPSULE_SMOKE_SEED_DATABASE`, copies the database with `VACUUM INTO`, and must pass
  an ordinary Quit.
- Commands and evidence are in [verification.md](./verification.md).

## Not included

Capsule does not include:

- Monaco. Files has its own small editor.
- an ACP server of its own, or a bundled Claude Code
- GitHub sign-in
- messaging protocols, which belong to OpenClaw

When one of these changes, update this list and ARCHITECTURE.md §9.
