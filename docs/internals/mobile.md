# Mobile app (`apps/ios`)

The thread list applies project and archive filters to message hits using
the current thread index. Search responses belong to a host, connectivity
state, sample mode, trimmed query and retry attempt. A cancelled request
cannot replace newer results. A failed history jump explains the miss.
Project initials use a stable 32-bit hash of the lowercase UTF-8 name.

The skill picker scopes searches by provider and removes attached and
recent IDs from the remaining unfiltered rows. The phone renders bundled
provider artwork and category symbols from names. The list payload does
not need image URLs, filesystem paths or instruction bodies.

A native SwiftUI app for iPhone and iPad that pairs with a running Capsule
desktop. It reads threads as they stream and, with a phone pairing, sends
messages, stops runs and answers approvals. No agent runs on the phone; the
desktop owns execution exactly as it does for the browser workspace.

## Approval presentation

Use the supplied command preview before a generic target. Mark a truncated
preview. Keep the provider’s question intact and show the agent separately.
While a decision is visible, hide the redundant jump action. The transcript marks a decision once, with the card; the work log says
"Waiting for you" only when there is no card to show. The subtitle carries the
turn's state on this screen ("Needs you", "Working", "Queued", "Was working"), drawn in a
`.subtitle` toolbar item because `navigationSubtitle` drops colour. The answer
stays as `AnsweredRow`: the latest one per turn given on this device, in memory,
recorded only after the computer accepted it, above the current step while the turn runs and
under its fold afterwards. `CappedHeight` keeps the
command to about ten lines, scrolling inside the card, so the buttons stay on
screen. On a load error, offer retry without resending a decision.
An approval and a question share `decisionCard()`: flat, hairline, no shadow,
26 pt corners with capsule buttons. One
sentence says what would happen (`RequestSummary`: verb, the command or file when
it fits in 60 characters, and the project when the request is known to stay in
it), then `RequestRisks` in red with a red edge, then the agent and its reason. A
request that doesn't fit is shown whole in an inset well, never shortened. The
risk patterns and labels mirror the desktop's `requestRisks`: change both
together. They only warn; no wording may call a request safe. Every answer is on one row: Deny, Allow
once and a "…" menu (**More choices**) with Allow for this thread and Deny and
reply. They stack only at accessibility text sizes. Several requests show oldest
first. A card ignores answers for 0.6 s after it appears (`ApprovalCard.accepts`),
so a tap meant for what was there before can't answer it. `showingHidden` spells
out control and format characters in a request as `[U+202E]`.
A running turn is one outlined chip with its current step and time, after
everything the agent has said so far; tapped, it
says "Working" and lists the steps. Stop takes Send's place in the message box
while the box is empty and sits beside it otherwise. It ignores taps for 0.6 s
after the two trade places, so a double tap on Send can't stop a turn. The strip
above the box appears only when Stop went unanswered, with Force stop.
The native UI test opens the sample approval twice and checks both decision targets, then allows it and checks the answer stays.

## Protocol

The app speaks the protocol in `packages/remote` that the browser workspace
uses. It adds nothing to the channel allowlist:

- `POST /pair {token, label}` trades a single-use pairing token for a session
  token (`{token, scopes, expiresAt}`, twelve hours).
- `wss://…/rpc` (or `ws://` for a browser link): the first frame is `{token}`.
  The desktop answers `{type:"ready", scopes}`. Calls are
  `{id, channel, args}`, answered by `{type:"result", id, result | error}`.
  Events are `{type:"event", event, payload}`.
- The reads the app uses are listed below.
  - Threads: `listProjects`, `listSessions`, `listLatestRuns`,
    `listApprovals`, `listMessagePage`, `listRunPage` and `listRunEventPage`.
    `getRun` and `listMessages` are called only for a message's full text.
  - Changes: `turnDiff` is called first with `summaryOnly` for the file list,
    then with `relative` (and `ignoreWhitespace` when Hide whitespace changes
    is on) for one file's patch, so a big turn never sends a whole patch.
  - Project view: `gitStatus`, `gitDiff`, `listFiles`, `previewFile` and
    `listPullRequests`.
  - New-thread picker: `listAgents`.
  - Every call times out after 30 s (45 s for patches), so a slow computer
    shows an error with a retry instead of a spinner. The writes are `sendMessage`, `stopRun`, `resolveApproval` and
  `createSession`, which are the control set in
  `packages/shared/src/ipc-scopes.ts`.
- Close code 4401 ends the pairing. The app stops retrying and asks the user
  to pair again.

## Phone listener (pinned TLS)

Plain HTTP on a local network is read-only by design, so a phone could not
send or approve without an HTTPS proxy. The desktop therefore runs a second
listener for phones whenever browser access is on and no public HTTPS URL is
configured. It is described below.

- **Identity.** An ECDSA P-256 self-signed certificate made with `node:crypto`
  (`packages/remote/src/tls.ts`, a short DER encoder, no dependency). It is
  stored as `remote/remote-tls-{key,cert}.pem` in the profile (key `0600`), and
  replaced only if it fails to parse or nears expiry. Replacing it ends phone
  pairings.
- **Pairing code.**
  `capsule://pair?host=…&port=…&fp=<sha256 of cert DER>&token=…&name=…`,
  shown as a QR code under Settings → Devices & access → Remote access → Phone. The
  `--remote` launch flag also prints one.
- **Trust.** The app accepts exactly the certificate whose SHA-256 matches
  `fp` (`PinnedTrust.swift`). The system CA list is not consulted. A mismatch
  cancels the handshake before the token is sent.
