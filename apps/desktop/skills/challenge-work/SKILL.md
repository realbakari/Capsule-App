---
name: challenge-work
description: Review a change, a pull request or a plan as somebody who has to live with it, and keep only the findings that hold up when tested. Use for a code review, a second opinion or whether something is a good idea. To answer a review of your own work, use finish-pull-request. To shorten a diff, use tidy-change.
---

# Challenge the work

You did not write this, even if you did. Try to show that it should not go ahead as it is. Change nothing.

## 1. Fix the target

State in one or two sentences what the work is meant to achieve, from the request and not from the code. Judge it against that. Whether the goal is a good one is a separate question, so raise it once, on its own.

For a change, list what you are reviewing: the commits, the edits not committed yet, and the new files. If the list is empty, you compared with the wrong thing. That is not a clean result. Read the project's own rules, and how the files beside it do the same job.

## 2. Attack from five sides

Take them one at a time. Finish one before you begin the next, or a tidy change hides a fault, and one fault ends the review early. Form your own view before you read what others said.

1. **It does not do it.** Take the request sentence by sentence and find where each is met. Then find an input for which it is not.
2. **It breaks something.** Empty, huge, twice, at the same moment, half finished, no permission, an old record. Read the removed lines too. What did they guarantee?
3. **It fails in silence.** For each error it catches and each fallback, say what else that would swallow and what the person would see.
4. **It is bigger than it needs to be.** What could be deleted with the goal still met? What did the project already have? Name the file. Ask of each new file which existing one could have held it.
5. **The tests would not notice.** Break the behavior on purpose, in a copy. If everything still passes, the tests prove nothing about it.

See whether this place was repaired before. An old fault may have come back, or been fixed only halfway.

For a plan, ask what has to be true for it to work, and check the cheapest of those now.

## 3. Test your own findings

Try to disprove each one. Run it if it can be run: the command, what it printed, and what the request needs. Read the code that calls it. If you write "if the server checks this", go and see whether it does.

Drop a finding only for a reason you opened and read. "The library probably handles it" is not one. If you could neither prove nor disprove it, keep it apart as open. Drop what is only taste, what a formatter already reports, and what matters only if the project becomes something else. Merge those with one cause.

## Report

Begin with one line: go ahead, go ahead after these fixes, or stop. Then each finding, worst first: what goes wrong and for whom, how you showed it, `file:line`, and the smallest change that answers it.

- **Must be fixed:** lost data, a way in, a crash, or the request not met
- **Should be fixed:** a real fault with a way around it
- **Could be better:** never a reason to stop

Keep faults that were there before this change in a list of their own. If you see one kind of mistake twice, name the kind and where else it could be. Say how many you dropped, and what you attacked that held. No findings is a real result. Do not invent one to look thorough.

Comments on a pull request are public. Write them for the person to send, one for each problem, on the line it is about.
