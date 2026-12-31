# Hooks

A hook is a command that Capsule runs when you send a prompt, when an agent
asks permission, when a tool finishes or when a turn ends. The same hook works
with every agent, on this computer or through a Gateway, and for messages from
a paired device.

Add hooks under `"hooks"` in a [settings file](./settings-files.md). **Open user
settings** in the command palette opens yours.

```jsonc title="~/.capsule/settings.json"
{
  "hooks": {
    "PromptSubmit": [{
      "hooks": [{
        "type": "command",
        "command": "sh ~/.capsule/hooks/no-secrets.sh"
      }]
    }],
    "TurnEnd": [{
      "hooks": [{ "type": "command", "command": "pnpm format", "timeout": 60 }]
    }]
  }
}
```

## Events

| Event | When | What a hook can do |
| --- | --- | --- |
| `PromptSubmit` | Before Capsule sends your message | Block it, or add context the agent receives with it |
| `PermissionRequest` | An agent asks to run, edit or fetch something, and no permission rule answered | Allow it, deny it, or ask you with a reason. Some requests [only you can allow](./settings-files.md#permission-rules) |
| `ToolCall` | A tool the agent ran has finished | Observe it. A hook cannot stop a tool the agent already ran |
| `TurnEnd` | A turn completes, fails or is blocked | Queue a follow-up message |

`TurnEnd` does not run when you stop a turn.

To stop a tool before it runs, use a `PermissionRequest` hook or a
[permission rule](./settings-files.md#permission-rules). That works only when
the agent asks first, which depends on its permission mode. Claude Code on this
computer is the exception: it checks every step against your `deny` and `ask` rules.

## What a hook receives

A command hook gets one line of JSON on standard input and runs in the
conversation's folder, with `CAPSULE_PROJECT_DIR` set to the project folder.

```json
{
  "event": "PermissionRequest",
  "thread_id": "sess_…",
  "project_dir": "/Users/you/code/app",
  "cwd": "/Users/you/code/app",
  "harness": "codex",
  "route": "direct",
  "permission": {
    "kind": "execute",
    "title": "Run tests",
    "command": "pnpm test",
    "paths": []
  }
}
```

Each event adds its own field: `prompt` for `PromptSubmit`, `permission` for
`PermissionRequest`, `tool` (`kind`, `title`, `status`, `input`) for
`ToolCall`, and `run` (`status`, `result_excerpt`) for `TurnEnd`. `model` is
present when the conversation picked one.

## What a hook answers

- **Exit 0.** If standard output is JSON, Capsule reads it. Anything else is
  ignored.
- **Exit 2.** Blocks a prompt or denies a permission request. Standard error
  is the reason. For `ToolCall` and `TurnEnd` it is only logged.
- **Any other exit.** A failed hook. Capsule logs it and carries on.

The JSON a hook may print:

| Field | Event | Meaning |
| --- | --- | --- |
| `"decision": "block"`, `"reason"` | `PromptSubmit` | Do not send the message |
| `"additionalContext": "…"` | `PromptSubmit` | Text the agent receives after your message |
| `"decision": "allow"`, `"deny"` or `"ask"`, `"reason"` | `PermissionRequest` | Answer the request, or leave it to you |
| `"followUp": "…"` | `TurnEnd` | A message Capsule queues for the next turn |

`permissionDecision` is accepted in place of `decision` for
`PermissionRequest`.

A hook has 30 seconds unless it sets `"timeout"` in seconds, up to 120.
`ToolCall` hooks never hold up the turn: they run alongside it, a few at a
time.

## How answers combine

Several hooks can run for one event, at the same time.

- **`PromptSubmit`.** One block is enough. Otherwise Capsule adds every hook's
  context. A blocked message is not sent. It goes back into the message box,
  with **Blocked by hook:** and the reason.
- **`PermissionRequest`.** Permission rules answer first, so a hook sees only
  requests that no rule allowed or denied. Deny wins over ask, and ask wins over
  allow. A hook can deny a request that an `ask` rule matches, but not allow it.
  The approval card shows the reason.
- **`TurnEnd`.** Capsule queues at most three hook follow-ups in a row, until you
  send a message yourself.

## Matchers

For `ToolCall` and `PermissionRequest`, a group can have a `"matcher"` that
picks which tools it runs for. It is tested against the tool's kind
(`execute`, `edit`, `read`, `fetch` and so on) and its title.

- Names separated by `|`, such as `"edit|delete"`, match a kind or title
  exactly, ignoring case.
- Anything else is a regular expression, such as `"^Run "`.
- No matcher, or `"*"`, matches every tool.

| Matcher | Runs for | Not for |
| --- | --- | --- |
| `"execute"` | Every command | Edits and reads |
| `"edit\|delete"` | Changing or deleting a file | Commands that do the same, such as `rm` |
| `"^Run "` | Steps whose title starts with “Run” | A step called “Tests” |

A pattern with a mistake in it matches nothing, and **Problems** in **Settings →
Diagnostics** names it.

## HTTP hooks

A hook can POST its JSON to a URL instead, and answer with the same JSON:

```jsonc
{
  "type": "http",
  "url": "http://127.0.0.1:8787/hook",
  "headers": { "authorization": "Bearer …" }
}
```

HTTP hooks are yours alone: Capsule ignores them in a project's files.

## Projects, trust and turning hooks off

Hooks in a project's `.capsule/settings.json` run only after you
[trust the project](./settings-files.md#trusting-a-project).

`"disableAllHooks": true` in any settings file turns every hook off,
including yours, and a project file can set it without being trusted. Safe
mode runs no hooks.

**Settings → Diagnostics → Customization** lists each hook. **Recent runs** shows
exit codes and what each run printed on standard error.

## When a hook does not run

1. Look in **Recent runs**. If the hook is there, it ran, and its exit code and errors
   are beside it.
2. If it is not, look under **Problems** for a mistake in the file, and under
   **Trust** if it belongs to a project.
3. Take the matcher out for a moment. If the hook runs now, the matcher was wrong.
4. Try the script by itself. It should print what you expect:

```sh
echo '{"event":"PermissionRequest","permission":{"kind":"execute","command":"rm -rf build"}}' | sh ~/.capsule/hooks/approval-gate.sh
```

## Examples

### Block a prompt that holds a secret

```sh title="~/.capsule/hooks/no-secrets.sh"
#!/bin/sh
input=$(cat)
if printf '%s' "$input" | grep -Eq '(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)'; then
  echo "This prompt holds what looks like a secret. Remove it and send again." >&2
  exit 2
fi
exit 0
```

```jsonc
"PromptSubmit": [{
  "hooks": [{
    "type": "command",
    "command": "sh ~/.capsule/hooks/no-secrets.sh"
  }]
}]
```

### Format the code after every turn

```jsonc
"TurnEnd": [{
  "hooks": [{ "type": "command", "command": "pnpm format", "timeout": 60 }]
}]
```

Put it in the project's `.capsule/settings.json` to share it with the team.

### Tell me when a turn ends

On macOS:

```jsonc
"TurnEnd": [{
  "hooks": [{
    "type": "command",
    "command": "osascript -e 'display notification \"A turn finished\"'"
  }]
}]
```

### Ask before a recursive delete or a force push

This hook makes sure that you decide when an agent asks to delete recursively
or force-push, even if another hook would allow it.

```sh title="~/.capsule/hooks/approval-gate.sh"
#!/bin/sh
# Ask before recursive deletes and force pushes. Allows nothing by itself.
request=$(cat | tr -d '\n')
if printf '%s' "$request" | grep -Eq '"command":"[^"]*(rm +(-[A-Za-z]+ +)*(-[A-Za-z]*[rR]|--recursive)|git +push[^"]* (--force|-f)( |"))'; then
  echo '{"decision": "ask", "reason": "This deletes recursively or force-pushes. Check it before it runs."}'
fi
exit 0
```

```jsonc
"PermissionRequest": [{
  "matcher": "execute",
  "hooks": [{
    "type": "command",
    "command": "sh ~/.capsule/hooks/approval-gate.sh"
  }]
}]
```

Rules answer before hooks, so an allow rule such as `execute(git push *)`
approves a force push before this hook sees it. Keep your allow rules narrow.
