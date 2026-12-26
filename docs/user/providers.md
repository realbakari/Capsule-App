# Providers and credentials

If saving settings fails, Capsule keeps the previous settings and attempts to
restore any changed saved credentials. Check storage access before retrying. If
Capsule reports that credentials could not be restored, re-enter them in
Settings; do not assume the failed save signed you out successfully.

## Agent approvals and reported usage

The card shows the command, file or operation the agent reported. A ↵ marks
a line break and ⇥ marks a tab. Other invisible control characters appear
as codes such as U+202E. Scroll to read long operations. If a preview was
shortened, check the full operation in the agent first. When the agent sends
a proposed change, the card shows it under the file's name.

**Approve once** is unavailable if the agent only offers permanent permission.
**Deny** remains available. Under **More options**, **Deny and reply**
denies and then puts you in that
conversation's message box, so you can tell the agent what to do instead. Capsule does not silently grant permanent or session permission.
Stopping or closing an agent cancels its unanswered approvals; it does not tell
the agent you chose **Deny**. Unanswered approvals also clear when the turn ends
or exceeds the output limit. A cancelled request cannot be approved later.
Approvals clear as soon as you request Stop or Close, even if the agent takes
time to confirm. A cancellation timeout does not mean its work has stopped.

Some direct agents report context occupancy and per-turn token counts. The
context meter uses the latest occupancy snapshot, not a sum of repeated reports.
Missing values remain **not reported**.
Gateway sessions continue to use the information that route actually carries.

Verification sits at the foot of a turn's **Worked for…** fold when the project
has a saved check or the turn has a result. A turn that failed keeps **What the
agent reported** in its own **Turn details** row. A completed reply
does not mean checks passed: expand **Verification** to see the evidence. Long
event pages scroll without expanding the entire chat.

### Subscription observations

**Usage → Limits** shows the latest allowance reported by a running
native Muse session: its plan, current window, weekly window and reset times.
This is separate from transcript tokens and cost. Missing data means **Not
reported**, not unused allowance. Old observations, clock differences and reset
times that have passed are labelled; passing a reset time does not invent a new
balance. Values above 100% remain visible.

When several conversations report usage, choose the source conversation. Their
accounts may differ, so Capsule never adds their allowances together. Closing
the source removes its report. **Refresh** at the top of Usage rereads the cached observation;
it does not start an agent or contact a provider. Failed reads preserve the last
observation with a warning until Refresh succeeds. Paired read-only devices can view
these reports too.

## Installed agents

