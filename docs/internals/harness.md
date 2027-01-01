# ACP harnesses

Capsule owns the workspace: projects, conversations, runs, contracts, approvals
and artifacts. A coding CLI owns its own loop, tools, inference and sign-in.
Capsule reaches it by one of two routes:

- **Direct.** Capsule starts the CLI on this computer and speaks its session
  protocol. New profiles use this route.
- **Gateway.** OpenClaw's acpx starts the CLI on the Gateway host.

A thread keeps the route in its session key, whatever the settings say later.
Capsule does not implement a CLI's loop, run an ACP server of its own, replace
OpenClaw's native Codex plugin (`/codex bind`), or own channel bindings.

The presets are in `packages/shared/src/harness.ts`. A preset's `nativeCommand`,
`directCommand` or `acpxCommand` says how it launches. The
[ACP compatibility map](acp-compatibility.md) lists the protocol features
Capsule carries. The interface is in [desktop.md](desktop.md).

| Package | Speaks | Session key |
| --- | --- | --- |
| `@capsule/acp` | ACP over stdio, and `DirectAcpHost`, which owns every direct process | `direct:acp:` |
| `@capsule/claude` | The official Agent SDK with the installed `claude` | `direct:claude:claude:` |
| `@capsule/codex` | `codex app-server --listen stdio://` | `direct:codex:codex:` |
| `@capsule/muse` | MSP version 1 over `muse serve` | Direct only |

Saved ACP sessions of Claude Code and Codex keep the older adapters
(`claude-agent-acp`, `codex-acp`). A saved ACP id is never read as a native one.
`@capsule/process` starts and stops processes, including the whole Windows
process tree behind an npm shim.

## Direct sessions

### Starting and discovery

- Discovery (`discoverHarness`) is a bounded probe with no prompt and no MCP
  offer. Results last one minute by folder, agent and model. It is a control
  channel, so a paired device with conversation control can call it.
- A model or setting is chosen only from what the agent reports. A missing
  control fails visibly and is never ignored. An invalid saved value never widens
  access.
- A picked model is matched to the reported model option's exact id, because the
  id is not always `model`.
- Cursor starts as `cursor-agent acp`. A plain `agent` command may belong to
  another installation.
- Config changes are refused during a turn, and one may be pending per process.
  A newer notification wins over a late acknowledgement. Accepted values are
  saved with the thread and applied again after a resume. One the agent no longer
  accepts is dropped, and the turn says so. One that needs a sign-in fails the
  turn as any other sign-in does, and stays saved.
- Agents that report only the older `modes` or `models` get selectors backed by
  `session/set_mode` and `session/set_model`. Modern options win when both exist.
- The working folder of a live session cannot change, on either route.

### Resume

`sessions.direct_session` holds the native session id with the harness, the
resolved folder and the launch signature. A different folder, harness or launch
command cannot reuse it.

- ACP prefers `session/resume`, then `session/load`. History replayed while
  restoring is ignored, because Capsule keeps its own transcript.
- A restore has 180 seconds, not the usual 30, because loading replays the whole
  history first.
- **When a restore fails, the engine starts a fresh session and hands it the
  conversation** (`carryOver.replayTranscript`, in `<conversation-so-far>`). The
  run says so. Three causes keep the saved session instead: a sign-in, the first
  timeout or busy answer, and `AgentElsewhereError`, a session another client
  holds. Each fails the turn and asks for another try. The last is never given
  up, however often it is tried.
- `replayTranscript` and `brief` last until a turn carries them.
- Closing a conversation's agent keeps its identity, so the next send resumes.
  Archiving closes the agent only when nothing would be cut off: no turn,
  approval, queued follow-up, open tool call or background task. There is no
  idle timer.

### Stop, close and quit

- **Stop** settles pending approvals before it waits for the agent. A timeout
  does not pretend the process stopped, and the run stays unconfirmed.
- **Force stop** records the run as cancelled first, so the dying agent's last
  frames cannot settle it as failed. It then closes the agent, with SIGTERM and
  SIGKILL after three seconds. It is offered after eight seconds without an
  answer to Stop.
- **Close** ends only the process Capsule started and waits for its exit, with
  an error if none arrives in ten seconds. The desktop has its own 12-second
  quit deadline. Disconnecting from the Gateway never ends the Gateway.
- A final run record rejects late frames. A completed Stop is not overwritten by
  a late start.
- Switching agents closes the old process before replacing its identity, and
  must not carry `modelOverride` to the new agent.
- An uncertain write is never sent again.

### Permission requests

- A user's answer is allow once or deny. Callbacks run exactly once. A request
  with no `allow_once` option cannot be approved as if it had one.
- With no listener, after Stop, or when the request cannot be saved, the answer
  is ACP's `cancelled`, never an allow and never a recorded denial.
- Startup cancels interrupted runs and their approvals. No callback survives the
  process that made it.

### Steering

Direct Claude and Codex accept a message during a turn (`steer`), and so does an
ACP agent that says so in its `initialize` answer. Other direct agents do not.
Claude and Codex also say what they have read. A message the agent had not read when the turn ended is reported
as `unread`, and the engine moves it back to the queue. `steers` lists what is
still unread each time that changes. The engine saves it per conversation, so a
quit or a crash during the turn returns those messages at the next start.

Claude names a message it read only as the turn ends, so one it had read can look
unread when Claude or Capsule goes first. Before anything goes back to the queue,
`readSteers` looks for the id Capsule sent in Claude's own transcript: on a
`queued_command` attachment, or on a user message. One found there stays in the
conversation. A message Claude only queued is saved without its id.

### Notices

A session's `notice` says what held a turn up or changed by itself: a retry, a
usage limit, another model, a declined request, or a dropped setting. Each cause
is recorded once per run.

### Attachments

Images and embedded files go only to agents that report support. Main opens the
files itself: eight files, 2 MiB each, just under 3 MiB together, and 4 MiB on
the wire. A file that cannot be sent fails the turn. Its path is never sent in
its place. An attached skill travels as prompt text on both routes.

## Native transports

### Claude Code

- Sessions start supervised. Settings stay in the session and are not written to
  the user's CLI configuration. The packaged SDK leaves out its own CLI binaries.
