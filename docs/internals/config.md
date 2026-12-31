# Customization and settings files

A developer writes a setting, command, hook, permission rule, theme or key
binding once, in a file they can version. It then applies to every agent
Capsule drives, on both routes, from the desktop and from a paired phone.

This page is for contributors. The user pages are
[settings files](../user/settings-files.md), [commands](../user/commands.md),
[profiles](../user/profiles.md), [hooks](../user/hooks.md),
[themes](../user/themes.md), [automations](../user/automations.md) and
[plugins](../user/plugins.md).

## The rule this design keeps

Capsule is a workspace, not a runtime. It cannot rewrite an agent's system
prompt or stop a tool call inside the agent's loop. Every customization acts at
a point Capsule owns:

| Point | What Capsule can do there |
| --- | --- |
| The prompt Capsule sends | Expand a command, add context, or block it (PromptSubmit) |
| A permission request Capsule answers | Allow or deny by rule or hook (PermissionRequest) |
| Tool events Capsule observes | Run observers (ToolCall) |
| A run reaching a final status | Run observers and queue a follow-up (TurnEnd) |
| `session/new` on the direct route | Offer MCP servers |
| Thread creation | Apply a profile |
| Its own interface | Theme, key bindings, status line |

When a route cannot carry something, the interface and the docs say so. The
Gateway does not let Capsule offer MCP servers, for example.

## Package

`@capsule/config` lives in Electron main and owns discovery, parsing,
validation, merging, watching, trust and migration. `@capsule/core` asks it for
effective values and never reads a customization file. The renderer never reads
a file either. It receives a snapshot with provenance over IPC. The shared
shapes and the key registry are in `@capsule/shared` (`config.ts`,
`settings-schema.ts`).

| Module | Owns |
| --- | --- |
| `jsonc.ts` | Reading with error positions, editing a key without losing comments, atomic writes |
| `schema-check.ts` | The JSON Schema subset the registry uses |
| `project-policy.ts` | What a project file may do, and what waits for trust |
| `layers.ts` | One file validated into a layer, and layers merged with provenance |
| `trust.ts`, `last-good.ts`, `watcher.ts` | Trusted folders, the last good parse of each file, live reload |
| `resources.ts` | Folders of one-file resources. A new kind adds only its parser |
| `plugins.ts` | One plugin folder read as data |
| `migrate.ts` | The one-time export from SQLite |
| `service.ts` | `ConfigService`, the one stateful owner, exposed as `engine.config` |

## Files

```
$CAPSULE_CONFIG_DIR or ~/.capsule/
  settings.json          user layer
  keybindings.json
  commands/*.md  profiles/*.md  styles/*.md  themes/*.json
  plugins/<name>/        installed plugins (capsule-plugin.json)

<project>/
  capsule.json           icon, default workspace mode, actions
  .capsule/
    settings.json        team layer, committed
    settings.local.json  personal layer, added to .git/info/exclude on first write
    commands/*.md  profiles/*.md  styles/*.md  themes/*.json
```

Settings files are JSONC. Capsule's own writes keep comments because they go
through `jsonc-parser`'s `modify`. There is one exception. An edit to
`permissions` or `mcpServers` rewrites that whole key, so comments inside it are
lost.

### The settings folder

Main passes the engine `CAPSULE_CONFIG_DIR`, or `~/.capsule`. A launch with its
own `--user-data-dir`, and the smoke test, use
`<userData>/state/capsule-home` instead. Without that rule, the first launch of
a sandbox seeded from a real database would migrate into the developer's own
`~/.capsule`.

## Precedence

From high to low:

1. The thread's own choice, picked in the composer.
2. A choice stored on the project record in Capsule.
3. `.capsule/settings.local.json`
4. `.capsule/settings.json`
5. `capsule.json`, for its one legacy key, `defaultWorkspaceMode`
6. `~/.capsule/settings.json`
7. Enabled plugins
8. Built-in defaults

Scalars and arrays replace. Maps (`mcpServers`, `themeOverrides`,
`commandSources`, `plugins`) merge by key. `automations` merge by `id`, so a
project adds one without hiding the user's. Permission rules and hook groups
concatenate. Rules, hooks, MCP servers and automations carry the file each entry
came from (`Sourced<T>`). Every other key has one provenance for its whole
value.

Some defaults need care:

- **The renderer does not send defaults for a new conversation.** The engine
  resolves permission and workspace from the target project, which may not be
  the open one. Sending the user's values would hide the project's.
