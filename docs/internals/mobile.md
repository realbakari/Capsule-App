# Mobile app (`apps/ios`)

A native SwiftUI app for iPhone and iPad that pairs with a running Capsule
desktop. It reads threads as they stream. With a control pairing it sends and
steers messages, stops runs, answers approvals, commits and pushes. No agent
runs on the phone. The desktop owns execution, as it does for the browser
workspace.

## Protocol

The app speaks the protocol in `packages/remote` that the browser workspace
uses.

- `POST /pair {token, label, device}` trades a single-use pairing token for a
  session token, its scopes and its expiry. `device` is a random id the phone
  keeps in its Keychain. Pairing again with it ends that phone's earlier pairing.
- `/rpc` is a WebSocket. The first frame is `{token}`, and the desktop answers
  `{type: "ready", scopes, protocol, version, expiresAt}`. A call is
  `{id, channel, args}`, answered by a `result` frame. Events arrive as
  `{type: "event", event, payload}`.
- `ready` also carries `maxRequest`, and for a phone `addresses`, `port`, `uploads` (the
  kinds of file it takes) and `relay`. A `relay` frame follows when that changes. They are extra fields rather than a new
  protocol number, because the web page needs an exact match on the number.
- `ready` carries `channelPosts` when a device with control may write in a channel, and for a
  phone `channelFiles` when such a message keeps its files.
- Close code 4401 ends the pairing. The app stops retrying and asks the user to
  pair again.
- Close code 4408 says the phone did not sign in within 10 s. It is still paired and tries
  again. It was 4401 after 3 s once, so a slow link, or a computer that slept in between,
  read as a pairing that had ended.
- Which channels a pairing may call is decided in
  `packages/shared/src/ipc-scopes.ts`, on the desktop.
- A call times out after 30 s, a patch after 45 s, and a commit or push after
  10.5 minutes, which is past the computer's own limit.
- `turnDiff` is called with `summaryOnly` first and then once per file, so a
  large turn never sends a whole patch.

`REMOTE_PROTOCOL` in `packages/remote/src/server.ts` is 3. Bump it when a paired
client needs to know the computer behaves differently. The app requires 1.

| Protocol | Adds |
| --- | --- |
| 2 | Files with an answer to a question. An older computer drops them silently, so the app must not offer them. |
| 3 | Model choice, steering, commit, push and triage. `Workspace.hasPhoneControls` gates these. |

## Phone listener (pinned TLS)

Plain HTTP on a local network is read-only by design. The desktop therefore runs
a second listener for phones whenever browser access is on and no public HTTPS
URL is configured. Behind `CAPSULE_REMOTE_PUBLIC_URL` it does not start, and a
phone pairs with that proxy's browser link and its scope.

- **Identity.** `packages/remote/src/tls.ts` makes a self-signed ECDSA P-256
  certificate with `node:crypto` and stores it in the profile under `remote/`,
  with the key at `0600`. It is replaced only when it fails to parse or nears
  expiry, because replacing it ends every phone pairing.
- **Pairing code.** `capsule://pair` carries the host, port, certificate
  fingerprint, token and name. It is shown as a QR code in Settings.
- **Trust.** `PinnedTrust.swift` accepts exactly the certificate whose SHA-256
  matches and never consults the system CA list. A mismatch cancels the
  handshake before the token is sent. The connection then reports `.untrusted`
  and looks for the computer elsewhere every 30 s.
- **Separation.** Grants and sessions carry a `transport`. Each listener redeems
  only its own, so a control token made for TLS is never accepted over plain
  HTTP. The phone listener rejects any request with an `Origin` header, which
  keeps web pages off it, and serves no static files.
- **Sessions.** A phone session lasts 30 days and renews on every `ready`. A
  browser session lasts 12 hours, in memory. Phone sessions survive a desktop
  restart as token hashes in `remote/remote-phone-sessions.json`. Turning remote
  access off clears that file.
- **Port.** The first port is random and then remembered in
  `remote/remote-phone-port`, so paired phones still find it after a restart.
  `CAPSULE_REMOTE_PHONE_PORT` pins it.
- **Rediscovery.** With reach set to This network, the desktop advertises
  `_capsule._tcp` through `/usr/bin/dns-sd` (macOS only). When an address stops
  answering, the app browses for up to 5 s, at most every 30 s
  (`Connection/Discovery.swift`). An advert is only a hint: the pinned
  certificate must still match. What it finds is one more place to look and
  never replaces an address.