- **Claude starts turns of its own**, most often when a background task finishes.
  A `result` ends the user's turn only when it names that turn. A reply or a
  permission request with no turn open starts a wake turn, which the engine
  records as its own run with an empty prompt (`recordWake`).
- `background_tasks_changed` names what still runs. Stop in that state stops each
  task, and a row's own Stop sends one task's id. Keep awake and the update install use `hasBackgroundTasks`. The quit
  question uses the wider `working`.
- A background subagent's permission request outlives its turn, so it is asked
  again in a wake, through the same rules. A request is never allowed because a
  subagent asked.
- `/clear` continues under a new session id. The engine saves it with
  `clearedAt`, so a restart resumes the cleared session and a replay starts
  there.
- **The context limit is the window Claude compacts at, when that is smaller.**
  `modelUsage` reports only the model's own window. `getContextUsage().maxTokens`
  is the smaller of that and `autoCompactWindow`. It is read once for each model,
  after a turn has ended. Claude reads no other message until it has answered, so
  asking at the start would hold up the first one. A Claude that cannot answer
  leaves the model's window. The context card asks the same question when it is
  opened. No answer leaves the card as it was and never closes the session.
- A compaction that does not report its size hides the context meter, because the
  old reading would be wrong.
- **A command is read only at the start of the last text in a message.** A
  message that starts with one is therefore sent last, after its files and any
  carried history. `/compact` leaves carried history for the next message, and
  `/clear` drops it. No other agent is known to read a command this way, so for
  them history waits too.
- `TaskCreate` and `TaskUpdate` change the plan one task at a time, and
  `ClaudePlan` keeps the whole of it. A new task's number is in its result.
  Newer models get these tools only when `CLAUDE_CODE_ENABLE_TODO_TOOLS` is set,
  so Capsule sets it unless the person has.
- Claude names its model only once a turn has begun. Until then the catalog's
  `startingModelId` says what it will start with, and `currentModelId` stays empty
  because nobody chose it. The `default` row takes the name of the model it
  stands for, such as "Opus (default)". Effort is offered for that model too.
  A turn's `init` that leaves `effort` out says nothing about it, so the choice
  stays.
- An `authentication_failed` with status 403 is an account without access, not
  one that is signed out. The turn fails with Claude's own words.
- **A progress update can arrive as a `thinking` block**, and nothing tells it
  apart from reasoning. Those stay in the work log and are never shown as the
  reply.
- **Claude can move into a worktree of its own**, and every later `init` names
  that folder, after a resume too. `worksIn` accepts it only while both folders
  share one Git folder, and says so once. Files and Review stay with the
  conversation's folder. Any other folder still closes the connection.
- **A reply can start again after a lost connection**, under another message id.
  Text that streamed under an id never confirmed by an `assistant` message is
  withdrawn (`text-withdrawn`) once the new message says something. If nothing
  follows, it is kept. Codex does the same after an `error` with `willRetry`.
- Bash and PowerShell are both shells: rules, the exact command and the exit code
  read them alike.
- **Capsule keeps Claude's own instructions** (`systemPrompt`, the `claude_code`
  preset) and adds to them. Without the preset the agent SDK leaves them out.
- **What other people or agents wrote is not marked as the person's.** Claude's
  review trusts the person's words, so a teammate's message, a failed check and a
  scheduled run go in as `isSynthetic` with no human origin (`relaysOthers`).
- A managed MCP file on the computer decides which servers Claude may use. Capsule
  then adds none of its own and says so once.
- A command in the background may run for 24 hours
  (`BASH_DEFAULT_BACKGROUND_TIMEOUT_MS`), because Claude would otherwise end a dev
  server early. The person's own value wins.
- A server that failed or needs a sign-in is named in one notice, and so is the
  moment that usage credits take over from the plan.
- MCP elicitations become questions or approvals. A request to open a page, or
  one that cannot be read, is declined with a notice.

### Codex

- **Every start, resume and turn sends the policy explicitly**, so a saved
  unrestricted policy is never inherited. Supervised is `untrusted` approvals in
  a read-only sandbox without network. Full access is `never` with
  `dangerFullAccess`. No middle policy is invented.
- App-server has no session setter, so model, effort and permissions apply from
  the next `turn/start`.
- `thread/resume` asks for `excludeTurns: true`, because a long history can be
  larger than a frame. A CLI that rejects the field is asked once more without
  it.
- A session reported as archived is unarchived and resumed once. No other
  failure takes that path.
- Subagents can outlive the reply, and Stop interrupts each. An approval a child
  asks for after the reply is declined.
- **Interrupting a turn does not end the commands it started.**
  `BackgroundCommands` reads them from `thread/backgroundTerminals/list`, which
  needs the `experimentalApi` capability, and ends them with `terminate`. Stop
  during a turn ends that turn's commands. Stop between turns ends them all, and
  a row's own Stop ends one. An
  older Codex refuses the call and is treated as having none. The calls it left
  open count as its work instead, until it reports the same call as ended, in
  that turn or a later one (`call-ended`).
- **Codex starts nothing when a subagent ends after the reply.** So its last
  message, up to 32 KB, is recorded as a turn like a Claude wake, without asking
  a model. Only children of the conversation itself report, and not one that was
  stopped. `recordLateSubagent` puts its later steps in the turn that started it.
- `/compact` alone is sent as `thread/compact/start`. Its answer names no turn, so
  the turn takes its id from the `turn/started` that follows.
- `hook/completed` warnings become notices, as does the reason a hook stopped a
  turn.
- Context use comes from the latest snapshot, not from cumulative tokens.
- **A command can outlive its turn, and nothing need say when it ends.** `working`
  therefore believes the list of background commands over a call left open. The
  open call counts only until the list has been read, and for a Codex that has
  no list. There the late `item/completed` closes it, if no turn is open then.
- **Codex writes codes in its replies for its own app to draw:** private-use
  markers around a name and a payload, and `::name{…}` lines. `reply-codes.ts` in
  shared puts them into words. The session holds a marker until all of it has
  arrived. `ReportedAutomations` fills in an automation from the `automations.*`
  tool results, because the marker carries only its id. `ReplyRecorder`,
  `ResultWriter`, the progress feed and the import clean every other route.
  Migration 150 cleaned the replies already saved.

