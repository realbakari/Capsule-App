# How Capsule works

Capsule does not have a model of its own. It runs coding agents that you install
and sign in to, and gives them one place to work in, one way to ask you and one
way to show what they changed.

## The words to know

| Word | Meaning |
| --- | --- |
| **Agent** | A coding tool such as Claude Code or Codex. It uses your account with its provider. |
| **Project** | A folder on your computer. |
| **Conversation** | One piece of work in a project, with one agent at a time. |
| **Turn** | Your message and everything the agent does until it stops. |
| **Worktree** | A separate copy of a Git project on its own branch, so agents don't edit the same files. |
| **Checkpoint** | The state of the files after a turn, which you can go back to. |

You meet these later:

| Word | Meaning |
| --- | --- |
| **Skill** | Instructions for one kind of work, which an agent opens when it needs them. [Skills](skills.md) |
| **Goal** | Something that must be true before the agent stops by itself. [Set a goal](during-a-turn.md#set-a-goal) |
| **Profile** | An agent, a model and permissions, saved under one name. [Profiles](profiles.md) |
| **Hook** | A command of yours that Capsule runs at a certain moment. [Hooks](hooks.md) |

## What happens in a turn

<!-- figure: turn -->

1. You send a message. The agent gets it with any files you attached.
2. The agent reads, edits and runs commands in the conversation's folder. Your
   [permissions](permissions.md) decide what it asks about first.
3. When it stops, Capsule lists the files it changed and, in a Git project,
   saves a checkpoint.
4. You [review the changes](review.md) and keep, reject or commit them.

A finished turn is not proof that the work is right. [Run a
check](verification.md) to find out.

## What stays on your computer

Projects, conversations and settings are stored on your computer. The agent sends
its provider the prompts, code and command output it works with, as it does when
you run it yourself. See [Privacy](../../PRIVACY.md).