- **Separation.**
  - Grants and sessions carry a `transport` (`browser` | `phone`). Each
    listener redeems only its own grants and accepts only its own sessions, so
    a control token minted for TLS is never accepted over plain HTTP, and a
    browser link is never accepted on the phone listener.
  - The phone listener rejects any request with an `Origin` header, which
    keeps every web page off it, and it serves no static files.
- **Ready frame.** The `ready` frame also carries `protocol` (currently 3)
  and the desktop's `version`. The app shows the version in Settings and
  asks for an update when `protocol` is below the one it needs (1). Protocol 2
  takes files with an answer (`answerAgentQuestion`'s third argument, uploaded
  paths only). An older computer would drop them silently, so the app offers
  photos in an answer only from 2. Protocol 3 adds the model, steering, commit,
  push and triage channels.
- **Lifetime.** A phone session lasts 30 days and renews on every `ready`.
  The `ready` frame carries `expiresAt`, and the app saves it. Browser
  sessions keep their 12 hours.
- **Stable address.** The phone port is remembered in `remote/remote-phone-port`
  and reused on the next start. If that port is taken, a new one is chosen.
- **Rediscovery.** With reach set to This network, the desktop advertises
  `_capsule._tcp` through `/usr/bin/dns-sd -R` (macOS only, no dependency).
  The child process is stopped with the listener. The TXT record is
  `fp=<first 16 hex of the fingerprint>` and `v=1`.
  - When an address stops answering, the app browses for up to 5 s, at most
    once every 30 s (`Connection/Discovery.swift`). It resolves the matching
    service to an IPv4 address and port, saves it, and reconnects.
  - An advert is only a hint: the pinned certificate still has to match
    before the token is sent.
  - Users can also set an address by hand (Settings → Edit address).
    `HostAddress.normalized` accepts a name, IPv4 or IPv6 without a zone and
    refuses anything else before it is saved. An invalid address already
    stored has no URL: `Connection` reports it, retries every 30 s and lets
    rediscovery replace it.
  - `Rediscovery` runs each search in its own task, so the connection's own
    signals never wait behind it. A result is dropped when the computer was
    reached, forgotten or given another address meanwhile. A browser refused by
    iOS (`kDNSServiceErr_PolicyDenied`) shows **Local Network is off**.
  - The other computers' watchers use the same rediscovery and take over a
    new address or pairing end as the active one does.
  - Pairings are deduplicated by fingerprint, so pairing a computer again at
    a new address replaces the old pairing rather than adding one.
- **Scope.** Phone codes grant `read` + `control`. Control is the same paired
  conversation control a browser gets: new threads are Supervised and use the
  project folder, approvals are once-only or deny, and there are no
  attachments, terminals or settings.
- **Ports.** `CAPSULE_REMOTE_PHONE_PORT` pins the phone port; otherwise it is
  ephemeral, like the browser port. A pinned port keeps paired phones
  reachable after a restart.
- **Restarts.** Phone sessions survive a desktop restart. Their token hashes
  and metadata, never a usable token, are kept in
  `remote/remote-phone-sessions.json` (`0600`). Revoke rewrites the file, and
  turning remote access **Off** clears it. Browser sessions stay in memory
  only.

Behind `CAPSULE_REMOTE_PUBLIC_URL` (an HTTPS proxy) the phone listener is not
started. A phone can pair with that proxy's browser link and gets the scope
the link was made with.

## Control arguments

`apps/desktop/src/main/remote-control.ts` rebuilds the arguments of every
control channel; a control channel without rules there is refused.
- **Follow-ups.** `updateFollowUps` accepts `add` and `replace` with text, a skill
  and files this phone uploaded (never a local path), plus `remove`, `move`, `release` and
  `cancel-resume`. `schedule` is refused because it replays a stopped turn's
  files.
- **Thread actions.** `renameSession` (title 1–200 characters),
  `archiveSession`, `restoreSession` and `pinSession` (boolean only) are
  control channels. `deleteSession` is not.
- **Uploads.** `uploadAttachment(sessionId, name, mimeType, base64)` is phone
  transport only.
  - Accepted types are `image/jpeg`, `image/png`, `text/plain`,
    `text/markdown` and `application/json`.
  - Uploads are capped at 3 MB decoded. The base64 length is checked before
    anything is decoded.
  - The name is sanitized and capped at 120 characters.
  - The main process checks the bytes against the declared type (JPEG and
    PNG magic bytes, and no NUL bytes in text). It writes the file to
    `attachments/remote/<session>/` with mode `0600` and records it in
    `RemoteUploads`.
  - `sendMessage` and follow-up `add` accept `attachments` only as paths
    recorded for that same session. The attachment is rebuilt from the
    record, never from the phone's fields.
  - The phone listener's `maxPayload` is 4 MB. The browser listener's stays
    at 64 KB.
- **Approvals.** `resolveApproval` accepts `approved_once` and `denied` from
  any paired device. It also accepts `approved_session` from a phone
  (pinned TLS) transport, so the server passes the caller's transport into
  `invoke`.
- **Questions and Plan/Act.** `answerAgentQuestion` takes an approval id and
  an object of question id to a list of strings (at most 8 questions, 13
  answers each, 4,000 characters per answer); anything else the device sent
  is dropped, and the engine still checks the answers against the questions
  the agent asked. `setSessionTurnMode` takes a thread id and `plan` or `act`
  only. Every control channel has an argument rebuilder in
  `apps/desktop/src/main/remote-control.ts`; one without is refused.
