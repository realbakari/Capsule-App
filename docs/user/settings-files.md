# Settings files

Your preferences are plain files that you can edit, version and share. The Settings screen writes the same files. An edit takes effect within a moment, without a restart.

| File | Holds |
| --- | --- |
| `~/.capsule/settings.json` | Your settings, for every project |
| `<project>/.capsule/settings.json` | The team's settings for one project. Commit it. |
| `<project>/.capsule/settings.local.json` | Your own settings for one project. Capsule keeps it out of Git. |

A project's [`capsule.json`](project-file.md) also sets a default workspace. To keep your settings folder elsewhere, start Capsule with the `CAPSULE_CONFIG_DIR` environment variable set to that folder. It can start with `~` for your home folder.

## Format

Files are JSON with comments and trailing commas. Capsule keeps your comments when it changes a value.

```jsonc title="~/.capsule/settings.json"
{
  "$schema": "https://raw.githubusercontent.com/realbakari/Capsule-App/main/schemas/settings.schema.json",
  // Wider conversations on a large screen.
  "transcriptWidth": "wide",
  "commitInstructions": "Use the imperative mood. Keep the subject under 60 characters.",
}
```

The `$schema` line lets your editor complete names and flag wrong values. A file holds only what you changed from the defaults.

## Which value wins

From strongest to weakest:

1. What you choose for one conversation, such as its permissions
2. A choice saved on the project in Capsule, such as its agent
3. `.capsule/settings.local.json`
4. `.capsule/settings.json`
5. `capsule.json`
6. `~/.capsule/settings.json`
7. Capsule's defaults

Some settings combine instead. Permission rules and hooks from every file add up. MCP servers combine by name and automations by id. A project's MCP server replaces yours of the same name.

A project's files change what Capsule sends from the next message, and what a new conversation starts with. Until you trust the project, they can only make permissions and the sandbox stricter than yours. A conversation you start from a pull request or import uses the stricter of the project's permission and yours.

These settings are yours alone, and Capsule ignores them in a project's files: remote access, plugins, command folders of other tools, personal instructions, a status line command, HTTP hooks, `agentOverrides`, and MCP servers that start a local command.

## Trusting a project

Hooks, MCP servers, automations and `allow` rules in a project's files wait until you trust the folder, because they can run code or approve work. These apply without trust: plain preferences, `deny` and `ask` rules, `"disableAllHooks": true`, and turning an MCP server off.

Permissions work the same way. A project can ask for more care than you do at once. A setting or a profile that asks for more freedom, such as **Full**, waits until you trust the folder.

Claude Code also reads files of its own in a repository: `.claude` and
`.mcp.json`. When they hold hooks, `allow` rules, servers, environment values, or
skills and commands that approve tools, Claude starts without that repository's
`.claude` folder and `.mcp.json` until you trust the project. This includes skills
in its subfolders, and plugins inside a skills folder. `CLAUDE.md` and
the `deny` and `ask` rules still apply. Trusting a folder in Capsule does not trust
it in Claude Code's own terminal, which asks for itself. In a worktree whose branch changes these
files, Claude uses the project's own. This covers the Claude that Capsule starts on
this computer. Claude through the Gateway reads the repository's files as usual.

Antigravity also starts programs that a repository names: hooks, MCP servers and
scripts in `.agents`, and those of plugins inside it. It has no way to leave them
out, so Antigravity does not start in the project until you trust it. In a
worktree whose branch adds or changes such a program, it does not start either. To
use it there, open the worktree's folder as a project, look at the list and trust
it. Rules and skills never wait. This covers the Antigravity that Capsule starts
on this computer. Capsule does not see what Antigravity itself writes in `.agents`
of a project you trust, and it can start that the next time.

A repository has Git settings of its own, and some of them start a program: a hook, a filter, a file watcher or a sign-in helper, for example. Even reading the status of a folder can start one. When a project's own Git settings name a program, Capsule does not run Git there until you trust the project. Review, branches and restore points wait, and so does the list of files to mention. Your yes covers the programs in the list you saw. When one is added or changed, or the script or hook it starts is edited, Capsule asks again about that one. A repository inside the project, such as a submodule, is asked about too. Git settings you made for your whole computer need no question, and that includes Git LFS.

An agent on this computer waits too. When it asks to run Git there, the question comes to you with the name of the program, even if a rule or hook would allow it. Claude Code is asked about each Git command, including those it would run without asking. This includes **Full**, and your answer counts for that one command. Trust the project to stop the questions. Capsule cannot stop what it is not shown: Codex runs some Git commands inside its own sandbox without telling Capsule, other agents may do the same, and a script or test can run Git by itself.

