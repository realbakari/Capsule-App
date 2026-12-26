# Diagnostics

Settings → Diagnostics shows what Capsule is doing to your machine, and what to
send when something breaks.

## Troubleshooting

On a failed or blocked turn, open **What the agent reported**. If the
same event appears several times in a row, use **Show all occurrences**
to see each timestamp. Collapse the repeats to get back to the next event.

The first card shows the Capsule, Electron and macOS versions and whether the
optional Gateway is connected. **Copy diagnostics** copies a report for a bug
report: versions, connection state, timings, Capsule's last 200 log lines, and
the end of the saved log from before this launch, which is what a crash leaves.
The log can name folders on this computer, so read it before you share it.
**Recent log** shows Capsule's own lines on the page. **Storage** shows how much
your conversations and attached files take, and offers **Free up** when deleted
conversations left space worth giving back; it waits for running agents. A paired device sees the
host's card and copies to its own clipboard.

The same lines are kept in a file, `logs/capsule.log`, in Capsule's data folder
(on macOS, inside Application Support in your Library), so there is something to read after a crash. It holds up to
1 MB, plus one earlier file. Capsule removes tokens, pairing links and sign-in
details it recognizes and does not log your prompts, but it can name folders,
and an agent's error message can quote what it was doing. Nothing is uploaded.

## Customization

The **Customization** card lists every file that customizes Capsule, strongest
first: the open project's personal and shared settings, its `capsule.json`,
your user settings, and your key bindings. Each shows whether it loaded, is
missing, is broken, waits for trust, or was skipped in safe mode, with the
settings it sets and **Open** (or **Create** for a file that does not exist
yet). A broken file shows the line, column and mistake, and whether Capsule is
using its last good copy.

Below the files:

- **Problems** lists every entry that was skipped and why, with its file. A
  setting with a wrong value is skipped on its own; the rest of the file
  applies. With nothing wrong, it says so.
- **Trust**, for the open project, lists exactly what its files would run, with
  **Trust this project**, or, once trusted, **Revoke trust**.
- **Recent runs** lists hooks, status line commands and command shells that
  ran: when, which, and the exit code. Open one to see the command and what
  it printed to stderr, formatted as Markdown, or as a diff when it printed
  one. HTML in the output is shown as text, never run.

The card also says whether safe mode is on, with the button that restarts into
or out of it. **Reload** reads every file again at once.

When there are problems, the Settings button in the sidebar and the
Diagnostics section carry their count. **Show customization problems** in the
command palette opens this card.

## Opening your workspace

Capsule restores the last project and conversation when they still exist. If a
saved selection no longer exists, it opens an available project and an active
conversation in that project, or a new conversation screen. This does not reset
your saved projects, conversations or drafts.

If **Opening your workspace…** stays on screen, choose **Reload** when it appears.
You can also use **View → Reload** to reopen the workspace in the same window.
Check any pending decision before you answer it.

If the workspace cannot load, the startup screen shows the error and **Retry**
instead of an empty sidebar. Retry opens the saved workspace again without
clearing its data, so there is no need to quit once you have put things right.
**Copy details** copies the error with the end of Capsule's log for a report, and
the update button beside it can fetch a newer version when that is what is needed. An unavailable agent or Gateway is separate from loading
your local workspace.

Capsule does not open a workspace file that is damaged, that a newer version of
Capsule saved, or that is missing while unsaved work for it is still there. It
says which, and leaves the file exactly as it is. **Show file** opens its folder.
For a newer file, update Capsule. Otherwise put back a copy from a backup, such
as Time Machine, including the files beside it whose names start the same way.
Then choose **Retry**.

When an update changes how your workspace is stored, Capsule first keeps a copy
named `capsule.sqlite.before-update` beside it, if the disk has room. The next
such update replaces it, and it is removed after two weeks. If your workspace is
ever damaged, the message says when that copy is there.

If the window stops responding, Capsule asks whether to wait or reload it. Agents
keep working either way; reloading closes terminals in that window.

When you quit, **Closing Capsule…** replaces the workspace while owned services
stop. Closing is not a loading error and does not offer Retry. Open Capsule again
after it exits. Opening another copy while Capsule is running brings the existing
workspace forward instead of starting another workspace against the same data.

## Usage coverage