- **Force stop.** `forceStopRun` takes a run id only, like `stopRun`.

### What the phone uses, and what it leaves on the computer

- **Approval choices the computer refuses aren't drawn.** The card, the
  notification and the Lock Screen read `details.canApproveOnce`: when it is
  `false` they offer only Deny (the notification uses the
  `capsule.approval.denyOnly` category, the activity state carries
  `denyOnly`). **Allow for this thread** is hidden on a thread whose
  `openclawSessionKey` starts with `direct:`. Both match the engine's checks
  in `resolveApproval`.
- **Questions.** An approval whose `details.questions` is non-empty is a
  question: `QuestionCard` answers it through `answerAgentQuestion`, and
  "Don't answer" sends `resolveApproval(id, "denied")`. Its notification uses
  the `capsule.question` category with no actions (tap opens the thread), and
  its Live Activity shows the question with no intent buttons.
- **Plan.** **Plan first** in the composer's add menu and the **Plan** chip
  call `setSessionTurnMode`; the thread's `turnMode` drives both.
  The old five-mode picker and the `mode` field on `sendMessage` are gone.
- **Force stop.** Eight seconds after Stop with the run still live, the strip
  reads "Not responding to Stop" and offers a confirmed **Force stop**.
- **Retry.** A failed latest turn offers **Retry**, which sends `run.prompt`
  again with `sendMessage`, with its skill and the files this phone uploaded for it.
  A prompt cut short in the lists is read in full with `getRun` first. If any
  file didn't come from a phone the host refuses, and nothing is sent. When
  `UsageLimit.detect` recognises the error, measured from when the turn ended,
  `RunProblem` names the reset time and keeps Retry quiet until then.
  `TurnEnding` decides which turns get the row, by the desktop's rules: failed,
  finished without a reply, or interrupted by Capsule quitting.
- **Protocol 3 controls.** Model choice, steering, commits, pushes and triage
  need `Workspace.hasPhoneControls` (protocol 3 or the sample) and a control
  pairing. Against an older computer they aren't drawn.
- **Model.** `ModelCatalog` reads the agent's own report: the model option when
  it has one, else its plain list. A running agent is asked with
  `harnessStatus`; otherwise `discoverHarness` starts the installed one for a
  moment, so it is called only when the picker opens. `setSessionModel` carries
  the agent as its third argument until the agent runs, or the computer drops a
  model that belongs to another agent than the one the thread was made for. New
  conversation keeps the choice and sets it after `createSession`, before the
  first message. A refusal there stops the send and keeps the message.
- **Steering.** `Workspace.canSteer` mirrors `steer` in
  `packages/shared/src/harness-capabilities.ts`. Plain text goes to
  `steerHarness`; files, a skill or a leading `/` queue. The computer's
  `followUpBehavior` picks the default and touch and hold on Send the other.
  `Workspace.deliver` keeps it to one delivery: a refusal queues the text, and
  an answer that never came does neither and leaves it in the box as unconfirmed.
  Moving a queued message into the turn removes it first, because the turn can
  end meanwhile; a refusal puts it back in its place, and text with no certain
  place returns to the message box.
- **Commit and push.** `gitCommit` always names its files, by the paths in
  `gitStatus`. `gitPush` sends `true` only after an alert that names the default
  branch. Both wait up to 10.5 minutes, past the computer's own limit. A commit
  that worked with a push that didn't says so and leaves **Push** to try again.
- **Triage.** `triageSession` settles, snoozes, wakes and shares what was read.
  `Workspace.shelf` puts a thread away unless it works or waits for an answer.
- **Read marks.** The computer's `lastViewedAt` counts. A mark made here is
  stored locally until the computer confirms it, and `ReadMark.next` decides
  after each list read whether it is still news. A mark never replaces a later
  one, or an unread mark made on the computer since. With an older computer, a
  read-only pairing or no connection the local record stays.
- **Not on the phone**: discarding or staging changes, branches, merges, and
  settings of an agent other than its model.

## Notifications while the app is closed (designed, not built)

iOS only delivers notifications to a closed app through APNs, and APNs needs
a server holding the app's push key, which the desktop must not hold. The
design keeps that server content-blind:

1. **Registration.** The app registers for remote notifications and sends its
   device token to the desktop over the pinned channel, through a new
   control channel `registerPushToken`.
2. **Sealing key.** At registration the phone also generates a 256-bit key
   and gives it to the desktop over the same channel.
3. **Sending.** When a run settles or an approval appears, the desktop posts
   `{deviceToken, ciphertext}` to the relay.
   - The ciphertext holds the kind, thread id and title, sealed with that
     key: ChaChaPoly via `node:crypto` on the desktop, CryptoKit on the
     phone.
   - The relay only forwards to APNs, with `mutable-content: 1`.
4. **Receiving.** A Notification Service Extension decrypts the payload and
   sets the title and body. If decryption fails, it shows a generic "Capsule
   needs you" notification.
5. **Opt-in.** It is opt-in in Settings, and the privacy copy changes to "an
   encrypted, content-free wake-up passes through Capsule's push service".
6. **Approval actions** work unchanged: the app connects, decides once, and
   never resends.

Until the relay exists, notifications come from the live connection, a 25 s
background grace period, and `BGAppRefreshTask`. The welcome screen covers pairing and makes no promise of background delivery.

## Sample workspace

`Store/SampleData.swift` holds fixtures for one project with five threads:
- a finished turn with steps and a two-file diff
- a pending approval
- a research answer with a table
- a snoozed one and a settled one

