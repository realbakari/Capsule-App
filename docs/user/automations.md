# Automations

An automation sends a prompt or a command on a schedule. Each run starts a new conversation, which shows as unread when it finishes.

**Capsule must be open.** It does not replay runs that were due while it was closed or your computer was asleep.

## Automations an agent set up itself

Some agents have automations of their own. Codex does. If you ask Codex to check something every hour, Codex keeps and runs that automation, not Capsule. It is not listed in **Settings → Automations**, and Capsule cannot pause or remove it.

Its name, schedule and next run appear in the agent's reply. To see it again, change it or stop it, ask the agent.

## Create one

1. In **Settings → Automations**, choose **New automation**.
2. Enter a name and a message. A `/command` works too.
3. Choose a schedule.
4. Choose the Inbox or the open project. In a Git project, you can give each run its own worktree.
5. Check the first run's time, then choose **Create**.

## Manage automations

- The switch pauses or resumes one. For a project's shared automation, this affects only you.
- **Run now** starts it at once.
- **Edit** changes it. Only what you change is saved, so an edit made to the settings file in the meantime stays. Editing a shared one saves your own copy. **Remove** is inside **Edit**. You can pause a shared automation but not remove it here.
- **Missed while closed** counts the runs that did not happen. Choose **Run now** to run once, or **Dismiss**.

If a run is still going when the next one is due, Capsule skips the next one.

Runs use the default agent and permissions, unless a profile sets them. A run that needs approval waits for you.

A project's automations run only after you [trust the project](./settings-files.md#trusting-a-project). From a paired device, you can only read them and their conversations.

## Write one by hand

Use a settings file for a schedule the form does not offer, or for a profile. Automations in `~/.capsule/settings.json` run in the Inbox. Those in a project's `.capsule` settings files run in that project.

```jsonc
{
  "automations": [
    {
      "id": "triage-issues",
      "name": "Triage new issues",
      "schedule": "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0",
      "prompt": "Triage the issues opened since yesterday and list the ones that need me."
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
| `enabled` | `false` pauses it |
