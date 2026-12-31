---
name: find-the-cause
description: Work a bug from a report to its real cause, prove it, and fix it once at the source with a test that failed before. Use for an error, a crash, a wrong result, a failing or flaky test, or something that worked yesterday.
---

# Find the cause

A fix without a cause is a guess that happened to work today.

## 1. See it fail

Repeat the fault yourself, in the smallest way that still shows it. Keep the exact command, input and message. If you cannot repeat it, do not fix it. Add what would catch it next time, and say what you tried.

If it fails only sometimes, find out how often before you change anything: 3 times in 20 is a number you can compare with later.

## 2. Narrow it

- Read the whole error, starting at the first one. Later ones are often its result.
- Find the last place where things were right and the first where they were wrong. Halve the distance until they touch.
- If it used to work, look for the change that broke it with `git log` and `git bisect`.
- Print what the value is. Do not reason about what it must be.
- Look at what is stored before you blame the code: an old file, a cache, a setting, a process left running.

Write one sentence: "When …, … happens, because …". Then find something it predicts that you have not looked at yet, and look. If the prediction is wrong, so is the sentence. Go back to the evidence, not to a second change on top of the first.

## 3. Fix it where it starts

Change the place that makes the wrong value, not every place that suffers from it. These hide a cause and do not remove one:

- a longer timeout, a retry or a sleep
- a check for empty where empty should be impossible
- catching the error and carrying on
- loosening the test

Sometimes one of them is right, such as a retry on a network. Then say why.

Look for the same mistake elsewhere. If it was easy to make once, it was probably made twice.

## 4. Prove it

Write the test first and watch it fail for the reason in your sentence. Fix. Watch it pass. Undo the fix once and watch it fail again. Run the tests around it. For a fault that came and went, repeat it as many times as it took to see before, and more.

After two fixes that did not work, stop fixing. Write down what both took for granted, and test that instead. After a third, report what you know, what you ruled out and what you would look at next.

## Report

Give the sentence, the change, the test, and anything you noticed but left alone.
