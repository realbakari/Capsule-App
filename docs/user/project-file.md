# capsule.json

Put `capsule.json` at the root of a project to give everyone who opens it the same actions, prompts, icon and default workspace.

```json title="capsule.json"
{
  "iconPath": "assets/logo.svg",
  "defaultWorkspaceMode": "worktree",
  "actions": [
    { "name": "Setup", "command": "pnpm install", "runOnWorktreeCreate": true },
    { "name": "Dev server", "command": "pnpm dev", "previewUrl": "localhost:5173" },
    { "name": "Check", "command": "pnpm typecheck && pnpm lint", "check": true }
  ],
  "prompts": [
    {
      "name": "Review",
      "description": "Review one file",
      "prompt": "Review {{file}} for {{focus:bugs|performance|readability}} and list what you would change."
    }
  ]
}
```

Shared actions are commands that someone else wrote, so Capsule runs them only after you [trust the project](settings-files.md#trusting-a-project). Everything else works without trust.

## Fields

| Field | Meaning |
| --- | --- |
| `iconPath` | An image inside the project to use as its icon |
| `defaultWorkspaceMode` | `"local"` to work in the project folder, or `"worktree"` for a separate checkout |
| `actions` | Commands to run from **Details**, up to 50 |
| `prompts` | Saved prompts for the `/` menu, up to 50 |

### Actions

| Field | Meaning |
| --- | --- |
| `name` | Required. What it is called. |
| `command` | Required. What it runs, from the project root. |
| `previewUrl` | Opens in Capsule's browser when the action runs |
| `openPreview` | `false` keeps the preview from opening by itself |
| `runOnWorktreeCreate` | Runs once when a conversation gets its own worktree |
| `waitBeforeFirstTurn` | With `runOnWorktreeCreate`, holds the first message until the action finishes |
| `check` | Makes this the project's check, which `@diagnostics` runs |

### Preparing a worktree

A new worktree has only the files that Git tracks. To bring files that Git ignores, such as `.env.local`, name them in a `.worktreeinclude` file at the top of the repository. It is written like `.gitignore`:

```text title=".worktreeinclude"
.env.local
config/*.local.json
```

Capsule copies each one into a new worktree if Git ignores it there too, so it cannot end up in a commit. A file that is already there stays, and links are not copied.

A pull request whose branch is not in this repository, such as one from a fork, gets none of these files. Its setup actions do not start by themselves either, and Git runs no hook as it makes the worktree. Read the change first, then run the action yourself.

For anything more, run an action. These variables name the two folders:

| Variable | Folder |
| --- | --- |
| `CAPSULE_PROJECT_DIR` | The project folder you added to Capsule |
| `CAPSULE_WORKTREE_DIR` | The conversation's worktree. Not set when it works in the project folder. |

This installs packages before the agent starts:

```json
{
  "name": "Setup",
  "command": "pnpm install",
  "runOnWorktreeCreate": true,
  "waitBeforeFirstTurn": true
}
```

If the action fails, Capsule does not send your message. It asks whether to run the action again or continue without it.

### Prompts

| Field | Meaning |
| --- | --- |
| `name` | Required. Type `/` and the name to find it. |
| `prompt` | Required. `{{name}}` is a blank to fill in, and `{{name:one\|two}}` is a choice. |
| `description` | A short line in the `/` menu |

A prompt with blanks opens a form. The result goes in the message box for you to read and send.

## Which value wins

- **Workspace.** The conversation's choice wins, then the project's setting in Capsule, then `capsule.json`, then your settings.
- **Icon.** A picture you chose wins over `iconPath`.
- **Actions.** Your own action replaces a shared one of the same name, on this computer only. To change a shared action for everyone, edit the file.
- **Prompts.** A project prompt hides your own prompt of the same name.

## When it is wrong

If the file cannot be read, the project screen shows the error and Capsule ignores the whole file. An action or prompt without a required field is skipped alone. The file must be a regular file of up to 256 KiB, and links that leave the project are refused.
