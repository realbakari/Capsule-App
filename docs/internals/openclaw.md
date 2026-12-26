# OpenClaw notes for Capsule

Capsule talks to OpenClaw only through the public Gateway. This page is the implementer cheat-sheet. The product boundary is in [ARCHITECTURE.md](../../ARCHITECTURE.md).

## Packages

Pin the **beta** dist-tag until OpenClaw publishes a non-reserved `latest`:

- `@openclaw/gateway-client@2026.8.1-beta.3`
- `@openclaw/gateway-protocol@2026.8.1-beta.3`

`latest` is currently a `0.0.0` placeholder and will not work.

## Handshake

Live handshake testing requires an explicit `CAPSULE_TEST_GATEWAY_URL` pointing
to a disposable Gateway, plus `CAPSULE_TEST_GATEWAY_TOKEN` when needed. Normal
tests never auto-discover the developer's Gateway or create sessions there.

1. Connect WebSocket to `ws://127.0.0.1:18789` (or configured URL).
2. Wait for `connect.challenge` (`nonce`, integer `ts`).
3. Persist an Ed25519 device identity, sign the challenge-bound payload (`signedAt` = challenge `ts`), and send `connect` with `minProtocol: 4`, `maxProtocol: 4`, `role: "operator"`, plus the shared Gateway token on loopback.
4. Persist `hello-ok.auth.deviceToken` when issued. Never log it.

Capsule identifies as `clientName: cli`, `mode: ui`, `displayName: Capsule`. The Gateway's client-id registry is closed; unknown ids are rejected. Device keys live under the app user-data `identity/` directory (`0600`), not SQLite. Loopback pairing is usually auto-approved; otherwise run `openclaw devices approve <requestId>`.

## Methods Capsule uses

| Method | Why |
|--------|-----|
| `agents.list` | Present OpenClaw agents without duplicating the runtime |
| `sessions.create` / `sessions.send` / `sessions.abort` / `sessions.steer` | Conversations, ACP slash commands, cancellation, steer |
| `sessions.list` / `sessions.subscribe` / `sessions.messages.subscribe` | Roster + live transcript |
| `chat.history` | Reconnect recovery |
| `config.get` / `health` | acpx enablement and `permissionMode`. Do not rely on `plugins.list` — some Gateway builds reject it. |
| `channels.status` | Gateway messaging channels |
| `exec.approval.resolve` | Host exec approvals |
| `artifacts.download` | Transcript-backed files |

Advertise `tool-events` or live tool streaming never arrives (the handshake still succeeds).

Subscribe to `sessions.messages.subscribe` with `{ key }` **before** sending a
turn. `includeApprovals` is not a supported subscription parameter and causes
validation failure. Only an unknown-method response permits the legacy stream
fallback; other subscription errors surface before the prompt is sent.
A subscription lasts only as long as its socket, and the client reconnects on
its own, so the adapter subscribes again to every session it has watched on
each hello. Callbacks from a client the adapter has replaced are ignored. A
reply that completes entirely while the socket is down is not replayed.
The adapter announces each close and each hello through `onConnectionChange`,
and the engine forwards the fresh status as its `connection` event, so the
window's Gateway banner follows a dropped socket and its return without a
manual reconnect.
The engine keeps one adapter for its whole life. Connect opens a new client
beside the current one and swaps only when the new one says hello, then stops
the old. If it fails, the new client is stopped and the old one keeps its
connection, or keeps reconnecting. The exception is a Gateway that answers
`PAIRING_REQUIRED`: that client is kept asking, and takes over once the device
is approved, until the next Connect or disconnect. An attempt overtaken by a newer one is
rejected. A `wss` address without a port means 443; a `ws` one means 18789.

A control command such as `/acp status` marks the frames on its session as its
own answer, not the turn's. Approval requests are never taken for one, nor is
a frame carrying the run id of a prompt the adapter sent, unless its text is
itself a control reply.

Neither is the lifecycle frame of a turn that ended while the socket was down,
so on each hello the engine reconciles (`reconcileGatewayRuns`) every open run
that reached the Gateway against `sessions.list` (`sessionActivity`). A session
with `hasActiveRun: true` keeps its run running. One with `hasActiveRun: false`,
or no longer listed, settles its run: completed when a reply was recorded,
otherwise cancelled with "its result didn't arrive". When the Gateway cannot be
asked, or its row does not report `hasActiveRun`, the run is aborted there
(`sessions.abort`) and settled as cancelled with a message saying Capsule could
not confirm how it ended, rather than left running and blocking the thread.

An approval names the Gateway's run, or only its session, at the top of the
event or inside `request`. The adapter gives it the id of the Capsule run it
belongs to before anything hears it. When no way of answering works, the reason
kept is the first refusal that is not an unknown method.

When `config.get` fails, the acpx `permissionMode` is unknown, not missing.
Doctor says it could not read it, and `approve-all` is not written over it.

Answering a Gateway approval puts the run back to `running` once no other
request on it is pending, as the direct route does. Deleting a thread force
stops its running turn first (`sessions.abort`, then `/acp close` for a harness
thread), and runtime frames that arrive for a run whose row is gone are dropped.
`session.message` carries a persisted whole message, not a text delta or a
turn-end event. Only assistant rows supply prose. User and tool rows are ignored.
The message timestamp associates a delayed snapshot with its originating run;
snapshots replace partial buffers and duplicate replies are not appended again.
An empty terminal output or a late send acknowledgement must not erase a reply.
Several assistant snapshots remain separate messages, not a repeated aggregate
on completion. Control output is filtered on both the reply and result paths.