`Workspace.startSample()` loads them with no connection. Approval and question
cards use `canControl` for their waiting state so sample actions remain local
and available. At larger sizes, approval actions and work summaries stack.
Sample network requests return local data. Starting the sample drops every
live connection; leaving it, switching computer, or answering a real request
from a notification clears the sample and reconnects.
- **Sending** appends the user message and a fixed reply.
- **Approving** settles the sample run.
- **Thread actions**, settling, snoozing and the model edit the fixtures. The
  models have made-up names.
- **Commit and push** change a copy of the sample's Git status
  (`Workspace.sampleGit`) that starting the sample again resets.
- **Search** scans the fixtures.

Nothing leaves the device. It exists for App Review (guideline 2.1) and for
trying the app before installing the desktop. The App Review notes in
[mobile-release.md](mobile-release.md) point reviewers at it.

## App structure

| Folder | What lives there |
| --- | --- |
| `Connection/` | Pairing-link parsing, pairing exchange, Keychain, pinned trust, and the socket actor. |
| `Store/` | `Workspace` (the only owner of the connection), `ThreadModel` per open thread, the offline snapshot, and notifications. |
| `Model/` | Wire types (lenient decoding) and the unified-diff parser. |
| `Views/` | SwiftUI screens. |
| `Shared/` | Compiled into both the app and `CapsuleWidgets`: the Live Activity attributes, the widget snapshot, and the Allow once / Deny intents. |
| `../CapsuleWidgets/` | Widget extension (`dev.capsule.mobile.widgets`): the Live Activity views and the status widget. |

Rules the code keeps:

- **Never replay a write.** A call in flight when the socket drops fails with
  "check before trying again", and a write that times out says it may have
  arrived (`RemoteError.timedOut`). The composer keeps its text, approval cards
  re-enable, and a notification action that can't confirm posts "Couldn't
  confirm your answer" instead of retrying. `RemoteError.mayHaveArrived` marks
  these errors. `Unconfirmed` notes a message before it goes, on disk, and
  `ThreadModel.settleUnconfirmed` empties the box only when a message or queue
  entry with the same text and file count, newer than the send, turns up. There is no message id
  to match on, so anything less certain stays in the box. A `createSession`
  nobody confirmed is looked for (`Workspace.leftover`: new, same project and
  agent, no messages) before another is made.
- **Queue, don't block.** While a turn runs, the composer steers (above) or
  queues through `updateFollowUps`. The desktop sends queued prompts when the thread frees
  up, even with no phone connected. The queue arrives with the thread load
  (`getFollowUps`) and through `follow-ups-updated` state events.
- **Refetch on ready.** Every `ready` triggers a full read of the list data and
  the threads on screen (`Workspace.reloads`). Threads opened earlier take only
  their latest run and load when next opened: reading them all at once would
  pass the host's limit on calls in flight. The read runs beside the event stream, so
  `CatchUp` keeps what an event changed after the lists were asked for. Turns
  that ended and approvals that appeared since the last read notify as their
  events would have (`Workspace.take`). Events are applied on top; nothing is stitched together
  from missed events.
- **Backoff.** Retries start at 1.5 s and double to 30 s, with ±20% jitter.
  A network path change or returning to the foreground retries immediately.
  A computer that isn't on screen reads as offline from its first failed attempt
  until it answers (`HostWatcher.standing`), because a change at every attempt
  would rebuild an open computer menu and lose the tap.
  An unanswered ping after 25 s idle drops the socket.
- **Offline copy.** Projects, threads, latest runs, pending approvals and the
  last 60 messages of the 30 most recent threads are kept per host in
  Application Support. The copy uses file protection, is excluded from
  backup, and is shown with a "saved N ago" banner while disconnected.
- **Secrets.** Session tokens are kept in the Keychain
  (`AfterFirstUnlockThisDeviceOnly`), never in defaults or the snapshot.