### Muse

- Muse is direct only. Permission settings, steering and MCP servers are not in
  its protocol.
- Answers go through `userInput/answer`, cut to the protocol's 500 characters. A
  question that cannot be shown whole is cancelled.
- A reasoning change must echo its command id.
- SDK command replay caching stays off, because it would keep prompts and images
  in memory for the life of the process.
- Limits per turn are 2,048 items, 32,768 cursors and 4 MiB of text. Past the
  text limit a notice says so and the turn goes on.

### Other ACP agents

ACP has no agent-started turn, so `DirectAcpSession` opens one when an agent
speaks or asks permission with no prompt in flight. It ends after 5 quiet
seconds, or 60 with a tool still open. None opens before the first prompt or
after a Stop.

- **Stop closes and resumes such a turn's session.** `session/cancel` ends only a
  turn that was sent, so the agent would go on unseen. If the session cannot be
  resumed, the process ends and the next message starts it again.
- **Questions arrive as `elicitation/create` forms.** `readMcpElicitation` reads
  them as it reads an MCP server's. A choice and its `<name>_custom` text field
  are one question. A page to open is declined with a notice.
- **`extensions.ts` reads what an agent adds under `_meta`:** a retry, a
  compaction and a subagent's own session. A subagent's text would otherwise be
  mixed into the reply. Its steps and its end go on the call that started it.
- **Asking for an agent's models closes the session it opened**, because some
  agents save every session.
- OpenCode's plan mode blocks its edit tools but not its commands. It is shown as
  not enforced, and Capsule sends the plan instruction too.

### Reported limits

`providerUsage` is a read, and cannot start or ask an agent. `reports` holds what each
running conversation's agent reported, for its status line. `latest` holds the newest
from each agent, which `LastLimits` keeps in `usage-limits.json`. Reports are never added
into a balance.

- Codex and Muse send theirs unasked. Claude sends one only near a limit, so
  `askLimits` asks the running CLI once it starts and after a turn, at least a minute
  apart. The SDK marks that call experimental: when it fails, or the account has no
  plan, only what Claude sends by itself is shown. A turn never waits for it.
- No ACP agent has a way to report a plan's limits.

## Gateway lifecycle

| Action | What Capsule does |
| --- | --- |
| Doctor | Checks the CLI, the Gateway and the acpx plugin. When connected it sends `/acp doctor`. |
| Dedicate | Sets the project's default coding agent |
| Spawn | `sessions.create`, then `/acp spawn <id> --bind off --cwd <dir>`. Follow-ups go to the returned `agent:<id>:acp:<uuid>` session. |
| Steer | `sessions.steer`, or `/acp steer` |
| Stop | `sessions.abort` and `/acp cancel`. The binding stays. |
| Tune | `/acp permissions`, `/acp model`, `/acp timeout`, `/acp set-mode` |
| Close | `/acp close`. Capsule keeps the history. |

Facts learned the hard way:

- **`sessions.create` does not accept `runtime: "acp"`.** That belongs to the
  agent tool `sessions_spawn`.
- **Never use `--bind here`.** It is for messaging channels, not for the operator
  socket.
- **The Gateway splits slash commands on spaces without unquoting.** For a
  loopback Gateway, the adapter makes a stable link under `~/.capsule-acp-cwd`
  for a folder whose path has a space. It never overwrites an entry, and links
  stay because Gateway sessions can outlive Capsule. A remote Gateway gets no
  alias, so such a path fails before the session is created.
- **Grok is not a built-in alias in every acpx release.** Doctor and Spawn
  register `grok agent stdio` in the acpx configuration. When
  `acp.allowedAgents` exists, Capsule adds `grok` and keeps the rest. It never
  creates the list.
- **Antigravity's acpx alias is another program.** It starts `agy_acp_server`,
  which the CLI does not install, so Doctor and Spawn register `agy acp` as they
  do for Grok.
- **Antigravity asks questions as permission requests** whose tool call id starts
  with `interaction_` and whose options are the answers. `readPermissionRequest`
  turns them into a question, so no permission setting answers for the person.
  acpx cancels them on the Gateway route.
- **Antigravity names a command its own way.** The whole command is in
  `rawInput.CommandLine`, and the title repeats it. A tool of an MCP server comes
  as an `execute` titled "MCP Tool <tool>", with `ServerName` and `ToolName`.
  `permissionSubject` reads both.
- **Antigravity prefers its own servers.** One in `~/.gemini/config` or the
  project's `.agents/mcp_config.json` replaces the one Capsule gives it under the
  same name. The preset's `ownServersWin` therefore gives servers a name with a
  random ending for each start. `DirectAcpSession` takes the ending off for rules
  and for people. A request for one of those servers
  without it is `unread`.
- **Antigravity runs what a repository names.** `.agents` (and `.agent`,
  `_agents`, `_agent`), from the working folder up to the repository's root, can
  hold servers, hooks, plugins and sidecars. Started with `agy acp` it does not
  ask about them, and no flag leaves them out. `antigravity-project.ts` lists
  them for the trust notice, and `programsRefusal` keeps it from starting or
  being asked for its models while one waits. The file names come from the
  documentation inside `agy` 1.6.6.
- **Cline reports more than it does.** It says it takes pictures and drops them,
  stores a mode changed after the first message without applying it, and starts in
  Act after a resume. Its own auto-approve switch would skip Capsule's rules. The
  preset's `withheld` keeps all of these from being offered.
- **Cline lists its work.** Permission requests carry `commands[]`, `files[]` or
  `requests[]` and a shortened title. `permissionParts` judges each command by
  itself, since each one runs by itself.
- **Antigravity has no login probe.** `agy login --status` is newer than releases
  in use, where it exits as if signed out. Sign-in goes through ACP.
- **Codex has two OpenClaw routes.** Capsule uses the explicit ACP one.
- **Old ACP workers keep the flags they started with.** Restart the Gateway after
  a permission mode change.
- **Capsule does not reattach to a Gateway session after a restart.** The key is
  cleared and the next prompt carries the transcript.