- **Several places, one computer.** `PairedHost.places` is the address that
  answered last, the one typed by hand (`typed`) and up to four others from
  `ready` and discovery (`known`). `Connection` tries each in turn, 6 s at most, or 3 s when there is a [relay](./relay.md),
  and backs off only after a whole round. A pairing without a pinned certificate
  has only its own address, since nothing else would prove who answered.
- **Addresses.** `HostAddress.normalized` checks an address typed by hand before
  it is saved. Pairings are deduplicated by fingerprint, and pairing again keeps
  the host's id.
- **Links from outside.** `PairingView(initialLink:)` contacts nothing until
  Pair is tapped, and never shows the token.

## Control arguments

`apps/desktop/src/main/remote-control.ts` rebuilds the arguments of every
control channel. **A control channel without rules there is refused**, so adding
one to the scope table must come with its rules.

- **New threads are Supervised and use the project folder**, whatever the device
  or a profile asks for.
- **`resolveApproval`** accepts `approved_once` and `denied` from any paired
  device. Only a phone on the pinned channel may send `approved_session`.
- **`updateFollowUps`** accepts add, replace, remove, move, release and
  cancel-resume. It refuses `schedule`, which would replay a stopped turn's
  files.
- **`gitCommit`** takes file paths, or commits what is staged. The app always
  names its files. **`gitPush`** reaches the default branch only with its own
  yes, which the computer checks. Discard, stage, pull,
  branch and merge are not control channels, and neither is `deleteSession`.
- **`answerAgentQuestion`** takes at most 8 questions, 13 answers each and 4,000
  characters an answer. The engine still checks them against what was asked.
- **`uploadAttachment`** is for the phone transport only: JPEG, PNG, PDF, plain text,
  Markdown and JSON, 3 MB decoded. The base64 length is checked before decoding,
  and main checks the bytes against the declared type. Files go to
  `attachments/remote/<session>/` with mode `0600`.
- **An attachment is accepted only as a path recorded for that thread**, and is
  rebuilt from the record in `RemoteUploads`, never from the phone's fields. The
  record lasts while the desktop runs. After a refusal, `Uploads.send` uploads
  its kept data again and resends once.
- The phone listener's `maxPayload` is 4 MB. The browser listener's is 1 MB on
  this computer and 64 KB on the network.

## App structure

| Folder | What lives there |
| --- | --- |
| `Connection/` | Pairing, Keychain, pinned trust, discovery and the socket actor |
| `Store/` | `Workspace` (the only owner of the connection), `ThreadModel` per open thread, the offline copy, notifications |
| `Model/` | Wire types with lenient decoding, and the diff parser |
| `Views/` | SwiftUI screens |
| `Shared/` | Compiled into the app and the widgets: activity attributes, widget snapshot, intents |
| `../CapsuleWidgets/`, `../CapsuleShare/` | The widget and Live Activity extension, and the share extension |

## Sending and writes

- **Never replay a write.** A call in flight when the socket drops may have
  arrived (`RemoteError.mayHaveArrived`). The composer keeps its text and
  approval cards become usable again. `Unconfirmed` records a message on disk
  before it goes. `ThreadModel.settleUnconfirmed` empties the box only when a
  newer message or queue entry with the same text and file count turns up. There
  is no message id to match on, so anything less certain stays in the box.
- **A `createSession` that nobody confirmed is looked for** (`Workspace.leftover`)
  before another is made.
- **No message is queued on the phone.** A draft is text in the box, never a
  pending write. A file chosen without a connection waits in the draft and goes up
  when there is one (`PendingAttachment.waiting`), which sends nothing to an agent. `mayControl` follows the pairing's scope while the socket is
  down, and `canControl` adds "connected now". Only send buttons wait for the
  second.
- **Queue or steer while a turn runs.** The queue lives on the desktop, so it
  sends with no phone connected. `Workspace.canSteer` mirrors `steer` in
  `packages/shared/src/harness-capabilities.ts`. Files, a skill or a leading `/`
  always queue. A refused steer queues the text. A steer with no answer does
  neither, so the message cannot arrive twice.
- **Moving a queued message into the turn removes it first**, because the turn
  can end meanwhile. A refusal puts it back.
- **A model picked before the agent runs is sent with its agent.** Otherwise the
  computer drops a model that belongs to another agent. `discoverHarness` starts
  the agent, so it is called only when the picker opens.
- **Retry sends `run.prompt` again.** Prompts are cut short in lists, so
  `getRun` reads the whole one first. `UsageLimit` keeps Retry quiet until the
  limit resets.
