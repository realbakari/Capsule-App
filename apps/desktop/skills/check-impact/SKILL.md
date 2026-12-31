---
name: check-impact
description: Find what a change could break outside the lines it touches, and prove the one fact that makes it safe by running something. Use before changing something shared, such as a function many files call, an API, a schema, a setting or a dependency.
---

# Check the impact

A list of callers is not an answer. Look for the breakage a search does not show.

## 1. Say what changes

Read the whole diff. Write what now behaves differently, including what the description leaves out: another order, a new default, an error where there was none, something that runs once instead of twice.

## 2. Look past the callers

Go through these and drop the ones that cannot apply:

- **The removed lines.** What did they guarantee, and who does it now?
- **A new member of a set.** A new status, role or kind. Does every list, switch and filter know it?
- **Stored data.** Rows, files and settings written before this change, read after it. And the other way round if somebody goes back a version.
- **What others read.** An API answer, an event, an export, a log that something parses.
- **Time.** Two at once, a retry, a cancel halfway, a slow answer after the screen has closed.
- **Copies.** The same rule written a second time, in another language, on the server, in a test fixture.
- **Other places it runs.** Another system, an older version of a library, a phone, somebody without permission.
- **The way out.** Undo, delete, sign out, uninstall. Whatever is created now, who removes it, and when?

Open the source of any library it leans on, at the version this project uses.

## 3. Find the fact it rests on

Most changes are safe because of one thing, such as "nothing else writes this column". Write it down, then try to prove it wrong. Run the real code with the case that would break it: a small test or a short script. Say how far you got, from weakest to strongest: you believe it, you found the line, you followed it to where it cannot go wrong, you ran the real code, you saw it in the running product.

## Report

- **What it changes**, in two or three sentences.
- **Safe because:** the fact, how you tested it and what came out. Or "not proven".
- **Risks**, worst first: what a person would see, what sets it off, `file:line`, and the cheapest way to find out.
- **Checked and fine**, one line each.

Fix nothing unless you were asked to. If there is no risk worth naming, say that in one line.