- **Replies come from the persisted assistant-message subscription** as well as
  the older prose stream. Tool and lifecycle telemetry is not an answer.

Built-in `/acp spawn` targets: `claude`, `codex`, `copilot`, `cursor`, `droid`,
`fast-agent`, `gemini`, `iflow`, `kilocode`, `kimi`, `kiro`, `mux`, `opencode`,
`openclaw`, `qoder`, `qwen` and `trae`. `pi` is registered in acpx but is not
treated as a coding agent here.

See OpenClaw's [ACP agents](https://docs.openclaw.ai/tools/acp-agents) and
[setup](https://docs.openclaw.ai/tools/acp-agents-setup).

### Control replies and failures

Operator acknowledgements are not assistant replies. The cancellation guard
checks each frame, the assembled reply and the finished run on both routes, and
the renderer hides status reports already stored. Text an agent writes about
cancelling is kept. Prose never decides a run's status, so an agent can quote an
error without failing its turn.

### Operator setup

```bash
# On the Gateway host. If plugins.allow is set, it must include acpx.
openclaw plugins install @openclaw/acpx
openclaw config set plugins.entries.acpx.enabled true
# Needed for write, exec and network in non-interactive ACP sessions
openclaw config set plugins.entries.acpx.config.permissionMode approve-all
openclaw config set plugins.entries.acpx.config.nonInteractivePermissions deny
openclaw gateway restart
```

The CLIs must be installed and signed in on the Gateway host. Doctor and the
project's default agent are in **Settings, Agents**. A `code` message on a
dedicated project starts its session when none is live.

## Forks and restores per route

A fork, a conversation restore and Edit from here all end with a thread that has
no agent session and a `carryOver`.

| Route | Fresh session | Kept turns | Redo of a restore |
| --- | --- | --- | --- |
| Direct | Spawned on the route in `carryOver` | Transcript on the first prompt | Resumes the saved native session, which holds the hidden turns |
| Gateway | New session and `/acp spawn --bind off` | Same | The closed session is not reopened. The next prompt carries the whole transcript |
| Mock | Mock session key | Lifecycle event only | As on the Gateway |

Native forking was considered and not used. It copies a live session, and
forking at an older turn needs the agent's own message id for that turn, which
Capsule does not record.

### Imported sessions per route

`HistoryImport` (`packages/core/src/history-import.ts`) reads an agent's own
history with the parsers in `HISTORY_SOURCES`. Claude Code is read from
`$CLAUDE_CONFIG_DIR/projects` and Codex from `$CODEX_HOME/sessions`. Other agents
have no documented local format and cannot be imported.

- Files are only read. A session is listed only when its recorded folder equals
  the project's, and main finds the file again by id. The renderer never names a
  path.
- A direct import resumes the native session. A Gateway import carries the
  transcript, because the Gateway cannot reopen a session from this computer.
- A resumed import keeps how full the session was in `origin.context`, so the
  meter shows before a reply. For Claude it is the last reply's usage, or the last
  compaction's `postTokens` when nothing came after it. Error replies and
  sidechains are passed over. For Codex it is the last `token_count`, which a
  later `compacted` line clears.
- Claude's log names the model but not the limit. The limit depends on the account
  and settings, so Capsule keeps no table of them. It uses the size Claude last
  reported for that model (`lastContextSize`), and stores nothing when there is
  none or the session is already past it.
- The meter uses `origin.context` only while the native session is still the
  imported one and no turn has completed in Capsule.
- A newer Codex log has its messages only in `item_completed` events, which are
  read first. A log whose first `session_meta` names a subagent source is one
  Codex opened for itself, such as its approval reviewer, and is not listed.
- An import always uses the project checkout, because a resumed session must run
  in the folder it was recorded in.

### Another agent in the same conversation

The thread, its folder and its permission stay. `leaveOtherAgent` closes the
connected agent once the new one has passed `harnessStartRefusal`, and
`spawnHarness` sets `carryOver.replayTranscript`, so the next prompt carries the
transcript. It refuses during a turn. If the new agent fails to start, the saved
`directSession` is still the first agent's, and choosing that agent resumes it.
`setSessionModel` takes the same path for a paired device.

### Handoff per route

`handoffSummary` builds the summary locally from prompts and final replies, the
newest 24 KB. Asking the agent would cost a turn, start an agent that is not
live, and on the Gateway arrive as a thread reply. The new thread carries it as
`carryOver.brief` and sends it once, in `<handoff-summary>`.

## Capsule's own tools

Main offers each direct session an authenticated MCP server on loopback HTTP:
`capsule-browser`, `capsule-simulator` (macOS), `capsule-tasks`, `capsule-notes`
and, for a session on a team or in a channel, `capsule-team` or `capsule-channel`. Each process
gets its own revocable token, which resolves only its thread and ends with the
process. The transport checks the token, Host, Origin, method, path and body
type. Calls to one server run in order, with at most eight waiting, because agents send
several at once and a page or a simulator can do only one thing at a time. The Gateway
route gets none of them.

### Embedded browser tools

- **The user must turn on Allow agent control** in that thread's Browser panel.
  Switching threads, hiding the panel or closing it revokes access. A refused
  call shows an **Allow** notice, at most once per thread every 30 seconds.
- Every grant has a generation. Navigation, a new grant or a replaced page
  invalidates reads in flight. An ungranted page fails and never falls back to
  another one.
- Background pages are hidden windows, one per thread, four in all, for 30
  minutes. Each has its own non-persistent storage. The foreground browser shares
  its cookies between threads, so a thread is not a private profile.
- **The grant is the question.** `presetAnswer` allows `capsule-browser` under Auto
  and Ask, since every call already needs the grant. Actions still ask while
  planning, and a call the agent insists on asking about still asks. Only
  Capsule's own server counts: a server that takes its name is treated as unknown.
- **A page this computer serves needs no question.** `browser_navigate` to a local
  address opens a hidden page of the thread's own (`openOwn`). Everything that page
  asks of another site is refused: links, redirects, requests, pictures and WebRTC.
  So a script on it cannot send the project anywhere, and web fonts do not load.
  The tool's answer says so. `isLocalAddress` is the one rule for what is local.
- With `agentBrowserPage` on (off by default), that hidden page may open any
  website. Changing the setting closes pages opened under the other rule
  (`followSetting`). They count towards the four. When there is no room, the oldest
  such page that nobody shares makes way.
- The person sees that page in the reply. `AgentPage` asks `inspect` for a picture
  every second while the agent works, and draws where it last acted (`pointer`).
  Paired devices do not get it.
- An action needs the latest snapshot and a live element. Removed, covered,
  disabled and credential fields fail.
- `openPage` is the one way an agent's page opens. It follows a page that sends
  itself on, reports the server's error status, and after 30 seconds stops what is
  still missing and uses the page as it is. A script waits for a page to finish,
  so one that never does would otherwise block every tool.
- A hidden page is muted, and a link that wants a new tab opens in that page.
- A click is the full pointer and mouse sequence, sent inside the page. A native
  mouse press in the panel takes the cursor out of Capsule's window, and could
  move the person's focus mid-sentence. Only hovering moves a real pointer.
- Snapshots enter open shadow roots and same-origin frames. Other frames are
  listed by origin only. Password, card and one-time-code values are left out.
- `browser_evaluate` runs only on pages this computer serves: `localhost`,
  `*.localhost`, `127.0.0.0/8` and `[::1]`. There is no script for any other page,
  and no upload, dialog answer, debugging port or CDP command.
- A key press holds a short debugger attachment as its lock. The only attachment
  it shares is Capsule's own, held while a page's appearance is forced. A hidden
  page gets fixed packets over it, because it has no focus. A page in the panel
  gets Electron input events instead: a debugger key goes to whatever has the
  focus in Capsule's own window, so it could reach the person's message or an
  approval.
- `readSharedBrowser` is the only browser read for paired devices. It returns
  snapshots the user shared.
- Limits: 20,000 characters of text, 5,000 nodes, 200 elements, 96 KB a snapshot,
  screenshots of 1.5 MB and 1,280 pixels, 80 diagnostics a page.
  Diagnostics list failed requests by method, address without its query, and status.

### Simulator tools

A tool resolves, at call time, the device the user attached in that thread's
Simulator panel. It refuses when none is attached, the device is off, or **Agent
simulator access** is off. With none attached, the person is asked to choose one.
Agents get no tool to list, boot, shut down, install or change settings: an app in a
simulator runs as an ordinary Mac program, outside the agent's own sandbox.

`simulator_read` returns at most 800 elements, one a line, with the point to tap. Every
call marks the device as in use in the panel.

### Task tools

`create_task`, `start_task` and `list_tasks` work only in the thread's project
(`Engine.callAgentTaskTool`). A created card is a draft until the person starts
it, unless `settings.agentTaskAutoStart` allows that project. An agent can start
only cards it created.

## MCP servers on both routes

The engine makes one offer per direct spawn (`mcpOffer`): Capsule's own servers,
then the configured ones the project and profile allow. `mcpDelivery` in
`@capsule/shared` holds this table for Settings.

| Route or agent | Local command | HTTP | How |
| --- | --- | --- | --- |
| Direct ACP | Yes | When the agent reports `mcpCapabilities.http` | `mcpServers` on `session/new`, resume and load |
| Claude Code, native | Yes | Yes | The SDK's `mcpServers` |
| Codex, native | Yes | Yes | One `mcp_servers.<name>` override per server |
| Muse | No | No | Its protocol has no field for it |
| Gateway | No | No | The Gateway owns its tools |
| Discovery probes | No | No | Never offered |

Capsule's own tools use HTTP, so they reach the agents in the HTTP column.

- **Codex gets one override per server.** Overriding the whole table would
  replace the person's own servers. A server whose name Codex already uses with
  another kind of connection is left out, because the merged entry would stop
  the thread from starting.
- **ACP and the Claude SDK have no `cwd` for a server.** On macOS and Linux a
  shell enters the folder first, with the values passed as parameters and never
  as shell text. Windows ignores the folder.

## Capsule commands on both routes

The engine expands a Capsule command before it picks a route, so every agent gets
plain prompt text. A Capsule command wins over an agent's command of the same
name. Anything else that starts with `/` is sent as typed. See
[config.md](config.md).

## Profiles and standing instructions on both routes

Both routes start with the profile's agent, model, permission and workspace.
Effort and agent modes are direct only, and the `standing.instructions` event
names what was not applied. A first message that is the agent's own command, such
as `/compact`, goes alone, because an agent reads a command only at the start of
a message. The standing block goes with the next one.

## Permission rules and hooks on both routes

Rules and hooks act on what an agent asks Capsule, so an agent in a mode that
never asks gets none. Claude Code on the direct route is the exception. A `PreToolUse`
callback puts every step to the person's `deny` and `ask` rules first (`standingRule`).

| Point | Direct | Gateway |
| --- | --- | --- |
| PromptSubmit | Before anything is recorded | Same |
| Rules and PermissionRequest | `session/request_permission` | A relayed request or a host exec approval |
| ToolCall | Tool events that complete or fail | `agent` tool frames |
| TurnEnd | Completed, failed or blocked | Same |

- A Gateway plugin approval carries no tool call, so it always goes to the
  person.
- MCP tools match rules only when the agent titles them `mcp__server__tool`, or
  names them the way Antigravity does.
- **A title can refuse and never allow.** It can be shortened or say anything. A
  command known only from a title, commands that differ between fields, a field
  that cannot be read, and a tool's title on a request of another kind are all
  `unread`. Deny and ask rules still match them. A rule with a pattern, a hook's
  yes and the pass for Capsule's own tools do not. Commands that differ are also
  judged one by one, through `permissionParts`.
- A request with several parts is denied when any part is, and allowed only when
  all are (`details.parts`).
- `insists`, or no allow-once option, leaves allowing to a person. A deny rule
  still answers.
- An automatic answer leaves an `approval.auto` event and no approval row.
- **A wildcard never answers for the form of a command that loses work.**
  `outgrowsRule` names those forms for Git and `find`: a rule saved from
  `git push origin feature` says nothing about `git push --force`. A rule without a
  wildcard, one that names the form, or `*` still does. The cards take their "Discards
  Git work" warning from the same list (`losesGitWork`).

## Approval presets

`APPROVAL_PRESETS` in `packages/shared/src/approval-presets.ts` is the one
registry. The stored ids are older names and must stay: `strict` is **Ask**,
`default` is **Auto** and `approve-all` is **Full**. `approvalCarrier` says how
each route carries a preset, and `directApprovalDecision` answers a direct
request.

| Route or agent | Ask | Auto | Full |
| --- | --- | --- | --- |
| Direct, Claude Code | Enforced | Enforced | Enforced |
| Direct, Codex | Enforced: read-only sandbox | Enforced: workspace sandbox, no network | Enforced |
| Direct, other agents | Approximated: the agent decides what it asks | Approximated | Enforced |
| Gateway | Approximated: acpx `deny-all` refuses and does not ask | Approximated: acpx `approve-all`, because its middle mode fails the turn at the first write | Enforced |
| Mock | Not carried | Not carried | Not carried |

- **Under Auto, Claude Code and Codex judge their own actions.** `OWN_REVIEW`
  names each agent's `permissions` value for it, and `own-review.ts` decides
  before each turn whether to use it. Claude Code runs in its own auto mode, where
  the model supports it. Codex gets `on-request` in a workspace sandbox, with the
  person as the reviewer: its automatic reviewer refuses without asking anyone.
- **`drasticCommand` is a floor under Claude's review.** A `PreToolUse` callback
  makes Claude ask before a command no checkpoint can undo, because its review
  allows what the person's own words seem to request. The list is not complete and
  need not be: what it misses is still reviewed. Codex needs none, because its
  sandbox stops these. `/tmp` counts as inside for both. For Claude so does the
  temporary folder a Mac gives each person, by its path as well as by `$TMPDIR`.
  `drasticPowerShell` does the same for the PowerShell tool, whose quoting, paths
  and delete commands differ. Both read relative paths from the folder Claude
  works in now, which can be a worktree of its own.
- **Actions an agent allows itself never reach Capsule.** So a `PermissionRequest`
  hook turns the review off for that conversation, and so does a deny or ask rule
  for an agent that does not check them before each step (`heedsRules`).
- Claude can also stop a step by itself, and says so with `permission_denied`. That
  marks the step with `details.blocked`, the reason. The step reads as **Blocked**,
  not **Denied**, because nobody was asked. It is sent as `failed`, so a phone that
  does not know the field still shows that it did not run. Only Claude's report is read so far.
- Tightening does not wait for the next turn. `tightenOwnReview` runs when the
  preset changes and when the configuration does. Codex takes its policy per turn,
  so there a notice says the change applies from the next message.
- A `permissions` value the person picked in Agent settings, or one from the
  agent's own settings file, is left alone. The review is never saved as a choice.
- `directApprovalDecision` answers what is left, and everything from other agents.
  It allows reads and edits inside the workspace, plain web pages and everyday
  commands. Deleting always asks. So does anything outside the folder, a protected
  path, or a change asked for during a plan turn.
- It also allows the team board and project notes (`capsule-team`,
  `capsule-notes`), which change nothing outside Capsule. Reading them goes ahead
  under Ask too, and so does reading a built-in guide. Only a server Capsule gave that conversation counts, because a
  project can name one of its own the same.
- Talking in a channel (`capsule-channel`) never asks, under any preset. See
  [Tools](./channels.md#tools).
- `resolveApproval` refuses an answer it does not know, so a wrong word never
  counts as a yes.
- `isEverydayCommand` lists what is known to be safe and asks about the rest, so
  a gap costs a question and never a silent run. `xargs` counts only straight
  after a command that prints names of files it found, because the paths it is
  given are never seen.
- Rules and hooks answer before the preset.
- **Direct mode never switches the agent's own `mode` to match a preset.** Plan
  mode owns that option, and a second writer would fight it. The review uses the
  separate `permissions` option.
- On the Gateway a change sends `/acp permissions` and writes the acpx setting,
  which is global.
- Under Auto and Full, `LongCommandWatch` reports a direct command that passes
  `longCommandSeconds` (30 by default). The Gateway does not report tool calls,
  so it has no such alert.

## Plan mode

`planModeSupport` in `packages/shared/src/plan-mode.ts` decides how a plan turn is
carried, and `carryTurnMode` in core applies it. Nothing else branches on agent
or route for plan mode.

| Agent and route | Carried by | Instruction added |
| --- | --- | --- |
| Claude Code, direct | The SDK's plan mode. Capsule denies `ExitPlanMode`, shows the plan as the reply and ends the turn. | No |
| Codex, direct | A read-only sandbox with approvals off | Yes |
| Agent that reports a plan mode, either route | That mode, switched back for Act | No |
| Any other agent | The instruction only, labelled "Asked, not enforced" | Yes |
| Mock | A sample plan with no edits | No |

- A switch does not go through `setHarnessConfig`, so the saved setting keeps the
  Act choice and a resumed session does not return in plan.
- An Act turn returns the agent to the mode it held before the plan, then to the
  saved choice. It guesses a working mode only when it knows neither.
- A failed switch falls back to the instruction, and the run says so.
- The `strict` profile is never a fallback. On the Gateway it is a global write
  that would change every session.
- `modeModels` picks a model per mode. `setSessionTurnMode` is a control channel.

## Goals

A goal is the agent's own loop. `packages/core/src/goals.ts` sets it, shows it and
makes sure nothing keeps working after the turn ends.

| Agent and route | How it is set | How it is known |
| --- | --- | --- |
| Codex, direct | `thread/goal/set` around `turn/start`, all its steps in one Capsule turn | `thread/goal/updated` |
| Claude Code, direct | `/goal <objective>` as the whole message | The outcome in its saved conversation. Without one it reads as ended, never as met |
| Other direct agents | Refused, unless the agent reports its own `/goal` | Not shown |
| Gateway | Refused with a reason | Not available |

- The agent holds an active goal only during a Capsule goal turn. A resumed Codex
  session with an active goal is paused before it can take a step nobody asked
  for.
- `active` with no running turn reads as paused.
- Goal turns are not continued after a restart and do not release the queue
  between steps.
- Claude refuses a goal while a handoff or replay waits, because the goal must be
  the whole message.

## One question without a conversation

`GitWriter` (`packages/core/src/git-writer.ts`) writes commit messages and pull
request text through `DirectAcpHost.ask`, which runs Claude Code or Codex once
for one JSON answer. It is not a run, and nothing is stored. A Gateway thread
also uses the CLI on this computer, because the ACP bridge has no request
without a session.

- **The question holds repository text, so nothing in it may act.** The CLI
  starts in an empty folder of Capsule's. Claude Code gets no tools, hooks or MCP
  servers. Codex gets a read-only sandbox with its shell, search, plugins, hooks
  and every configured server off. If Codex cannot list its servers, nothing is
  sent.
- The person's extra launch arguments are left out, since they could hand tools
  back.
- `git-text.ts` names private files without showing them and removes known key
  shapes before anything is cut. An unusual secret in an ordinary file is still
  sent.
- One answer of each kind at a time per folder, two minutes at most.

## Installing and signing in agents

Capsule finds a CLI on `PATH`, in the usual folders and through a login shell. A
user's own copy wins over one Capsule installed.

**Store.** `AGENT_PACKAGE_SOURCES` in `packages/shared/src/agent-setup.ts` lists
what the store can install, from the ACP registry or the vendor's npm package.
`planAgentStore` turns that into an offer or a reason.

- A registry binary is used only when its command matches the preset's. `uvx`
  entries are not supported.
- A source marked `standalone` is an npm package that only launches a program published
  for each kind of computer, as an optional dependency named `<package>-<platform>-<arch>`.
  Capsule fetches that program from the npm registry, so Node.js is not needed. It is
  refused without a matching sha512. A program that ships as `.br` is unpacked.
- Installs are staged and verified against the registry's sha256 when it gives
  one, under `<userData>/agents`. npm runs with an argument list, never a shell.
- Older versions stay until the next launch, because a conversation may still run
  from one.
- `safeAgentEnv` drops PATH, loader, proxy and certificate variables that the
  registry supplies.

**Updating a user's copy.** `store/user-copy.ts` reads the owner from the real
path: Homebrew, npm, pnpm, bun or a CLI that updates itself. Anything else gets
no offer. The renderer names only an agent, and main works out the command.
Versions are cached for six hours, and an update has ten minutes.

**Sign-in.** Capsule never reads credentials. ACP agents report `authMethods` in
an `initialize` handshake. Native ones use the preset's login command. Main
resolves the command from the options it last showed, and the renderer names only
an agent and a method. Browser sign-in has five minutes. `-32000` from any session
call marks the agent as needing sign-in (`noteAuthRequired`). On the Gateway
route, ACP sign-in methods are withheld with a reason.

**Overrides.** `settings.agentOverrides` holds `enabled`, `binaryPath`, `args` and
`env` per agent, in the user file only.

- A missing override path is reported and does not fall back to `PATH`.
- The launch signature stays the preset's command, so extra arguments never break
  a resume.
- The Gateway route carries none of it, because acpx starts agents from the
  Gateway host.
- `enabled: false` hides the agent in the renderer only.

**Finding a new install.** A miss is looked for again after 15 seconds with file
checks only. Main also checks on window focus and every 20 seconds while
focused.

## Subagents

Direct ACP tool updates keep a bounded view of a delegated task: its type, name,
model, whether it runs in the background, and its tokens. Prompts and output are
not kept. Native Claude and Codex feed the same view. A finished call that only
launched a background task is not its end. The interface labels missing data. It
never invents a row or gives a child its parent's tokens.

## Completion and retained output

These limits protect memory and the database. They must never cut the agent's
actual reply.

| What | Limit |
| --- | --- |
| Frame read from an agent | 32 MiB. An oversized notification is skipped, and an oversized answer fails only its request. For Muse it ends the turn, because its events are numbered |
| Frame Capsule writes | 4 MiB |
| Reply buffers (`TextBudget`) | 1 MiB an entry, 8 MiB in all, 128 entries. Going over keeps what was accepted, fails the run and cancels |
| Tool output | Whole up to 2,048 characters and 52 lines. Longer output keeps 12 lines from the start and 40 from the end |
| Reported commands | 64, with 4,000 characters of input |
| Reported options | 16, with 32 choices each, or 512 models. The one in use is always kept |
| Reasoning | 8 KB a segment |

- **An id that is too long is left out, never cut**, because a cut id could name
  something else. Labels are cut.
- **Each part of tool output stays under the 2 KB a saved event keeps of one
  string.** Otherwise `compactRunEvent` would cut the tail back to its start.
- **A faster speed is the person's choice only.** It can cost more, so the
  `speed` setting starts at standard, appears only for a model whose own catalogue
  lists one, and goes back to standard with a model that has none. Codex gets
  `serviceTier` on every turn, `"default"` included, because it keeps the last
  one. A speed set in Codex itself is shown, and one it does not list is left
  alone. Claude gets `fastMode`, and a result that says it was not used becomes
  one notice.
- **Pictures never go in an event.** Agents pass them beside a step, and
  `ToolPictures` keeps up to 8 a step, 10 MB each, in the conversation's own
  folder under `tool-pictures`. Only PNG, JPEG, GIF and WebP by their own bytes
  are kept, and the step holds their ids. `toolPicture` reads one by turn and id.
  A picture the turn was asked to make is on the run as well, so it shows with the
  answer. Folders with no conversation are removed at startup.
- An empty report clears a list. A missing one claims nothing.
- **Background work is saved by name as it changes**, in `background_work`. When
  the agent's process ends, or at the next launch, the last turn says what
  stopped, and the next message tells the agent once.
- **Most ACP agents report that they put a subagent in the background, never that
  one ended.** Kimi Code does this, for example. The launch is kept by name until the
  agent reports on its own or the person stops it. When the process ends, the
  turn says the work may have been cut off, not that it was unfinished. An agent
  whose call leaves out `run_in_background` or its subagent's type cannot be told
  from one that waits.
- Separate assistant messages follow the agent's `messageId`. Without one, a new
  tool call, a permission request or reasoning ends a message. Usage, config and
  background updates do not.
- A thought becomes a `thinking` event and never a message.
- A compaction or a usage report with no turn open goes on the last turn, as a
  late notice does.
- `usage.context` names its agent in `harnessId`. The meter ignores a reading from
  any agent but the selected one, and judges an older event by its turn's agent.
  Claude's also names the `model` its limit belongs to.
- `usage.context` and `usage.turn` are reported values. They never feed the Usage
  totals, which would count them twice.
- `ReplyRecorder` keeps a finished reply that cannot be saved and tries again
  after 1 to 30 seconds. The turn shows as failed until it is saved, and holds the
  queue. The reply in progress is saved about once a second, so a crash loses
  little.
- `approval.resolved` is recorded only after the decision reached the agent.
- A saved request whose details are damaged reads as `unreadable`. It can be denied
  and never allowed. Any other damaged value on a run or a request reads as absent,
  so one row cannot stop a launch.
- An error a person reads names the agent, not its command. The detail is in
  `cause`.

## Turn evidence

A finished turn or a tool's status is not proof that work was checked. Only a
saved action the person chose supplies an exit code and the revision before and
after. A local check does not certify files on a remote Gateway. See
[Run checks](../user/verification.md).

## Board cards

A card sends its prompt through `sendMessage`, like the composer. The board
decides nothing about route or agent. The chain runs in the engine, so it does
not need the Gateway to be connected.

## Best-of-N candidates

`startBestOfN` makes one worktree thread per candidate and sends each the same
prompt, so a candidate behaves like any thread and one comparison can mix
routes.

- Candidates of the same agent start one after the other, because each Gateway
  spawn may write that agent's registration, and two writes can race.
- A candidate that definitely cannot start refuses the whole comparison before
  anything is created. An unknown sign-in state does not block.
- A candidate is stored with its comparison in one write, before anything is told
  of it, so it never shows as a conversation of its own while the other worktrees
  are made.
- One failure does not stop the others.
- The project's default agent is put back once all have started.
- Muse is left out, because it has no worktree to compare.

Keeping a candidate is [Apply to local](./review.md#apply-to-local), which is Git
only and the same on every route. Setting the others aside closes their agents,
saves each worktree to a hidden ref and removes it. Restoring the thread puts the
worktree back. Deleting the last of a comparison's threads, or its project,
deletes the comparison and its prompt.

## Teams, project notes and second opinions

All three use ordinary conversations, so approvals, Stop, checkpoints and Review
need nothing of their own.

**Teams** (`packages/core/src/teams.ts`). Members are sessions that share the
lead's `workingDirectory`, worktree and permission profile, and start in its
turn mode. The board is the `team_messages` table.

- A member reaches the board with `list_team`, `read_messages` and
  `post_message` on the `capsule-team` server. The server is offered only to a
  session on a team, and its token decides whose words a message is.
- A mention puts one follow-up in the member's queue. Later messages replace that
  follow-up instead of adding another, and `read_messages` removes it.
- `TEAM_WAKE_LIMIT` is 20 turns. Then the team waits for the person, because
  each turn costs one on somebody's account.
- A member that finishes without a post naming someone is reported to the lead by
  the engine.
- A wake quotes every line of a message, so only Capsule writes an author line.
- Only the person releases a queue held after a failed or stopped turn. An agent
  that names such a member is told, and so is the board.
- A member's turn cut off by a quit, the lead's too, pauses the team and is posted for the lead,
  unless Continue after a restart sends it again. Nothing starts on launch
  without that setting.
- Gateway routes and agents whose `mcpDelivery` carries no HTTP server are
  refused, because they cannot reach the board.

**Channels** (`packages/core/src/channels.ts`) use the same board and queue, across
projects and without a lead. See [Channels](./channels.md).

**Project notes** (`packages/core/src/project-memory.ts`). Kept notes go into the
standing instructions, so every route gets them. The `remember` tool saves only a
suggestion. A note reaches every later conversation, so text an agent read
somewhere must not become one without the person. Text is stored as the screen
shows it, with invisible characters removed. A temporary conversation cannot
suggest a note.

**Second opinion** (`packages/core/src/second-opinion.ts`). The reviewer is a
session with `turnMode: "plan"` in the same folder. It runs under Auto, which lets
a planning turn run commands that only print, or under Ask when the author's
conversation does. Its prompt holds what the person asked and the scope of the change, and
leaves out the author's explanation, so the review is of the change. Plan mode is
there to stop it changing files, so its prompt leaves out the instruction to write
a plan: with it, Codex planned the review and stopped. Its last reply goes back as
a follow-up. It is temporary when the conversation it reads is. Changes from before
the first message can be read too. The prompt then does not say who wrote them, and
a conversation is made if there is none, so that the findings can go back to it.

**Every turn checked** (`Project.checkedBy`). `turnStands` starts a review once the
after-turn check has nothing against the turn, and `reviewerEnded` acts on it. The
engine then settles the reviewer's conversation, because the turn shows its answer.

- **A folder is looked over once it is quiet** (`lookOver`). Turns that end while
  another agent still works there wait in `unchecked`. Then one check and one reader
  cover all of it, and the answer goes to a turn that is known to have edited. Each
  turn is looked over once, though its run is announced again whenever a result is saved.
- The reviewer sorts what it finds into must fix, small, and there before this change.
  Only the first asks for another try, because a remark would use one up.
- The prompt asks for a last line, `Verdict: fix` or `Verdict: clear`. An answer
  without one is never acted on.
- The same reviewer conversation goes on for the next turn, so it knows what it
  said. Only then is it shown the author's reply.
- The result is kept on the turn (`Run.review`), written on its own like pictures.
  A turn left at `reading` by a quit becomes `unfinished` at the next start.
- An answer is dropped when the author's conversation or folder has moved on. A turn
  that ends while the reviewer reads is read next.
- **Hooks, the project's check and the reviewer share one `FollowUpLoopGuard`.**
  With a guard each, every message one queued looked like the person's to the
  others and reset their count, so two of them could keep an agent going for ever.

## Checking a change

`pnpm verify:agents` runs the protocol fixtures.
`node scripts/probe-codex-app-server.mjs` checks the installed Codex without
sending a prompt. Neither exercises a signed-in provider, and Muse on Windows is
not tested.
