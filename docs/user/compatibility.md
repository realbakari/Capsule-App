# Supported behavior and current limits

An available control describes what Capsule can request through the selected
agent and runtime route. It is not a promise that every agent supports it or
that an operation succeeded. In Agents, expand **Advanced**, then **What
Capsule can change on this session**, and inspect the result before relying
on it.

## Agent connections

The [Agent Client Protocol](https://agentclientprotocol.com/get-started/introduction)
connects a workspace to a coding agent. Some agents implement it directly;
others need an adapter. A listing in the
[agent directory](https://agentclientprotocol.com/get-started/agents) does not
install that adapter or guarantee compatibility with Capsule.

| Area | Available behavior | Important limit |
| --- | --- | --- |
| Direct route | The default for new installations. Start an installed agent on this computer; send supported attachments, receive activity and handle reported approvals. | New Claude Code and Codex conversations use their installed CLI directly. Other agents need ACP v1, built in or through an adapter you install. Older Claude Code and Codex conversations started through an adapter still need it. No provider subscription is included. Existing conversations retain their route. |
| Gateway route | Use a configured OpenClaw Gateway and its ACP bridge. | The Gateway host owns execution; a remote Gateway does not use this Mac's files automatically. |
| Native Muse connection | Start an installed Muse CLI locally, with text/images, activity, one-time approvals, Stop, reported models, reasoning effort and durable idle-session resume. Show subscription observations when reported. | Requires a CLI build with session SDK support and its own sign-in. Missing settings or quotas stay unknown. No Gateway route, questionnaire forms, live steering or browser-tool injection. Tested with protocol fixtures, not every signed-in account. |
| Session history | Keep recorded conversations and runs; resume native direct sessions when the agent supports resume or load. | A new process must acknowledge the saved identity. When the agent cannot reopen it, Capsule starts a new agent session and passes the recorded conversation along with the next message; older conversations without a saved native identity get the same. Gateway conversations get a new agent session after Capsule restarts, with the recorded conversation passed along. |
| Live settings | Request supported Gateway changes or change exact agent-reported direct settings. | Direct model/mode choices require a reported selector. Capsule permission profiles are not mapped to agent policies. Direct Claude Code and Codex conversations take a message during a running turn; other direct agents get it when the turn ends. Live folder changes remain unavailable. |
| Attachments | Direct prompts send native images and embedded text/binary resources, when the agent supports them. Claude Code reads PDFs; Codex does not. | At most eight files, 2 MiB each and about 3 MiB combined with prompt text before encoding; the wire limit is 4 MiB. Larger pictures are sent as smaller copies. Unsupported or oversized content fails visibly. Gateway delivery depends on its host and bridge. |
| Agent tools | Show the activity and approval details the runtime reports. | Capsule does not expose ACP client filesystem/terminal APIs; workspace file and terminal controls are separate. |
| Delegation | Show structured subagent/task observations and usage when reported. | No independent child-session orchestration; a launch finishing does not prove a child finished. Missing usage is not zero. |

See [providers and credentials](providers.md) for setup and per-route controls.
Optional protocol support is checked at connection time; unsupported features
must not be silently treated as enabled.

## Workspace and browser

- **Changes and verification:** Git-backed turns can retain checkpoints and
  saved diffs. A completed turn or successful tool dispatch does not certify a
  fix. Verification needs a matching saved check and revision evidence.
- **Browser:** manual browsing is available on the desktop. A direct agent
  that advertises HTTP MCP can use the visible page after **Allow agent
  control**. Leaving the panel or switching conversations revokes access. Cookies
  are shared across visible Capsule browser pages; conversation ownership is not separate
  sign-in isolation. Explicitly started background pages use separate temporary
  profiles and stay running across panel changes for up to 30 minutes. At most
  four can run; each has separate agent-control and paired-viewer sharing grants.
  Recording, profile import, arbitrary-script tools and file uploads are not provided.
- **Simulator:** the desktop can list, start, watch, configure and shut down
  iOS Simulators that Xcode already provides. The live screen is captured
  frames, not video. Taps, swipes, Home and typing use Capsule's own touch
  bridge, a test runner Xcode builds once from source; until it is ready the
  panel is view-only and says why. A direct agent
  that accepts HTTP MCP gets simulator tools for the one device attached in
  its conversation, while **Agent simulator access** is on. Paired viewers
  cannot open one.
- **Page interaction:** tools use references from a recent snapshot of the
  main document. Frames, shadow-root content and rich-text editors are not
  fully supported. Preset preview widths change layout, not the device identity.
- **Remote access:** paired devices start read-only and can see explicitly shared
  background-page snapshots. A phone or **Conversation control** pairing can also
  send messages, stop runs and answer approvals. No pairing can operate a browser.
  This is not a remote-hosted browser or an interactive video stream.
- **Releases:** macOS Apple Silicon is signed and notarized. Windows 10/11 x64
  has an initial unsigned preview; see [Windows](windows.md) for security and
  provider-testing limits. Updates need compatible release metadata, signing
  where available, and consent before restarting.

These are current boundaries, not release promises. Start with a disposable
project when testing a new harness or permission mode. The
[first-conversation guide](getting-started.md), [preview guide](projects-and-previews.md)
and [update guide](updating.md) describe the supported flows.
