# Usage and limits

Open **Usage** from the chart icon at the foot of the sidebar, or from the command palette. Choose **Today**, **7 days**, **30 days** or **90 days**. **Refresh** reads everything again.

## Limits

**Limits** shows what an agent last reported about its account: how much of each window you have used and when it resets. A bar turns amber at 80% and red at 100%. The tick on it marks even use, so past the tick you are using the allowance faster than it refills.

This is the last report, not a live balance. A report more than five minutes old shows when it was made.

Claude Code, Codex and Muse Code report their plan's limits when a conversation runs on this computer. Each has its own card, which stays after the conversation closes and after you restart Capsule. An account that pays by use, such as one with an API key, has no plan limits to show. Other agents do not tell other apps about their limits, and the page names the ones you have installed.

When a limit stops a turn, the conversation offers **Resume at reset**, **Retry now** and **Continue with another agent**.

## What uses the most

An agent reads the whole conversation again with every message. The provider charges
much less for what it has just read, but a long conversation still uses more with
each message than a short one. Coming back after a long break uses more too, because
all of it is then read as new.

- Start a new conversation for new work.
- Attach the part of a log that matters, not all of it.
- Pick a lower effort for small edits.

## Tokens

Token figures come from the Claude Code and Codex transcripts on this computer. They include sessions you ran outside Capsule. Capsule does not read other agents' transcripts.

These are token counts, not a bill, and Capsule shows no cost. Totals include input, cache reads, cache writes, output and reasoning. Cache reads are usually the largest part.

**By project** counts sessions by their folder. Work outside your projects is under **Other folders**. **Daily figures** shows each day as a table.

Claude Code deletes its transcripts after 30 days, so its figures for **90 days** cover less than that. To keep them longer, set `cleanupPeriodDays` in `~/.claude/settings.json`.

If a transcript cannot be read, the page marks its totals as possibly incomplete. See [Diagnostics](./diagnostics.md#usage-coverage) for custom agent folders and skipped entries.

A paired device can read the same figures. Refreshing there does not start an agent or contact a provider.
