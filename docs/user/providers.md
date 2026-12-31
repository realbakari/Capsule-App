# Set up your agents

Capsule runs coding agents that you install and sign in to on this computer. It never resells tokens or supplies a subscription. To set up, update or sign in to an agent, open **Settings → Agents**.

## Installing and signing in

1. Under **Installed agents**, select the agent.
2. If it is missing, choose **Install**. The caption shows the version and where it comes from. Nothing is installed until you press it.
3. Choose **Sign in** and pick a way the agent offers. Some open your browser. For others, Capsule shows the command that opens the agent's own sign-in, and **Sign in** starts it in a small terminal inside the window.
4. If a command does not finish on its own, choose **I'm signed in**.

If an agent is not ready when you pick it for a conversation, a line above the message box offers **Install** or **Sign in**, then **Check again**. When a sign-in expires during a turn, choose **Open Agents** on the error to sign in again.

Capsule keeps its own copies in its own folder. If you already have the agent, Capsule runs your copy, marks it **Installed by you** and never removes it. Claude Code, Codex, Grok Build and GitHub Copilot install without anything else. Gemini CLI, Qwen Code and Qoder need Node.js on this computer, and Capsule says so.

Some agents, such as Grok Build and Muse Code, don't tell Capsule whether you are signed in. Setup keeps **Sign in** beside them until one has worked.

Claude Code says when its sign-in ends. In the last three days, a line above the message box offers **Sign in again**, so that it does not end in the middle of long work. **Not now** hides it until Capsule restarts. Other agents do not say when theirs ends.

**Manage sign-in** opens the same window later. It offers **Sign out** for agents that support it.

### Agents and their commands

| Agent | Command | Runs on this computer |
| --- | --- | --- |
| Claude Code | `claude` | Yes |
| Codex | `codex` | Yes |
| Grok Build | `grok` | Yes |
| Muse Code | `muse` | Yes, and only there |
| GitHub Copilot | `copilot` | Yes |
| Cursor | `cursor-agent` | Yes. The desktop editor alone is not enough. |
| Antigravity CLI | `agy` | Yes |
| Gemini CLI, Gemini Flash | `gemini` | Yes. Flash pins the Flash model. |
| OpenCode | `opencode` | Yes |
| Cline | `cline` | Yes, and only there |
| Qwen Code | `qwen` | Yes |
| Kimi | `kimi` | Yes |
| Kilo Code | `kilo` | Yes |
| Kiro | `kiro-cli` | Yes |
| Qoder | `qoder` | Yes |
| Factory Droid, iFlow, Mux, Trae, fast-agent | Their own | No, only through a Gateway |

### Google accounts

Google moved personal accounts, Pro and Ultra included, from Gemini CLI to Antigravity CLI. If Gemini CLI refuses your sign-in, use Antigravity CLI. Your Gemini CLI conversations stay in Capsule, and you can carry one on with Antigravity CLI from the agent menu.

Gemini CLI still works with an API key, Vertex AI, or a Code Assist Standard or Enterprise license.

Antigravity CLI offers Gemini models and, on paid plans, Claude models. When it stops to ask you something, its choices appear above the message box, whatever permission you picked. To see how much of your plan is left, run `agy usage` in a terminal.

### Where agents run

New installations run agents on **This computer**, with no Gateway. To use an agent that needs a Gateway, connect one in **Settings → Gateway**. To change the default for new conversations, open **Advanced** under **New conversations** and set **Where agents run**. Conversations you already have keep their route.

## Keeping agents up to date

Capsule looks for new releases a few times a day. When one is out, the agent's row offers **Update to v…** and the sidebar footer shows a count.

For a copy you installed, Capsule shows the exact command and asks before it runs. If it cannot tell how you installed the copy, it shows a command for you to run yourself. Open conversations keep the old version until the agent starts again. You cannot update agents from a paired device.

## Launch options for one agent

Select the agent in **Settings → Agents**.