Capsule drives coding CLIs that are already installed and signed in on the
machine running the selected route. New installations run agents on **This
computer**, which needs no Gateway. Gateway-backed agents and messaging channels
remain optional. Saved route preferences and existing conversations are not
migrated: change the default under **Settings → Agents → New conversations →
Advanced → Where agents run** for new conversations. In Direct mode startup does not attempt a Gateway connection;
use **Settings → Gateway** to connect explicitly when needed.
Capsule never resells tokens. It installs or signs in an agent only when you
ask it to; see [Installing and signing in](#installing-and-signing-in).

| Provider | Executable |
|----------|-----------|
| Claude Code | `claude` |
| Codex | `codex` |
| Grok Build | `grok` |
| Muse Code | `muse` |
| Cursor | `cursor-agent` |
| OpenCode | `opencode` |
| Gemini Flash | `gemini` |
| Gemini CLI | `gemini` |
| GitHub Copilot | `copilot` |

Sign in with each tool's own flow, or from Capsule as described below.

## Installing and signing in

**Agents** lists each agent with what it needs. When one is missing,
**Install** shows the version and where it comes from: the Agent Client
Protocol registry, or the agent's own npm package for Claude Code and Codex.
Nothing is installed until you press it. Capsule keeps these copies in its own
folder and never removes a copy you installed yourself: an agent you already
have is shown as **Installed by you** with its version, and that copy is the
one Capsule runs. For a copy Capsule installed, **Update** appears when a newer
version is published, and **Remove** deletes it. For your own copy, see
[Keeping agents up to date](#keeping-agents-up-to-date). Downloads are checked against the
registry's checksum when it gives one, and an install that fails leaves the
previous copy in place. Agents published as npm packages need Node.js on this
computer; the row says so when it is missing.

When an agent is not signed in, the message box says so and offers **Sign in**.
The sign-in window lists the ways that agent supports:

- **In the agent.** The agent signs itself in, often by opening your browser.
  Finish there; the window waits. This needs the agent to run in Direct mode.
- **In a terminal.** The window shows the exact command first. **Run** starts
  it in a small terminal inside the window, where you answer its prompts. When
  it finishes successfully, Capsule checks the agent again. **I'm signed in**
  checks again yourself, for a login that does not exit on its own.

**Sign out** appears for agents that support signing out from Capsule, and asks first. An agent
that reports it needs a sign-in, when a conversation starts or because its
sign-in expired partway through one, is marked **Needs sign-in** until you sign
in, so the next message does not fail the same way. The turn that hit the
expired sign-in says the agent is not signed in and offers **Sign in**.

An agent you install in a terminal while Capsule is open shows up on its own:
Capsule looks again when you come back to its window, and every so often while
it is in front, so there is no need to press **Check again**.

## Keeping agents up to date

Capsule looks up the newest release of each agent you installed yourself, a
few times a day and only for agents it recognises. When yours is behind, the
agent's row in **Agents** says which version is out, and an agent icon with a
count appears in the sidebar's footer. Its tooltip names each update.

When Capsule can tell which tool installed the copy (npm, pnpm or bun for a
global package, Homebrew, or an agent that updates itself, such as
`claude update`), **Update to vX** runs that tool's own update. Capsule shows
the exact command and asks before it runs, then shows progress and checks the
agent again. Conversations already open keep the version they started with
until they start again. When Capsule cannot tell, it names the command with a
button to copy it, and runs nothing.

Looking up releases needs the network; offline, Capsule keeps the last answer
and offers nothing new. Updating runs only on the computer running Capsule, so
a paired device sees versions but no update buttons.

## Launch options for one agent

Select an agent in **Agents** to change how Capsule uses it:

- **Show this agent.** Off hides it from the message box's agent picker, the
  command palette and new conversations. It stays in **Agents**, marked
  **Turned off**, so you can turn it back on.
- **Launch options** (folded until you set one):
  - **Binary path** runs another copy instead of the one found on your PATH.
    If nothing is at that path, the agent says so instead of quietly using a
    different copy.
  - **Extra arguments** are added after the ones Capsule passes.
  - **Environment** takes one `NAME=value` per line, such as a config folder for
    a second account. `~/` means your home folder. The sign-in check and the
    sign-in window use the same environment, so a second account signs in to
    its own folder.

Launch options apply when Capsule runs the agent on this computer. An agent
running through the Gateway is started by the Gateway host from its own setup,
and the panel says so. **Settings → Agents → Open Agents** brings you here,
and the options are saved in your user settings file as `agentOverrides`. A
project's settings file cannot set them.

### Local Codex

If the CLI reports that your saved conversation is archived, Capsule restores
that same session and retries opening it once. This does not replay old prompts
or create a replacement conversation. Missing sessions and connection failures
remain visible errors.

New Direct conversations use your installed `codex` CLI. No ACP adapter is
needed. Complete `codex login`, then use **Check this agent** in Agents. Your
CLI must support app-server; update it if startup reports an unsupported method
or model. Model choices come from that installation, not a fixed list.

Existing Gateway and ACP conversations keep their original route and history.
An older ACP conversation still needs its `codex-acp` adapter to resume. Start a
new Direct conversation to use the native transport; Capsule does not migrate
conversation identities or install packages automatically.

The native route supports replies, images, text files, tool activity, plans,
questions, model and reasoning selection, and once-only command/file approvals.
It starts conservatively with read-only sandboxing and user-reviewed approvals.
PDFs and other binary files cannot be attached in this route. A message sent
during a turn joins it. When a tool from an MCP server needs your approval, or a
subagent does, Capsule asks you and names it. A request Capsule can't read is
declined; the turn goes on and says what was declined.

If a server in Capsule's settings has the same name as one in Codex's own
configuration but connects differently, Codex keeps its own and the turn says
so. Rename one of them to use both.

### Local Claude Code

New Direct conversations use your installed `claude` CLI. No ACP adapter is
needed. Complete the CLI's own sign-in, then run **Check this agent** in Agents.

You can attach text files, PDFs and PNG, JPEG, GIF or WebP images. Any other
binary file is refused with a message and nothing is sent.

An older ACP conversation still needs its adapter to resume:

```sh
npm install -g @agentclientprotocol/claude-agent-acp
```

A missing adapter is reported before that conversation continues. Capsule does
not download adapters automatically or change existing conversations. Existing
Gateway conversations stay on that route; start a new conversation to use Direct
mode.

Protocol fixtures cover local startup, replies, configuration and resume. They
do not certify every installed adapter version or signed-in provider account.

### Other local agents

Copilot uses the installed CLI's ACP server directly; a separate adapter is not
needed. Gemini and Grok also use their own ACP commands. Muse uses its native
session transport. Each CLI still needs its own installation and sign-in; an
installed binary does not guarantee that your version or account supports every
model. Other presets retain their existing Gateway configuration.

If a CLI reports an unsupported sign-in or account, check that tool's setup on
the machine running it. Capsule reports the error; changing its UI settings
cannot repair provider access. Gemini Flash and Gemini CLI use the same binary;
the first pins the Flash model, the second takes the CLI default.

## Muse Code

Install [Muse Code](https://dev.meta.ai/docs/muse-code) and complete its sign-in
in a terminal. Your CLI build must support native session connections through
`muse serve`; Capsule cannot unlock a build or account that lacks this support.
Choose **Muse Code** from the composer or **Agents**, and select a project
folder. Muse runs locally even when your default route is Gateway. Existing
threads keep their original agent and route.

Text, supported images, streamed replies, tool activity, one-time approvals,
Stop, reported model choices and reasoning defaults are connected. Model choices appear after the
session starts and come from that session, not a fixed global list. Capsule can
resume a saved idle session when the installed CLI supports durable sessions
and confirms the same folder and identity. A folder alias resolving to the
same location is accepted; another folder is not.

The reasoning default is in **Agent settings**, in both the composer and
Agents. Its eight levels range from **None** through **Ultra** and apply to
future turns; they do not control whether reasoning text is visible. An unknown
current value stays unknown until the session reports it or accepts your change.
On resume Capsule makes one bounded attempt to recover the saved default;
missing history does not block conversation. A rejected change preserves the
previous value.

The setup check finds the executable; it does not verify Muse sign-in or SDK
access. Connection errors explain those requirements. Sign-in stays with the
CLI, and Capsule never reads its credentials.

This integration has fixture-based protocol and workspace tests, not validation
against every signed-in account. When Muse asks a question, you can answer it in
the conversation; it takes up to 500 typed characters. Live steering, permission
setting changes, and Capsule browser-tool injection are
not supported for Muse yet. Manual browsing remains available. Unsupported
content or an unavailable activity stream produces an error, not a successful
empty reply.

## Choose and check a harness

Open **Agents** from the agent picker or the command palette. The catalog puts
installed agents first. Select one to see its readiness, run **Check this
agent**, make it the default for the current project, or start a session in the
current project's folder.

A check and outlined row mark the selected harness. The readiness text and
project-default label describe its setup separately; hovering another row does
not select it or change the project default.

An open session appears in the selected agent's detail panel, where you can
open or close it. Choose its model, permissions and effort in the message box,
which works for both routes. **Advanced** holds the rest: refreshing a session's
status, cancelling its turn, what Capsule can change on it (with **Agent
settings** for direct sessions), and its raw diagnostics. Selectors and switches use the exact IDs and choices reported by the
agent, and wait for its acknowledgement. Model choices require a reported model
selector. Capsule's permission profiles are not automatically mapped to the
agent's own policy controls; read the setting description before changing it.
Steering a running turn is available for Claude Code and Codex; other direct
agents take the message after the turn. Unsupported changes show an error. The live working
folder cannot change: close the agent and start a thread in the desired folder.

After a restart or an ended process, sending another message restores a direct
session through the agent's advertised resume or load operation. Capsule keeps
the native session ID, harness and working folder together. If the agent can no
longer open the saved session (it expired, was deleted, or belongs to another
folder), Capsule starts a new agent session and passes the conversation so far
along with your message. The turn's activity says so: "Started a new agent
session; the earlier conversation was passed along." Threads created before
native session identity was recorded retain their Capsule history but cannot
restore that missing identity.

If the agent no longer offers the model or a setting the conversation was using,
the turn says which one was dropped.

Some agents continue on their own, for example Claude Code reporting on a
background task that finished after your turn ended. Capsule records that as a
turn of its own: its reply appears in the conversation, any approval it asks
for can be answered, and Stop ends it. While it runs, the conversation shows as
working and a new message waits in the queue.

When the live agent publishes its available models through ACP, **Model** is a
dropdown containing those exact choices. If the agent does not publish a list,
Capsule shows a model-id field instead. Model ids belong to the selected agent;
Capsule does not reuse one provider's names for another.

Capsule disables **Start a session** when the project has no folder or the route
is not ready. Gateway-only agents need the Gateway and acpx; direct mode needs
a detected native ACP CLI but no Gateway. Both check login when a probe exists.
Run the check shown in the detail panel to see which prerequisite is missing.

When the agent picked in the composer is not signed in, a short line above the
composer says so and names the command that signs it in. **Sign in** opens a
terminal tab with that command typed in; press Return to run it and finish the
sign-in there. Then choose **Check again**: the line goes away once the agent
reports that it is signed in, or says it is still signed out. An agent that is
not installed shows the install step the same way, and one whose own settings
file cannot be read asks you to fix that file. On a paired device the line only
names the command, because a terminal opens on the computer running Capsule.

Direct connections check protocol compatibility before opening a conversation.
If the agent selects an unsupported version, Capsule reports the mismatch and
closes that connection. Use a compatible agent version or update Capsule.

Browser tools are offered only when the direct agent explicitly reports support
for HTTP MCP. Enable **Allow agent control** in the current thread's Browser
panel to let that agent inspect and interact with its page; you can revoke it
there at any time. Switching threads or leaving the panel ends access.
Otherwise the conversation can continue without those tools, and
**Capabilities** explains the limitation after status is loaded. You can still
browse manually. Refreshing status replaces reported model choices, including
choices the agent has removed; Capsule does not keep an obsolete model list.
Agents may publish models as a flat list or in groups; either form can supply
the reported choices. Large lists are limited to 32 choices per selector.

When a direct agent identifies separate messages, progress updates and the
answer remain separate even if no tool ran between them. Token chunks within
one message stay together. Older agents use tool and reasoning transitions to
separate messages. Previously saved merged replies are not automatically split.

An agent describing an error does not by itself mean the turn has failed.
Capsule waits for the runtime's outcome and keeps subsequent progress and the
final answer. After an interrupted app session, unanswered approvals are
cancelled, not denied; the thread can accept a new message without an orphaned
permission request blocking it.

## If you want to use an API key instead of a subscription

Capsule has no provider-key entry field. Keys belong to the coding CLI's own
configuration or to the environment of the process that launches it.

Set it where the Gateway starts, or in the environment used to launch Capsule
for a direct agent. Codex reads `CODEX_API_KEY` or
`OPENAI_API_KEY`; Claude Code reads `ANTHROPIC_API_KEY`; Grok Build reads
`XAI_API_KEY`:

```bash
OPENAI_API_KEY=… ANTHROPIC_API_KEY=… XAI_API_KEY=… openclaw gateway run
```

A Gateway installed as a background service does not inherit your shell, so
exporting a variable in a terminal will not reach it.