- **The agent from a settings file applies only when no mode is given.** The
  pull request fixer starts `code` threads with no agent, and a user's chat
  agent must not take those over.
- **`defaultMode` is applied by the renderer.** A project record always carries
  a mode, so an engine fallback to the file would never be reached.
- **The composer takes a project file's agent and mode only when a project file
  names them**, once per project, on the first snapshot. Applying them on every
  switch would undo a person's pick.
- **An empty branch prefix is a choice.** It is stored as `""`. Only a prefix
  nobody set falls back to `capsule`.

What the engine does by itself in a project (sandbox, and watching, fixing and
merging pull requests) reads `projectPolicy(project)`. For an untrusted folder,
the stricter of the project's and the user's value counts. A terminal's folder
is matched to its project, so a strict sandbox covers it too. Force with lease
always reads the user's setting.

## The key registry

`SETTINGS_SCHEMA` and `EXTENDED_SCHEMA` declare each key once: its scope
(`user` or `both`), its JSON Schema fragment, whether it waits for trust, and
whether it applies live or to the next thread. Validation, provenance, Reset and
the published schema all come from there. `scripts/gen-settings-schema.mjs`
writes `schemas/settings.schema.json`, and `pnpm lint` fails when the two
disagree.

Validation drops the smallest wrong part: an array item, an object property, or
the whole key when its own type is wrong. Unknown keys are warnings and wrong
values are errors. A secret written into a file is ignored, with a warning that
says where secrets live.

## Trust

A project file can describe things that run code: hooks, `` !`cmd` `` spans in
commands, MCP servers and automations. Capsule honours those only after the user
trusts the folder. Trust is per folder, in SQLite (`config.trustedFolders`).
Until then:

- Executable entries are listed as waiting for trust.
- Plain preferences apply, because they cannot run anything.
- `permissions.deny` and `permissions.ask` apply, because they only restrict.
  `permissions.allow` waits.
- `disableAllHooks` applies, and `true` from any file wins. It can only turn
  hooks off.
- Turning an MCP server off applies. Turning one on waits.
- `defaultPermission` applies only where it is stricter than the value beneath
  it (`holdLooserPermissions`), and a project profile's `permission` is held to
  the same value. What was asked for is listed as a pending `permission`.

### Git

`.git/config` and `.git/hooks` can start programs from commands as plain as `git status`.
`packages/filesystem/src/git-trust.ts` reads them first, and every place that starts Git, or `gh`,
asks it: `git`, `gitExcerpt`, `gitWaiting`, `runAsync` in `github.ts`, and the direct reads in
`file-index.ts` and `ignored.ts`. A new one must ask too.

- Only the `local` and `worktree` scopes count. The four hooks Git LFS writes are recognised line
  by line, because all they do is start the person's own `git lfs`.
- Each program has a yes of its own, kept in the same store under the Git directory, which linked
  worktrees share. Its key is a digest of the setting, the value, and the contents of every file the
  command names. `core.hooksPath` has one more key for each hook in its folder, and
  its line in the list names the hooks that wait. So a new or changed
  program asks again, an edited script or hook does too, and removing one asks nothing. A file that only the script itself
  names is not compared.
- `trustProject` gets the ids of the programs the person saw and allows only those. An id is good for
  one run of Capsule, because a key is a digest of text that can hold a password and a paired device
  can read the list. The notice keeps its list open while a Git program waits,
  so the names are on screen before the yes. Without ids, as from the command palette, no Git program
  is allowed.
- Revoking takes back every program in the folder, whether or not it is still there.
- Repositories inside another are found in its index and checked the same way.
- Settings that cannot be read hold Git back. Nothing is remembered, so the next command asks again.
- An agent's own Git is read in `packages/core/src/agent-git.ts`, for each request and each step Claude
  announces (`standingRule`). It checks the folder the command starts in and each one it may reach by `cd`
  or `git -C`; a folder that is missing or cannot be told counts as held. Such a request carries `runsHeldGit`, so allow
  rules, a hook's yes, Auto and Full cannot answer it, while a deny rule or a hook can still refuse. It is
  allowed once only, on both routes. Codex does not report a command it runs inside its sandbox, and an
  agent under Full may report none, so nothing is checked there.
- The reads that find this out (`rev-parse`, `config --list`, and `ls-files` with
  `core.fsmonitor=false`) start nothing themselves.
- A change is noticed by the time and size of the files, so a warm check starts no process.