- **Use for this project** starts new conversations in the open project with this agent.
- **Show this agent** hides it from the message box, the palette and new conversations when it is off.
- **Launch options** changes how Capsule starts it:
  - **Binary path** runs a different copy. If nothing is there, the agent reports it.
  - **Extra arguments** go after the ones Capsule passes.
  - **Environment** takes one `NAME=value` per line, such as a config folder for [a second account](#use-a-second-account). Capsule saves it as plain text, so keep passwords and keys out of it.

These options are saved as `agentOverrides` in your own settings file. A project's file cannot set them, and agents that run through a Gateway do not use them.

## Answer an approval

The card shows the command, file or page the agent asked for, and marks requests that carry a known risk. Read the whole request before you answer. If the preview is shortened, check it in the agent.

- **Approve once** allows this one request. It is unavailable when the agent offers only permanent permission.
- **Deny** refuses it.
- **More options** has **Deny and reply**, which refuses and puts you in the message box. It also has the choices that allow [more than one request](settings-files.md#permission-rules).

Unanswered requests are cancelled when you stop the agent or the turn ends.

How often an agent asks depends on the permissions you choose at the end of the row under the message box, and on the agent's own settings.

## Claude Code and Codex

**Attachments.** Claude Code takes text files, PDFs, and PNG, JPEG, GIF and WebP images. Codex takes text files and images, but not PDFs. Capsule refuses anything else and sends nothing.

**Permissions.** Under **Ask**, Codex works in a read-only sandbox. Under **Auto**, it works freely in a sandbox around the project folder, with no network, and asks to go beyond it.

**Tool servers.** If a server in Capsule has the same name as one in Codex's own configuration but connects differently, Codex uses its own. Rename one to use both.

**Older conversations.** A conversation that started through an adapter still needs it. For Claude Code:

```sh
npm install -g @agentclientprotocol/claude-agent-acp
```

For Codex, install `codex-acp`. New conversations need no adapter.

## Cline

Cline asks before each command and change, and Capsule answers with the permission you picked. A few things work differently from other agents:

- Pictures cannot be attached. Cline accepts them and then drops them.
- Capsule's own tools and MCP servers are not offered to it. It uses the servers in its own settings.
- Plan mode is asked for in words. Until you act on the plan, anything that could change a file still asks.

## Muse Code

Install [Muse Code](https://dev.meta.ai/docs/muse-code) and choose **Sign in**, which starts it so you can follow its own steps. You need a build that supports `muse serve`. **Check this agent** finds the program, but does not test your sign-in.

Muse always runs on this computer. Its models appear after the first message. Its reasoning level runs from **None** to **Ultra**. You can answer its questions with up to 500 typed characters.

Muse cannot take a message during a turn, change its permissions from Capsule, use Capsule's browser, or use [MCP servers](settings-files.md#mcp-servers) you add in Capsule. This connection is tested with recorded protocol sessions, not with every kind of account.

## When an agent does not work

Select it in **Settings → Agents** and choose **Check this agent**. The list shows which requirement is missing.

- **It says to connect the Gateway.** That agent runs only through a Gateway, or **Where agents run** is set to one.
- **It reports an unsupported version, model or method.** Update the agent.
- **It reports an account problem.** Fix it with the agent's own tool. Capsule passes on the error and cannot change your account.
- **It says the conversation is open somewhere else.** Quit Codex in the other window or terminal, then send again. Capsule keeps the session and does not start another.
- **A new model is missing.** Update the agent, then start a new conversation.
- **It is overloaded.** That is the provider being busy, not your limit. Wait a minute and send again, or pick another model.
- **Its answers got worse.** Look at the ring beside Send. In a long conversation, early instructions count for less. Start a new one, or type `/compact`.
- **It fails with a certificate error.** Your network checks traffic with a certificate of its own. See [Behind a proxy](#behind-a-proxy).
- **A model or setting is gone.** The agent no longer offers it. The turn names what was dropped.
- **It started a new session.** The agent could not reopen the saved one, so Capsule started another and passed the conversation along. Your history in Capsule is unchanged.

An agent can continue on its own, for example when a background task ends. Capsule shows that as a separate turn, and **Stop** ends it.

What an agent leaves running after its reply, such as a development server, is named above the composer. **Stop** there ends it.

If saving settings fails, Capsule keeps the previous ones. If it says that it could not restore a saved credential, enter that credential again.

## Use an API key instead of a subscription

Capsule has no field for provider keys. Set the key in the agent's own configuration. A variable in your shell profile does not reach an app that you open from the Dock.

For Claude Code, that is the `env` part of its own settings:

```json title="~/.claude/settings.json"
{
  "env": { "ANTHROPIC_API_KEY": "your key" }
}
```

> [!WARNING]
> A key wins over a subscription. If one is set, Claude Code bills the key, even when you are signed in with a plan.

For agents on a Gateway, set it where the Gateway starts:

```bash
OPENAI_API_KEY=… ANTHROPIC_API_KEY=… XAI_API_KEY=… openclaw gateway run
```

| Agent | Variable |
| --- | --- |
| Claude Code | `ANTHROPIC_API_KEY` |
| Codex | `CODEX_API_KEY` or `OPENAI_API_KEY` |
| Grok Build | `XAI_API_KEY` |
| Gemini CLI | `GEMINI_API_KEY` |
| Cline | `CLINE_API_KEY`, with the provider in `CLINE_PROVIDER` |
| Antigravity CLI | `GEMINI_API_KEY`, with `"modelProvider": "gemini"` in `~/.gemini/antigravity-cli/settings.json` |

A Gateway that runs as a background service does not read variables you export in a terminal.

## Use your company's gateway or cloud

If your company gives you Claude through its own address, Amazon Bedrock or Google Vertex AI, put its values in the same `env` part. Your company tells you which ones:

| Through | Values |
| --- | --- |
| A gateway | `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` |
| Amazon Bedrock | `CLAUDE_CODE_USE_BEDROCK`, `AWS_REGION` and your AWS profile |
| Google Vertex AI | `CLAUDE_CODE_USE_VERTEX`, `CLOUD_ML_REGION` and `ANTHROPIC_VERTEX_PROJECT_ID` |

An organization can also take away **Full** or **Auto**, or decide which tool servers Claude may use. Capsule then says that its own tools are not available to Claude.

### Behind a proxy

Capsule reads `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS` and `SSL_CERT_FILE` from your shell profile and gives them to agents. It adds this computer to `NO_PROXY`, because its own tools run here. After you change your profile, quit and open Capsule again.

## Use a second account

Give the agent another folder for its settings and sign-in. Under **Launch options**, add this to **Environment**:

```sh
CLAUDE_CONFIG_DIR=/Users/you/.claude-work
```

Write the whole path, because Claude Code does not read `~` there. For Codex the name is `CODEX_HOME`. The new folder starts empty, so sign in again, and add `@~/.claude/CLAUDE.md` to its `CLAUDE.md` if you want your usual instructions there too.
