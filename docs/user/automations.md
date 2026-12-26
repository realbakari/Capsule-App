# Automations

An automation is a prompt or a command that Capsule sends on a schedule:
"every weekday at 9:00, triage new issues in this repo", or "every night,
run `/flaky-tests` in a worktree". Each run starts a new conversation, which shows
as unread once the run finishes, so the results wait for you like messages in
an inbox.

## Making one

In Settings → Automations, choose **New automation**. Give it a name and the
message to send (a `/command` works too), then pick when: weekdays, every
day or every week at a time, every hour, or every 5, 10, 15 or 30 minutes.
Choose whether its conversations go to the Inbox or to the open project, and, in a
Git project, whether each run gets its own worktree. The form reads the
schedule back in words with the first run's time before you create it.
**Create** saves it, on, in your own settings file or in the project's local
settings file, which only you use.

## Writing one by hand

For a schedule the form does not offer, or a profile, write the automation in
a settings file. Automations live under `automations` in a settings file. Your own file
(`~/.capsule/settings.json`) holds yours; they run in the Inbox. A project's
`.capsule/settings.json` or `.capsule/settings.local.json` holds that
project's; they run in that project.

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

- `id` is lowercase letters, digits and dashes. A project's automation with
  the same `id` as one of yours does not hide yours.
- `schedule` is a recurrence rule. `FREQ` is `MINUTELY`, `HOURLY`, `DAILY`,
  `WEEKLY` or `MONTHLY`, with `INTERVAL`, `BYDAY`, `BYHOUR`, `BYMINUTE`,
  `BYMONTHDAY` and `UNTIL`. Times are your computer's local time. An
  automation runs at most every 5 minutes.
- Give exactly one of `prompt` or `command`. A command is one of your
  [commands](./commands.md), named without the slash.
- `profile` starts the conversation from a [profile](./profiles.md).
- `workspace: "worktree"` gives each run its own worktree, in a project
  that is a Git repository.
- `"enabled": false` pauses it.

A run sends its prompt or command as if you had typed it, so commands,
[hooks](./hooks.md) and the profile apply, with whichever agent the thread
starts with.

A project's automations run only after you trust the project. Until then
they are listed in Settings as waiting for trust, including one you just made
there. **Trust this project** beside them shows everything the project's files
would then be allowed to run, and asks before it turns any of it on.

## In Settings

Settings → Automations lists every automation for the open project and
yours, with its schedule in words, when it runs next, and how the last run
went, with a link to its conversation.

- The switch pauses or resumes it. Capsule writes `enabled` in the file that
  defines it. An automation from a project's shared settings file is paused
  in your local file, so your teammates are not affected.
- **Run now** starts it straight away.
- **Edit** changes its name, message, schedule and worktree choice in place. A
  schedule the form does not offer stays as written until you pick another.
  Its history and profile are kept. Editing one a project shares saves your
  own version in your local file.
- **Remove**, inside **Edit**, takes it out of the file. Conversations it
  started stay. One a project shares can be paused but not removed here.

The command palette (⌘K) has **Run automation** for each one, and
**Automations**.

## When Capsule is closed

Capsule has to be open for an automation to run. A run that was due while
Capsule was closed, or while your computer was asleep, is not replayed
later. Settings shows **Missed while closed** with how many runs were
missed, counting up to 1,000. **Run now** runs it once; **Dismiss** lets them go.

Only one run of an automation happens at a time. If a run is still going
when the next one comes round, that one is skipped, and Settings says so.

## Results

Each run's conversation is titled with the automation's name and the time, and
carries an **Automation** mark in the sidebar. Once the run finishes it shows
as unread until you open it, like any conversation.

From a paired phone or browser you can read the automations list and the
threads they started. Changing, pausing and **Run now** stay on the desktop.