A card above the conversation asks when something is waiting. It names each item and its file, and **Show all** opens a long list. Choose **Trust this project** only after you read the list. You can revoke trust in **Settings → Diagnostics** or the command palette. Capsule remembers trust per folder on this computer.

## In the Settings screen

- A label beside a setting names the file that sets it. Click it to open the file. The arrow removes the setting from that file.
- **Save to** chooses between your file, the project's shared file and your own file for the project. It appears when a project is open.
- Type `@modified` in the settings search to list every setting that a file sets.
- **Restore defaults**, in a section's **···** menu, removes that section's settings from your file.

Paired devices can read settings but not change them.

## Permission rules

A rule answers an agent's request before it reaches you. **Settings → Agents → Permission rules** lists, adds and removes them.

```jsonc title=".capsule/settings.json"
{
  "permissions": {
    "allow": ["execute(pnpm test *)", "fetch(domain:github.com)"],
    "ask": ["execute(git push *)"],
    "deny": ["edit(**/.env*)", "read(~/.ssh/**)"]
  }
}
```

With these, the agent runs your tests and reads GitHub without asking, asks before
every push, and can neither change an `.env` file nor read your SSH keys.

| Rule | Covers |
| --- | --- |
| `execute(pnpm test *)` | A command. A final ` *` also covers the command alone. |
| `edit(src/**)`, `read(~/.ssh/**)` | Paths. Also `delete`, `move` and `search`. Relative paths start at the project folder. `**` crosses folders. |
| `fetch(domain:github.com)`, `fetch(domain:*.example.com)` | A host, or its subdomains |
| `mcp(browser:navigate)`, `mcp(browser:*)` | A tool on an MCP server |
| `edit` | Every request of that kind |

- `deny` wins over `ask`, and `ask` wins over `allow`.
- An `allow` rule must match every path. In a command joined with `&&`, `|` or `;`, each part needs an `allow` rule, except steps that only move around the project or show its files, such as `cd web` or `tail -20`. A command that writes to a file or substitutes another command never matches.
- An `allow` rule with a command pattern needs the command itself. Some agents send only a title for it, which can be shortened. Then you are asked, even if a rule seems to match, and `deny` and `ask` rules still apply.
- One match is enough for `deny` and `ask`, also for a command in brackets, after a word such as `then`, or started by another command, such as `sudo`, `env` or `bash -c`. On a Mac, they ignore the case of a path.
- Requests to leave the agent's sandbox, and requests that do not say what they change, reach you unless a `deny` rule answers them.
- **Claude Code on this computer** has every step held against your `deny` and `ask` rules, in every mode. Two things pass them by: a file you attach yourself with `@`, and a command written into one of Claude's own skills or commands.
- **Other agents** reach a rule only when they ask. One in a mode that never asks reaches none.

| Rule | Matches | Does not match |
| --- | --- | --- |
| `execute(git push *)` | `git push`, `cd web && git push`, `git -C web push` | `git pull` |
| `execute(npm run *)` | `npm run build` | `npm install`, `pnpm run build` |
| `edit(src/**)` | `src/app.ts`, `src/a/b.ts` | `test/app.ts` |
| `fetch(domain:example.com)` | `https://example.com/a` | `https://docs.example.com` |

A rule compares words. It does not know what a command does. Before you allow one, ask
whether you could take it back if it went wrong once. `git status *` is safe to allow.

One mistake is caught for you: an `allow` rule with `*` never answers for the form of a
Git or `find` command that loses work, such as `git push --force`, `git checkout .` or
`find . -delete`. You are asked, unless the rule names that form or is the exact
command.

Settings warns about an allow rule that covers far more than one task, such as `execute(bash *)`, which allows every command.

You can also save a rule from an approval. Open **More options** on the card and check the pattern, then choose **Always allow in this project** or **Always allow in every project**. A project rule needs a trusted project. **Allow for this conversation** saves nothing: it lasts until Capsule quits or you change the approval setting. Two commands joined with `&&` save one rule each. Where a shorter rule would allow far more than you see, such as for `rm`, `git checkout` or `python3 -c`, the rule is that exact command. A saved rule also answers requests that are already waiting.

## MCP servers

Add a server once, and Capsule gives it to agents that it starts on this computer. **Settings → Tools (MCP)** lists your servers.

To add one without writing a file, choose **Add server** there. Give it a name, then the command that starts it or its web address. If the address needs a token, enter the name of the environment variable that holds it. Capsule saves the name, never the token. **Remove** takes a server out of your file.

