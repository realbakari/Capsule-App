# Choose how agents work together

Use one agent for most tasks. Use several when you want a choice, a division of
work or a second pair of eyes.

<!-- figure: together -->

| You want | Use | They work |
| --- | --- | --- |
| Another agent to carry on | [Switch agents](composer.md#choose-the-agent-model-and-effort) | One after the other, in one conversation |
| The best of several attempts | [Compare agents](best-of-n.md) | Apart, each in its own worktree |
| One goal split into parts | [A team](teams.md) | Together, in one folder |
| Several tasks under way at once | [The board](board.md) | Apart, one conversation for each card |
| A lasting group, across projects | [A channel](channels.md) | Together, for as long as you keep it |
| A review from a fresh agent | [Second opinion](review.md#get-a-second-opinion) | One reads what the other wrote |
| Every change checked by another agent | [Check every turn](review.md#have-every-turn-checked) | One writes, one reads, until nothing is left |

## Three questions

1. **Can the parts be done in any order?** If not, use one agent.
2. **Do they need to agree on something while they work?** If so, use a team. If not,
   use the board.
3. **Do you know what good looks like?** If not, compare a few attempts first.

## Which one to pick

- **You are not sure how to do it.** Compare. Two different answers show you what
  the choice is about.
- **You know the parts.** Use a team if they meet in the same files, or the board if
  they don’t.
- **You are about to merge.** Get a second opinion from an agent that did not write
  the change.
- **It is one small job.** Use one agent. Splitting it costs more than it saves.

## What it uses

Each agent uses its own plan or account, so three agents on one prompt cost about
three times as much. [Usage and limits](usage.md) shows what Claude Code, Codex
and Muse Code last reported.

## Files they share

A team shares one folder, so give its members different parts of the code. Divide the
work by files, not by steps. When two of them need the same file, one owns it and the
other asks. When one says that a part cannot be done, have another try before you
believe it.

Compared agents never see each other's work. Cards on the board each get a
worktree in a Git project unless you turn that off.
