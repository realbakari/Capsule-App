# Capsule docs

## Using Capsule

**Get started**

- [Quickstart](./user/quickstart.md)
- [Your first conversation](./user/getting-started.md)
- [How Capsule works](./user/concepts.md)
- [Ask for the right work](./user/asking.md)
- [Recipes](./user/recipes.md)
- [Set up your agents](./user/providers.md)
- [Import sessions from a terminal](./user/importing-sessions.md)
- [Windows preview](./user/windows.md)
- [Update Capsule](./user/updating.md)

**Work with an agent**

- [The message box](./user/composer.md)
- [Permissions and approvals](./user/permissions.md)
- [While an agent works](./user/during-a-turn.md)
- [Projects and worktrees](./user/projects-and-previews.md)
- [Run and preview your project](./user/run-and-preview.md)
- [Project memory](./user/memory.md)

**Use several agents**

- [Choose how agents work together](./user/several-agents.md)
- [Compare agents on one task](./user/best-of-n.md)
- [Agent teams](./user/teams.md)
- [The board](./user/board.md)
- [Channels](./user/channels.md)

**Review and test**

- [Review and commit](./user/review.md)
- [Run checks](./user/verification.md)
- [Restore or fork a turn](./user/checkpoints.md)
- [iOS Simulator](./user/simulator.md)

**Keep track of work**

- [Organize conversations](./user/organizing-conversations.md)
- [Keep track of conversations](./user/staying-on-top.md)
- [Use Capsule from other Mac apps](./user/mac.md)
- [Automations](./user/automations.md)
- [Usage and limits](./user/usage.md)
- [Export a conversation](./user/exporting-conversations.md)

**Customize**

- [Choose where a rule goes](./user/customizing.md)
- [Skills](./user/skills.md)
- [Commands](./user/commands.md)
- [Profiles](./user/profiles.md)
- [Plugins](./user/plugins.md)
- [Hooks](./user/hooks.md)
- [Themes and backdrops](./user/themes.md)

**Other devices**

- [iPhone and iPad](./user/mobile-app.md)
- [Another browser](./user/reading-from-another-device.md)
- [Another computer](./user/another-computer.md)
- [The capsule command](./user/terminal.md)

**Reference**

- [Supported agents and platforms](./user/compatibility.md)
- [Keyboard shortcuts](./user/keyboard-shortcuts.md)
- [Settings files](./user/settings-files.md)
- [capsule.json](./user/project-file.md)
- [Usage reports](./user/usage-reports.md)
- [Troubleshooting](./user/diagnostics.md)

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
- [Channels](./internals/channels.md)
- [Architecture pointer](./internals/architecture.md)
- [Browser control and analytics](./internals/web-access-and-analytics.md)
- [The terminal command](./internals/terminal.md)
- [Customization and settings files](./internals/config.md)
- [Mobile app and phone pairing](./internals/mobile.md)
- [The relay, for phones on another network](./internals/relay.md)
- [Archiving and uploading the mobile app](./internals/mobile-release.md)

## Where a change belongs

- Behavior a user would notice goes in `docs/user/`, without repository paths or
  developer tooling.
- Architecture and contributor decisions go in `docs/internals/`.
- Anything the UI shows also goes in `docs/internals/desktop.md`. If the app and
  that file disagree, fix both in the same change.
