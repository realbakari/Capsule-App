# Capsule docs

## Using Capsule

**Get started**

- [Quickstart](./user/quickstart.md)
- [Your first conversation](./user/getting-started.md)
- [Providers and credentials](./user/providers.md)
- [Windows preview](./user/windows.md)
- [Importing sessions from Claude Code and Codex](./user/importing-sessions.md)
- [Updating](./user/updating.md)

**Workspace**

- [Drafts, attachments, and prompt stash](./user/composer.md)
- [Projects, actions, and local previews](./user/projects-and-previews.md)
- [Organizing conversations](./user/organizing-conversations.md)
- [Keeping track of conversations](./user/staying-on-top.md)
- [The board](./user/board.md)
- [Running one prompt on several agents](./user/best-of-n.md)
- [Working with a team of agents](./user/teams.md)
- [What agents remember about a project](./user/memory.md)
- [Exporting a conversation](./user/exporting-conversations.md)

**Review and test**

- [Reviewing changes](./user/review.md)
- [Checking a turn](./user/verification.md)
- [Restoring, redoing and forking turns](./user/checkpoints.md)
- [iOS Simulator](./user/simulator.md)

**Customize**

- [Skills](./user/skills.md)
- [Profiles](./user/profiles.md)
- [Plugins](./user/plugins.md)
- [Themes and backdrops](./user/themes.md)
- [Hooks](./user/hooks.md)
- [Automations](./user/automations.md)

**Connect**

- [Capsule on iPhone and iPad](./user/mobile-app.md)
- [Using Capsule in a browser](./user/reading-from-another-device.md)
- [Using Capsule from a terminal](./user/terminal.md)
- [Shared channels](./user/channels.md)

**Reference**

- [Keyboard shortcuts](./user/keyboard-shortcuts.md)
- [Commands](./user/commands.md)
- [Settings files](./user/settings-files.md)
- [capsule.json](./user/project-file.md)
- [Usage](./user/usage.md)
- [Optional usage reports](./user/usage-reports.md)
- [Supported behavior and current limits](./user/compatibility.md)
- [Diagnostics](./user/diagnostics.md)

## Working on Capsule

Setup is in the [root README](../README.md), agent rules are in
[AGENTS.md](../AGENTS.md), and the design is in [ARCHITECTURE.md](../ARCHITECTURE.md).

- [Local verification and recovery](./internals/verification.md)
- [Desktop product spec](./internals/desktop.md)
- [Review, Git and checkpoints](./internals/review.md)
- [The website and web app](./internals/site.md)
- [ACP harnesses](./internals/harness.md)
- [ACP compatibility map](./internals/acp-compatibility.md)
- [Update delivery](./internals/updating.md)
- [OpenClaw notes](./internals/openclaw.md)
- [Shared-channel adapter](./internals/channels.md)
- [Architecture pointer](./internals/architecture.md)
- [Browser control and analytics](./internals/web-access-and-analytics.md)
- [The terminal command](./internals/terminal.md)
- [Customization and settings files](./internals/config.md)
- [Mobile app and phone pairing](./internals/mobile.md)
- [Archiving and uploading the mobile app](./internals/mobile-release.md)

## Where a change belongs

- Behavior a user would notice goes in `docs/user/`, without repository paths or
  developer tooling.
- Architecture and contributor decisions go in `docs/internals/`.
- Anything the UI shows also goes in `docs/internals/desktop.md`. If the app and
  that file disagree, fix both in the same change.