- **File limits are checked before anything goes** (`Workspace.refusal`). An agent
  Capsule runs itself takes 2 MB a file, less than the upload limit. Photos are
  reduced to 2000 px by `PhotoReducer`, one at a time, because several full-size
  photos at once are more memory than iOS allows. The computer reduces pictures to
  the same size for a direct agent (`PICTURE_SIDE`): Claude refuses a request with
  more than 20 pictures when one is larger.
- **Drafts and their files** (`DraftFiles`) sit in Application Support,
  protected and out of backups, for 30 days at most. The sample keeps none.

## Reading and reconnecting

- **Refetch on ready.** Every `ready` reads the lists and the threads on screen.
  Threads opened earlier take only their latest run, because reading them all
  would pass the host's limit on calls in flight. `CatchUp` keeps what an event
  changed while the read ran. Nothing is stitched together from missed events.
- **`state` events.** `messages-removed` names the messages, and they leave the
  thread and the offline copy. Others mean the lists may have changed, except the
  ones `ServerEvent.changesLists` names. An unknown one counts. `OneAtATime` runs
  one read and at most one more after it, however many events arrive.
- **Backoff.** Retries start at 1.5 s and double to 30 s, with 20% jitter. A
  network change or a return to the foreground pings with 3 s of patience and
  starts over if nothing answers. An idle socket is pinged every 25 s. Every
  attempt opens its own `URLSession`, because one kept across a change of network
  can hold on to a route that is gone.
- **Offline copy.** The last 60 messages of the 30 most recent threads are kept
  per host, protected and out of backups. `Pacer` saves at most every 2 s.
- **Gaps never look complete.** `replaceMessages` keeps earlier pages only when
  the new page overlaps them. A search result far back is read with
  `listMessagePage`'s `around`, and the transcript shows one row for what is
  missing after it (`ThreadModel.gap`). A computer without `around` sends its
  newest page, and the app pages back as before. `Run.supersedes` keeps a late copy of a turn from
  replacing its finished one.
- **A message is sent once it has arrived.** The computer answers `sendMessage`
  only after the agent has started. `ThreadModel.untilArrived` ends the wait when
  the message shows in the conversation, so the next one can go. A failure after
  that shows on the turn.
- **Newer values decode.** Roles and statuses are `OpenEnum`s, so an unknown
  value becomes `unknown`, not a failed list. Unknown event types are ignored.
- **`Workspace.isMissing` is true only once the lists were read on this
  connection**, so an unread list never says a conversation was not found.
- **Read marks.** The computer's `lastViewedAt` counts. A local mark lasts until
  the computer confirms it and never replaces a later one.
- **Other computers.** `HostWatcher` keeps up to three more connections that
  load only threads, latest runs and pending approvals. An off-screen computer
  reads as offline until it answers, because a change at every attempt would
  rebuild an open menu and lose the tap.
- **Links in a project file.** `TextLinks(document:)` reads a relative link or
  picture from the file's own folder, as a code host does. A path in a code span
  starts at the project. One that leads out of the folder says so and stops.
- **Secrets.** Session tokens stay in the Keychain
  (`AfterFirstUnlockThisDeviceOnly`), never in defaults or the offline copy.

## Channels

`Workspace+Channels.swift` reads the list, and the feeds and threads on screen
(`watchedPlaces`), again on `teams-updated`, on a member's run and on every
`ready`. Nothing else of a channel is fetched.

- **`ChannelNaming` repeats the desktop's rules** (`readMentions`,
  `channelRecipients`), so the line above the box says whom a message starts.
  Change both together.
- **Reading is told to the computer** (`seen`) only while the app is in front and
  unlocked.
- **An agent's request in a channel is the ordinary card.** It is found by the
  member's conversation.
- **Files waiting in the box** are in `Workspace.channelFiles`, so leaving the channel keeps
  them. `sendUp` uploads them, as it does for the answer to a question.
- **What came of a finished task** is read only at the head of its thread (`TaskResult`), not
  for every task in the feed. There is no commit here: an agent's row opens what its latest turn changed.
- **Feeds opened before are in the offline copy.** Threads are not.

## Theme

`ThemeOverride` sets the choice on the window, so every sheet over it follows.
`preferredColorScheme` left an open sheet dark when the choice went back to System.

## Lock

