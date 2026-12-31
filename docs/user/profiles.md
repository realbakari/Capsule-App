# Profiles

A profile starts a conversation with an agent, a model, permissions, a workspace and instructions in one pick. For example, "Reviewer" might be Codex at high effort with **Ask** permissions.

## Start from a profile

- In the message box's agent menu, choose **…** (**All agents**). Profiles are listed first.
- In the command palette (`⌘K`), choose **New conversation with** the profile.
- In **Settings → Agents → Profiles**, choose **Start**.
- Bind a key to `profile:reviewer` in `keybindings.json`, or add `profile: reviewer` to a [command](commands.md).

A paired device with conversation control can also start one. It always uses **Ask** permissions and the project's own folder, whatever the profile says.

A command that names a profile can give a conversation more freedom only when you send it on this computer. From a paired device, from a channel, in a task an agent made, or from a project you have not trusted, it can only make permissions stricter.

## Write a profile

Put a Markdown file in `~/.capsule/profiles/`, or in a project's `.capsule/profiles/` to share it. A project's profile wins over yours of the same name. **New profile** in Settings writes one from a template, and **Duplicate** copies one.

```markdown title="~/.capsule/profiles/reviewer.md"
---
name: Reviewer
description: Reads before it writes, risks first
harness: codex
model: gpt-5.5
effort: high
permission: strict
mode: plan
workspace: worktree
style: concise
skills: [security-review]
mcp: [docs]
color: "#4A7A5C"
---
Lead with risks, then style.
```

| Key | What it does |
| --- | --- |
| `name`, `description` | How the profile is listed. |
| `harness` | The agent, such as `codex` or `claude`. |
| `model` | A model the agent reports. |
| `effort` | The agent's own effort value, such as `high`. |
| `permission` | `strict` (**Ask**), `default` (**Auto**) or `approve-all` (**Full**). |
| `mode` | A mode the agent has, such as `plan`. |
| `workspace` | `local` or `worktree`. |
| `style` | A [response style](./settings-files.md#response-style-and-personal-instructions), instead of your default. |
| `skills` | Installed skills whose instructions join the first message. |
| `mcp` | Only these [MCP servers](./settings-files.md#mcp-servers). Leave it out for every enabled server. `[]` gives none. |
| `color` | The dot beside the profile's name. |

A profile can be much smaller. This one only makes quick questions cheap and safe:

```markdown title="~/.capsule/profiles/quick-question.md"
---
name: Quick question
harness: claude
effort: low
permission: strict
---
Answer in a few sentences. Don’t change any files.
```

Capsule sends the text below the frontmatter once, before your first message. The agent reads it as advice. Capsule does not enforce it.

## Limits

- `effort`, `mode` and `mcp` do not apply to conversations that run through a Gateway. The turn's activity says so.
- If the agent is not installed, Capsule offers to set it up.
- **Settings** names the line of any mistake in a profile. The rest of the file still applies.
