---
name: tidy-change
description: Go through the changes on this branch and make them smaller and clearer without changing what they do, ready for somebody to review. Use to simplify, clean up or shorten a diff before review. To change the shape of older code, use shape-code.
---

# Tidy a change

The next person reads every line of this. Give them fewer. What the code does stays the same.

## Start from a known state

Run the tests and note the result. If no test covers what you touch, first record what it does: run it on real inputs, keep what comes out, and compare after each step. Types and lint do not show that behavior stayed the same.

Read the whole diff against the base branch, including files that are not committed yet. Work only inside that diff. If code nearby needs work too, name it at the end.

## Look for what can go

1. **Lines that do nothing.** Unused names, dead branches, old debug output, commented-out code, a check for something that cannot happen.
2. **Work that is already done elsewhere.** Search the project for a helper before keeping a new one. Search again under another name.
3. **Layers with one user.** A wrapper that only passes things on, an option nobody sets, a class where a function would do.
4. **Two ways of saying one thing.** State that can be worked out from other state, a type written twice, a default given in three places.
5. **Comments that repeat the code.** Keep those that say why, or warn about something the code cannot show. Check the ones near your change against the code: a false comment is worse than none.

Take these out before you polish anything. Then make what is left easier to read. Return early instead of nesting. Name things for what they are in this project. Keep a function to one job, but do not cut one job into six functions to make each short. Match the style of the file, even where you would choose another.

## Do not trade clarity for length

Fewer lines is a result, not the aim. A one-line puzzle is worse than four plain lines. Keep error handling, checks on what comes from outside, access for people who use a keyboard or a screen reader, and every test that catches something.

If you are not sure that a line is unneeded, find out why it was added with `git log -S`. If you still are not sure, leave it and say so.

## Finish

Make one kind of change at a time, and run the tests after each. If one fails, undo that step. Do not repair the test.

Report the lines before and after, the three changes that helped most, and what you left alone on purpose. If the change was already tidy, say that and stop.