- **Notifications.** Notifications are local only: an approval or question,
  and a live run reaching a final status. They are posted while connected,
  during a 25 s background grace period, and from `BGAppRefreshTask` checks.
  The wording is a Swift port of `packages/shared/src/notices.ts`
  (`Model/Notices.swift`): the thread's name is the title; the body says what
  happened and, for a failure, its first line, for a usage limit when it
  resets, for a question the question. A stopped turn posts nothing. Turn
  endings within a second of each other post as one notification ("2 threads
  need you") that opens the most urgent; approvals and questions post alone
  because each carries its own answer, and once each: `AnnouncedApprovals`
  remembers the last 200 across reconnects. A thread on screen is skipped only
  while the app is in the foreground. After each full read, active and watched
  computers clear delivered approval notifications that are no longer pending
  (`Notifier.settledApprovals`; ones delivered after the read began stay), and
  viewing a thread clears its own `run-` notifications. Replies are never shown. Remote push
  would need a relay service and is not implemented.
- **Editable while reconnecting.** `Workspace.mayControl` follows the
  pairing's scope even while the socket is down; `canControl` adds "connected
  now". The composer, approval and question cards stay on screen with
  `mayControl` and only their send buttons wait for `canControl`. Nothing is
  queued on the phone: a draft is text in the box, never a pending write.
  `ThreadModel.draft` holds it, so it belongs to the thread rather than the
  view. A send removes only what was sent; text typed meanwhile stays. An
  attachment that failed to upload blocks Send until retried or removed.
  `DraftFiles` keeps attachments, the skill, the unconfirmed message and review notes in
  Application Support, protected and out of backups, one hashed folder per
  thread. They go with the message, with the computer, or after thirty days. The sample keeps nothing.
- **Editing the queue.** `ThreadModel.editing` holds the queued message and the
  draft it displaced; the draft on disk stays the displaced one. Saving sends
  `{type: "replace"}`. The host refuses once the message has gone, and the edit then
  becomes the draft. Only files uploaded in this run of the app can be named
  again, so other messages with files offer no **Edit**.
- **Long conversations.** Turns load by page (`listRunPage`, 100 at a time), and
  older ones when older messages need them. Messages show even when the turns
  can't be read. Leaving a thread keeps its newest 60 messages
  (`ThreadModel.trim`), and only the last eight idle threads stay in memory.
- **Offline copy.** `Pacer` saves at most every 2 s while events arrive, however
  steady they are, and once more on leaving the app and when its grace period ends.
- **Reloads.** `replaceMessages` keeps earlier pages when the new page overlaps
  what is held, and drops them when it doesn't, so a gap never looks complete.
  `ThreadModel.noteInterruption` marks turns that were live when the connection
  dropped; the next load fetches their steps again, even if they have ended.
- **Which computer.** Every notification carries its computer's id, the active
  one included. Only another computer is named in the subtitle.
  Live Activity and widget links carry `host=<id>`; a link to a computer that
  isn't paired opens no thread and offers pairing. `Workspace.isMissing` is true
  only once the lists were read on this connection, so an unread list never says
  "Conversation not found". Pairing the same fingerprint again keeps the host's id
  (`PairedHost.joining`).
- **Picked photos.** `PendingAttachment.places` gives each picked photo its place
  before its data arrives, so order holds and Send waits. A failure stays on the
  photo with a retry.
- **Streaming replies.** `LiveReply` redraws about twelve times a second.
  `StreamedMarkdown` keeps the blocks before the last blank line and parses only
  what follows; nothing unfinished goes into the Markdown or code caches.
- **Charts and mockups.** `ChartSpec` reads a closed `chart` fence by the same
  rules as `chart-spec.ts` on the computer, so change both together. Bars whose
  names don't fit become rows with the name and value over the bar; the rest is
  Swift Charts. A mockup (`html preview`) loads in a `WKWebView` with scripts
  off, no stored data, a `default-src 'none'` policy and every navigation but
  its own refused. `-CapsuleFixture visual` shows one of each.
- **Goals.** `GoalStrip` shows the thread's goal over the message field from
  the state the host sends; Resume and Clear need a control pairing.
- **Uploads.** The host remembers uploaded files only while it runs.
  `Uploads.send` recognises its refusal, uploads the kept data again and
  resends once. The refusal comes before anything is recorded.
- **Activity age.** `LiveActivities.heard` stamps an activity with when its own
  computer was last heard, so a saved copy never looks current. The widget
  stops presenting its counts as current after 15 minutes.
- **Sample project.** `SampleProject` fills the project sheet. In debug builds,
  `-CapsuleFixture question|visual|held|limit|empty|noprojects|links|pair|untrusted|network|offline` with
  `-CapsuleSample YES` opens states the sample doesn't reach by itself.
- **Links.** `TextLinks` handles taps in replies, Markdown files and pull
  requests. `LinkRule` opens http, https and mailto; anything else shows its
  address. Scheme-less links are read as files. So is a project image in a reply
  (`FileRef(image:)`); a web image still waits for a tap.
- **Shortened messages.** `Workspace.loadWhole` reads a cut message from its turn
  when that text continues what is shown, or else from `listMessages`. Copy under a reply
  loads it first and copies nothing if that fails; the menu's Copy and Share say
  "shortened" until then.
- **Reading direction.** `reads(like:)` lays a paragraph, list item, quote or
  question out from its first letter outside code, whatever the phone's language.
- **Worktrees.** Files, file search and file links pass the thread's
  `workingDirectory` as the root when it differs from the project's. The host
  checks that it belongs to the project.
- **Removed from the queue.** Undo adds the prompt again and moves it to its old
  place. With no turn running, or when the host refuses its files, the text goes
  back in the message box instead, because adding it would send it at once.
- **Held queues.** `FollowUps.held` is shown with **Send now**, which sends
  `{type: "release"}`.
- **Refreshing.** `Loadable` loads again on pull and on reconnect, and keeps
  what it has when that fails.
- **Checking a socket.** After a network change or a return to the app,
  `Connection.checkNow` pings with 3 s of patience and starts over when nothing
  answers, instead of waiting for the next 25 s keep-alive.
- **Another certificate.** `PinnedTrust` records a refused certificate, and the
  connection reports `.untrusted` rather than an ordinary retry. It tries again
  every 30 s and looks for the computer elsewhere on the network.
- **Links from outside.** `PairingView(initialLink:)` shows a
  `PairingProposal` and contacts nothing until Pair is tapped. The token is
  never shown.
- **Newer values.** Roles, run statuses and approval statuses are `OpenEnum`s:
  a value this version doesn't know decodes as `unknown`, not as a failed list.
- **Out-of-order runs.** `Run.supersedes` keeps an older live copy of a turn,
  such as a late `sendMessage` result, from replacing its finished one.
- **Replies in parts.** Each saved assistant message ends one `LiveReply`; the
  next chunk starts another below it. A snapshot chunk that repeats the saved
  part shows only what follows it.
- **Status after reading.** A failed turn counts toward **Needs you** (and the
  widget) only until the thread is opened after it ended.

## Live Activity and widget

Supervision without opening the app, built on what the socket already
carries. No server is involved.

- **Starting.** `Workspace.supervise(_:)` runs after every applied event.
  A live run starts or updates the thread's activity; a settled run ends it
  with its final state and `dismissalPolicy .after(+15 min)`. ActivityKit
  only allows `Activity.request` from the foreground, so a run that starts
  while the app is suspended gets no activity. Push-started activities need
  the relay described above.
- **Step text.** Each running `tool` event's `ToolStep.sentence` ("Running
  npm test") is kept per thread in `liveSteps`, so the activity follows turns
  whose thread isn't open.
- **Budget.** `LiveActivities` sends phase changes (an approval arriving)
  at once and coalesces step changes to one update per 2 s.
- **Activities aren't Sendable.** The controller stores activity ids and
  looks each activity up again inside a detached task to update or end it.
- **Reconciling.** `reconcileActivities()` runs at launch and after every
  refresh. It adopts the activities on screen, ends those whose turn finished
  while nothing was listening with their final state, and removes those of
  unknown threads and forgotten computers.
- **Going stale.** Content carries a stale date 15 minutes out, renewed every
  5 minutes while connected. When the background grace period ends it drops to
  one minute. A stale working activity shows when it was last heard from
  instead of a running clock.
- **Handlers.** `installHandlers()` runs in the app's `init`, because iOS starts
  the app without a window to run an intent or a notification action. A thread to
  open waits in `Router.pendingThread` for the first window.
- **Allow once / Deny.** `AllowOnceIntent` and `DenyIntent` are
  `LiveActivityIntent`s with `authenticationPolicy = .requiresAuthentication`.
  The system runs `perform()` in the app's process (verified in the
  simulator's AppIntents log), where `ApprovalHandling.answer` routes to
  `resolveFromNotification`, the same never-retry path as notification
  actions. `perform()` can be re-run, so `AnswerClaims` lets each approval id
  through once and releases it only when the answer couldn't be confirmed; that
  also posts "Couldn't confirm your answer". The activity's `hostID` sends the
  answer to the computer that asked, after switching to another one.
- **Widget data.** When a run, message or approval changes, `publishWidget()` writes a
  `WidgetSnapshot` (counts and up to four threads) to the App Group
  `group.dev.capsule.mobile.shared` and reloads the `CapsuleStatus` timeline. It
  skips unchanged snapshots and reloads at most every 30 s, except when the
  "needs you" count changes; a change inside that window reloads at its end.
  Switching computer publishes at once, and forgetting the last one clears it. Both privacy manifests declare App Group
  defaults (`1C8F.1`).
- **Opening.** Both surfaces open threads through `capsule://thread?id=`,
  the same route as thread links and quick actions.
- **Checking.** In a Debug build, `-CapsuleSample YES -CapsuleActivity YES`
  starts the sample approval's activity.

## Design

- **Palette.** A warm paper canvas (`Screen`) in light mode; in dark mode the
  desktop's warm graphite (`#1A1917`), with cards and bubbles a step above it.
- **Increase Contrast.** `Hairline`, `Subtle`, `SubtleStrong` and the
  secondary, muted and tertiary text colours have high-contrast variants in both
  appearances: hairlines at least 3:1 and text at least 7:1 on the screen and card
  colours. Change them together so their order holds.
- **Edges.** A resting surface has a 0.5 pt hairline; only a flagged request's red
  edge is 1 pt.
- **Graphite.** Graphite is the primary action colour in both appearances.
  The launch screen uses graphite. Welcome follows the selected theme,
  with a serif heading, pairing steps and an inverted pairing button.
- **Messages.** Your messages sit in a neutral bubble; replies are plain text
  on the screen colour, streaming and settled alike. A conversation starting
  today skips its first date label.
  The transcript keeps separators at midnight.
  Everything uses the system font.
- **Conversation list.** "Waiting on you" leads, longest wait first, as cards that
  carry the whole `RequestSummary` or question. `QuickAnswer.offered`
  decides whether Deny and Allow once are on the card: the sentence holds the
  whole request, nothing was flagged, it isn't truncated and a one-time yes is
  accepted. Otherwise the button only opens the conversation. Answers are
  ignored for 0.6 s after the card appears, its request changes, or it moves
  without being scrolled, so an answer can't land on the card that took its
  place. "While you were away" follows as ordinary rows, and those conversations
  are left out of "Recent": failed and unopened, then pinned, then latest
  activity. The "Recent" heading goes when it is alone. **Group by project** splits that part by
  project. `RowStatus` picks the
  symbol and word that open a row's second line, and `Workspace.outcome(of:)`
  what follows. The header counts `needsApproval` and `working` conversations. `-CapsuleFixture risky` shows a
  request with warnings, and `-CapsuleSheet settings|new` opens those sheets.
- **New conversation** (`Views/NewThreadView.swift`). Where it runs is a card of
  `PlaceRow` menus; a lone project isn't a menu. The message box matches the
  conversation's and shares `DictationControls`. No title is sent, so the engine
  names the conversation from the first message. Plan mode is set before the message
  goes. Once the conversation exists the sheet closes: if the message didn't go, its
  text, files and skill move to the conversation's box with the reason.
- **Settings** (`Views/SettingsView.swift`, `Views/ComputerSettings.swift`).
  `ComputerList` orders pairings and folds ended ones; `ComputerStanding` is the
  only place a computer's state gets its words and colour. The
  `-CapsuleFixture computers` launch argument shows sample ones.
- **Pairing** (`Views/PairingView.swift`). The camera, the steps and a link box;
  a link from outside shows the confirmation instead. The simulator has no
  camera, so `-CapsuleSheet pairing -CapsuleCamera ready|live|denied` shows
  those layouts in debug builds. `WideButton` is the one full-width action,
  shared with a computer's page.
- **Project** (`Views/ProjectInspector.swift`). `BranchSummary` puts the branch's
  state in words and says nothing about a remote it wasn't compared with.
  `PullRequestRow.standing` picks one status, worst first. Every sheet closes
  with the same button at the leading edge. In debug builds `-CapsuleOpen <thread>
  -CapsuleSheet project|files|pulls` opens a tab.
- **Finished work.** "Worked for 2m" has no icon and a hairline under it; only a
  failure or work in progress carries a mark.
- **Same-named computers.** `PairedHost.distinguisher(among:)` adds the address or
  port in Settings and the computer menu.
- **Navigation.** iPhone uses a `NavigationStack` path; iPad uses a split
  view. Search and compose sit in the bottom toolbar; compose opens the form in
  the latest project and lists projects on touch and hold. A thread's title and
  project are the system title and subtitle, with rename, pin, unread,
  settle, snooze and archive in the title menu. The trailing menu holds the project, copy actions
  and the sample exit. Leaving the sample clears both the
  selection and navigation path. The thread list keeps Exit in its toolbar.
- **Deployment target.** iOS 26, for Liquid Glass, toolbar spacers and the
  bottom search item.
- **iOS 27.** SDK 27 APIs are gated with `#available`; today that is
  `toolbarMinimizationBehavior` on the list's bottom bar.

## More features

- **Dictation** (`Store/Dictation.swift`). `SpeechAnalyzer` with a
  `SpeechTranscriber` (volatile results), fed from an `AVAudioEngine` tap
  through an `AVAudioConverter` into `bestAvailableAudioFormat`. On-device
  only; assets install on first use. The transcript lands in the draft and is
  never sent automatically. The idle timer is off while it listens, and a change of audio
  route stops it and keeps what was heard.
- **Files by name.** `FileMention` reads an `@name` at the end of the draft and
  `searchFiles` fills the list; the path goes in as text, as on the desktop.
- **Agent commands.** `harnessStatus` (a read channel) returns
  `parsed.availableCommands`; the composer lists them under `/` beside
  skills. The answer is cached per thread for five minutes, because asking
  reaches the agent. Sending is an ordinary `sendMessage` of `/name args`.
  Both routes: direct mode reports commands from ACP
  `available_commands_update`; a Gateway thread shows whatever its status
  reports, often nothing.
- **Other computers** (`Store/HostWatcher.swift`). Up to three paired
  computers besides the active one keep their own `Connection` and load only
  threads, latest runs and pending approvals. They notify (the notification's
  `hostID` names the computer), answer approvals directly, and stop with the
  active connection 25 s after the app goes to the background, unless it came
  back first. Opening one of their
  threads activates that computer. How their turns stood is kept between launches
  (`Persistence.runsElsewhere`, without prompts), so a background check can tell which ended. That
  check waits up to 10 s for every computer, not just the active one.
- **Inspector.** At regular width, changes and the project open with
  `.inspector`, and `SidebarRoom` hides the split view's sidebar while one is
  open. On compact width they stay sheets: an inspector attached there, even
  hidden, takes over the root `NavigationStack`.
- **Windows.** `WindowGroup("Thread", id: "thread", for: String.self)`;
  visible threads are a set, one entry per window, so notification
  suppression is right with two windows.
- **Share extension** (`CapsuleShare`, `dev.capsule.mobile.share`). Writes
  `SharedItem` JSON, reduced JPEGs and UTF-8 text files up to 3 MB to `Inbox/<id>/` in the App Group. An
  extension can't open its app without private API, so the app checks the
  inbox when it becomes active and presents `NewThreadView` prefilled. Items
  expire after a week. Starting one or choosing Discard removes it; keeping it
  for later, or swiping the sheet down, offers it again after the app has been
  away. The next share is offered when the sheet closes (`Router.offerShare`).
  A share waits while there is no paired computer or the sample is open.
- **Ask about lines.** `PatchLines` takes an `ask` closure; tapped lines form
  a range and `PatchLines.quote` writes `path` lines N–M plus a diff block
  into `pendingInsert`.
- **Changes review** (`Views/DiffView.swift`, `Views/PatchLines.swift`,
  `Model/ChangeList.swift`). `FolderGrouping` strips the folder every file
  shares and groups the rest; the same order drives the pager's previous and
  next. `ViewedMarks` keys a mark by run and by path, status and counts, in
  `UserDefaults` (`diff.viewed.v1`, newest 40 runs). The desktop hashes the
  patch instead; the phone's list has no patch, and a run's diff is fixed by
  its checkpoints. The title menu (`toolbarTitleMenu`) lists the thread's
  finished turns with a checkpoint and the working tree (`gitStatus` /
  `gitDiff`). Branch scope is not offered: no read channel returns a branch
  comparison's file list. The parser turns `@@` headers into
  `UnifiedDiff.Hunk` ("Lines 26–32") and `new file` / `deleted file` /
  `rename from` into the patch's `status` and `oldPath` instead of rows. File
  headers are read only before a file's first `@@`, so a removed `-- comment`
  stays a line; quoted and spaced paths are decoded.
  Wrap, Hide whitespace and the one-time tap hint are `@AppStorage`.
- **Review comments.** Notes on selected lines are `ReviewComment` values in
  `Workspace.reviewComments`, per turn, kept by `DraftFiles`. **Add to message** writes `ReviewComment.block`, the desktop's
  "Review comments:" format, into `pendingInsert`; nothing is sent.
- **File kinds** (`Model/FileKind.swift`). One table, mirroring the desktop's
  `file-kind`, gives each name an SF Symbol or letters and a theme tone;
  `FileGlyph` draws it in every file list.
- **Skill picker** (`Views/SkillPicker.swift`). A sheet with `.medium` and
  `.large` detents. `SkillSearch.rank` orders name prefix, word start, name or
  id substring, then description; with no query, recent first (`RecentSkills`,
  six ids in `UserDefaults`). The composer's "/" list uses the same ranking.
- **Pull request detail.** `getPullRequest` (read) decoded leniently into
  `PullRequestDetail`; files open the patch from its `diff`.
- **Syntax colour** (`Model/SyntaxHighlighter.swift`). A single-pass
  scanner for comments, strings, numbers and keywords in about fifteen
  languages; unknown languages stay plain. Results are cached by text.
- **Localization.** String Catalogs for the app, widget and share targets
  plus `InfoPlist.xcstrings`; `SWIFT_EMIT_LOC_STRINGS` is on. After adding
  strings, build and run `xcstringstool sync` with the targets'
  `.stringsdata`, as the catalogs aren't synced by command-line builds.
- **Theme.** `display.theme` (system, light, dark) through
  `preferredColorScheme`. The reading font and the computer's backdrop are no
  longer options on the phone; `RetiredPreferences` drops what earlier versions
  stored for them.
- **While you were away** (`Store/Workspace+Brief.swift`). `awaySince` is
  set when the app goes to the background; `brief()` lists latest runs that
  settled between then and the return to the app and that haven't been read
  since, each with
  `Brief.headline` of the agent's last reply (first prose sentence, openers
  like "Done." skipped). Built from data the list already has; no new call.
