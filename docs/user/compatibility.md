# Supported agents and platforms

What works depends on the agent, its version and where it runs. To see what Capsule can change on an open session, select the agent in **Settings → Agents**, then open **Advanced → What Capsule can change on this session**.

## Platforms

| Platform | Support |
| --- | --- |
| macOS, Apple Silicon | Signed and notarized |
| Windows 10 and 11, x64 | Unsigned preview. See [Windows preview](windows.md). |
| iPhone and iPad | iOS 26 or later, paired with a computer. See [mobile app](mobile-app.md). |
| Windows on ARM, and agents inside WSL | Not supported |

## Agents

| Area | What works | Limits |
| --- | --- | --- |
| On this computer | The default. Agents run through their own CLI. See [the list](providers.md#agents-and-their-commands). | You need the agent and an account with its provider. Claude Code and Codex conversations that began through an adapter still need it. |
| Through a Gateway | Agents on an OpenClaw Gateway | The Gateway's computer does the work. A remote one does not use this computer's files. |
| Muse Code | Messages, images, approvals, questions, models, reasoning and limits | This computer only. No messages during a turn and no browser tools. |
| Cline | Messages, approvals, models and saved conversations | This computer only. No images, no Capsule tools or MCP servers. Not yet tried with a signed-in account. |
| Continuing a conversation | Capsule reopens the agent's saved session. | If the agent cannot reopen it, Capsule starts a new session and passes the conversation along. Gateway conversations do this after each restart. |
| Messages during a turn | Claude Code, Codex and OpenCode on this computer | Other agents get the message when the turn ends. |
| Attachments | Up to eight files per message | On this computer, 2 MiB per file and about 3 MiB in total with the text. Larger pictures are sent as smaller copies. File types depend on the agent. |
| Subagents | Capsule shows what the agent reports. | You cannot control a subagent on its own. Missing usage is unknown, not zero. |

## What Capsule gives an agent

An agent on this computer gets a few tools from Capsule beside its own. You can ask for
any of them in plain words.

| Tool | Ask for it like this | When it is there |
| --- | --- | --- |
| Browser | “Open the page and try the form with an empty email” | A page is open and **Allow agent control** is on |
| Simulator | “Run the app and check the settings screen” | A Mac with Xcode, and a [simulator](simulator.md) is attached |
| Tasks | “Put what is left on the board” | Always |
| Project notes | “Remember that the test database is on port 5433” | Always. You approve each note. |
| Built-in guides | “Read the guide on tests first” | Always |
| Team and channel messages | “Ask the others who owns the API” | The agent is on a team or in a channel |

- **Claude Code and Codex** get all of them, and your own [MCP
  servers](settings-files.md#mcp-servers).
- **Muse Code and Cline** get none of them.
- **Other agents** get them if they support HTTP tool servers. Servers that start with a
  command reach all of these.
- **Through a Gateway,** an agent uses the tools that are set up on the Gateway.

## Workspace

- **Changes and checks.** Checkpoints and saved diffs need a Git project. A finished turn does not prove that a fix works. [Run a check](verification.md).
- **Browser.** An agent on this computer can use the open page if it supports HTTP tool servers and you turn on **Allow agent control**. Leaving the panel or switching conversations ends that. Pages in Capsule's browser share cookies across conversations. Embedded frames and rich-text editors are not fully supported. Agents cannot upload files, and run their own scripts only in pages on this computer.
- **Background pages.** Up to four can run, for up to 30 minutes each.
- **Simulator.** You need a Mac with Xcode. See [iOS Simulator](simulator.md).
- **Paired devices.** They start read-only and cannot operate the browser. See [Another browser](reading-from-another-device.md).

Try a new agent or permission mode on a project you don't mind changing first.