Some keys are never read from a project file, trusted or not. The registry's
`scope` covers whole keys such as `commandSources`, `plugins`, `themeOverrides`
and `personalInstructions`. The last would otherwise let a project send a file
from your computer to every agent. `project-policy.ts` strips the user-only
parts of shared keys: `statusLine.command`, hooks of type `http`, and an MCP
server's `command` and `env`. A project can therefore declare MCP servers only
by URL.

The actions in a repository's `capsule.json` are gated where they run
(`runProjectAction`), not where a worktree is created. In an untrusted folder
the worktree is still made, and the skipped setup action is logged. An action
the person edited on this machine is their own and needs no trust.

## Reload and broken files

`watcher.ts` re-reads after 150 ms of quiet. These choices are deliberate:

- **A missing path is polled once a second, not watched through its parent.**
  On macOS a folder watch streams the whole tree beneath it, and a project
  root's tree holds its dependencies.
- **The poll does not use `fs.watchFile`.** On a busy machine that can mistake a
  folder made just after launch for one that was always there.
- **Each watch re-reads once, a second after it starts.** A new `fs.watch`
  reports nothing until the system has set it up.
- **A watch whose path was replaced is attached again**, which follows editors
  that save by rename.
- **Listeners hear only changes found on disk.** The engine saves the file
  inside a SQLite transaction. A synchronous event from that write would publish
  before the transaction committed.

The engine emits `settings-updated` when user-level settings change and
`config-updated` for every change. The renderer re-reads the snapshot and the
diagnostics together, and main reapplies desktop settings, so a hand edit
behaves like a change on the Settings screen. A `--remote` reach given at launch
survives that.

A file that fails to parse keeps its last good value, stored under
`<userData>/state/config-last-good/`, so it still loads after a restart. An
entry that fails validation is skipped on its own. The renderer announces a
broken file once per mistake.

## Commands

**Capsule expands its own commands.** An agent's own command system differs by
harness and route. Expanding in the engine gives one behaviour however a message
arrives, and the agent receives only prompt text.

**Catalog.** `commandFolders` lists the folders in precedence order: the
project's, the user's, plugins', then the other tools' folders that
`commandSources` turns on. The first file of a name wins, and each shadowed file
is a warning. A Codex prompt counts `$1` as its first argument. `claude-skills`
belongs to skills and is not read here.

**Expansion.** `packages/core/src/commands.ts` owns it, called from
`sendAdmittedMessage`, the one point every message passes. The rules to keep:

- The thread records what was typed, not the expansion, so retry and automatic
  resume expand again.
- `@path` mentions resolve through `realpath` and are refused when they leave
  the conversation's folder. A missing path stays text, because `@team` is more
  often prose than a typo.
- A `` !`cmd` `` span has 10 seconds and 16 KB. It keeps the start of the
  output, which is what a reader of a diff needs. Stop cancels it before
  anything is sent.
- On the first turn a command's `mode`, `workspace` and `profile` apply, from
  any device. A paired device cannot create a worktree conversation itself, but
  it can send a command that the desktop user or the team wrote.
- A command's profile may loosen the conversation's permission only for the
  person at this computer. `AgentMessage.outside` marks a message from a paired
  device or a channel, and the queue keeps that mark. A task an agent made and a
  command from an untrusted project are treated the same.
- `mode` must be an `AgentMode` and is checked when the file is parsed.
- Steering would bypass expansion, so `steerHarness` refuses a command and the
  renderer queues it.
- `capsule:commands:expand`, used by `send: review`, returns shell output, so it
  is a write and desktop only. A paired device sends the command instead.

## Permission rules and hooks

`packages/core/src/request-policy.ts` decides every permission request,
whichever route it came by. `permissionSubject` reads the tool call into rule
terms before the preview is clipped. Deny and allow rules answer at once. An ask
rule, or no rule, goes to hooks and then to the person.

- **A command over 4,096 characters is never matched.** A clipped command could
  match an allow rule that the full one would not.
- **Deny and ask path rules ignore case on macOS and Windows. Allow rules stay
  exact.** On those file systems `.ENV` is `.env`, but widening allow would
  approve paths the rule did not name.
- **A hook may deny a request an ask rule holds, but not allow it.** The ask
  rule is a person saying they want to decide. Among hooks, deny beats ask and
  ask beats allow.
- **Deny and ask rules also read inside groups.** `splitCommand` gives them the
  commands within brackets or after a word such as `then`, and
  `commandReadings` in `shell-words.ts` adds what a wrapper such as `sudo`,
  `env` or `bash -c` would run. Allow rules match each segment as written, never
  one whose quoting is a guess. Several may cover a chain between them, and
  `onlyLooks` lets its `cd` and read-only steps through.
