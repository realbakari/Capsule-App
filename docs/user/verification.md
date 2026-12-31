# Run checks

A finished reply means that the agent stopped responding, not that the work is
correct. Run a check to record whether a test or build passed for that turn.

## Run a check

1. Save a test or build command, such as `pnpm test`. Open **Details**, then choose
   **Add project action**.
2. Expand the turn's activity row, then **Verification**. It appears once the
   project has a saved check.
3. Choose the check, read the command, and select **Run selected check**.

Run only commands you trust, because a command can change files. Checks run on
this computer in the turn's folder, so they do not cover files on a remote
agent's machine. They stop after two minutes, and **Cancel check** stops one
sooner.

Wait for the check to finish before you send another turn in that folder. Checks
do not run in Strict sandbox or from a paired device.

## Check before you commit

Turn on **Use as the project's check** for one action. Review then shows, above
the commit message, whether it passed after the last turn, and runs it. If files
changed since that turn, it runs in the terminal instead.

## Let the agent fix a failed check

Also turn on **Run it after each turn that changes files**. When the check
fails, Capsule sends its output to the agent as your next message. After three
failures in a row it stops, and the next step is yours.

<!-- figure: checks -->

This is off until you turn it on, on this computer. A project's own file cannot
turn it on. Capsule skips the check if the turn changed no files, if you stopped
the turn, or if an agent is already working in the folder again. When several agents share the
folder, it waits for the last one and then runs once.

## Read the result

| Result | Meaning |
| --- | --- |
| **Not verified** | No check has completed for this turn, or the command finished but ran no tests. An agent saying that tests passed does not count. |
| **Checks passed** | The command succeeded and the files did not change while it ran. |
| **Check failed** | The command or a recorded requirement failed. |
| **Out of date** | The files or the Git revision changed, or Capsule could not record them. Run the check again. |

Many test tools succeed when they find no tests, for example after a rename or
with a wrong filter. Capsule reads what the tool printed. It knows the wording of
common tools such as Vitest, Jest, pytest, Go, Cargo and Swift. A tool that says
nothing about it, or more than 20,000 characters of output, still counts as passed.

**Check output** has the command, exit code, time and the last 20,000 characters
of output. **Recheck evidence** compares the result with the current files
without running the command again.

A pass covers only the files that Git tracks or would track, as they were at
that moment. It does not cover ignored files, installed dependencies, external
services or later edits. A folder without Git always stays **Not verified**.