`AppLock` asks with `deviceOwnerAuthentication`. `SceneDelegate` puts `LockCover`
in a window of its own above the app, because an overlay would leave sheets in
sight. Every window that leaves the screen is covered, and the app locks when the
last one goes to the background, also while iOS is asking. With the lock on,
notifications and Live Activities offer no Allow. The cover goes up when the scene resigns active, before iOS takes the app
switcher's picture. A device whose passcode was removed opens and turns the lock
off: removing it took the passcode.

## Approvals and questions

- **The request is never shortened.** The card shows the supplied command
  preview, and marks one that arrived truncated. `showingHidden` spells out
  control and format characters as `[U+202E]`.
- **Risks only warn.** `RequestRisks` mirrors the desktop's `requestRisks`, so
  change both together. No wording may call a request safe.
- **Answers are ignored for 0.6 s** after a card appears, changes or moves, so a
  tap meant for what was there before cannot answer it. Stop has the same guard
  after it trades places with Send.
- **Choices the computer refuses are not drawn.** `details.canApproveOnce` false
  leaves only Deny. **Allow for this conversation** follows
  `details.canApproveSession`. An older computer does not send that: its Gateway threads
  keep the choice, and its `direct:` threads have none.
  Both match the engine's checks in `resolveApproval`.
- **Allow once is offered only when `QuickAnswer.offered`**: the sentence holds the
  whole request, nothing was flagged, it is not truncated, and the agent did not mark it
  as asking for more than its command (`insists`). One whose Git would start a program
  nobody allowed (`runsHeldGit`) is not offered either, because its sentence does not
  name the program. The list, the
  notification's buttons and the Lock Screen all ask it, so none can offer what
  another would not. A cut request ends in "…" and offers only Deny.
- **An approval with `details.questions` is a question.** It is answered through
  `answerAgentQuestion`, and "Don't answer" denies it.
- **A question that closes elsewhere gives back what was typed.** `keepAnswer`
  moves it and its photos to the message box, but never a secret.
- **A load error offers a retry without resending a decision.**
- Force stop appears 8 s after a Stop that went unanswered.

## Transcript

- The transcript is a plain `VStack`, not lazy. Exact heights keep it opening at,
  and pinned to, the newest message. Pages load 60 messages at a time, and only
  the last eight idle threads stay in memory.
- `ThreadModel`, each `RunLog` and each `LiveReply` are separate observable
  objects, so a streaming token redraws one bubble. `LiveReply` redraws about
  twelve times a second and parses only what follows the last blank line.
- A settled turn is the prompt, one fold with the work, and the last message, as
  on the computer.
- A rotation or a folding screen changes the size class and builds a new view.
  `ThreadModel.Place` hands it the open panel and the first visible row. Any other
  way of opening a thread starts at its newest message.
- `ChartSpec` follows the rules of the desktop's `chart-spec.ts`, so change both
  together. A mockup loads in a `WKWebView` with scripts off, no stored data and
  every other navigation refused.
- `LinkRule` opens http, https and mailto. Anything else shows its address. A web
  image in a reply waits for a tap.
- `ThreadListView` uses `.title3` for conversation names and a `.title2` heading
  for each project, both in the main text color. Glass reacts to touch only on
  things that can be pressed (`glassSurface(interactive:)`).
- `FileRef`, `FileKind` and `Notices` are ports of desktop code. Keep them in
  step.
- File reads pass the thread's `workingDirectory` when it differs from the
  project's, and the host checks that it belongs to the project.
- Branch scope is not offered in the diff, because no read channel returns a
  branch comparison's file list.

## Notifications

Notifications are local: approvals, questions, and turns reaching a final
status. They are posted while connected, during a 25 s background grace period,
and from `BGAppRefreshTask`. A stopped turn posts nothing, and replies are never
shown.

- Turn endings within a second of each other post as one. Approvals post alone,
  because each carries its own answer, and once each (`AnnouncedApprovals`,
  200).
- `Notifier` uses the delegate methods with completion handlers and calls them on
  the main thread. The `async` forms finish on another thread, where UIKit stops
  the app when a notification or its action is tapped.
- Every notification carries its computer's id, and an answer goes to that
  computer. One that cannot be confirmed says so and is not retried.
- After a full read, delivered approvals that are no longer pending are cleared.

**Notifications while the app is closed are designed, not built.** They need
APNs and a relay that holds the push key, which the desktop must not hold. The
relay would forward only ciphertext. The phone would give the desktop its device
token and a 256-bit key over the pinned channel, and a notification service
extension would decrypt. It would be opt-in. Until it exists, no screen may
promise background delivery.