- **Always allow is a desktop-only write.** A paired device approves one
  request. `suggestAllowRules` offers a rule for each command, one exact path, a
  host, or an MCP tool. A command's rule is the words that say what it does and
  ` *`, or the exact command when those words are an option, a wrapper or a
  deletion. It offers nothing when the rules would not cover the whole request. An allow rule for an untrusted project's
  local file is refused, because it would wait there unused.
- **A changed rule also answers waiting requests.** `settleAllowedApprovals`
  skips questions and requests only a person may answer.

`packages/core/src/hooks.ts` owns `HookRunner`. A hook has 30 seconds by default
and 120 at most.

- **A blocked prompt is refused before anything is recorded.** A PromptSubmit
  hook is often there to stop a secret. Keeping the text would put it in
  history, search and every paired device. The composer restores the draft.
- **A queued follow-up that a hook blocks leaves the queue**, or the hook would
  run on the same text every 30 seconds.
- **ToolCall fires once, when the tool has finished**, four observers at a time,
  without delaying the turn.
- **TurnEnd runs once per run, on completed, failed or blocked, never
  cancelled.** Stop is a person overruling the turn.
- **Three hook follow-ups in a row, then the person.** `FollowUpLoopGuard` keeps
  the count in memory.
- **A thread without a folder runs only the user's hooks.**

## Themes and backdrops

`readThemeCatalog` reads the project's folder, the user's, plugins' and then
`BUNDLED_THEMES`. The first theme of an id wins. `buildThemeState` resolves
overrides, contrast warnings and the theme for each appearance. The result rides
in the config snapshot, so there is no separate read. An unknown id falls back
to the built-in theme with a warning.

The renderer applies the stylesheet's tokens, then the palette's, then the
theme's with its overrides (`lib/theme-apply.ts`). Capsule Light and Dark
declare no tokens, so the palette shows as it is. With another theme, the
Accent, Background and Foreground pickers write `themeOverrides`. Fonts,
contrast and translucency always stay in the palette.

- **The backdrop draws inside the conversation column only**, in
  `.conversation-backdrop` at `z-index: -1`. No scene animates.
- **`backdropScrim` keeps text at 4.5:1 over the worst colour, not the
  average.** Text sits on every part of the backdrop. It never goes under the
  person's `dim`.
- **Images use a scoped scheme, not data URLs.** A data URL would be cloned into
  every snapshot and sent to every paired device.
  `capsule-backdrop://image/<token>` serves only tokens main handed out. The
  token hashes the real path, size and time, so a replaced image is never stale.
- **`BackdropImages.check` accepts a PNG, JPEG, WebP or GIF of 8 MB or less**,
  inside the settings folder or the theme's own folder after `realpath`.
- **A failed image draws nothing**, and Diagnostics names it. A paired browser
  draws no image.
- **Share strings never carry image paths.** An imported theme whose id is taken
  gets a new one, so it cannot overwrite an edited file.

## Key bindings

`KEY_COMMANDS` in `packages/shared/src/keymap-defaults.ts` is the default
keymap, the Shortcuts list and the dispatch table. `menuOwnedKeys` lists what
the menu takes. A test checks that no two defaults share a sequence and none
starts with a menu key.

The renderer matches with two matchers (`lib/use-keymap.ts`). The second leaves
out `global` bindings, for a key pressed in a text field without ⌘ or Control.
Contexts come from `data-keymap-context`. An element with `data-keymap-capture`
receives every key itself. A command the workspace does not own goes out as
`KEY_COMMAND_EVENT`.

- `chordKey` reads the physical key while Option is held, because macOS types a
  composed character (⌥M is `µ`).
- A menu key cannot start a sequence, because the menu sees it first.
- Every default is global. Contexts are for a person's own bindings.
- `command:<name>` inserts the command. It does not send it.
- Edits are `bind`, `unbind` and `reset`. A single "set to null" could not tell
  the last two apart. `unbind` writes `null` only when a default would still
  hold the keys.

## MCP servers

`mcpServers` merges by name. An entry with neither `command` nor `url` is a
patch: it changes `enabled` or `projects` on the server beneath it. A project
switch writes a patch because a copy would fork the definition, and later edits
to the user's server would stop applying there.