Run outcome comes from terminal state/status/phase, with errors and cancellation
checked before successful completion. Nested lifecycle phases are read only
on the lifecycle stream, never from an individual tool's status. Legacy
protocol-prefixed failure frames still surface as errors; mentioning an error
or quoting an ACP failure code inside ordinary prose does not end the turn.
Thinking and command streams stay in diagnostics, not assistant replies.
Control replies cannot emit a terminal outcome for a working parent run.

Completed Gateway runs keep their completion status independently of Capsule's
local verification result. Assistant text, including claims that tests passed,
does not count as execution evidence. Saved local checks are explicit desktop
actions, not Gateway RPCs, and certify only the recorded local revision. Direct
ACP runs follow the same rule. No remote-host verification is implied.

Session-key route selection also governs Stop, Close and option changes. Direct
turns must not call Gateway cancellation. Unsupported direct changes throw
before persistence; both routes refuse live cwd retargeting. `DirectAcpHost`
is a native CLI transport, not another Gateway. See [harnesses](harness.md).

A turn is recorded before it is sent. Any failure before the Gateway accepts it
(no connection, a session that cannot be created, a rejected `sessions.send`)
ends that run as failed with the error. Stop on a Gateway run that has no
Gateway run id cancels it locally, because the Gateway has nothing to abort; a
stranded run never blocks Apply, restores or saved checks on the folder. If
`sessions.send` returns after that Stop, the turn stays cancelled and the new
Gateway run is aborted. When Stop cannot reach the Gateway at all (the abort
fails and the adapter no longer reports `connected`), the run is still
cancelled locally, and its `cancelled` event says the Gateway was not told,
so the next send and the queued follow-ups are admitted. A connected Gateway
that refuses the abort leaves the run running and Stop reports the error.

Gateway approvals have no local callback; the persisted record is the whole
state. Turn end, Stop and the output limit settle every pending approval on
the run, whichever route asked it, as `cancelled` and emit `approval`, so the
card closes. A decision is saved before `resolveApproval` is sent; if the
Gateway does not take it, the record goes back to `pending` (or to
`cancelled` when the run ended meanwhile), `approval` is emitted again, and
the person sees "The Gateway didn't take that answer".

## What Capsule must not do

- Import `openclaw/src/**`
- Embed or fork the Gateway
- Speak messaging-channel protocols itself
- Treat `hello-ok.features.methods` as a complete method dump

## Discovery

ACP spawn and cwd tuning resolve local whitespace-containing folder paths at
the adapter boundary, since quoting cannot protect a slash-command token.
Only loopback endpoints may use local private aliases; remote endpoints need
host-side paths. The original project path is not rewritten. See the
[harness transport notes](harness.md) for alias lifetime and tunnel limits.

1. Settings URL
2. `~/.openclaw/openclaw.json` `gateway.port` / remote URL
3. `127.0.0.1:18789`

Bonjour (`_openclaw-gw._tcp`) is documented by OpenClaw and not yet consumed.

## Channels

Install channel plugins on the Gateway. Capsule lists them via `channels.status` and traces channel message → OpenClaw session → Capsule run. Private keys stay on the Gateway.

Delegation display consumes structured tool metadata when the Gateway forwards
it in runtime events. A compact `delegationTool` projection survives diagnostic
payload truncation and remains separate from lifecycle status. Textual tool
summaries cannot establish a child-task roster or usage figures; the UI discloses
this. No private runtime files are scanned and no agent loop is added. Only
lifecycle events can settle a run, never a completed tool event.

## Retention and persistence

Control replies and core ACP snapshots use byte/entry budgets instead of
unbounded concatenation. `ResultWriter` coalesces token deltas into segments,
saves on 64 KiB growth or a one-second timer, and flushes at completion, Stop
and engine shutdown. Result snapshots remain bounded to 1 MiB; this is batched
SQLite persistence, not a durable per-token journal. A process crash may lose
the unsaved tail. Completed ACP messages become authoritative so overlapping
raw token updates cannot replace them at turn completion.

Reply association and duplicate detection use targeted SQL lookups rather than
materializing a conversation's entire message/run history. PR list caches
include normalized cwd, remote configuration and invalidation epoch. Branch
PR caches also include symbolic upstream identity. Identity reads and network
results reject superseded requests, including requests finishing after cache
invalidation; old cleanup cannot remove a newer in-flight request.

## Tool display facts

The adapter extracts bounded command text, text output (a head and a tail when
long, see harness.md), an exit code where the frame's `rawOutput` carries one,
and reported file paths from ACP tool frames before event compaction. The transcript merges updates by
tool-call identity and shows these details only on expansion. They remain tool
observations, never assistant messages, execution requests or authorization.

## Compaction frames

An agent frame on the `compaction` stream maps to its own `compaction` kind and
becomes a `compaction` run event, which the transcript draws as a divider. It
used to map to `lifecycle`, where the renderer dropped it and a terminal status
on it could have ended the turn. The frame's payload shape is not in the
published protocol schema: Capsule reads only `data.phase === "start"` (shown as
running until a later compaction frame) and treats anything else as finished.
Consecutive frames merge into one divider.
