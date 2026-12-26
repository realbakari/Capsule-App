# ACP harnesses

## Native Muse transport

`@capsule/muse` is a thin `DirectAgentSession` implementation injected into
`DirectAcpHost` by Core. It uses `@muse-code/sdk` 1.3.0 framing and UUID command
identities on an owned `muse serve` process. It is native MSP schema version 1,
not ACP and not an acpx target. Schema fingerprints are advisory for additive
changes. No renderer SDK dependency, credential reader or agent loop is
introduced. The remote viewer remains read-only.

The harness is discoverable in the composer and Harnesses. Its route is always
direct, including when new Gateway threads are the default; existing threads
retain their route. Doctor reports executable readiness, not authentication or
SDK entitlement. Live status carries the session's model catalog and exact
mutable model selector. Model and reasoning changes require acknowledgement.
Permission settings and steering are unsupported. A `userInput/request` (also announced as
`userInput/requested`, read once by id) becomes a question card; the answer goes
back through `userInput/answer`, typed text cut to the protocol's 500
characters. Skipping it, or a question that cannot be shown whole, sends
`userInput/cancel` and the turn goes on. Its session protocol has no way to add MCP servers, so neither Capsule's own tools nor the settings files' servers reach it; Settings says so.

Reasoning exposes the eight exact native tiers through the existing
`setHarnessConfig` write channel and shared Agent settings component. An accepted
`session/setReasoningEffort` must echo its command ID. Session notifications are
handled before turn filtering, with a 16-entry pre-identity buffer. Resume reads
one backward `view/page` of at most 100 events with a three-second deadline.
Unknown values remain absent. Accepted writes and newer notifications take
precedence over recovery; late responses are discarded. Optional reads are
one-shot, never retried, and do not tear down a working session on failure.

Claude (`rate_limit_event`) and Codex (`account/rateLimits/updated`) report
limits on the connections Capsule already has. Nothing is asked for: no report
arrives until the agent sends one. They share the cached channel below, where
tier and each window are optional, and a known reset time is added to a failure
whose own words have none.

Muse's subscription reports use one optional `usage/read` per owned connection and
global `usage/changed` notifications, not session-scoped turn usage. Older
observations are rejected; a notification wins an equal-timestamp initial read.
The closed allowlist's read-only `providerUsage` channel returns only cached
observations mapped to active Capsule conversations, at most 128 sources. It
cannot spawn, send or poll the provider. The dedicated `provider-usage` state
invalidation fires on reports, persisted source identity, close and idle exit.
The renderer coalesces snapshot reads, discards invalidated in-flight results
and keeps failed reads visibly stale. No reports are persisted or account
identifiers read; per-connection sources are never merged into a balance.

The adapter implements initialize/start/resume, text and image inputs, bounded
item projections, message boundaries, tool activity, usage, one-time approval
choices and interrupt. Wake-up requests are acknowledged separately from
permission decisions. A requirement can only be decided once; refreshed or
withdrawn prompts settle their persisted Capsule approval without recording a
user denial. Concurrent Stop paths share one interrupt. Changed shell stages
display their current command, not the original stage's arguments.

Resume requires the saved native ID, canonical folder equality and an idle
session without pending requests. Unavailable projections, gaps, unknown turn
outcomes and lost admission acknowledgements fail explicitly. Early activity
before turn admission is bounded to 256 events / 1 MiB. Active projections have
limits of 2,048 items, 32,768 cursors and 4 MiB text. The oldest cursors and
finished items are forgotten; past the text limit no more is shown, a notice says
so and the turn goes on. All are cleared at turn end. A failed turn gives the
sanitized `error.message`; `authRequired` offers sign-in.
SDK command replay caching is not used: it would retain submitted images and
prompts for the process lifetime. Uncertain writes are never blindly retried.

Owned process exit fails a waiting turn even if a descendant still holds pipes.
Transport shutdown signals the owned process group, waits up to 500 ms for pipe
closure, then escalates and waits up to three more seconds for exit. Missing
exit confirmation is an error. Windows uses the captured process tree while
its leader is alive. Native tests cover framing, ordering, approvals, attachment
mapping, configuration, cancellation and process failure. An engine fixture
covers admission, transcript storage and database-reopen resume. Signed-in
provider behavior and Windows Muse execution are not certified by these tests.

## Shared transport lifecycle

New profiles select direct execution; saved `auto` and `openclaw` preferences
remain unchanged. Direct startup does not call Gateway connect or probe acpx.
The disconnected production adapter remains distinct from the explicit test
mock. Gateway availability uses actual connection state, not the adapter's
kind. Explicit connection and existing Gateway session keys remain supported.

Legacy Claude Code and Codex ACP sessions have separate `directCommand` metadata for user-installed
`claude-agent-acp` and `codex-acp`. Unlike `acpxCommand`, these entries never
rewrite Gateway agent mappings. Direct readiness and Doctor check the adapter
executable; login probes still target the provider CLI, never the adapter.
Spawn gates a missing adapter before recording a new harness session. Model
selection uses the adapter's reported protocol control after initialization,
not an invented launch flag. Startup resolves the model-category option's exact
ID (falling back to a reported `model` ID), rather than assuming the wire ID is
literally `model`. An absent control fails explicitly and closes the owned
session; it does not silently ignore the selected model. Existing owned-session resume validates the saved
command identity as well as cwd and harness. No automatic package installation,
credential reader or new agent loop is added.

Direct ACP also normalizes legacy `modes.availableModes` and `currentModeId`
into an Agent mode selector when no modern mode config option is reported.
Nullable descriptions are accepted. This selector alone calls `session/set_mode`;
own-session `current_mode_update` notifications update the reported value.
Unknown IDs are ignored, rejected changes preserve state, and a newer reported
mode wins over a delayed acknowledgement. Existing config selectors keep their
wire IDs and use `session/set_config_option`. This does not translate agent modes
into Capsule permission profiles or add a Gateway control command.

### Native local session transports

New direct Claude sessions use `@capsule/claude` with the official Agent SDK
and the installed `claude` executable. `direct:claude:claude:` keys cannot be
confused with legacy ACP session IDs. The packaged SDK excludes its optional
CLI binaries; Capsule does not install another CLI or read credentials.
Prompt-free initialization reports available models, model-dependent effort
and Auto support. Discovery disables hooks, tools, MCP discovery and persistence.
It never submits a prompt or creates a Capsule conversation.