`mcpServerStatus` decides whether a server reaches a conversation. It looks at
the name, `enabled`, the `projects` globs, the profile's `mcp` list, and whether
every `${env:NAME}` in `env` and `headers` is set. A missing variable holds the
server back, because an empty token would fail later and less clearly.
Variables expand at spawn.

`mcpOffer` in the engine gives Capsule's own servers first, then the configured
ones. A configured server never takes the name of one of Capsule's own. Delivery
by transport is in [harness.md](./harness.md#mcp-servers-on-both-routes).

A server that answers 401 can be signed in to from Settings. `McpSignIn` runs the
protocol's OAuth flow through the official SDK: discovery, client registration,
PKCE and a one-use loopback return that checks `state`. Tokens go to the
Keychain adapter. Settings hold only the addresses signed in to. The agent gets
a loopback address with a bearer key of its own, revoked when its session ends,
and Capsule adds the token on the way through. That way one sign-in serves every
agent, none of them holds it, and a renewal reaches a running session. The proxy
refuses browser origins, follows no redirect, and answers a lapsed sign-in as a
JSON-RPC error, since a 401 would send the agent looking for a sign-in page on
loopback. An `Authorization` header in the settings file wins over a sign-in.

Test probes the effective definition in its own process group, with 10 seconds
in all. It changes no file, but it runs a command on this computer, so it is a
write.

## Profiles, styles and standing instructions

A profile bundles an agent with a model and a policy. It lives in `profiles/`
because an agent, in Capsule, is the coding CLI. Its key is `harness`, which
accepts any agent id. A value that names nothing refuses to start.

- What the caller names wins, then the profile, then the project.
- A coding agent always runs in Capsule's `code` mode. The profile's mode and
  effort are set through the agent's own controls. The Gateway has no control
  for either, and the run event says so.
- A profile started from a paired device stays supervised and local.
- Profiles and styles ride in the config snapshot, without profile bodies.

`firstTurnStanding` puts the style, the personal instructions (32 KB at most)
and the profile's body and skills before the first prompt that reaches the
agent. A first turn that failed to start its agent sent nothing, so the next one
carries the block. The `standing.instructions` event records what was sent and
what was not. Neither route reports that an agent compacted its context, so the
block is not sent again.

`style` replaces `outputDetail`. The older key still works.

## Status line

`statusLineParts` in `@capsule/shared` turns `statusLine.items` into text, so
the preview and the real line agree. The items use values the window already
holds.

`statusLine.command` runs in main (`core/status-line.ts`) from facts the window
sends. Main takes the thread, project and folder from its own records and drops
unknown fields, so the window cannot point the command at another folder. Each
thread has one lane, at most one start a second and a 5-second limit. Requests
meanwhile collapse into one.

Running it is a write. A paired device shows the desktop's latest output, which
rides in the snapshot. A failure is recorded only when its reason changes, or a
broken script would add a row every second.

## Automations

`AutomationScheduler` (`core/automations.ts`) ticks every 30 seconds, except in
safe mode. State sits in the SQLite settings table under `automation:`, by
`user:<id>` or `<projectId>:<id>`.

- **Missed runs are counted, never replayed.** An occurrence over two minutes
  old is missed. Two minutes covers the tick and a slow start.
- **One run per automation at a time.** An occurrence during a run is skipped
  and noted, not queued.
- **`continues` reuses the last run's conversation**, which the scheduler keeps
  with the profile and workspace it was set up with (`thread`). A different setup,
  or one that is archived, paused, busy or waiting to send, gets a new one.
- **A run is told when the last one that finished began** (`completedAt`), after its
  message and never after a command, which would read it as arguments. A failed or
  missed run leaves that time as it was, so nothing in between is lost.
- **Repeats count from when Capsule first saw the automation.** Nothing before
  that is missed.
- **An entry absent from the files is treated as paused**, so removing one and
  adding it back does not count the gap.
- **Pausing a team automation writes a full copy to your local file**, because
  the shared file belongs to the team.
- **Templates are added paused.** An unread prompt should not fire at 9:00.
- **Running and editing are desktop-only writes.** The list, schedules and
  missed counts reach paired devices in the snapshot.
- **Unread is the thread's triage mark**, not a field of its own.
- **Run now answers when the thread exists**, not after its first send, which
  can take half a minute.

A run left "running" by a closed app is settled from its record at start.
Migration 140 adds `profile_id` and `automation_id` only where they are missing,
because earlier builds recorded them under numbers that other migrations also
used.

## Plugins

A plugin is a folder with `capsule-plugin.json`. `readPluginFolder` reads it
without running anything, and returns the contents the install screen shows. A
contributed folder that leaves the plugin after `realpath` is an error. The
manager is `core/plugins.ts`.

- **A plugin is a layer.** Its hooks, MCP servers and status line go through
  `mergeLayers` with scope `plugin`, below the user's file, so merging,
  provenance and Diagnostics need no special case.
- **What is installed is what was listed.** `inspect` copies the source to a
  staging folder and reads the copy, and `install` moves that copy. Limits are
  5,000 files, 50 MB and 120 seconds to fetch.
- **Installed plugins hold no links.** A link could point at any file on the
  computer. A development folder is the author's own and is read in place.
- **`git clone` runs with prompts off and the `ext` protocol refused**, through
  `runProgram`, which uses no shell.
- **An option in a shell command becomes an environment reference**, never
  pasted text, so it cannot become shell. Secrets never reach prompt text,
  arguments or a file.
- **Secrets live in the Keychain** (`plugin.<name>.<key>`) and are cached in
  memory, because hook environments and MCP expansion are built synchronously.
- **Plugin hooks may not approve without an opt-in.** Until
  `plugins.<name>.mayApprove`, their allow is read as ask. A first install
  clears one left by an earlier plugin of the same name.
- **A plugin cannot replace a bundled theme or use a name that passes for
  Capsule's or an agent's.** The user's own files may replace a bundled theme.
- **A first install turns the plugin on; an update keeps its state.** An empty
  required option keeps it off.
- **Uninstall removes data and secrets.** Removing a development folder only
  forgets it.
- **Installing and uninstalling write the settings file first**, so one that
  cannot be written leaves the plugin's folders as they were.

Project actions from plugins are not read, and there are no interface
extensions. Plugins stay declarative: none can run code inside Capsule. If
panels are ever added, they need a sandboxed webview with no Node, no preload
and no network, reaching Capsule only through the read channels in
`ipc-scopes.ts`.

`scripts/capsule-plugin.mjs validate <dir>` prints the same checks without the
app. `run-command <dir> <name> --fixture <dir>` prints an expanded prompt
without running its shell spans.

## Migration

The first launch with settings files exports the SQLite `CapsuleSettings` row to
`~/.capsule/settings.json`. It writes only values that differ from the defaults,
records `config.migratedAt` and never runs again. It exports nothing over an
existing file. The old row stays as a backup. Secrets go to the Keychain, never
to a file.

From then on the file is the source of truth for preferences. SQLite keeps
state: windows, drafts, trust and secret references.

## Writing back

- A `user` key goes to the user file. A `both` key goes to the layer picked in
  **Save to**, which returns to You when the project changes.
- **A value equal to the default is removed from the user file**, so the file
  stays a list of real choices. A project file keeps it, because there it still
  overrides a person's own setting.
- **A write is refused while the target file does not parse**, with the line and
  column.
- Saving the user file is the last step of the SQLite transaction. A failed
  write rolls back the derived records and the Keychain changes. The error is
  shown when it is Capsule's own. A Keychain adapter's message is replaced,
  because it can hold a credential.
- **Restore defaults changes only the user file.** Shortcuts has no such button,
  because emptying `keybindings.json` cannot be undone.
- `SettingRow` takes the key it edits, and the search catalog repeats it. A test
  fails when a catalog entry has no row.

## IPC

The channels are in `packages/shared/src/ipc.ts`: `capsule:config:*`,
`capsule:commands:*`, `capsule:themes:*`, `capsule:keybindings:*`,
`capsule:backdrop:*`, `capsule:mcp:*`, `capsule:profiles:*`,
`capsule:statusLine:*`, `capsule:automations:*`, `capsule:plugins:*` and
`capsule:app:restart`.

Only three are reads: `config:getEffective`, `config:getDiagnostics` and
`commands:list`. Everything else is a write, so no paired device can change
configuration. Prefer adding to the snapshot over adding a read channel.

Main checks each write's shape. `config:openFile` takes one of the known kinds
and folders, so the renderer cannot ask main to open an arbitrary path.

## Safe mode

`--safe-mode`, `CAPSULE_SAFE_MODE=1`, or **Restart Without Customizations**
starts Capsule with built-in defaults and Keychain secrets. No customization
loads and the migration does not run. Preference saves are refused, but opening
a file and changing a secret still work, because that is how a broken file gets
fixed. The relaunch is registered on `will-quit`, so choosing to keep working
over running turns cancels it.