If a server wants you to sign in, choose **Test**, then **Sign in**. Its page opens in your browser. One sign-in covers every agent that Capsule starts on this computer. Capsule keeps it with its other secrets and adds it to each request, so no agent sees it. **Sign out**, or removing the server, forgets it here. To end it at the service as well, remove Capsule in your account there. Some services do not let apps sign in by themselves. For those, create a token there and add it under `headers`.

To write one by hand, use this form:

```jsonc
{
  "mcpServers": {
    "docs": {
      "command": "npx",
      "args": ["-y", "docs-mcp-server"],
      "env": { "DOCS_TOKEN": "${env:DOCS_TOKEN}" }
    },
    "tracker": {
      "url": "https://mcp.example.com/mcp",
      "headers": { "Authorization": "Bearer ${env:TRACKER_TOKEN}" },
      "projects": ["~/work/**"]
    }
  }
}
```

| Key | Meaning |
| --- | --- |
| `command`, `args`, `env` | A local command that the agent starts |
| `url`, `headers` | An HTTP server |
| `cwd` | The folder a local command starts in. Codex, and Claude Code on a Mac, use it. Other agents choose their own. |
| `projects` | The folders whose conversations get the server. Leave it out for all. |
| `enabled` | `false` turns the server off |

`${env:NAME}` reads a variable from Capsule's environment, so the token stays out of the file. An app you open from the Dock does not see what your shell exports. On a Mac, run `launchctl setenv NAME value` and start Capsule again. That lasts until you restart the computer. If the variable is not set, the server waits and Settings names it.

**Test** starts or reaches the server and lists its tools. With a project open, the switch changes that project only. **Turn off everywhere** changes your own file. Changes apply to conversations you start afterwards.

| Conversation | Local command | HTTP |
| --- | --- | --- |
| Claude Code and Codex on this computer | Yes | Yes |
| Other agents on this computer | Yes | If the agent supports it |
| Muse, or any agent on a Gateway | No | No |

An agent also keeps its own servers. A Gateway uses the tools set up on the Gateway.

If an agent will not start because of a server, the turn says so. Turn servers off, or update the agent, then send again.

## Status line

A line under the message box shows what you choose in **Settings → Appearance → Status line**.

```jsonc
{ "statusLine": { "items": ["branch", "changes", "context", "limits"] } }
```

`items` can be `branch`, `changes`, `context`, `limits`, `pr`, `model`, `harness`, `run` and `cost`. Capsule leaves out an item that has no value.

To write your own line, name a command:

```jsonc
{ "statusLine": { "command": "~/.capsule/statusline.sh", "refreshInterval": 10 } }
```

- The command gets JSON on standard input: `thread_id`, `project_dir`, `cwd`, `harness`, `route`, `model`, `context_percent`, `rate_limits`, `pr`, `run_status`, `branch`, `changes` and `cost`. A missing value is `null`.
- It prints up to two lines and has five seconds. Colors, bold, dim, italic and underline work.
- It runs when the conversation or its files change, at most once a second, and every `refreshInterval` seconds if you set one.
- Only your own file or a [plugin](./plugins.md) can set a command. If it fails, **Settings → Diagnostics** shows why.

## Response style and personal instructions

`style` is `concise`, `standard`, `explanatory`, or the name of a Markdown file in your `styles` folder with a `name` and `description`. `personalInstructions` names a Markdown file of your own standing instructions.

Capsule sends both before your first message, and again when the conversation moves to a new agent session. They are advice that the agent reads, not rules that Capsule enforces. If the agent compacts its context, Capsule does not send them again. A [profile](./profiles.md) can choose its own style.

Set `visualReplies` to `false` to stop asking agents for charts, diagrams and mockups.

Set `builtInGuides` to `false` to stop telling agents about the guides that come with Capsule, and to hide design notes in Review.

## When a file has a mistake

Capsule names the file, line and column, and keeps using the last version that worked. It does not write to a broken file. Choose **Open file** and fix it. A single wrong value is skipped, and the rest of the file applies.

Capsule ignores a password or token written directly as a setting. It keeps its own secrets in the Keychain. A server's `env` and `headers` should use `${env:NAME}`.

## Start without customizations

If a customization stops Capsule from working, choose **Restart Without Customizations** from the Capsule menu, or the File menu on Windows. You can also start Capsule with `--safe-mode`. It then reads no settings files and cannot change them. Fix the file in an editor, and choose **Restart normally**.