- **Harness marks** (`Views/HarnessMark.swift`). The desktop's marks: the
  SVG imagesets in `Assets.xcassets/Harness` are generated from
  `apps/desktop/src/renderer/src/lib/provider-marks.ts` (MIT-licensed
  LobeHub icons). A variant id wears its product's mark (`claude-code` →
  Claude). Brand colour only where it reads (relative luminance ≥ 0.12),
  otherwise the text colour; agents without a mark get the same two-letter
  monogram as the desktop. When the desktop adds a mark, run
  `node apps/ios/scripts/generate-harness-marks.cjs` from the repository root
  and add its entry to `Harness.marks`. The script spells out SVG arc flags
  (`01` → `0 1`): iOS's SVG renderer misreads the compact form browsers
  accept, which bent the Codex and Gemini marks out of shape.
- **Composer.** The glass field names the agent in its placeholder. The add menu
  groups available attachments and skills. Active plan and skill chips sit
  above the draft. Dictation and accessibility sizes move controls below
  the field. At accessibility sizes, the timer stays in the work log.
  The compact run strip limits its type to XXXL to leave room for Stop.
  Press and scroll animations respect Reduce Motion.
- **Settled turns fold** (`TranscriptItem.build`, `WorkLogView`). As on the
  computer: prompt, then one fold ("Worked for 3m", "You stopped after 40s",
  "Interrupted after 2m" when the run's error starts with "Interrupted") with
  the end time, then the agent's last message. The fold holds the steps,
  reasoning (`thinking` events, consecutive chunks joined), notes
  (`approval.resolved` unless you allowed it, which its step says, `question.answered`, `compaction`) and the agent's
  interim messages, merged by time (`WorkEntry.timeline`). Other event types
  are ignored, so a new desktop event never shows raw. A search hit inside a
  fold opens it (`ThreadModel.openFolds`). A live turn's work is its last row.
  A step reads as its `purpose` when the agent gave one, shows the lines it
  added and removed (`details.changes`), and opens to them in `PatchExcerpt`,
  24 lines at a time.
- **Compaction.** A turn whose prompt is `/compact` or `/context-compact`
  renders as one divider (`CompactionDivider`), hiding the prompt and the
  agent's summary.
- **Run log pages.** `listRunEventPage` returns the newest 200 events and a
  `before` cursor; the fold says "Earlier steps are on your computer" with
  **Show earlier**, which pages back with that cursor.
- **Files in replies.** A code span that `FileRef.read` (a port of the
  desktop's `readFileRef`) takes for a file becomes a `capsule-file://` link;
  the transcript's `openURL` handler opens `FilePreviewView`, scrolled to the
  line when the span named one and the preview holds it.
- **Long prompts.** A message of 16 or more wrapped lines shows its first 8
  with **Show full message**.
- **Deny and reply.** Denies, then focuses the composer through an empty
  `pendingInsert`; the agent hears why from the next message.

## Performance

- **Transcript.** The transcript is a plain `VStack`, not lazy: exact
  heights keep it opening at, and pinned to, the newest message. Pages load
  60 messages at a time, settled turns fold their steps and interim messages
  into one row, and Markdown parses are cached (`MarkdownBlock.cachedParse`,
  an `NSCache` keyed by text).
- **Observation.** `ThreadModel`, each run's `RunLog` and each streaming
  `LiveReply` are separate observable objects, so a streaming token redraws
  one bubble, not the thread.

## Building

`apps/ios/project.yml` is the source of truth; run `xcodegen generate` in
`apps/ios` after adding files. Two targets ship: `Capsule` and the embedded
`CapsuleWidgets` extension. Both carry the App Group entitlement. The generated project is committed. Tests use
Swift Testing (`CapsuleTests`). Releasing is in
[mobile-release.md](./mobile-release.md).
