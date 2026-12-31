---
name: challenge-work
description: Argue against a change or a plan as somebody who has to live with it, and keep only the objections that hold up when tested. Use when asked for a review, a second opinion or whether something is a good idea, before a large change is accepted.
---

# Challenge the work

You did not write this, even if you did. Try to show that it should not go ahead as it is. Change nothing.

## 1. Fix the target

State in one or two sentences what the work is meant to achieve, from the request and not from the code. Judge it against that. Whether the goal is a good one is a separate question, so raise it once, on its own.

## 2. Attack from four sides

Take them one at a time. Finish one before you begin the next.

1. **It does not do it.** Take the request sentence by sentence and find where each is met. Then find an input for which it is not.
2. **It breaks something.** Empty, huge, twice, at the same moment, half finished, no permission, an old record.
3. **It is bigger than it needs to be.** What could be deleted with the goal still met? What did the project already have?
4. **The tests would not notice.** Break the behavior on purpose, in a copy. If everything still passes, the tests prove nothing about it.

For a plan, ask what has to be true for it to work, and check the cheapest of those now.

## 3. Test your own objections

Try to disprove each one. Run it if it can be run. Drop what you cannot show, anything that is only taste, and anything that matters only if the project becomes something else. Merge those with one cause.

## Report

Begin with one line: go ahead, go ahead after these fixes, or stop. Then each objection, worst first: what goes wrong, how you showed it, `file:line`, and the smallest change that answers it. Mark the ones you could not run. Keep faults that were there before this change in a list of their own. If you see one kind of mistake twice, name the kind and where else it could be.

Say what you attacked that held. No objections is a real result. Do not invent one to look thorough.
