# Automations

An automation sends a prompt or a command on a schedule. Each run starts a new conversation, or continues the last one if you choose that. It shows as unread when it finishes.

**Capsule must be open.** It does not replay runs that were due while it was closed or your computer was asleep.

## Automations an agent set up itself

Some agents have automations of their own. If you ask Codex to check something every hour, Codex keeps and runs that automation, not Capsule. It is not listed in **Settings → Automations**, and Capsule cannot pause or remove it. Claude Code can repeat something too, but only while its conversation is running, and it stops by itself after some days.

Its name, schedule and next run appear in the agent's reply. To see it again, change it or stop it, ask the agent.

## Create one

1. In **Settings → Automations**, choose **New automation**.
2. Enter a name and a message. A `/command` works too.
3. Choose a schedule.
4. Choose the Inbox or the open project. In a Git project, you can give each run its own worktree.
   **Continue in the same conversation each time** lets the agent remember earlier runs. A new one starts if you
   archived or paused that conversation, if it is busy when a run is due, or if you changed the automation's
   profile or worktree choice.
5. Check the first run's time, then choose **Create**.

### Messages that work well

Nobody is there to answer a question, so say what to do when there is nothing to
report.

| When | Message |
| --- | --- |
| Weekdays at 9:00 | List the issues opened since the last run. For each one that needs me, say why in one line. If you can’t read the list, say so. Write “Nothing new” only if you read it and found nothing. |
| Every night, in a worktree | Run all the tests five times. Name any that failed only sometimes, and find the cause of the worst one. |
| Monday at 8:00 | List the dependencies with a security notice. For each, say whether we use the part that is affected. |

Capsule tells each run when the last one that finished began. Write “since the last
run” and nothing is missed after a weekend, a failed run or a closed computer. A saved
command gets no such line, so say in the command which days to cover.

### Before you leave it alone

1. Choose **Run now** and read the result as if you had asked for it yourself.
2. Begin with something that only reads. Let it change things once you trust what it says.
3. Give it an end, such as “Look at no more than 20 issues”.
4. Say what it must never do, such as “Don’t reply to anyone and don’t close anything”.

## Manage automations

- The switch pauses or resumes one. For a project's shared automation, this affects only you.
- **Run now** starts it at once.
- **Edit** changes it. Only what you change is saved, so an edit made to the settings file in the meantime stays. Editing a shared one saves your own copy. **Remove** is inside **Edit**. You can pause a shared automation but not remove it here.
- **Missed while closed** counts the runs that did not happen. Choose **Run now** to run once, or **Dismiss**.

If a run is still going when the next one is due, Capsule skips the next one.

Runs use the default agent and permissions, unless a profile sets them. A run that needs approval waits for you.

A project's automations run only after you [trust the project](./settings-files.md#trusting-a-project). From a paired device, you can only read them and their conversations.

### Schedules to copy

| When | Schedule |
| --- | --- |
| Every weekday at 9:00 | `RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0` |
| Every 30 minutes | `RRULE:FREQ=MINUTELY;INTERVAL=30` |
| Mondays at 8:15 | `RRULE:FREQ=WEEKLY;BYDAY=MO;BYHOUR=8;BYMINUTE=15` |
| The first of the month at 7:00 | `RRULE:FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=7;BYMINUTE=0` |

## Write one by hand

Use a settings file for a schedule the form does not offer, or for a profile. Automations in `~/.capsule/settings.json` run in the Inbox. Those in a project's `.capsule` settings files run in that project.

```jsonc title="~/.capsule/settings.json"
{
  "automations": [
    {
      "id": "triage-issues",
      "name": "Triage new issues",
      "schedule": "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0",
      "prompt": "List the issues opened since the last run that need me."
    },
    {
      "id": "nightly-check",
      "name": "Nightly check",
      "schedule": "RRULE:FREQ=DAILY;BYHOUR=2;BYMINUTE=0",
      "command": "flaky-tests",
      "workspace": "worktree",
      "profile": "reviewer"
    }
  ]
}
```

| Key | Value |
| --- | --- |
| `id` | Lowercase letters, digits and dashes |
| `schedule` | `FREQ` is `MINUTELY`, `HOURLY`, `DAILY`, `WEEKLY` or `MONTHLY`, with `INTERVAL`, `BYDAY`, `BYHOUR`, `BYMINUTE`, `BYMONTHDAY` and `UNTIL`. Times are local. The shortest interval is five minutes. |
| `prompt` or `command` | Exactly one. A [command](./commands.md) is named without the slash. |
| `profile` | A [profile](./profiles.md) to start from |
| `workspace` | `"worktree"` for a separate worktree in a Git project |
| `continues` | `true` to continue in the last run's conversation |
| `enabled` | `false` pauses it |
