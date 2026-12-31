# Troubleshooting

**Settings → Diagnostics** helps you find out what went wrong and what to send in a bug report.

| What you see | What to do |
| --- | --- |
| A turn failed | Open **What the agent reported** on it, then [report it](#report-a-problem) if the reason does not help. |
| The agent does not stop | Wait a few seconds, then choose **Force stop**. See [During a turn](during-a-turn.md). |
| **Opening your workspace…** stays on screen | Choose **Reload**. See [below](#when-capsule-does-not-open-your-workspace). |
| The message box says a folder is missing | Choose **Find folder**. See [Projects](projects-and-previews.md#when-a-projects-folder-has-moved). |
| **Details** has a dot | Git status could not be read. See [Review](review.md#when-git-status-cannot-be-read). |

## Report a problem

1. On a failed turn, open **What the agent reported** for the agent's own messages.
2. In **Settings → Diagnostics**, choose **Copy diagnostics**. The report has versions, connection state, timings, and the last 500 log lines, including those from before this launch.
3. Read it before you share it. It can name your projects' folders, and an agent's error can quote its work.

Capsule removes tokens, pairing links and sign-in details that it recognizes, writes your home folder as `~`, and does not log your prompts. It uploads nothing.

## Read the log

The **Log** in **Settings → Diagnostics** lists what Capsule did, newest first: each turn and how long it took, approvals and how they were answered, updates, devices that connect, and anything that did not work, with the reason. Choose a conversation's name to open it, search for a word, or choose **problems** to see only what went wrong.

The file is `logs/capsule.log` in Capsule's data folder, which on a Mac is inside Application Support in your Library. It holds up to 1 MB, plus one earlier file.

**Storage** shows how much space your conversations, attached files and pictures use. **Free up** appears when deleted conversations left space to give back.

**Old tool output** removes what commands and tools printed in conversations you have not used for a month, 3 months or a year. Messages, steps, failures and changed files stay. Capsule never does this by itself, and you cannot undo it.

## When Capsule does not open your workspace

If **Opening your workspace…** stays on screen, choose **Reload**, or **View → Reload**. If an error appears, choose **Retry**. Neither clears your data. **Copy details** copies the error.

Capsule does not open a workspace file that is damaged, is missing, or was saved by a newer version. It leaves the file as it is and says which problem it found.

- **Newer version.** Update Capsule.
- **Damaged or missing.** Choose **Show file**. Put back a copy from a backup such as Time Machine, with the files beside it whose names start the same way. Then choose **Retry**.

Before an update changes how your workspace is stored, Capsule keeps a copy named `capsule.sqlite.before-update` beside it if there is room. It removes the copy after two weeks.

If the window stops responding, you can reload it. Agents keep working, but terminals in that window close.

## Customization

The **Customization** card lists every settings file and whether it loaded. A broken file shows the line and the mistake.

- **Problems** lists each entry that Capsule skipped and why.
- **Trust** lists what the open project's files would run, with **Trust this project** or **Revoke trust**.
- **Recent runs** lists hooks, status line commands and command shells, with their exit codes and errors.
- **Reload** reads every file again.

If Capsule does not work because of a customization, [start without customizations](settings-files.md#start-without-customizations).

## Usage coverage

[Usage and limits](usage.md) reads local Claude Code and Codex transcripts. If yours are in a custom folder, Capsule needs `CLAUDE_CONFIG_DIR` or `CODEX_HOME` with the whole path. On a Mac, run `launchctl setenv CLAUDE_CONFIG_DIR /Users/you/.claude-work` and start Capsule again. That lasts until you restart the computer.

If a source cannot be read, check access to its folder and choose **Refresh**. A transcript line over 8 MB is skipped, and the page says how many were.

## Closing Capsule

On a Mac, closing the window leaves Capsule running, with agents and paired devices still working. Reopen it from the Dock or the menu bar.

Quitting asks first when a turn is active, then stops agents on this computer. Files they already wrote stay. Work on a Gateway may continue.

## Reply limits

One reply can hold 1 MiB of text, and all running replies share 8 MiB. Past that, the turn fails and the saved reply may be incomplete. Ask the agent to write large reports to a file.

If Capsule stops without warning, the last second or so of a reply can be missing. If your disk is full, the turn says so. Free some space **before you quit**, because Capsule keeps the unsaved replies only while it is open.

## Performance

Under **Advanced**:

- **Process monitor** shows the CPU and memory use of Capsule and of agents on this computer, highest first. It also shows battery and thermal state, which can slow a turn.
- **Local performance** shows how long recent Git, file and event work took. **Refresh timings** updates it. The samples hold no prompts, paths or output.
