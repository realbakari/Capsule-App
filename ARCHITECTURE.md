# Capsule Architecture

## 1. Executive Summary

Capsule is a local-first desktop workspace for AI agents, with a macOS Apple
Silicon release and an initial unsigned Windows x64 preview.

Windows intentionally extends the original macOS-only host contract, not the
runtime contract. `@capsule/process` owns portable command-shim launch and owned
child termination; `@capsule/terminal` chooses PowerShell or the Unix shell.
Native Windows caption controls remain OS-owned. No WSL bridge, remote browser
host, agent loop or generic renderer shell channel is introduced.

Coding CLIs own agent execution. Capsule owns the workspace: projects, conversations, runs, contracts, verification, policies, approvals, artifacts, and a native-feeling desktop UI. The Gateway route delegates to OpenClaw; direct mode is a thin native-CLI ACP client, not a model or tool loop.

Local agents are the default for new profiles. This intentionally changes the
former Gateway-first startup: Direct mode neither connects to the Gateway nor
waits for its plugin discovery. The Gateway remains an optional integration for
its agents and channels. Saved route preferences and existing conversation
identities are preserved; no runtime is replaced or agent loop added.
Local Claude Code uses `@capsule/claude`, the official session SDK connected to
the user's installed CLI. The SDK owns framing, and the CLI owns login, tools
and execution. New local Codex sessions
use `@capsule/codex`, a thin native app-server client injected into the direct
host. This intentionally extends the ACP-only transport contract without adding
an agent loop. Existing Claude and Codex ACP sessions retain their adapter and identity;
Gateway mappings remain unchanged. No packages are installed automatically:
the agent store installs a preset's CLI only when the user presses Install,
into a folder Capsule owns, and a copy the user installed themselves always
takes precedence. This extends the former "the user installs every CLI"
contract without changing how agents are launched.

Model discovery is a prompt-free probe owned by the direct host, separate from
workspace conversations. Native Codex and Claude can list models without opening a thread;
ACP agents may require a temporary idle session to report options. Probes receive
no workspace MCP tools and are closed after discovery. Draft choices use those
reported options and are applied to the real session before its first prompt.

Muse Code intentionally extends the transport contract: `@capsule/muse` uses
the official Muse session SDK over `muse serve` stdio, not an ACP adapter or a
Gateway target. The existing direct host injects this session implementation
and retains lifecycle ownership. Its `direct:msp:muse:` keys cannot be confused
with ACP sessions. Muse still owns authentication, policy and tool execution;
Capsule adds no provider API or agent loop.

The OpenClaw Gateway owns its sessions and channel connections. Capsule connects to it as an operator client over WebSocket. Direct sessions belong to the local ACP host; a thread keeps the route encoded in its session key. Gateway channel integrations remain Gateway-owned. An optional shared-channel workspace uses an installed relay CLI; Capsule does not implement the messaging protocol or host agents for that relay.

Capsule is a TypeScript pnpm workspace, licensed MIT.

---

### System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                         CAPSULE                             │
│                    macOS Desktop App                        │
│                                                             │
│     Chat · Projects · Agents · Skills · Code                │
│     Tasks · Runs · Artifacts · Approvals                    │
└──────────────────────────┬──────────────────────────────────┘
                           │ explicit IPC
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                      Capsule Core                           │
│  Routing · Governance · Workspace · SQLite · Keychain       │
└───────────────┬─────────────────────────────┬───────────────┘
                │                             │
                ▼                             ▼
        OpenClawAdapter                 BuzzAdapter
                │                       (channel map)
                ▼
┌─────────────────────────────────────────────────────────────┐
│                   OpenClaw Gateway                          │
│         WebSocket control plane · protocol 4                │
│         default ws://127.0.0.1:18789                        │
└──────┬──────────────┬──────────────┬────────────────────────┘
       │              │              │
    Agents         Skills          Tools
       │              │              │
       └──────────────┼──────────────┘
                      │
              Browser · Shell · Filesystem
                      │
              External channels (Telegram, Discord, …)