## Live Activity and widget

- `Activity.request` works only from the foreground, so a run that starts while
  the app is suspended gets no activity.
- `LiveActivities` sends an approval at once and step changes at most every 2 s.
  Content goes stale after 15 minutes, or one minute after the grace period
  ends, and then shows when it was last heard from. A saved copy never looks
  current.
- Activities are not `Sendable`. The controller stores ids and looks each one up
  again in a detached task. `reconcileActivities()` ends activities whose turn
  finished while nothing was listening.
- `installHandlers()` runs in the app's `init`, because iOS starts the app
  without a window to run an intent.
- `AllowOnceIntent` and `DenyIntent` require authentication. The system can run
  `perform()` again, so `AnswerClaims` lets each approval id through once.
- `publishWidget()` writes a `WidgetSnapshot` to the App Group
  `group.dev.capsule.mobile.shared`. It reloads at most every 30 s, except when
  the "needs you" count changes. Every privacy manifest that uses App Group
  defaults declares `1C8F.1`.

## Share extension

`CapsuleShare` writes an item to `Inbox/<id>/` in the App Group: text, reduced
JPEGs, and PDFs and UTF-8 files up to 3 MB. An extension cannot open its app without
private API, so the app checks the inbox when it becomes active and opens a
prefilled `NewThreadView`. Items expire after a week.

`SharedInbox.isTooLarge` reads a file's size before its contents, in the
extension, the message box and a new conversation. Loading a very large file only
to refuse it can use up the memory iOS allows.

## Sample workspace

`Store/SampleData.swift` holds one project with five threads, opened by
`Workspace.startSample()` with no connection. Nothing leaves the device. It
exists for App Review (guideline 2.1) and for trying the app before installing
the desktop, and [mobile-release.md](./mobile-release.md) points reviewers at
it. Every action edits the fixtures. Starting the sample drops live connections,
and leaving it or answering a real request reconnects them.

Debug builds take launch arguments for states the sample does not reach.
`-CapsuleSample YES` combines with `-CapsuleFixture`, `-CapsuleSheet`,
`-CapsuleOpen` and `-CapsuleActivity YES`. `-CapsuleCamera` covers the pairing
layouts, because the simulator has no camera.

## Design

- **Colour.** A warm paper canvas in light mode and the desktop's warm graphite
  (`#1A1917`) in dark. Graphite is the primary action colour in both.
- **Increase Contrast.** Hairlines reach at least 3:1 and text at least 7:1.
  Change the variants together so their order holds.
- **Edges.** A resting card has a 0.5 pt hairline. Only a flagged request has a
  1 pt red edge.
- **Messages.** Yours sit in a neutral bubble, and replies are plain text on the
  screen colour. Everything uses the system font.
- **Large text.** At accessibility sizes, approval buttons stack and composer
  controls move below the field. Press and scroll animations respect Reduce
  Motion.
- **Navigation.** The iPhone uses a `NavigationStack` and the iPad a split view.
  At regular width, changes and the project open with `.inspector`. At compact
  width they are sheets, because an inspector attached there takes over the root
  `NavigationStack` even while hidden.
- **Status words.** `ComputerStanding` is the only place a computer's state gets
  its words and colour. `RowStatus` does the same for a conversation row.
- **Subtitle.** The turn's state uses a `.subtitle` toolbar item, because
  `navigationSubtitle` drops colour.

Dictation (`Store/Dictation.swift`) runs on the device only. The transcript
lands in the draft and is never sent by itself.

## Building

`apps/ios/project.yml` is the source of truth, and the generated project is
committed. Run `xcodegen generate` in `apps/ios` after adding files. Three
targets ship: `Capsule`, `CapsuleWidgets` and `CapsuleShare`. All carry the App
Group entitlement. The deployment target is iOS 26, and iOS 27 API is behind
`#available`.

- **Strings.** Command-line builds do not sync the String Catalogs. After adding
  strings, build, then run `xcstringstool sync` with the targets' `.stringsdata`.
- **Agent marks.** The images in `Assets.xcassets/Harness` are generated from the
  desktop's `provider-marks.ts`. When the desktop adds one, run
  `node apps/ios/scripts/generate-harness-marks.cjs` and add it to
  `Harness.marks`. The script spells out SVG arc flags, because iOS misreads the
  compact form.

Tests use Swift Testing (`CapsuleTests`), with UI tests in `CapsuleUITests`.
Releasing is in [mobile-release.md](./mobile-release.md).
