<div align="center">

<img src="assets/logo.png" alt="Capsule" width="96" />

# Capsule

**Put every coding agent to work.**

[![Latest release](https://img.shields.io/github/v/release/realbakari/Capsule-App?style=flat-square&color=black)](https://github.com/realbakari/Capsule-App/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/realbakari/Capsule-App/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/realbakari/Capsule-App/actions)
[![Platforms](https://img.shields.io/badge/macOS%20%7C%20Windows-black?style=flat-square)](https://github.com/realbakari/Capsule-App/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

### [Download for macOS or Windows](https://github.com/realbakari/Capsule-App/releases/latest)

[Website](https://cpcl.dev) · [First conversation](docs/user/getting-started.md) · [User guide](docs/README.md) · [Changelog](https://cpcl.dev/updates) · [Discussions](https://github.com/realbakari/Capsule-App/discussions)

</div>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/conversation-dark.png" />
  <img src="assets/screenshots/conversation-light.png" alt="Capsule showing a finished turn: the prompt, how long the agent worked and in how many steps, and its reply, with recent conversations from three projects in the sidebar and a suggested next message in the composer" />
</picture>

Capsule runs the coding agents you already pay for in one app. Start a task with
one, finish it with another when you hit a limit, or let two try it and keep the
better result. You read every change before you merge it.

Capsule has presets for Claude Code, Codex, Antigravity CLI, Grok Build,
Muse Code, GitHub Copilot, Cursor, Gemini CLI, OpenCode, Cline, Qwen Code, Kiro and
[more](docs/user/providers.md). Most connect through the
[Agent Client Protocol](https://agentclientprotocol.com).

## What you get

- **Another agent when you need one.** Switch between turns in the same
  conversation. The next agent gets your messages and the replies so far.
- **Your own subscriptions.** Capsule never resells tokens. It runs the agents
  you are signed in to, and can install most of them and sign you in.
- **A checkpoint for each turn.** In a Git project, see what a turn changed, then
  keep it or put the files back.
- **Review beside the chat.** Read diffs, commit, and hand failing checks or
  review comments back to the agent.
- **Recorded checks.** Save a test or build command. A turn shows it as passed
  only when it ran on that exact revision.
- **Phone approvals.** Pair a phone with a QR code to send messages and answer
  approvals while agents keep running on your computer.
- **Worktrees and several agents.** Give a conversation its own worktree, or send
  one prompt to several agents and keep the best result.
- **Local storage.** Projects and conversations stay in a database on your
  computer.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/review-dark.png" />
  <img src="assets/screenshots/review-light.png" alt="The Review panel beside a conversation, showing the diff of a new file with Keep and Reject, and the commit message, push and pull request controls below it" />
</picture>

## Install

[Download the latest release](https://github.com/realbakari/Capsule-App/releases/latest).

- **macOS (Apple Silicon).** Open the `.dmg` and drag **Capsule** to
  **Applications**. Releases are signed and notarized.
  With Homebrew: `brew install --cask realbakari/tap/capsule`.
- **Windows 10 and 11 (x64), preview.** Run `Capsule-<version>-x64-setup.exe`.
  The installer is **unsigned**, so Windows may warn about an unknown publisher.
  Its SHA-256 checksum verifies the file, not the publisher. Do not turn off
  security protections to install it. Read [Windows preview](docs/user/windows.md)
  first.

Capsule downloads updates in the app and restarts only when you say so. See
[Updating Capsule](docs/user/updating.md).

Then follow the [quickstart](docs/user/quickstart.md), and check
[supported behavior and limits](docs/user/compatibility.md) for your agent.

## Privacy

Projects, conversations and run history live in a local SQLite database. Capsule
encrypts tokens with the operating system's credential protection when it is
available. Usage reports are off by default. Your agents still send prompts and
code to their own providers. [PRIVACY.md](PRIVACY.md) covers every data flow.

## Report a problem

Use the [bug report form](https://github.com/realbakari/Capsule-App/issues/new?template=bug_report.yml).
Include **About → Copy version info**, the agent, and the steps to reproduce.
[Diagnostics](docs/user/diagnostics.md) can name folders on your computer, so read
them before you share them. Report security issues through [SECURITY.md](SECURITY.md).

---

## Develop Capsule

Capsule is a pnpm monorepo that uses Electron, Vite, React and TypeScript. You
need macOS on Apple Silicon or Windows 10/11 x64, **Node.js 22+** and **pnpm 10+**.

```bash
git clone https://github.com/realbakari/Capsule-App.git
cd Capsule-App
pnpm install
pnpm dev
```

If `pnpm dev` warns about Electron or native modules:

```bash
node scripts/ensure-electron.mjs  # Download the Electron binary
node scripts/ensure-native.mjs    # Compile SQLite for Electron
```

Run the checks before you open a pull request:

```bash
pnpm test         # Vitest under Electron
pnpm typecheck
pnpm lint
pnpm build        # All packages and the desktop renderer
pnpm package:mac  # Signing and notarization need credentials
```

### Architecture

```
Capsule UI          renderer, imports only @capsule/shared and @capsule/ui
    │ IPC allowlist
Capsule Core        main process: projects, sessions, runs, SQLite, Keychain
    ├── OpenClaw adapter    Gateway agents and messaging channels, protocol 4
    └── Direct host         agent CLIs on this computer, over stdio
```

Agents run directly by default. The OpenClaw Gateway is optional. Capsule is a
client: each agent keeps its own coding loop. Read
[ARCHITECTURE.md](ARCHITECTURE.md) for the boundaries and the
[ACP compatibility map](docs/internals/acp-compatibility.md) for protocol support.

### Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and [AGENTS.md](AGENTS.md) if an
agent does the work.

## License

MIT © Bakari Mustafa. See [LICENSE](LICENSE), [Privacy](PRIVACY.md),
[Security](SECURITY.md) and [Terms of use](TERMS.md).
