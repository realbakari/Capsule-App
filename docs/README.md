# Capsule docs

Split by audience, because the two readerships need different things and mixing
them means neither is served: a user reading about permission modes does not
need a source path, and a contributor reading about the ACP boundary does not
need the shipped-product voice.

## Using Capsule

- [Quickstart](./user/quickstart.md)
- [Your first conversation](./user/getting-started.md)
- [Windows preview](./user/windows.md)
- [Supported behavior and current limits](./user/compatibility.md)
- [Keyboard shortcuts](./user/keyboard-shortcuts.md)
- [Keeping track of conversations](./user/staying-on-top.md)
- [Themes and backdrops](./user/themes.md)
- [Skills](./user/skills.md)
- [Reviewing changes](./user/review.md)
- [Restoring, redoing and forking turns](./user/checkpoints.md)
- [Checking a turn](./user/verification.md)
- [Drafts, attachments, and prompt stash](./user/composer.md)
- [Organizing conversations: pull requests, pausing, tags, temporary threads, issues](./user/organizing-conversations.md)
- [The board: cards, columns, and chains](./user/board.md)
- [Running one prompt on several agents](./user/best-of-n.md)
- [Importing sessions from Claude Code and Codex](./user/importing-sessions.md)
- [Projects, actions, and local previews](./user/projects-and-previews.md)
- [iOS Simulator](./user/simulator.md)
- [capsule.json — project config in the repository](./user/project-file.md)
- [Settings files](./user/settings-files.md)
- [Commands](./user/commands.md)
- [Profiles](./user/profiles.md)
- [Hooks](./user/hooks.md)
- [Automations](./user/automations.md)
- [Plugins](./user/plugins.md)
- [Usage and limits](./user/usage.md)
- [Providers and credentials](./user/providers.md)
- [Reading from another device](./user/reading-from-another-device.md)
- [Exporting a conversation](./user/exporting-conversations.md)
- [Capsule on iPhone and iPad](./user/mobile-app.md)
- [Optional usage reports](./user/usage-reports.md)
- [Shared channels](./user/channels.md)
- [Updating](./user/updating.md)
- [Diagnostics](./user/diagnostics.md)
- [Desktop companion](./user/companion.md)

## Working on Capsule

Setup is in the [root README](../README.md); agent rules in
[AGENTS.md](../AGENTS.md); the design document in
[ARCHITECTURE.md](../ARCHITECTURE.md).

- [Local verification and recovery](./internals/verification.md)
- [Desktop product spec](./internals/desktop.md) — the UI, kept in lockstep with the app
- [ACP harnesses](./internals/harness.md)
- [ACP compatibility map](./internals/acp-compatibility.md)
- [Update delivery](./internals/updating.md)
- [OpenClaw notes](./internals/openclaw.md)
- [Shared-channel adapter](./internals/channels.md)
- [Architecture pointer](./internals/architecture.md)
- [Browser control and analytics](./internals/web-access-and-analytics.md)
- [Customization and settings files](./internals/config.md)
- [Mobile app and phone pairing](./internals/mobile.md)
- [Archiving and uploading the mobile app](./internals/mobile-release.md)

## Where a change belongs

- Behaviour a user would notice → `docs/user/`, in shipped-product voice, with
  no repo tooling or source paths.
- Architecture, boundaries and contributor-facing decisions → `docs/internals/`.
- Anything the UI shows → also `docs/internals/desktop.md`. If the app and that
  file disagree, fix both in the same change.
