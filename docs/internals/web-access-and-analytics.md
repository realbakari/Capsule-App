# Browser control and product measurements

## Host boundary

The same renderer is served by `@capsule/remote`. There is no hosted execution
service or replacement agent runtime. Direct work stays in the host's installed
CLI; Gateway threads keep their route and execute wherever that Gateway runs.

The existing `read` grants are unchanged. The `control` grant adds exactly the
channels in `CONTROL_CHANNELS` (`ipc-scopes.ts`): conversations and their queue,
turns, steering, once-only approvals and answers, triage (`triageSession`), the
model (`discoverHarness`, `setSessionModel`), and `gitCommit` and `gitPush`. Each
has an argument rebuilder in `remote-control.ts`; one without is refused. A push
to the default branch is refused until the device says so by name
(`toDefaultBranch`), and nothing reaches force push, discard, pull or branches.
`setSessionModel` sets the model alone, since `setHarnessOption` also carries
permissions. It cannot mint
grants, change settings, write files directly, attach local paths, administer
channels, or open a terminal. New conversations target an existing project and
are forced to local workspace mode and strict permissions. Approval decisions
are once-only or deny. Existing conversations retain their host permissions.
Agents may still execute commands and edit files under those permissions.

Unknown channels default to denied. Scope checks run before main's validated
argument projection. Socket expiry and revocation recheck queued execution and
outbound replies. Revocation blocks new work, but does not cancel an already
accepted run. Reconnection refreshes state and never replays uncertain writes.

## Share links and presence

A share link is a `ShareGrant { id, sessionId, createdAt, expiresAt?, revokedAt?, label? }`
in the `share_grants` table (migration 23). Only a SHA-256 of the link secret
is stored; the URL carries the secret in its `#share=` fragment and is returned
once by `createShareLink`. Revocation sets `revoked_at`; deleting the thread
cascades the row away.

The server stays thread-agnostic. A socket whose first frame is `{ share }`
instead of `{ token }` is handed to `attachShareViewer`
(`packages/remote/src/share.ts`), which asks the host's `ShareAccess` three
things: `resolve` (secret to live grant), `invoke` (the one allowlist) and
`event` (what to forward). The grant is resolved again before every call and
every outbound frame, so revocation or expiry refuses the next request even
before `revokeShare` closes the socket with 4401.

The allowlist is `apps/desktop/src/main/share-scope.ts`. Anything not named is
refused with one message. Thread reads (`listMessages`, `listMessagePage`,
`threadMarkdown`, `getFollowUps`) require the grant's session id; run reads
(`getRun`, `listRunEvents`, `listRunEventPage`, `listArtifacts`, `turnDiff`)
require a run of that session; `messageImage` and `messageText` require a message of it. The
app-wide reads the renderer makes at startup are answered with the thread's
slice: `listSessions` and `listProjects` return one row each, stripped of
folders and live agent identities; runs drop `workingDirectory`, `revision`
and verification evidence; settings are defaults plus appearance; skills,
harnesses and fork lists are empty. Events pass only for that thread's
messages, runs and approvals; state and connection events stay local.
`share-flow.test.ts` drives the real server and engine through every refusal.

Presence comes from the same server. Each live socket is a
`RemoteViewerRecord`; a paired device's thread is the session id of its last
`listMessagePage`, `listMessages` or `listRunPage` call (`viewedSessionId`), a
share link's is its grant's. `aggregatePresence` groups them into
`ThreadPresence { sessionId, viewers: { kind: "browser" | "phone" | "share-link", label, since }[] }`.
The `threadPresence` channel and every share-link channel are writes in the
scope table, so neither kind of viewer can list other devices or links.
`threadMarkdown` is a read: it is the thread a reader can already see.

Turning access off forgets every pairing. `RemoteAccessLifecycle.follow` clears
the stored phone sessions once the listener has stopped and before another can
start, so off and on again loads none of them. Starting with access off and
quitting are not that change and keep them. If the listener cannot stop, or the
stored sessions cannot be cleared, the error shows in Settings, the next settings
save retries, and no listener starts until the sessions are gone. Share grants are separate and stay until revoked or expired.

Two kinds of event leave main. `EventFanout.broadcast` carries conversation
news to the window and every subscriber. `EventFanout.toWindow` carries commands
given on this computer (menu, tray, notification, `capsule://` link)
and the agent browser's open and access requests. These never reach a paired
device: it runs the same renderer and would act on them. `WindowCommands` holds
one command until the workspace has painted, so it survives a closed window, a
reload and a renderer crash.

The browser bridge now maps wire event names (`capsule:event:message`) to the
renderer's keys (`message`). Before this, paired browsers received no live
events and relied on reconnect refreshes.