Real sessions start supervised. Model, effort and permission controls call the
SDK and update accepted state only after acknowledgement. Settings are local
to the session, not written to the user's CLI configuration. The CLI owns tool
execution; permission callbacks feed Capsule's existing once-only approvals.
Stop settles approvals and awaits the interrupted turn. Close terminates only
the owned process. Force stop (`forceStopRun`) is for an agent that ignores
Stop: it records the run as cancelled first, so the dying agent's last frames
cannot settle it as failed, then closes the agent without waiting on the
pending cancel: `closeAcp` on the direct host (SIGTERM, SIGKILL after three
seconds) or `/acp close` on the Gateway. A thread without an ACP session only
stops waiting and says so in the run log. The pending Stop then returns the
already-settled run instead of writing a second cancellation. The session's
harness state becomes `closed`, or `error` when the process will not exit; the
next message spawns the agent again. Resume requires the exact saved UUID and canonical working
folder, and replays saved settings before the next prompt. A missing transcript
fails the resume, and the engine then starts a fresh session that is handed the
conversation (see Direct sessions below). Text,
images, tool activity and per-turn usage feed the existing run records; cumulative
session costs are not added as turn totals. The direct MCP offer (Capsule's
own tools and the settings files' servers) goes in the SDK's `mcpServers`
option, beside the agent's own servers; discovery still passes none.

Claude starts turns of its own, most often to report on a background task
that finished after the user's turn. Its prompts are stamped `origin: human`,
and a `result` ends the user's turn only when it is that turn's: one whose
`user_message_uuids` (or `user_message_uuid`) do not include the turn's uuid,
or that carries a non-human `origin`, is ignored, and so is a task
notification's empty bookkeeping result (`num_turns` 0, no text), which can
land inside any turn. A message that starts a reply (`message_start`, an
assistant message) or a permission request arriving with no turn open opens a
wake turn, announced by the session's `wake` event with the latest
`task_notification` summary. The direct host forwards it as `wake` activity;
the engine always records it as a run of its own with an empty prompt
(`recordWake`, `wakeRuns`), settles that run from the wake's outcome, and routes
its text, tools and approvals to it (`speakingRun`). While the wake runs the
session is busy, so a new message waits in the queue; one already admitted waits
for `whenIdle` before it is sent.

ACP has no such turn, so `DirectAcpSession` opens one when an agent sends text,
or asks permission, with no prompt in flight. It ends after five quiet seconds,
or sixty with a tool still open. None opens before the first prompt, after a
Stop or while a setting is applied; text that belongs to no turn is dropped, never
put in front of the next reply.

A background subagent's permission request outlives the turn it was asked in
(`carry` on the event): it is asked again in a wake, through the same request
policy, saved rules and hooks. Requests from subagents name the subagent and are
never allowed because a child asked.

Claude has 180 seconds to start, because reopening a long session is slow. A
start that times out keeps the saved session rather than replacing it.

`background_tasks_changed` names what still runs. Between turns the names reach
the renderer in `statusAcp`'s `background`, for the line above the message box;
Stop there is the ordinary `cancelHarness`, which stops each task. Keep awake and the
update install use `hasBackgroundTasks` (only what an agent definitely reports);
the quit question uses the wider `working`. Codex subagents outlive the reply in the
same way: the session keeps each child's turn from its own `turn/started`, and
Stop sends each a `turn/interrupt`. An approval a child asks for after the reply is
declined, and the notice goes on that reply's turn.

An MCP elicitation reaches the person as a question or approval through
`readMcpElicitation` in shared. Requests to open a page, and any that cannot be
read, are declined with a notice.

`conversation_reset` (from `/clear`) reports the context window as empty. Claude
then continues under a new session id, which the engine saves in `directSession`
with `clearedAt`, so a restart resumes the cleared session, not the old one. If
that session cannot be resumed, only messages since `clearedAt` are replayed.

`compact_boundary` reports its `post_tokens` and emits a `compaction` session
event (`trigger`, `tokensBefore`); the host relays it as `compaction` activity
and the engine records a `compaction` run event the transcript draws as a
divider. ACP has no compaction update, so a direct ACP agent's own compaction
is not seen; only native transports that report one (Claude Code today) show
it. When a compaction does not report
its size, the saved reading is dropped and no report is sent, so the meter hides
rather than show the size before compaction. Either way the turn's latest
request is forgotten, so its result does not report the old size. An assistant
message with `error: "authentication_failed"` makes the turn's failure an
`AgentAuthRequiredError`; on the ACP transports a `-32000` answer to
`session/prompt` does the same, as it already did for `session/new` and
`session/load`. The engine marks the harness as needing sign-in
(`noteAuthRequired`) and the run's error offers Sign in.

Tests cover the SDK wire, approvals, setting changes, wake turns, context
resets, expired sign-in, cancellation and database-reopen resume; provider
inference is not exercised.

OpenCode, Qwen, Kimi, Kiro, Qoder and Kilo also have direct commands for their
built-in ACP servers. This is launch metadata, not a replacement agent loop.
Existing Gateway mappings are unchanged. ACP agents reporting only legacy
`models` receive a model selector backed by `session/set_model`; rejected changes
leave the prior selection intact. Modern model config options take precedence.

New direct Codex sessions use `@capsule/codex` and the installed CLI's
`app-server --listen stdio://` command. Core injects it into the existing direct
host; `direct:codex:codex:` keys distinguish it from ACP and Gateway sessions.
Saved ACP identities and launch signatures continue to select the legacy adapter.
They are never reinterpreted as native session IDs.

The client initializes the server, reads its model catalog, and starts or resumes
the exact durable thread in the requested folder. It explicitly requests
read-only sandboxing, untrusted-command approvals and a user reviewer on both
start and resume, rather than inheriting an unrestricted saved policy. Busy or
ephemeral threads are refused. The CLI owns sign-in, inference and tools.
When resume explicitly reports an archived native session, Capsule unarchives
that exact saved ID and retries resume once with the same folder and restrictive
policy. Missing sessions, transport failures and uncertain writes do not take
this recovery path; no replacement session is silently created.

Text, images, tool activity, plans and reported context usage map to existing
run events. Context occupancy uses the latest usage snapshot, not cumulative
session tokens. Model selection uses only CLI-reported IDs. Command and file
approvals expose once-only decisions and fail closed without a listener.
Command previews include the reported input and output; nonzero exit codes mark
the tool step failed. File-change diffs and paths, and MCP text/error results,
map to the shared bounded preview shape without dumping image or binary payloads.
An MCP server's elicitation is an approval naming the server and tool, with
"always" only where Capsule already offers it. A subagent's command and file
requests carry its name. A request that cannot be read is declined, the turn goes
on, and a notice says what was declined. Arbitrary configuration is not
carried. A message sent mid-turn goes through `turn/steer` with the running
turn's id. The direct MCP offer goes on `thread/start`
and `thread/resume` as one `mcp_servers.<name>` configuration override per
server, so the person's own Codex servers are kept. `config/read` is asked first:
a server whose name is already used in Codex's own configuration with another
kind of connection is left out, because the merged entry would stop the thread
from starting, and the next turn says so.
Interrupt waits for terminal confirmation before accepting another turn.

The native model catalog supplies supported reasoning efforts and defaults.
Model, effort, and permission selectors validate locally and become explicit
`turn/start` overrides; app-server has no session configuration setter. They
describe next-turn settings, not a remote acknowledgement. Supervised maps to
`untrusted`, user reviewer, and read-only sandbox without network; Full access
maps to `never`, user reviewer, and `dangerFullAccess`. Every turn sends the
policy explicitly, including when returning to Supervised. Unsupported effort
levels are rejected; a model switch replaces an incompatible effort with its
reported default. No Auto or edit-only policy is invented.

Accepted direct settings are stored in the existing direct-session identity.
Resume restores the model first, then dependent selectors, through the same
validated transport APIs. An unavailable saved value fails visibly instead of
silently downgrading or widening access. Config changes are refused during a
turn. Legacy ACP and native sessions retain their original transport identity.

Frames, pending requests and early turn activity are bounded (see
[Completion and retained output](#completion-and-retained-output) for the frame
limit). Timeouts and malformed output close the owned process; uncertain writes
are never replayed. `thread/resume` asks for `excludeTurns: true`, because
Capsule keeps its own transcript and a long thread's history can be larger than
a frame. A CLI that rejects the field by name is asked once more without it.
Discovery resolves the actual executable before spawning it, including known
user-local binary locations outside the desktop process's PATH. Doctor checks
the selected transport binary, while sign-in probes still target the agent CLI.

Copilot uses its installed `copilot --acp --stdio` transport directly. Gemini
and Grok retain their native ACP commands; Muse retains MSP. Claude retains its
separate ACP adapter. Remaining presets retain their existing Gateway/acpx
configuration rather than guessing a new native protocol.

`node scripts/verify-harness-transports.mjs` exercises protocol fixtures and
route recovery. `node scripts/probe-codex-app-server.mjs` checks the installed
CLI handshake and model catalog without creating a thread or sending a prompt.

Direct ACP and login probes launch through `@capsule/process`. It handles
Windows PATH/PATHEXT and npm `.cmd` shims with escaped arguments, and stops the
captured Windows process tree so a shim cannot leave a CLI running behind it.
Harness discovery prefers executable or batch results from `where` over npm's
accompanying extensionless Unix shim. Native Windows tests cover PATH discovery
without a Unix shell as well as the transport fixtures.
No WSL translation or Capsule-owned agent loop is added.

Tool observations carry the protocol's bounded `kind` field so command counts
need not guess from a title.

Capsule owns the workspace: projects, conversations, runs, contracts, approvals, and artifacts. Coding CLIs own their loops, reached through OpenClaw acpx or a thin direct ACP client. Capsule never ships or installs coding CLIs.

Direct shutdown owns processes from before their initialization handshake.
Closing the host rejects new spawns and cannot publish a late initialized
session or send its initial prompt. Concurrent closes share one promise and
wait for every owned session, including failures. A session first requests
termination, escalates its own child to SIGKILL after three seconds, and reports
failure if no exit arrives within ten seconds. The desktop retains a separate
12-second quit deadline; disconnecting the Gateway client does not terminate
the user's Gateway process.

See [OpenClaw ACP agents](https://docs.openclaw.ai/tools/acp-agents) and [setup](https://docs.openclaw.ai/tools/acp-agents-setup).
The [ACP compatibility map](acp-compatibility.md) distinguishes implemented
behavior from optional protocol surfaces that Capsule does not carry.

## Gateway lifecycle Capsule implements

Switching harnesses must not carry `modelOverride` from the previous harness.
A fresh session in a conversation that reached another agent is marked
`carryOver.replayTranscript`, like a session that could not resume. Its first
prompt carries the transcript and the standing instructions together.
Session creation uses the new harness's default unless that harness was already
selected. Unsupported direct-session option changes remain explicit errors;
they do not mutate the saved selection. Project-skill resolution, inspection and
submission share project/thread context and the thread's actual working folder
on both routes. A missing selected skill fails before recording a user message.
An attached skill travels as prompt text on both routes (`[Active Skill: name]`,
its folder when it has one, then `SKILL.md`), not through the agent's own skill
mechanism; no mode attaches one implicitly. See desktop.md, "How an attached
skill reaches the agent".

Both runtime routes compact recorded diagnostic events before database and IPC
publication. Raw incoming replies still feed authoritative message/result
handling; the diagnostic size limit must not truncate the actual agent reply.
The paged run log and recent-window labels describe this distinction in the UI.

Assistant prose never determines a run's failure status. Both routes use runtime
lifecycle outcomes; command-text failure classification stays in the Gateway
adapter's actual control requests. Direct replies and results do not use the
legacy Gateway status-dump heuristic, so an agent can quote diagnostics without
losing its answer. Startup cancels all interrupted runs, including
`approval_required`, and settles persisted pending approvals as cancelled on
both routes. No approval callback survives the process that created it.

| Action | What Capsule does |
|--------|-------------------|
| **Doctor** | Probe the CLI on `PATH`, Gateway reachability, and the `acpx` plugin. When connected, send `/acp doctor` (and `/acp install` if acpx is missing). |
| **Dedicate** | Set the project's default coding agent. Code-mode sends route through that harness. |
| **Spawn** | `sessions.create`, then `/acp spawn <id> --bind off --mode persistent\|oneshot --cwd <dir>`. `<dir>` is the conversation worktree when one exists, otherwise the project folder. Follow-ups go to the returned `agent:<id>:acp:<uuid>` session. `--bind here` is for messaging channels, not the Capsule operator socket. |
| **Work** | Follow-up prompts go to the bound ACP session. Gateway commands (`/acp`, `/status`) stay local. |
| **Steer** | `sessions.steer` when the Gateway supports it, otherwise `/acp steer`. |
| **Cancel** | `sessions.abort` plus `/acp cancel` for the in-flight turn. Binding stays. |
| **Status** | `/acp status` — backend, mode, state, model, advertised model catalog, cwd, permissions, timeout. |
| **Tune** | `/acp permissions`, `/acp model`, `/acp timeout`, `/acp set-mode`. Advertised models become a selector; others retain a free-form model id. Engine refuses live cwd changes rather than rewriting the project. |
| **Close** | `/acp close` — ends the ACP session and unbinds. Capsule keeps the conversation history. |
| **Force stop** | Settle the run as cancelled, then `/acp close` without waiting on the abort Stop already sent. Offered once Stop has gone unanswered for eight seconds. |

`sessions.create` does **not** accept `runtime: "acp"`. `sessions_spawn({ runtime: "acp" })` is an agent tool, not a Gateway session-create field.

The Gateway slash parser splits on whitespace without shell unquoting. For
loopback Gateways, the adapter resolves whitespace-containing cwd values to
stable symlinks under a private `~/.capsule-acp-cwd` directory before spawn or
targeted `/acp cwd`. Links are keyed by the canonical directory path, checked
before reuse, and never overwrite existing entries. They stay across app
restarts because Gateway sessions may outlive Capsule. If the home path itself
contains whitespace, a per-user temporary directory is used instead; clearing
that directory requires respawning the session to recreate its alias.

Project/thread/checkpoint paths remain original; only the slash-command cwd
changes. This is transport adaptation, not a replacement runtime or a Gateway
patch. All Gateway harness presets share it. Direct sessions already pass cwd
as structured data and do not use aliases. Non-loopback Gateways receive no
local alias: whitespace paths fail before session creation with guidance to
use a host-side alias. A loopback tunnel also needs an alias on the actual host;
Capsule cannot provision one remotely.

Operator acknowledgements are not assistant replies. The cancellation guard
checks individual frames, the assembled reply, and completed run output on
both runtime routes. The renderer hides previously stored cancellation notices
without rewriting the database; agent prose discussing cancellation is retained.

Status refreshes after model selection update only the session-keyed renderer
cache. The raw `HarnessLiveStatus.statusText` is diagnostic data, shown only in
the selected session's collapsed Harnesses disclosure, never a global chat
banner. This presentation rule applies to Gateway and direct routes and every
harness. Full stored status reports are hidden from assistant history too;
user-pasted reports and explanations are not removed.

## Official acpx targets

Claude Code, Codex, and Grok Build are first-class in Capsule. These ids are also valid built-in `/acp spawn` targets: `copilot`, `cursor`, `droid`, `fast-agent`, `gemini`, `iflow`, `kilocode`, `kimi`, `kiro`, `mux`, `opencode`, `openclaw`, `qoder`, `qwen`, `trae`.

`pi` is registered in acpx but is not treated as a coding harness here.

Codex has two OpenClaw routes. Native `/codex` is preferred when the Codex plugin is enabled. Capsule spawn of Codex is the **explicit ACP** path (`/acp spawn codex`).

Grok Build exposes native ACP over `grok agent stdio`. Because `grok` is not a
built-in alias in every acpx release, Doctor and Spawn register this Gateway
mapping before use:

```json
{
  "plugins": {
    "entries": {
      "acpx": {
        "config": {
          "agents": {
            "grok": { "command": "grok", "args": ["agent", "stdio"] }
          }
        }
      }
    }
  }
}
```

If `acp.allowedAgents` is explicitly configured, Capsule preserves the existing
entries and adds `grok`. It does not create an allowlist when none exists. The
Gateway operator lifecycle remains `/acp spawn grok --bind off`. In direct mode,
Capsule instead opens Grok's native ACP stdio transport on this Mac.

Model lists are capability-driven, not hard-coded per vendor. OpenClaw's status
text includes acpx `runtimeDetails`; Capsule reads the model configuration option
and its grouped or flat choices when present. A harness that exposes only the
current model still works through `/acp model <id>`, but the UI does not invent a
catalog it cannot verify.

The composer groups agent selection and reported model choices into one picker.
Missing or immutable model choices carry a disabled reason inside the menu.
`harnessCapabilities` uses the existing thread's key, not its harness's current
route default, and ignores model catalogs from another session. Direct
permissions use the agent's reported config options. A compact
capability disclosure, Harnesses detail, the command palette and Browser expose
the same route limitations; none of these affordances adds runtime support.

## Workspace

### Direct sessions

Presets with `directCommand`, `acpxCommand` or `nativeCommand` can use the direct
route; others keep the Gateway.
The `direct:acp:` key is authoritative for existing sessions regardless of later
settings. Readiness and Doctor probe the local CLI/login without requiring a
Gateway. Cursor uses the unambiguous `cursor-agent acp` entrypoint: a generic
`agent` command may belong to a different installation and is not guessed.
Existing Gateway sessions retain their route. New local discovery does not require a
Gateway or acpx. Harnesses retains explicit Start; the composer discovers local
models automatically before sending. `discoverHarness` uses an owned, bounded
probe with no MCP offers or prompts. Native Codex and Claude initialize and list models
without starting a thread. Other transports may need an idle provider session
to report their options; it is closed after discovery and never registered as a
Capsule conversation. Results are cached for one minute by folder, harness and
model (32 entries); failures are retryable, and Quit closes in-flight probes.
The IPC remains desktop-only because discovery starts a local process. Existing
Gateway conversations continue to use their own live catalog and route. Draft
choices are validated by the real session before the first prompt, then stored
using the same per-thread configuration path as subsequent changes.
Initialization must select ACP protocol version 1 before `session/new` is sent.
Missing, malformed, or unsupported versions fail startup with a compatibility
error; the host closes only that failed session's owned process.

Direct text and tool activity feed the owning run. Permission requests are
persisted and delivered to Approvals; callbacks are exactly-once, approve-once
or deny for user decisions. An absent/unknown denial option cancels rather than
selecting an allow option. No consumer, a terminal run, Stop, Close, and output
budget failure resolve unanswered requests with ACP's `cancelled` outcome, not
a selected rejection option. Core records these approvals as `cancelled`;
explicit Deny remains `denied`. Requests arriving while cancellation is pending
are cancelled without reopening an approval. Late callbacks cannot answer twice.
Approval records settle when Stop or Close is requested, before waiting for
the agent. They stay cancelled even if process cancellation times out; that
timeout still leaves the run unconfirmed. Shutdown settles them before closing
the database.
Archiving a conversation closes its direct agent when nothing would be cut off:
no turn or approval, no send being admitted, no queued follow-up, and
`DirectAcpHost.working` false (a prompt in flight, tool calls still open after
the turn, a delegation sent to the background, or Claude's own
`background_tasks_changed` list). `directSession` and the session key stay, so
the next send after a restore resumes the same native session. There is no idle
timer: an open conversation keeps its agent.
Cancellation settles pending requests and waits for the active prompt to end;
timeout does not pretend the process stopped. Close terminates only the owned
child and awaits exit. Terminal run records reject late frames.
Startup rereads the admitted run after awaiting a harness; a completed Stop is
not overwritten by late startup success or failure. Switching agents must close
the previous owned process successfully before replacing its identity. Closing
for a switch excludes the new unsent turn from cancellation.
Input-pipe errors reject pending ACP requests and close only that owned child;
concurrent closes share teardown. Tool titles/status are normalized before
emission, with 256-code-unit opaque IDs (oversized IDs are omitted, never
truncated), 512-code-unit titles and 64-code-unit status labels. The recent-title
cache retains at most 256 entries, below 768 KiB of UTF-8 string payload.

Migration 17 stores the native session ID together with harness, resolved cwd and
preset launch signature in `sessions.direct_session`. Recovery clears stale
process keys but retains this identity. The next spawn prefers advertised
`session/resume`, otherwise `session/load` when `loadSession` is true. Both receive
the current MCP offer and exact saved ID/cwd, and get 180 seconds rather than the
usual 30, because loading replays the whole history first. History/permission
replay is ignored while restoring; configuration updates are retained. A
different folder, harness or launch command cannot reuse the identity.

When restoration fails for any reason other than a sign-in (`AgentAuthRequiredError`
keeps the identity for a retry after signing in; so does the first
`AgentTimeoutError` or `AgentBusyError`, a slow or in-use session, which fails the
turn and asks for another try), `spawnHarness` spawns again
without `resume`, on every direct protocol (ACP, Claude, Codex, Muse). The new
identity replaces the old one, the saved configuration is reapplied, and the
thread gets `carryOver.replayTranscript`, so the next prompt carries
`<conversation-so-far>`. That turn logs a lifecycle event (`resumeFailed: true`)
naming the reason and saying a new session started. `replayTranscript` and
`brief` survive a spawn and are cleared by the turn that carries them, so an
agent started by hand before the next message still passes them on. The
transcript is read after the agent is ready, without the current turn's own
prompt. Legacy threads without native IDs
cannot restore missing history. No agent session enumeration/delete is added.

Direct select and boolean settings use `session/set_config_option` with exact
reported IDs and values. A boolean request includes its type discriminator.
Responses replace the complete configuration unless a newer notification arrived
during the request; mismatched acknowledgement fails visibly. One setting request
may be pending per process. Model/mode conveniences map only reported categories;
generic permission profiles and timeouts are not guessed. Settings appear in
Capabilities in both Composer and Harnesses. Config notifications refresh status
without making chat messages and are coalesced to at most four notices per second.
Steering is available for direct Claude and Codex (`steer` on their hosts) and
unavailable for other direct agents. Claude takes the message on its open input
stream and echoes it once read. One still unread when the turn stops or fails,
on either agent, is reported once as `unread`, and the engine moves it from the
transcript back to the follow-up queue.

A direct session's `notice` event says what holds a turn up or changed by
itself: a retry, a usage limit, a move to another model, a declined request, a
setting the agent no longer offers (`droppedSettings`). The run records each
cause once. A `waiting` notice shows in the working line and is cleared by the
next output; the others stay as one line in the turn and are left out of copied
replies.
 Live cwd changes remain unavailable. Cwd changes are refused for both routes.
Both routes reject overlapping turns and share local verification rules below.

Direct prompts send native images or embedded text/blob resources only when the
handshake advertises matching support. Main reopens explicitly attached regular
files using bounded descriptor reads: eight files, 2 MiB/file and just under
3 MiB combined raw bytes including text, then a final 4 MiB wire check including
JSON/base64 overhead. Unsupported, special, missing and oversized files fail the
turn instead of silently substituting paths. Encoded bytes are not persisted.
Gateway delivery keeps its existing bridge and host semantics.

### Forks and restores per route

A fork, a conversation restore and Edit from here all end with a thread that
has no agent session and a `carryOver`. Per route and harness:

| Route / harness | Fresh session | Context for the kept turns | Redo of a conversation restore |
|---|---|---|---|
| Direct, Claude Code | spawned on the route recorded in `carryOver` | transcript block on the first prompt | resumes the saved native session (`resume`), which holds the hidden turns |
| Direct, Codex, Grok Build, Muse | same | same | same, through `session/resume` or `session/load` when the agent offers it |
| Gateway, any harness | new Gateway session and `/acp spawn --bind off` | same | the closed Gateway session is not reopened; the next prompt carries the whole transcript instead |

Startup recovery does the same for a Gateway thread that was live when Capsule
quit. The Gateway's session may outlive Capsule, but Capsule does not reattach
to it: the key is cleared and the thread gets `carryOver = { route: "gateway",
replayTranscript: true }`, so its next agent session starts with the
transcript instead of no memory. A direct thread keeps its native identity and
resumes it instead.
| Mock runtime | mock session key | lifecycle event only (the mock reads scenario tokens from prompts) | same as Gateway |

Native forking was considered and not used. ACP's session fork and the
Claude SDK's `forkSession` copy a whole live session; forking at an older
turn needs `resumeSessionAt` with the agent's own message id for that turn,
which Capsule does not record per run. Using it for "fork at the latest turn"
only, on one harness, would give the same menu item two behaviours. One
mechanism for every route keeps a fork predictable; recording native message
ids per run is the prerequisite if this is revisited.

### Imported sessions per route

`HistoryImport` (`packages/core/src/history-import.ts`) turns a session from an
agent's own history into a thread. The parsers live in a registry,
`HISTORY_SOURCES` in `history-parsers.ts`, one per agent with a documented
local format:

| Agent | Where it reads | What a turn is |
|---|---|---|
| Claude Code | `$CLAUDE_CONFIG_DIR/projects/<cwd with every non-alphanumeric as "-">/*.jsonl` (default `~/.claude`) | a `user` entry with text content that is not meta, a sidechain, a tool result or a command wrapper; the reply is the turn's last `assistant` text |
| Codex | `$CODEX_HOME/sessions/**/rollout-*.jsonl` (default `~/.codex`), matched by the `session_meta` line's `cwd` | `event_msg` `user_message` / `agent_message`; `response_item` messages when a rollout has no event messages; injected `<environment_context>` blocks are skipped |
| Everyone else | not read | no documented local history; the dialog says they cannot be imported |

Files are only read. Lines that are not JSON are counted and logged, never
fatal. A session is listed only when its recorded `cwd` equals the project's
folder, and the import call re-finds the file by agent and native id rather
than trusting a path from the renderer.

Whether the thread resumes is decided once, at import, by
`importContinuation(route)`:

| Route / harness | Imported thread | Next message |
|---|---|---|
| Direct, Claude Code | `directSession` with the native session id, `carryOver.route = "direct"` | spawns the native SDK transport with `resume: <id>`; the SDK checks the session exists for this folder |
| Direct, Codex | same, with the thread id | `thread/resume` on the app-server; an archived thread is unarchived first, as for any resume |
| Gateway, any harness | `carryOver.replayTranscript` | a new Gateway session; the imported transcript goes with the first prompt in `<conversation-so-far>`. The Gateway runs its own agent sessions and cannot reopen a CLI session started on this computer |
| Mock runtime | same as Gateway | lifecycle event only |

The `launchSignature` an imported `directSession` records comes from
`directLaunchSignature(harnessId)`, the same command identity a new direct
session records, so the host's resume guard accepts it. An import always uses
the project checkout (`workspaceMode: "local"`): a resumed session must run in
the folder it was recorded in.

### Handoff per route

**Hand off to a new conversation…** builds its summary locally with
`handoffSummary` (`threadToMarkdown` over prompts and final replies, newest
24 KB). Asking the agent was considered and not used: on the Gateway a
control turn's reply would arrive as a thread reply, an agent that is not live
would have to be spawned to answer, and it would cost a turn on every route.
The local summary behaves the same on direct, Gateway and mock, for every
harness.

The new thread gets `carryOver.brief` (plus the original's route and saved
controls when the agent is the same) and `origin: { kind: "handoff",
sessionId }`. On its first prompt the engine prefixes the brief in a
`<handoff-summary>` block, records "Carried the handoff summary to the agent",
and clears it. A different agent starts on that agent's default route.

### Embedded browser tools

Browser operations acquire one target and grant generation. Foreground
re-grants, switching to a background target and guest replacement invalidate
in-flight reads; background grants have their own generation independent of
navigation/sharing epochs. Key presses use only fixed `Input.dispatchKeyEvent`
packets over a temporary, bounded debugger attachment so hidden pages need no
OS focus. An existing debugger is never reused or detached. The transport does
not expose a debugging port or arbitrary CDP commands to agents.

The desktop offers direct sessions an authenticated loopback HTTP MCP server.
Availability requires `mcpCapabilities.http === true` in the installed CLI's
handshake. False, missing or malformed support omits the optional HTTP tools
while keeping the conversation usable. Gateway browser setup remains
Gateway-owned; Capsule does not inject these tools on that route.

Each native process receives a separate revocable token. The host disposes it
on handshake failure, process exit and explicit close. A token resolves only
the matching Capsule thread's Browser panel. The user must enable **Allow agent
control** there; switching threads, hiding the inspector, leaving Chat or
closing the panel revokes access. A refused call also calls `BrowserAccess`'s
`refused` hook; main forwards it as `browser-access-requested` (at most once per
thread per 30 seconds), and the renderer shows an **Allow** toast for the thread
on screen that opens its Browser panel and sends the `allow-agent` browser
command. The refusal text tells the agent that notice exists. Browser cookies are still shared within the
isolated foreground browser partition: thread targeting is not a private-profile feature.

An explicit desktop `controlBackgroundBrowser` call can start one temporary hidden
BrowserWindow per thread, capped at four pages with a fixed 30-minute expiry.
Each uses a distinct non-persistent partition and the same page security rules.
Background grants survive panel changes but are harness-scoped and revoked by
owned-process disposal. While a background page exists, the agent targets it;
an ungranted page fails closed rather than falling back to the foreground.
Starting/changing background controls revokes foreground access.

Desktop-only inspection and page mutations are write-scoped IPC. The separate
read-scoped `readSharedBrowser` returns only explicitly shared snapshots, never
private URLs/pixels. Capture is coalesced, cached for one second and invalidated
by navigation, grants, close and crashes; an epoch check rejects in-flight stale
captures. The renderer requests frames every two seconds only while expanded,
visible and active. Remote clients can neither create nor operate the page.

Snapshots enter open shadow roots and same-origin frames, sharing one budget. A
frame that is cross-origin, sandboxed or not loaded is listed in `framesNotRead` by
origin only, and in the text where it sits. An action checks that its element is
on top in every shadow tree and frame around it. `scripts/browser-page-regressions.test.mjs`
runs the scripts in a real page.

The implemented tools are status, HTTP(S) navigation, bounded DOM snapshots,
click, text replacement, select-option choice, key press, vertical scroll,
viewport screenshot and on-demand page diagnostics. DOM refs require the
latest snapshot ID and live element identity. Navigation, replacement snapshots,
changed labels/links, removed nodes, disabled/covered targets and credential
inputs fail explicitly. Scripts run in an isolated guest world; no arbitrary
JavaScript, uploads, rich-text editor automation, recording or interactive remote
browser stream is exposed. Read-only shared snapshots are not remote control.
Capture returns a bounded image, not a claim of verification.

Navigation can create the first guest only for the granted, visible thread.
Main waits up to ten seconds for matching DOM-ready registration; the initial
page is not loaded twice. Scripts, navigation and screenshots have watchdogs.
Text is limited to 20,000 characters, DOM walks to 5,000 nodes, elements to 200,
snapshot results to 96 KB and screenshot JPEGs to 1.5 MB / 1280px longest edge.
Password values are omitted. Console/load/crash diagnostics retain at most
80 entries per guest and clear on full navigation, never persist and do not
capture network headers or bodies.

The transport checks token, Host, Origin, method, path and body type; caps
bodies, clients and concurrent requests; rejects malformed/batched requests;
and never executes a tool notification. Overlapping operations on a token fail
without an unbounded queue. MCP calls also use desktop update admission.
Local `browser.tool` timings record only operation duration/failure, not URLs,
arguments or page contents. Runtime completion is distinct from UI verification.

### Simulator tools

The same loopback HTTP MCP transport offers `capsule-simulator` beside
`capsule-browser` to direct spawns on macOS. A token resolves only its
thread; a tool then resolves the device the user attached in that thread's
Simulator panel, at call time, and refuses when none is attached, the device
is not booted, or **Agent simulator access** is off. Tools: status,
screenshot (bounded JPEG), tap, swipe, type, key (return/delete), home,
open_url, apps, launch. No list, boot, shutdown, install or settings tool
exists for agents. Gestures go through the XCUITest touch bridge the panel
uses, started on demand. Gateway sessions are not given these tools.

### Task tools

The same transport offers `capsule-tasks` beside the browser tools. A token
resolves only its thread; `Engine.callAgentTaskTool` scopes each call to that
thread's project. Tools: `create_task(title, prompt, agent?, workspace?,
depends_on?)`, `start_task(id)` and `list_tasks()`. Created cards carry
`origin: { kind: "task", sessionId }`. Unless the person allowed agent starts
for the project (`settings.agentTaskAutoStart`), a card is a draft that never
starts on its own and `start_task` is refused; an agent may start only cards it
created. Calls go through desktop update admission under `createBoardCard`.

Who receives it:

| Route / harness | Gets `capsule-tasks` |
|---|---|
| Direct ACP harness whose handshake reports `mcpCapabilities.http === true` | Yes, on `session/new` |
| Direct ACP harness without HTTP MCP support | No; the conversation works without it |
| Claude Code, Codex and Muse Code (native session protocols) | No. The direct host gives native sessions no MCP offer yet |
| Gateway route | No. The Gateway owns its agents' tools; the board's **Agent tasks** panel says so |
| Mock runtime, probes | No |

### Turn evidence

Turn verification is a workspace capability shared by every harness and both
Gateway/direct routes. A runtime completion or tool-status message is not a
test receipt. Only an explicitly selected saved local action supplies an exit
code and pre/post revision evidence. Remote Gateway files are not certified by
a local check. No model/provider loops or ACP protocol methods were added for
verification; see [Checking a turn](../user/verification.md).

Gateway harness replies use the persisted assistant-message subscription in
addition to legacy prose streams. Slim ACP tool/lifecycle telemetry is not an
answer. Whole snapshots are deduplicated and associated with the turn by their
timestamp, including after completion. Direct mode continues to deliver prose
from its stdio route; both routes preserve that prose when a completion frame
contains no output. No session loop or transport is replaced by this handling.

- Projects and threads with rename, archive, pin, and delete
- Folder as the coding cwd, git branch/dirty status, file mention (`@path`)
- Optional per-conversation Git worktree isolation; ACP always receives the resolved thread cwd
- Slash commands (`/`), skills (`$`), plan vs code modes
- Per-thread approval preset (Ask / Auto / Full; see "Approval presets" below)
- Approvals, run timeline, artifacts
- ACP harnesses through OpenClaw acpx

Gateway ACP sessions run on the Gateway host. OpenClaw sandbox policy does not wrap them. The Gateway's non-interactive policy is:

- **Auto / Full** → `plugins.entries.acpx.config.permissionMode=approve-all` (and `/acp permissions approve-all` on the session). Coding harnesses cannot write or fetch without this.
- **Ask** → `deny-all`. Tools that would need a prompt are refused.
- If OpenClaw later forwards `session/request_permission` on the operator socket, Capsule maps it to Approvals. Until that exists, plugin config is the real switch. Old ACP workers keep the flags they started with — restart the Gateway after changing them.

### Approval presets

`APPROVAL_PRESETS` in `@capsule/shared` (`approval-presets.ts`) is the one
registry. The stored ids are the old permission profiles, so saved threads keep
their meaning: `strict` is **Ask**, `default` is **Auto**, `approve-all` is
**Full**. `approvalCarrier(profile, { route, harnessId })` says how a route
carries a preset (`enforced`, `approximated` or `not-carried`) with a sentence
the composer menu shows; `directApprovalDecision` is the direct route's answer
to one permission request.

| Route / harness | Ask | Auto | Full |
| --- | --- | --- | --- |
| Direct, Claude Code | Enforced: every request the agent makes is shown. Matching agent mode `default`. | Enforced: `read`/`search`/`think` and `edit`/`delete`/`move` requests whose locations are all inside the thread's folder are allowed; the rest are shown. Matching mode `acceptEdits`. | Enforced: every request is allowed. Matching mode `bypassPermissions`. |
| Direct, Codex | Approximated: Codex's own `auto` mode edits workspace files without asking, so those never reach Capsule. Matching mode `read-only`. | Approximated: as Auto above, but Codex's `auto` mode also runs sandboxed commands without asking. Matching mode `auto`. | Enforced. Matching mode `full-access`. |
| Direct, other ACP agents | Approximated: Capsule answers only what the agent asks; its own mode decides that. | Approximated, same reason. | Enforced. |
| Gateway, every harness | Approximated: acpx `deny-all`; a tool needing approval is refused, not asked. | Approximated: acpx `approve-all`; acpx has no middle mode that keeps a turn alive (`approve-reads` throws on the first write), so commands run too. | Enforced: acpx `approve-all`. |
| Mock runtime | Not carried: the demo asks only for `[approval]` prompts. | Not carried. | Not carried. |

Under Auto, `isEverydayCommand` in `@capsule/shared` decides which commands run
unasked. It lists what is known to be everyday work inside the workspace and
asks about everything else, including anything it cannot parse with certainty,
so a gap in the list costs a question rather than a silent run.

Rules and `PermissionRequest` hooks answer before the preset, on every route
(`decideRequest`). Each connection says what it asks for as a
`PermissionSubject`; without one, no rule applies. `details.parts` lists the
kinds when one request has several: any part can deny, all must be allowed.
`insists`, or no allow-once option, leaves allowing to a person, though a deny
rule still answers. In a worktree, paths are also read as the project's.

Direct mode never switches the agent's own mode to match a preset. Plan mode
owns that option and restores the user's Act value; a second writer would fight
it. The matching mode is named in the menu so a person can line the two up in
Agent settings. A request is auto-allowed only when the agent offers an
allow-once option, and the run log records it as `approval.auto` ("Allowed under
Auto: …"). Changing the preset on a live direct thread sends nothing: the next
request is answered from the stored profile. On the Gateway a change sends
`/acp permissions <mode> <target>` as before. No new global acpx config write
was added for presets; the existing per-change `ensureAcpxPermissionMode` write
predates this and is unchanged.

Under Auto and Full, a direct `execute` tool call that a person did not approve
is timed (`LongCommandWatch`, `packages/core/src/long-commands.ts`). When it is
still running after `longCommandSeconds` (default 30) the engine emits
`long-command` once, and the desktop notifies if the window is unfocused and
**Long-running commands** is on. The Gateway route does not report tool calls to
Capsule, so it has no long-command alert.

### Apply to local

Applying a worktree thread to the project checkout is a Git operation on this
computer. It does not talk to the agent, so it behaves the same on the direct
and Gateway routes and for every harness. The resolve-conflicts thread it can
start is an ordinary local thread on the same agent as the worktree thread. See
[desktop.md](./desktop.md#apply-to-local).

## Plan mode

`Session.turnMode` (`"plan" | "act"`, absent means act) says what the next turn
does, and `Run.turnMode` records what each turn did, so the renderer can offer
**Act on this plan** on the right turn. Both are nullable `turn_mode` columns.
One registry, `planModeSupport` in `@capsule/shared/plan-mode.ts`, decides how a
plan turn is carried; the engine's `carryTurnMode` (`packages/core/src/turn-mode.ts`)
applies it in `sendAdmittedMessage` and records the carrier as a `plan-mode` run
event. Nothing else branches on harness or route for plan mode.

| Harness and route | Carrier | Chip says | Instruction added |
|---|---|---|---|
| Claude Code, direct | The adapter's `mode` setting maps to the SDK `plan` permission mode and restores the Act permission afterwards. A permission chosen while planning waits for Act. When Claude calls `ExitPlanMode`, Capsule denies it, shows the plan as the reply and ends the turn. | Enforced by Claude Code | No |
| Codex, direct | The adapter's `mode` setting sends the turn with a read-only sandbox and `approvalPolicy: never`. Codex's own collaboration mode is experimental and not used. | Read-only, enforced by Codex | Yes |
| Other ACP agent, direct | If the agent reports a `mode` option with a plan choice, `direct.setConfig` switches it before the turn and back to the saved, current or likeliest working choice for Act. | Enforced by *agent* | No |
| Any agent, Gateway | Same detection from `/acp status`. `/acp set-mode <value>` goes out as a control command on the control session, never as a thread message. The engine keeps the sessions it switched in memory and switches them back on the next Act turn. | Enforced by *agent* | No |
| No plan mode reported (Muse, agents without one, a Gateway agent without a harness) | Instruction only. | Asked, not enforced | Yes |
| Demo runtime | `AgentMessage.turnMode` reaches the mock, which replies with a numbered plan and a plan event, and edits nothing. | Demo runtime, no edits | No |

Direct mode switches go straight to `DirectAcpHost.setConfig`, not through
`setHarnessConfig`, so the thread's saved configuration keeps the Act choice
and a resumed session does not come back in plan. A failed switch to plan falls
back to the instruction and the run event says the turn was not enforced. The
"strict" permission profile is never used as a fallback: on the Gateway it is a
global acpx write that would change every session.

`setSessionTurnMode(sessionId, mode)` saves the mode and, when
`settings.modeModels[harnessId][mode]` is set, applies that model through the
existing model option path if the agent is live (deferred with a notice while a
turn runs), or sets `modelOverride` so the agent starts with it.
`createSession` honours `turnMode` from the input, then `settings.startInPlanMode`,
and starts with the matching mode model. The IPC channel `setSessionTurnMode` is
a control channel like `sendMessage`: a paired viewer with conversation control
may switch, a read-only viewer may not.

## Goals

A goal is the agent's own loop. Capsule sets it, shows it and makes sure nothing
keeps working once the turn has ended. `Session.goal` holds what the agent last
reported; `packages/core/src/goals.ts` owns it and `@capsule/shared/goals.ts` holds the
command, the limits and the words.

| Harness and route | How it is set | How it stands |
|---|---|---|
| Codex, direct | `thread/goal/set` around `turn/start`. Codex's own steps are held in one Capsule turn. | `thread/goal/updated` notifications |
| Claude Code, direct | `/goal <objective>` as a message that is nothing else | The outcome Claude writes to its saved conversation. A turn that ends without one reads as ended, never as met. |
| Any agent, Gateway | Refused with a reason | Not available |
| Other direct agents | Refused, unless the agent reports a `/goal` of its own; then it is an ordinary message | Not shown |
| Demo runtime | Two made-up checks, then met. `[blocked]` in the goal ends it blocked. | Labelled as mock |

- The agent holds an active goal only while a Capsule goal turn runs. Claude's is
  taken back before the turn ends, Codex's is paused before an interrupt, and a
  Codex session that resumes with an active goal is paused before it can start a step
  nobody asked for.
- `active` with no running turn means the turn was interrupted, and reads as paused.
- `goal.forget` marks one cleared while its agent wasn't running. It is not shown, and
  the agent is told before its next message.
- Goal turns are not continued after a restart and do not release queued follow-ups
  between steps.
- Claude refuses a goal while a handoff or replay is waiting, because the goal must be
  the whole message.
- `clearSessionGoal` is a control channel, like `sendMessage`.

## One question without a conversation

Commit messages and pull request text are written by `GitWriter`
(`packages/core/src/git-writer.ts`), which asks through `DirectAcpHost.ask`. That
runs the Claude Code or Codex CLI once (`packages/acp/src/one-shot.ts`) and reads
one JSON answer. It is not a run, thread or turn, and nothing is stored.

- This is a departure from the session's own route. A Gateway thread also uses the
  CLI on this Mac, because the ACP bridge has no request without a session. The
  button names the CLI that will answer.
- The question holds repository text, so nothing in it may act. The CLI starts in
  an empty folder of Capsule's, never the project. Claude Code gets no tools, no
  hooks, no MCP servers and `dontAsk`; Codex gets a read-only sandbox with its
  shell, web search, plugins, hooks and every configured MCP server switched off by
  name. If Codex cannot list its servers, nothing is sent. The person's extra launch
  arguments are left out, since they can hand tools back.
- `git-text.ts` builds the question. Private files are named and not shown, known
  key shapes are removed before anything is cut to size, and the room is shared
  between files. Private files and keys are matched by name and shape, so an unusual
  secret in an ordinary file is still sent, as it would be to an agent in a turn.
- One answer of each kind at a time per folder, two minutes at most, and Stop or
  quitting ends the process group. The mock runtime answers with sample text that
  says so.

## Installing and signing in agents

**Store.** `AGENT_PACKAGE_SOURCES` (`@capsule/shared/agent-setup.ts`) is the
one table of presets the store can install: an ACP registry id, or the vendor
npm package for Claude Code and Codex. `planAgentStore`
(`packages/harness/src/store/plan.ts`) turns the registry JSON, the preset's
launch command (`nativeCommand ?? directCommand ?? acpxCommand`) and this
computer's platform into an offer or a reason. A registry `binary` entry is
used only when its `cmd` basename is that command; otherwise the entry's `npx`
form, otherwise nothing. `uvx` entries are reported as unsupported.

Installs stage under `<userData>/agents/.staging/`, verify the registry
sha256 when given, extract with the system `tar`/`unzip`, or run
`npm install --prefix` with an argv array, then link: a shim named after the
launch command goes into `<userData>/agents/bin`, the manifest is written, and
older version folders stay until Capsule next starts (`removeOldVersions`),
because a conversation may still run from one. `whichBinary` searches that bin folder right
after PATH (`setManagedBinDir`), so readiness, Doctor, launch and resume are
unchanged and a user's own copy wins. Gemini and Gemini Flash share one install
because both launch `gemini`. Registry `env` reaches the shim through
`safeAgentEnv`, which drops PATH, loader, proxy and certificate variables; npm
shims append npm's `node` folder to PATH for launchers that need `node`. The
registry is cached for an hour in memory and on disk for offline listing.

**Sign-in.** Direct ACP sessions advertise `clientCapabilities.auth.terminal`
and read `authMethods` and `agentCapabilities.auth.logout` from `initialize`.
`DirectAcpHost.signInOptions` runs an initialize-only handshake in the home
folder (it shares the four-process discovery limit); `authenticate` and
`logout` run one request each in a short-lived process, with a five-minute
limit for browser sign-in. One waits per agent, outside the four slots for quick checks;
asking again or `agentCancelSignIn` ends the waiting process. Native presets (Claude Code, Codex, Muse) get no
handshake; their CLI login comes from the preset's `loginHint`
(`cliLoginArgv`). A terminal method runs the launch executable with its launch
args and the method's args; main resolves that argv from the options it last
showed, and the renderer only names a harness and a method id. Login terminals
are PTYs running the argv directly (`startPty` with `argv`), share the dock's
terminal limit and events, hold no folder lease, and clear the login cache when
they exit 0. On the Gateway route `agent` methods are withheld with a reason;
CLI and terminal sign-in still sign in the CLI on this computer.

**Updating a copy the user installed.** `store/user-copy.ts` is pure:
`copyOwner` reads the owner from the binary's real path (after symlinks): a
Homebrew keg (`Cellar|Caskroom/<name>/<version>/`), a self-updating CLI's own
versions folder (`SELF_UPDATING`: Claude Code's `~/.local/share/claude/versions`
runs `claude update`, Cursor's runs `cursor-agent update`), a bun or pnpm global,
or an npm global at `<prefix>/lib/node_modules/<package>` with no other
`node_modules` above it. Anything else is `unknown` and gets no offer.
The installed version comes from the layout, the package's `package.json`, or
`--version` (five-second limit, injected as `UserCopyIo` so tests never run a
CLI). The newest release comes from the npm registry's dist-tags for the
package, or the Homebrew formula API, cached six hours (fifteen minutes after a
failure, keeping the last answer offline). `userUpdatePlan` gives argv only when
the owning tool is present: the npm beside the prefix (`<prefix>/bin/npm`, never
another prefix's npm), pnpm, bun, `<prefix>/bin/brew`, or the CLI itself.
Without argv the renderer shows the command to copy. `updateUserCopy`
recomputes the plan in main (the renderer only names a harness), emits
`{ phase: "updating", detail: command }`, runs argv with the tool's folder first
on PATH and a ten-minute limit, then re-reads the version and redraws
readiness. `agentStoreUpdateUserCopy` is a write channel. The `AgentStoreEntry`
field is `user: AgentUserCopy` (path, version, latest, update).

**Launch overrides.** `settings.agentOverrides` (`@capsule/shared/agent-overrides.ts`,
user scope only, `next-thread`) holds per preset `enabled`, `binaryPath`,
`args` and `env`. The engine hands it to `setAgentOverrides` on load, save and
file change, clearing the login cache and model discovery when it changes.
`harnessBinaries(preset, direct)` is the one lookup readiness, Doctor, sign-in
options and the start gate use: the override replaces the launch command, and
the login binary when the preset signs in with the same program; a missing
override path is `overrideMissing`, reported as such rather than falling back
to PATH. `DirectAcpHost` takes `launchExecutable` and `launchExtras`, so
spawn, discovery and ACP sign-in sessions all run the override with the extra
args after the preset's and the env over `process.env`. The login probe and
login terminals get the same env. The launch signature stays the preset's
command, so adding args never breaks resume. The Gateway route carries none of
this: acpx starts agents from the Gateway host's configuration, and the panel
says so. `enabled: false` is applied in the renderer (`agentEnabled`): the
workspace's `harnesses` and `agents` omit the agent, and `allHarnesses` keeps
it for Agents.

**Finding a new install.** `whichBinary` caches a found path for the process
but a miss for `BINARY_MISS_TTL_MS` (15 s); an older miss is looked for again
with `locateBinaryOnDisk`, file checks over PATH, the store's bin and the usual
folders, never the login shell. `recheckMissingBinaries` does the same for
every cached miss and redraws readiness when one appears; main runs it on
`browser-window-focus` and every 20 s while a window is focused.

`session/new`, load or resume answering -32000 raises `AgentAuthRequiredError`;
the engine records it with `noteAuthRequired`, which makes readiness
`needs_login` for agents with no login probe until a session starts again.

## Do you need to install Claude Code in Capsule?

No, if it is already installed. Capsule **picks it up**:

1. From `PATH` and common install locations on this Mac (`/opt/homebrew/bin`, `~/.local/bin`, a login shell, …).
2. From the OpenClaw Gateway host when acpx is enabled — even if the desktop process cannot see the binary. acpx may fetch adapters on first use.

If the UI says a CLI is already detected, the remaining step is **start/connect the Gateway**, not another install. If it is missing, **Install** in Agents (or first run) installs it into Capsule's folder, as described above.

## Capsule commands on both routes

A Capsule command (`/name` naming a file in a commands folder) is expanded by
the engine before either route is chosen, so the Gateway's ACP bridge and a
direct ACP session receive the same plain prompt, and no harness needs a
native command of its own. A Capsule command wins over an agent's command of
the same name; anything else starting with `/` is sent as typed.

## MCP servers on both routes

One offer per direct spawn, built by the engine (`mcpOffer`): the desktop's
own servers (browser, simulator) first, then each `mcpServers` entry the
thread's project and starting profile allow, with `${env:NAME}` expanded at
spawn time. A file's server never takes the name of one of Capsule's own.
The offer goes to every direct transport; each carries what its session API
takes and releases the registrations when the session closes.

| Route / harness | Local command (stdio) | HTTP | How |
| --- | --- | --- | --- |
| Direct ACP (Grok, Gemini, other acpx agents, the ACP adapters) | Yes | When `mcpCapabilities.http` is reported | `session/new` and `session/load` `mcpServers`; `cwd` is not part of ACP, so on macOS and Linux the server is started through `/bin/sh`, which changes folder first (Windows ignores it) |
| Claude Code, native | Yes | Yes | SDK `mcpServers` |
| Codex, native | Yes | Yes | `config` overrides on thread start and resume |
| Muse, native | No | No | Not carried; the protocol has no field for it |
| Gateway, any harness | No | No | The Gateway owns its tools; Capsule offers none |
| Model discovery probes | No | No | As before |

The Claude and Codex rows were checked against the installed CLIs with a
small stdio server: each reported it connected with its tools before any
prompt. `mcpDelivery` in `@capsule/shared` holds this table for Settings.

## Profiles and standing instructions on both routes

`createSession({ profileId })` applies the profile's agent, mode,
permission, workspace and model through the same fields the composer sets,
so either route starts with them; the model reaches the spawn through
`modelOverride`. On the first turn that reaches the agent (no earlier run
has a contract), `firstTurnStanding` adds the labelled standing block
(style, personal instructions, the profile's body and skills, and how to
write a chart or mockup while `visualReplies` is on) to the
runtime prompt, which both routes send unchanged, and sets the profile's
effort, and a coding agent's mode such as `plan`, through the agent's
reported `thought_level`, `mode` or `permissions` controls. Those are
direct-only; on the Gateway the `standing.instructions` run event names what
was not applied. The standing block is still sent once: a compaction is now
recorded where the route reports one, but nothing re-sends the block after it
(the seam is `firstTurnStanding`). A first message that is the agent's own
command (`/compact`, `/init`, a Claude goal) goes alone, since an agent reads a
command only at the start of a message; the block goes with the next message.
The profile's effort and mode still apply on that first turn.

## Permission rules and hooks on both routes

Rules and hooks act where Capsule already sits, so they need nothing from a
harness beyond the ACP it speaks. `packages/core/src/request-policy.ts` is
the one decision path for a permission request; `packages/core/src/hooks.ts`
runs hooks.

| Seam | Direct route | Gateway route |
| --- | --- | --- |
| `PromptSubmit` hooks | In `sendAdmittedMessage`, before anything is recorded | Same; the route is chosen later |
| Permission rules and `PermissionRequest` hooks | `session/request_permission`, read by `readPermissionRequest` into `details.subject` | A relayed ACP permission request or a host exec approval, read by `readAcpPermissionSubject`; answered through `resolveApproval` the moment it arrives |
| `ToolCall` hooks | `session/update` tool events that reach `completed` or `failed` | `agent` tool frames with the same statuses |
| `TurnEnd` hooks | A run reaching `completed`, `failed` or `blocked` | Same |

Per harness: every harness whose agent asks permission over ACP gets rules
and `PermissionRequest` hooks on either route; an agent running in a mode
that never asks gets none, because no request reaches Capsule. A Gateway
plugin approval (`plugin.approval.requested`) carries no tool call, so it
has no subject and always goes to the person. MCP tools are matched when an
agent titles them `mcp__server__tool`; an agent that names them otherwise
reaches rules as `other` with its title.

An automatically answered request leaves an `approval.auto` run event and no
approval row. An `ask` from a hook replaces the approval's `reason` with the
hook's reason and file, so the card says why on every device.

## What Capsule does not do

- Implement a CLI's model/tool loop or a Capsule-owned ACP server
- Install any coding CLI inside the app
- Replace OpenClaw's native Codex plugin (`/codex bind`)
- Own Discord/Telegram ACP channel bindings (those stay in Gateway config)

## Operator setup

```bash
# On the Gateway host
openclaw plugins install @openclaw/acpx
openclaw config set plugins.entries.acpx.enabled true
# If plugins.allow is set, it must include acpx

# Required for write/exec/network in non-interactive ACP sessions
openclaw config set plugins.entries.acpx.config.permissionMode approve-all
openclaw config set plugins.entries.acpx.config.nonInteractivePermissions deny
openclaw gateway restart

# On this Mac
# Install and authenticate Claude Code, Codex, Grok Build, Gemini, …
```

Then in Capsule: **Agents → Doctor / Dedicate / Spawn**. Code-mode messages on a dedicated project auto-spawn ACP if no live session exists. The composer also blocks a known-unready harness before send and links directly to Doctor.

Desktop chrome (inspector, folders, shortcuts) is specified in [desktop.md](desktop.md).

## Delegation observations

Direct ACP tool updates retain a bounded projection of `rawInput.subagent_type`,
`description`, `model`, and `run_in_background`, plus numeric nonnegative
`rawOutput.usage.total_tokens` when present. Raw prompts/output are not retained
for this view. Partial updates fold by toolCallId; task completion describes the
tool, not a verified child lifetime. These are optional harness-specific fields,
not required ACP support. The UI labels missing data instead of inventing rows or
assigning parent tokens to children. No child-control protocol is implemented.
`delegatedTasks` also keeps when a task was first reported, when it was reported
over, and the first line of a failure. A finished call that only launched a
background task is not an end; the agent's own report is (`finished`).

Native Claude and Codex sessions feed the same view. Claude's Agent tool rows
follow the child's tool names, `task_progress` tokens and `task_notification`;
Codex child threads become `agent:<threadId>` rows. A Claude turn whose
subagents worked counts the growth of the session's cumulative `modelUsage`, so
their tokens are included.

## Completion and retained output

Direct `available_commands_update` reports are scoped to the owning session,
including a bounded pending report during session creation. Reports retain at
most 64 safe exact names (128 characters), 256-character descriptions and
128-character input hints. An empty report clears commands; an absent or invalid
report does not claim support. Changes refresh the existing live-status channel.
The UI sends an advertised command as a normal separate prompt turn, with at most
4,000 single-line input characters. It does not invent a Gateway command list or
implement an agent's command semantics.

Direct ACP retains bounded initialize metadata and config-option reports for
the owning live session. Config-only model catalogs also use the `model`
category. Reports disclose optional image, embedded-context, HTTP MCP and
session-loading capabilities; they do not enable unsupported route mutations.
Config notifications replace the complete option snapshot, including an empty
list. Removing a config model selector removes its derived model catalog. Only
a separately reported legacy `models` catalog can act as fallback; another
session's configuration never changes the current catalog.
Direct reports retain at most 16 select/boolean options and 32 choices per
selector, flattening either flat choices or one level of named choice groups.
Labels are bounded; oversized or unsafe identifiers are omitted, never clipped
into a different selectable value. Gateway metadata remains explicitly unreported when its status route
does not expose the handshake. No new agent runtime is introduced.

Permission requests retain a bounded text/diff/command projection plus locations.
The protocol's `allow_once` (or legacy one-time label) controls whether Approve
once is offered. Core validates this before recording a decision; permanent-only
options cannot masquerade as one-time approval. Approval details survive in the
database through migration 16 and are rendered in both approval entry points.

`usage_update` becomes a validated latest context snapshot; identical repeats
are ignored within the session. Prompt-result usage becomes a separate turn
report. Only updates for the owning ACP session are accepted. Core persists
`usage.context` and `usage.turn` events for the active run. Historical event pages
label these as reported values, not invoice totals or verification. They never
feed the transcript-derived Usage totals, avoiding double counting.

Direct prompt results and rejected sends emit the same terminal `lifecycle`
event the engine consumes for Gateway runs. Tests cover normal completion,
refusal, token-limit stops, transport failures and admitting the next turn.

Native stdout is decoded incrementally as UTF-8. An unterminated JSON-RPC frame
is limited to 32 MiB (`FrameReader`); frames Capsule writes stay within 4 MiB.
An oversized frame does not end the session: a notification is skipped, an
answer fails only its own request, and a request from the agent is answered with
an error. Muse numbers its events, so there an oversized frame still ends the
turn. An invalid frame rejects pending calls and closes only the child owned by
that session. A listener that throws on a frame does neither. Errors a person reads name the
agent (`DirectAcpOptions.name`, the preset's name), not its command: a bad
frame reads "<agent> sent a reply Capsule couldn't read" and an unanswered
request "<agent> stopped responding". The command, method and parser detail
stay in the error's `cause`. Tool-title correlation retains at
most 1,000 IDs. These are transport bounds, not a replacement agent loop.

`ReplyRecorder` in core saves a direct turn's replies. A finished reply that
cannot be saved (a full disk) stays in memory, in order, and is tried again
after 1 s, backing off to 30 s; the run and its message are written in one
transaction. A turn whose ending cannot be saved shows as failed with the
storage reason until it can be, and holds the queue, hooks and automations until
then. The reply in progress is saved about once a second in the setting
`partial-reply:<session>`, and startup recovery turns it into the interrupted
turn's message exactly once. A permission request that cannot be recorded is
cancelled, never left waiting.

Core shares a `TextBudget` across reply buffers: 1 MiB per entry, 8 MiB total,
128 entries. Multiple completed messages must also fit the per-run limit.
Budget violations preserve an accepted prefix, fail the run, request route-
appropriate cancellation and suppress late replies until a new turn starts.
Only confirmed cancellation updates the live harness back to waiting.

Direct ACP uses optional v1 `messageId` values to separate consecutive assistant
messages, including when no tool ran between them. One exact ID of at most
1,024 characters is retained; absent, null or oversized IDs use the legacy
boundary rules. An identified message stays contiguous across tool activity.
For agents without IDs, new `tool_call` notifications separate prose segments.
Permission requests and transitions to reasoning also flush preceding prose.
A thought is not prose (`acp-reply` with `control: true` on a direct key): the
engine buffers it per session (at most 8 KB) and writes one `thinking` run
event with `segment: true` when the next prose, tool or compaction arrives, so
reasoning survives the turn in the work log and never becomes a message. A
thought still buffered when the turn's run has completed is dropped.

Approval decisions are recorded on both routes. `resolveApproval` appends
`approval.resolved` with `decision`, `action` and a one-line `target` (or
`question: true` for a question left unanswered) after the decision reached the
agent, never when the Gateway refused it. The event carries the time the
person answered, so it sorts ahead of what the agent did next. `answerAgentQuestion` appends
`question.answered` with each question and its answer (`(hidden)` for a secret)
on the direct route and, after the runtime accepted the answers, off it.

Tool output (`readToolActivityDetails`, `splitToolOutput` in
`@capsule/shared`) keeps output of up to 2,048 characters and 52 lines whole.
Longer output keeps a head of at most 12 lines / 768 characters in `output`
and a tail of at most 40 lines / 2,048 characters in `outputTail`, with the
dropped line count in `omittedLines`. Each part stays within the 2 KB a saved
event keeps of one string, or `compactRunEvent` would cut the tail back to its
start. Output with no whole line to drop (one huge line) keeps its first 2,048
characters. `exitCode` comes from `rawOutput.exitCode`/`exit_code` (ACP agents
that report it), a top-level `exitCode` (Codex native `commandExecution`), or
Claude Code's failed `Bash` result, whose leading `Exit code N` line becomes
`exitCode` and leaves the output. Other routes report none and the row shows
none. Full output on demand is not kept: it would need the raw output stored
outside run events (a per-tool blob with its own size cap and retention) and a
read channel to fetch it.
The session emits a
`message-end` signal that the host maps to reply `done`; it does not finish the
run. Consecutive text chunks remain byte-for-byte contiguous. Background
`tool_call_update`, usage and config telemetry do not split text. Prompt exit
still flushes the last segment, including on rejection. Empty boundary flushes
are ignored, but a genuine one-character answer is retained. Gateway completed
message snapshots keep their existing boundaries. Both routes separate complete
messages with blank lines in run results and history reconstruction. Old merged
records are not heuristically rewritten.

## Reported tool previews

Direct ACP tool calls retain bounded command input, text content/output and file
locations. Omitted fields preserve previous observations; explicit empty content
and location arrays clear them. Display previews are capped before persistence and
again by the event budget. Gateway tool frames use the same normalization. Native
session adapters that report only title/status remain readable but do not invent
command output. This does not add client filesystem or terminal execution APIs,
and tool reports never grant permission or become assistant replies.

## Board cards

A board card that starts, by hand or because the cards before it were marked
done, sends its prompt through `sendMessage`, the same call the composer makes.
Nothing about the route or harness is decided by the board: a direct thread
spawns its CLI, a Gateway thread goes through the ACP bridge, and every preset
gets the model, permission profile and workspace mode the thread already has.
A harness that is not installed or not signed in fails that turn the usual way,
and the card shows it under Needs you. The chain itself runs in the engine, so
it does not depend on the Gateway being connected; only the turns it starts do.

## Best-of-N candidates

`startBestOfN` makes one worktree thread per candidate (agent plus optional
model), records them on a `ThreadGroup`, and sends the same prompt and
attachments to each through `sendMessage`. Nothing here picks a route or talks
to an agent directly, so each candidate behaves exactly as a thread started
from the composer with that agent:

- **Routes.** Each candidate takes `harnessRoute` on its own: a preset that
  runs direct spawns its CLI in the candidate's worktree; a Gateway preset gets
  its own Gateway session and `/acp spawn`. One comparison can mix routes.
- **No sharing.** Every candidate is a separate thread with its own session key
  and its own worktree and branch, including two candidates of the same agent.
  Same-agent candidates start one after the other because on the Gateway route
  each spawn may call `ensureAcpxAgentCommand` for that agent, and two writes of
  its registration at once can race; different agents start in parallel.
- **Model.** The candidate's model is the thread's `modelOverride`, passed to
  the spawn like a model chosen in the composer. A preset that does not accept
  a model starts with its default; the card says "default model" only when none
  was asked for.
- **Readiness.** Before creating anything, a candidate whose agent definitely
  cannot start (`harnessStartRefusal`: CLI missing, signed out, Gateway offline
  for a Gateway preset) refuses the whole start with that reason. The picker
  already disables those agents. An unknown login state does not block.
- **Failure and approval.** A candidate whose spawn or turn fails shows as
  Failed in Compare with the turn's error; one waiting on an approval shows
  Needs you. Neither stops the other candidates. A prompt that was refused
  before any turn was recorded keeps its thread and shows the reason until the
  app quits.
- **Project default.** Spawning an agent makes it the project's default agent.
  A comparison restores the default the project had once all candidates have
  started, because no single agent was chosen.
- **Muse** is left out of the picker: it is not a coding agent and has no
  worktree to compare.

Keeping a candidate is Apply to local, so it is Git only and identical on both
routes. Setting the others aside closes any live agent session first (its
folder is about to go), saves the worktree to a hidden ref, and removes it;
restoring the thread puts the worktree back before the thread is active again.
