# Commands

A command is a Markdown file whose text becomes your message. Save
`review-pr.md` in a commands folder, type `/review-pr 123`, and Capsule sends
the file's text with `123` filled in. Commands work with every agent, and from a
paired device that can send messages.

## Where commands live

| Folder | Who it is for |
| --- | --- |
| `<project>/.capsule/commands/` | Everyone who works on the project. Commit it with the project. |
| `~/.capsule/commands/` | You, in every project. |

A file in a subfolder gets the folder's name in front: `git/commit.md` is
`/git:commit`. Names use lowercase letters, digits, `-` and `_`.

**Settings > Skills & commands** lists the commands Capsule found and any
problem with their files. A saved edit takes effect at once.

## Write a command

```markdown title=".capsule/commands/review-pr.md"
---
description: Review a pull request
argument-hint: <number> [focus]
arguments: [number, focus]
---
Review pull request #$number. Pay most attention to $focus.

The diff:
!`gh pr diff $number`

Our review checklist is in @docs/review.md.
```

Type `/review-pr 123 security`, and the agent receives “Review pull request #123. Pay
most attention to security.”, the diff itself and your checklist.

The block between the `---` lines is optional.

| Key | What it does |
| --- | --- |
| `description` | Text beside the command in the `/` menu. |
| `argument-hint` | What to type after the name. |
| `arguments` | Names for the arguments, so the text can say `$number` instead of `$0`. |
| `send` | `auto` (the default) sends the text. `review` puts it in the message box first, except from a paired device, which always sends. |
| `mode` | The mode of a conversation that starts with this command, such as `plan`. |
| `workspace` | `local` or `worktree`, for a conversation that starts with this command. |
| `profile` | Recorded with the turn. |

## Arguments

| In the text | Becomes |
| --- | --- |
| `$ARGUMENTS` | Everything you typed after the name. |
| `$0`, `$1` and so on | One argument each. Quotes group words, as in `/fix "the login page"`. |
| `$number` | The argument in that position of `arguments`. |
| `${CAPSULE_PROJECT_DIR}` | The conversation's folder. |

If the text uses none of these, Capsule adds what you typed on a last line that
starts with `ARGUMENTS:`.

An amount such as `$20` stays as it is. To write any other dollar sign, put a
backslash before it, as in `\$1`.

## Shell output

Capsule replaces `` !`command` `` with what that command prints. The command
runs on the desktop, in the conversation's folder, before the agent sees
anything, even when you send it from a paired device.

- It stops after 10 seconds and keeps up to 16 KB of output.
- If it fails, its output is kept with `(exit N)` after it.
- Arguments inside it are quoted, so they cannot start another command.

A project's commands come from whoever wrote the project. Their shell lines do
not run until you trust the project folder. Until then, each becomes
`(not run: trust this project to run shell in commands)`. Your own commands
always run.

## Files

`@path` attaches a file from the conversation's folder. A path that leads
outside it is not attached. A message holds up to eight files.

## More examples

### A review your whole team can run

```markdown title=".capsule/commands/review.md"
---
description: Look for real problems in this branch
mode: plan
---
Review what this branch changes compared with main:
!`git diff main...HEAD`

List only real problems, the worst first. Give the file, the line and what
would go wrong for the person using the app. If there are none, say so.
```

### Release notes from the commits

```markdown title="~/.capsule/commands/notes.md"
---
description: Release notes since a version
argument-hint: <tag>
---
Write release notes for the people who use the app. Group them as New, Better
and Fixed, and leave out what they would never notice.

!`git log --oneline $0..HEAD`
```

## Commands with the same name

A project command wins over yours, yours wins over one from another tool's
folder, and all of them win over the agent's own command.

## Use other tools' commands

**Other tools' folders** in **Settings > Skills & commands** can also read:

- Claude Code commands, from `~/.claude/commands` and each project's
  `.claude/commands`.
- Codex prompts, from `~/.codex/prompts`, where `$1` is the first argument.

## When a command fails

**Turn details** on a failed turn names the command's file and what went wrong.
A command sent during a turn waits in the queue, even when follow-ups join the
running turn.