## HTTPS deployment

For a browser on the host, use Settings → Devices & access → Remote access → This
computer. For another device, terminate HTTPS using a trusted reverse proxy or
private-network tunnel on the same host. Start Capsule with:

```sh
CAPSULE_REMOTE_PUBLIC_URL=https://capsule.example.com \
CAPSULE_REMOTE_PORT=51101 \
/Applications/Capsule.app/Contents/MacOS/Capsule --remote --no-open
```

Proxy that origin's `/`, `/pair`, and WebSocket `/rpc` to
`http://127.0.0.1:51101`. Preserve the browser Origin and either the public Host
or the upstream Host. Use a valid TLS certificate. Do not bind the upstream
listener to the LAN. Do not log pairing request bodies or WebSocket frames.
The URL must be an HTTPS origin with no path, query or credentials. Port is
optional. Without it the listener asks for the port it used last time, kept in
`state/remote-port` under the user data folder, and takes an ephemeral one only
when that port is busy (then remembers the new one). Share links depend on this:
their grants survive a restart in the database, and the URL carries the port. A
proxy still needs the configured port, which is never overwritten.
Environment changes require restarting the host.

The server does not trust forwarded-protocol headers. It requires the configured
Origin and a loopback peer for proxied control. Cross-origin pairing and socket
upgrades are rejected. Plain LAN HTTP grants remain read-only. The UI disables
control pairing on that listener. Tokens remain in URL fragments/session storage,
not query strings; grants expire after five minutes and devices after twelve hours.

This is a host-served web workspace, not a centrally hosted account portal.
Managed tunnels, automatic host discovery, a background service independent of
Electron, and multi-host account login are not part of this change. Hosting the
marketing renderer alone does not expose a user's machine.

## Analytics boundary

`ProductAnalytics` is main-process-only and defaults off. Its methods construct
fixed event properties rather than accepting arbitrary renderer capture data.
The public ingestion configuration is in `analytics-config.ts`; it is not a
personal or management credential. No management key belongs in a distributed
build. `CAPSULE_ANALYTICS_DISABLED=1` overrides saved consent; smoke tests also
disable delivery. The install UUID is persisted only after consent, inside the
profile's state folder, and removed on withdrawal.

Delivery uses HTTPS, rejects redirects, times out after five seconds, batches at
most twenty events, and bounds the memory queue to one hundred. No disk spool,
raw-error logging, autocapture, replay, or historical backfill. Failed batches
are dropped. The startup event also occurs after opt-in during an open app;
interpret it as analytics-session start rather than an exact launch counter.

## Owner dashboard setup

In the analytics project's dashboard, create these trends using the emitted
events. This requires project access, not changes to the app or a private key
in the client:

| Chart | Event / aggregation | Breakdown |
|---|---|---|
| Active installations | `installation_active`, unique distinct IDs per day | `app_version`, `platform` |
| Harness adoption | `run_started`, total events | `harness`, `route` |
| Run outcomes | `run_finished`, total events | `outcome`, `harness` |
| Turn duration | `run_finished`, median and p95 of `duration_ms` | `harness`, `route` |
| App memory | `performance_sample`, median and p95 of `app_memory_mb` | `app_version`, `platform` |
| App CPU | `performance_sample`, median of `app_cpu_percent` | `app_version`, `platform` |

Filter failure rate to failed/blocked outcomes; do not label user cancellations
as failures. A run can finish after the app or consent session ends, so do not
assume starts equal finishes. Installations are not people. These samples cover
consenting installations only; no universal user count is available. Run duration
includes waiting and approvals, not just model inference. Tokens and costs are
not emitted. Do not turn on provider-side enrichments that contradict the policy.

Verify with `node scripts/verify-web-access.mjs`. This runs real local-server
pairing/authorization tests, analytics payload/withdrawal tests with an injected
transport, and renderer interaction regressions. Tests never contact the live
analytics project.

## Dead connections

The server pings every socket every 30 seconds and terminates one that has not
answered since the last ping, so a device that slept is not listed as viewing for
hours. The browser side cannot see a dead socket either: on `online`, `pageshow`
and becoming visible, `remote-bridge.ts` dials at once when disconnected, and
otherwise sends one cheap read and replaces the socket if nothing at all arrives
within three seconds. Calls give up after two minutes. Nothing is ever resent.

`lanAddresses` drops self-assigned addresses and lists tunnels and virtual
machine bridges last, because the first address goes into the pairing link. The
Host check accepts those addresses and `<hostname>.local`; a page asked for under
any other name gets a short explanation that does not repeat the name.