```

The diagram shows the Gateway route. Direct turns instead follow Core → `DirectAcpHost` → native CLI over stdio. **Key architectural principle:** Capsule never imports OpenClaw internals (`src/**`). Gateway integration uses `@openclaw/gateway-client`, `@openclaw/gateway-protocol`, and documented plugin SDK surfaces.

---

## 2. Process Model

Browser conversation control intentionally extends the former read-only remote
contract. Desktop-issued `control` pairings may create supervised conversations,
send prompts, steer and stop runs, choose the model, settle and snooze, answer
once-only approvals, and commit and push what changed; no generic `write` grant
is issued. Control requires loopback or a configured HTTPS proxy on the host.
Existing read grants stay read-only. Optional, consent-gated product measurements
also extend the former no-analytics contract; no workspace content is collected.
See [browser control and analytics](docs/internals/web-access-and-analytics.md).

Electron main owns everything privileged. The React renderer is a view.

```
Electron Main
│
├── Window management
├── macOS integration
├── OpenClaw connection
├── Capsule engine
├── SQLite
├── Keychain
├── filesystem
├── subprocesses
├── notifications
└── menu bar
       │
       ▼  contextIsolation: true
          nodeIntegration: false
       IPC (explicit methods only)
       │
       ▼
React Renderer
```

There is no unrestricted main-process RPC bridge. Named capabilities include project command execution and interactive terminals; handlers enforce local command policy. Read-only paired devices cannot call them. The renderer also calls `listProjects()`, `sendMessage()`, `getRun()`, and `resolveApproval()`.

The renderer is a feature-split shell (sidebar, conversation, composer, inspector, runtimes), not a single view file. Tokens live in `@capsule/ui`. The renderer may import types from `@capsule/shared` but must not import Node APIs.

---

## 3. Package Map

```
apps/desktop          Electron + React + Vite shell

packages/
  shared              Types, IPC contract, IDs
  core                Engine, pipeline, Keychain adapter
  database            SQLite + migrations
  projects            Project records
  sessions            Conversation records
  agents              Agent presentation models
  skills              Skill discovery on disk and the GitHub / skills.sh catalog clients
  tools               Tool descriptors
  runs                Run + progress helpers
  policies            Allow / approval / block
  contracts           Machine-readable execution contracts
  verification        Contract checks + evaluation
  artifacts           Run outputs
  filesystem          Project-scoped file access
  terminal            Project commands, native terminal open, embedded PTY
  simulator           iOS Simulator listing, capture and control over simctl, plus the XCUITest touch bridge
  acp                 Native CLI ACP stdio client and direct session host
  muse                Native Muse session SDK adapter behind the direct host
  codex               Native app-server client behind the direct host
  claude              Official session SDK adapter behind the direct host
  openclaw            Gateway adapter + mock runtime
  harness             Claude Code / Codex / Grok ACP lifecycle (doctor, spawn, steer, cancel, close)
  buzz                Gateway channel mapping and optional relay CLI adapter
  ui                  Shared tokens
```

Cross-package rule: the UI never depends on OpenClaw types. Domain packages depend on `@capsule/shared`. `core` orchestrates. Adapters are the only place that talk to the outside world.

---

## 4. OpenClaw Integration

Current upstream (as of 2026.8):

| Fact | Value |
|------|--------|
| Control plane | Long-running Gateway process |
| Transport | WebSocket, JSON text frames |
| Default bind | `127.0.0.1:18789` |
| Wire version | Protocol **4** (`minProtocol` / `maxProtocol` = 4) |
| Handshake | `connect.challenge` then signed Ed25519 `connect` |
| Client role | `operator` |
| Scopes | `operator.read`, `operator.write`, `operator.approvals`, `operator.admin` |
| Capabilities | `tool-events`, `approvals`, `exec-approvals`, `session-scoped-events`, `agent-kind` |
| Packages | `@openclaw/gateway-client@beta`, `@openclaw/gateway-protocol@beta` |
| Plugin boundary | `openclaw/plugin-sdk/*` capability registration |

Frame shapes:

- Request `{ type: "req", id, method, params }`
- Response `{ type: "res", id, ok, payload \| error }`
- Event `{ type: "event", event, payload, seq?, stateVersion? }`

Discovery order: configured URL → `~/.openclaw/openclaw.json` port → `127.0.0.1:18789`. Remote Gateways are a URL change, not a redesign.

An unavailable Gateway is reported, not silently replaced with mock execution. Tests select `MockAgentRuntime` explicitly with `autoConnect: false`. Direct-capable harnesses can work without a Gateway when the configured route selects direct mode.

### Dedicated coding harnesses (ACP via acpx)

On the Gateway route, Capsule is an operator client for OpenClaw acpx:

```
Capsule UI  →  dedicate / spawn
                 ↓
           OpenClaw Gateway
                 ↓
           @openclaw/acpx
                 ↓
        Claude Code, Codex, Grok Build, Gemini, Cursor, …
```

Operator spawn creates a Gateway session, then sends `/acp spawn <id> --bind off --mode persistent|oneshot --cwd <dir>`. The cwd is the conversation's Git worktree when isolation is enabled, otherwise the project folder. That is the operator path from [ACP agents](https://docs.openclaw.ai/tools/acp-agents). `--bind here` is for messaging channels, not Capsule’s operator socket. `sessions_spawn({ runtime: "acp" })` is an agent tool, not a `sessions.create` field — Gateway protocol 4 rejects `runtime` on `sessions.create`.

Claude Code, Codex, and Grok Build are first-class. Grok's native `grok agent stdio` command is registered as a custom acpx agent before Doctor or Spawn. Other official acpx ids (Copilot, Cursor, Droid, Gemini, OpenCode, …) are spawnable from Runtimes. Codex ACP is the explicit fallback; native `/codex` stays on the Gateway when that plugin is enabled.

Gateway ACP harnesses run on the Gateway host, not inside the OpenClaw sandbox. Direct mode speaks ACP JSON-RPC over stdio to an installed native ACP CLI on this Mac. Neither route installs coding CLIs or implements their model/tool loop.

---

## 5. Capsule Execution Pipeline

This is Capsule's distinctive layer. OpenClaw does not own it.

```
User request
    → Context (project, session, mode)
    → Route (agent + skill)
    → Contract (required / forbidden)
    → Policy
    → Gateway or direct CLI execution (explicit mock in tests)
    → Verification
    → Evaluation
    → Artifact
    → Result (persisted run + messages)
```

Default UI shows simple progress. Expanding a run shows agent, skill, session, tool calls, contract, policy, events, artifacts, and verification. Replay reconstructs recorded events; it does not pretend model execution is deterministic.

---

## 6. Channels

Gateway channel plugins (messaging rooms, Telegram, Discord, Slack, WhatsApp, and others) reach Capsule the same way:

```
Channel room
  → OpenClaw channel plugin
  → OpenClaw Gateway
  → Agent
  → Capsule run
```

Capsule shows source metadata (channel, room, thread, sender) and links it to a Capsule run. It does not speak those channel protocols, hold their identities, or store their private keys.

### Optional shared-channel workspace

This intentionally extends the former Gateway-only channel contract. The
desktop Channels view connects to a self-hosted relay through the installed
`buzz` CLI, independently of either local runtime route. `SharedRelayClient`
owns validated, bounded operations; the upstream CLI owns signing, identity
authorization, membership and protocol details. No Capsule messaging server,
provider loop is added. An opt-in local route can dispatch the authenticated
user's new `@capsule` messages through the existing workspace pipeline.

The identity key is passed to the CLI through an explicit environment variable,
never argv or ordinary settings. Remember on this device stores the URL/key
pair using platform-backed encryption without a plaintext fallback. Opening
Channels restores it once; Disconnect and engine shutdown abort owned operations
and drop active credentials, while Forget also removes the encrypted record.
Text is sent on stdin. Remote origins require HTTPS; HTTP is loopback-only.
Profile pictures use a bounded main-process raster loader; fixed-format inline
emoji artwork is decoded to inert text and a hex color, never rendered as SVG.
Untrusted non-relay
hosts must resolve to public addresses. Every related IPC method, including
reads and image lookup, is denied to read-only paired viewers.

The renderer polls recent text and thread windows while visible. Relay events
remain on the relay unless explicitly delegated to a local conversation. Mentioning an
existing agent relies on its separately configured host; Capsule does not
provision that host, grant repository access, or claim to track its execution
as a local run. **Run with Capsule** deliberately extends this boundary: the
desktop user selects a message, project and harness; main validates the source
against the connected relay and delegates to the existing session/run pipeline.
The new conversation is Supervised and uses the project folder, not worktree
setup. Results stay private until explicit reviewed publication to the original
thread. Separately, **Connect a Capsule harness** enables a persistent route
scoped to relay origin, authenticated public identity and channel. Core polls
the installed CLI's bounded message window; only that identity's new messages
starting with `@capsule` are admitted. Each root thread reuses a Supervised
conversation, queues serially, and automatically publishes a labelled result
under the connected identity. This intentionally extends the former ban on
automatic channel dispatch, not the agent or protocol boundaries. Other members
cannot start local work. Saved admission and delivery state prevents replay;
uncertain sends are never retried. Pause and disconnect stop new admission and
publication without killing a running agent.
See [shared channels](docs/internals/channels.md).

---

## 7. Persistence and Secrets

SQLite holds workspaces, projects (including saved project actions and custom
icon paths), sessions (including local/worktree cwd selection and pinned
ordering), messages (including validated local-file attachment metadata),
agents, skills, runs, events, contracts, policies, approvals, artifacts, and
channel bindings. Unsent drafts and prompt stashes are renderer-local
preferences, not Gateway sessions. Live project-action processes and their
bounded output are intentionally in memory; they stop with the app.

Direct threads also persist the native ACP session ID with its harness, cwd and
launch identity. On the next send, a fresh owned process can restore that session
only through advertised resume/load support. Capsule's transcript remains the
record of work; replayed agent history is not inserted as a new turn. Background
browser pages are separate, explicitly started temporary guests, never restored
implicitly. Sharing their bounded snapshots does not grant remote write access.

A database is probed read-only before it is opened for writing. One that is damaged, was saved by a newer version, or is missing while its write-ahead log still holds work is refused with `DatabaseRefusedError`, and left untouched. The startup screen shows the reason and can reveal the file (`revealDatabase`, desktop only, which answers without an engine).

The engine's log lines also go to `logs/capsule.log` in user data as they are written: 1 MiB, one previous file, `0600`, first line of each message only. `LogFile` removes tokens, pairing links, address credentials and queries. Titles and the branches named after them begin as prompt text, so those lines use ids.

Secrets never go in SQLite or renderer settings. Gateway and catalog tokens use a `0600` file encrypted with Electron safeStorage when available, backed by the macOS Keychain. The adapter has a plaintext fallback when encryption is unavailable. Capsule's Ed25519 device identity and issued device tokens live as `0600` files under the user-data `identity/` directory.

---

## 8. Desktop UI

The desktop shell is a compact agent workspace. Details and shortcuts live in [docs/internals/desktop.md](docs/internals/desktop.md) — update that file in the same change as the UI.

- 52px titlebar (Electron drag region, **no app mark**). Hide-sidebar control is a no-drag child next to the traffic lights (`⌘B`). Two-finger swipe hides the sidebar; a left-edge swipe shows it.
- Collapsible resizable sidebar: project/thread **name only** (no folder paths), discovered/custom project icons, ordered pinned threads, portaled `···` menu, native right-click menu.
- Centered chat column, glass composer (local-file attachments, durable drafts,
  prompt stash, `/`, `@`, `$`, permission, folder basename chip). Transcript is
  turns, not an Artifacts / run-result dump.
- Inspector closed until asked (`⌘\`). Tools: Launch, Review (git), Terminal
  (command runner, not PTY), Browser (validated local-server discovery plus a
  sandboxed HTTP(S)-only Electron guest), Files (expandable tree + image/code
  preview), Side chat (ACP sessions), Agents (read-only selected-turn delegation
  observations; not a child-session orchestrator).
- The separate xterm terminal dock is a PTY. Hiding it or visiting Settings preserves its shell; each folder owns its panes. Explicit close or app shutdown ends the process. It is distinct from the Inspector command runner.
- Inbox is the projectless container (`~/Documents/Capsule`). A project has a primary folder plus optional extra folders (`extra_folders`, schema v6). Git projects may give a conversation its own `git worktree`; all conversation I/O resolves against that cwd.
- The titlebar owns contextual project actions: saved commands, Open, Initialize Git, and branch state.
- Settings: General, Appearance, Agents, Gateway, Projects, Source control, Skills, Shortcuts, Diagnostics, About.

Visual language is graphite and off-white, matching the Capsule mark. No purple accent. System type, rem-based sizing, muted sidebar labels. Capsule's default view is still “I'm working on it…”, not an enterprise compliance dashboard.

---

## 9. Known Limitations

| # | Limitation | Detail |
|---|-----------|--------|
| 1 | Editor / direct controls | Files has a conflict-aware editor, not Monaco. Direct live settings require reported config options; Steer and live cwd changes remain unsupported. Failed changes are not persisted. |
| 2 | Execution replay UI | Events are stored; a dedicated replay viewer is not shipped. |
| 3 | Remote pairing UI | Loopback auto-approves Capsule's persisted Ed25519 identity; remote/non-local pairing still needs `openclaw devices approve`. |
| 4 | Bonjour discovery | Local TCP probe and config-file hints work; mDNS browsing is not wired. |
| 5 | Channel-to-run live ingest | Shared relay text has its own workspace; inbound messages do not auto-create local runs. Gateway channel status remains metadata-only. |
| 6 | Release assurance | Apple Silicon packaging supports signing/notarization with configured credentials and an unsigned fallback. In-place updates require a compatible build/feed; verify each release artifact. |
| 7 | Dual Node/Electron native ABI | `better-sqlite3` is rebuilt for Electron. `pnpm test` runs Vitest under Electron so SQLite loads. |

---

## Related

- [README.md](README.md) — product overview and commands
- [AGENTS.md](AGENTS.md) — conventions for AI contributors
- [CONTRIBUTING.md](CONTRIBUTING.md) — setup and PR expectations
- [docs/internals/desktop.md](docs/internals/desktop.md) — desktop product spec (keep in lockstep with the UI)
- [docs/internals/harness.md](docs/internals/harness.md) — ACP harness lifecycle and permissions
- [docs/internals/openclaw.md](docs/internals/openclaw.md) — Gateway protocol notes for implementers