Usage reads local Claude Code and Codex transcripts, including sessions started
outside Capsule. If you use a custom CLI home, Capsule honors
`CLAUDE_CONFIG_DIR` and `CODEX_HOME` from its launch environment. Use an absolute
path or a path starting with `~/`; other relative paths need a specific working
folder and cannot be used for the global report.

Unreadable sources show a warning alongside any available totals, not a claim
that no work happened. Check access to the CLI's transcript folder, then choose
**Refresh**. A CLI that has never created transcripts normally has no data.
Transcript figures are token counts, not a bill. Limits come separately from
agents that report them; see [Usage](./usage.md).

Codex sessions count whether they are current or archived, including ones Codex
has compressed. A session found in more than one of those places is counted once.

A single transcript line over 8 MB is skipped, and the rest of that file still
counts. The warning says how many lines were skipped, so the totals are known to
be incomplete rather than quietly short.

Refresh handles transcripts that are still being written: a partial record is
read again once it is complete. A replaced transcript is read again from the
start.

## Closing Capsule

On macOS, closing the desktop window leaves Capsule running. Background work
and paired-browser updates continue. Use the Dock or **Open Capsule** in the
menu bar to reopen the workspace. You can quit with the window already closed.

Quit asks for confirmation when a turn is active. It gives owned agent processes
time to stop before closing the workspace, with a short deadline so a stalled
process cannot keep the app open indefinitely. Capsule disconnects from your
Gateway; it does not terminate the Gateway process or guarantee that work hosted
there has stopped. Files already written by an agent remain on disk.

## Local performance

Choose **Refresh timings** to inspect event processing, Git operations and local
file previews. Capsule keeps 200 recent samples, 20 slowest samples and totals
per process in memory for the current app session. The screen shows averages,
maximums, counts and errors; expand **Slow samples** for individual timings.
The diagnostics export includes the desktop host and current window's samples.
Nothing is uploaded automatically, and timing samples contain no prompts, file
paths, command arguments or output.

Event timings measure processing, not screen painting or agent response time.
Chat commit timings cover a virtual transcript's render-to-layout interval;
terminal render timings end when the emulator acknowledges a frame. Neither is
an FPS measurement or proof of correctness.
Git queue wait is separate from command duration. Preview timings cover local
reading and decoding, not loading a website. Non-zero Git probes count as errors
even when an absent ref or repository is expected. These measurements help
locate expensive operations; they do not certify that the app cannot freeze.

## Reply limits and history

Capsule limits each retained agent answer to 1 MiB of UTF-8 text, with an 8 MiB
shared budget for active replies. Exceeding a limit marks the turn failed and
requests cancellation. A saved prefix may be incomplete; it is not a verified
result. Check the agent's state before retrying. Cancellation can fail separately.

Streamed answers are saved in batches on substantial growth or a one-second
timer, and flushed when a turn ends. If Capsule stops without warning, the reply
so far is in the conversation when you reopen it; the last second or so can be
missing. If your disk is full, the turn says so. Capsule holds finished replies
and keeps trying to save them while it stays open, so free some space before you
quit. Ask the agent to put large reports in files instead of printing
them into chat.

History loads a page of run summaries at a time. **Older runs** opens the next
page and **Newest runs** returns to recent work. Opening a conversation loads
its recent messages first; earlier exchanges remain available through its
history control. These limits reduce retained work; they do not guarantee that
every large-repository operation is inexpensive.

## Process monitor

This and Local performance are under **Advanced** at the foot of Settings →
Diagnostics.

Capsule's own processes — the main process, the window, the GPU helper and any
utility processes — appear with their CPU, memory, uptime and PID. Recognized
local agent processes and their children are sampled separately. An agent on
another machine is not included, and a local process match does not establish
which Capsule conversation owns it.

Sampling runs every five seconds while Capsule is open, retaining up to fifteen
minutes of history in memory. Process-table reads run in the background and
do not overlap. Leaving Diagnostics does not stop collection. The figures on screen
pause while the window is hidden and catch up when it is back.

Above the table, the host conditions that explain it: whether you are on
battery, and the thermal state.
A machine that is throttling or on battery runs an agent turn slower, and that
looks like the app being slow.

App figures come from Electron; local agent figures come from the operating
system's process table. If that table cannot be read, agent rows are unavailable.
Per-process disk throughput is not measured.

The list is sorted by cost, so whatever is making the fan spin is at the top.
