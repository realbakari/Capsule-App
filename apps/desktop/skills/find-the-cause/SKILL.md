---
name: find-the-cause
description: Work a bug from a report to its real cause, prove it, and fix it once at the source with a test that failed before. Use for an error, a crash, a wrong result, a failing or flaky test, or something that worked yesterday.
---

# Find the cause

A fix without a cause is a guess that happened to work today.

## 1. See it fail

Before any theory, have one command, or one short list of steps, that you have run and that fails with this very fault. Keep the exact input and message. Make it quick. Then take away one input, step or setting at a time, and stop when taking away anything more makes the fault go.

If it will not repeat, build what sets it off: the same data, a slower network, less memory, two at once, more lines in the log. If the code or a log plainly shows the fault, you may fix it, but say that you never saw it happen. Otherwise do not touch it. Leave in what would catch it next time, and say what you tried.

If it fails only sometimes, find out how often before you change anything: 3 times in 20 is a number you can compare with later.

## 2. Narrow it

- Read the whole error, starting at the first one. Later ones are often its result.
- Find the last place where things were right and the first where they were wrong. Halve the distance until they touch.
- If it used to work, look for the change that broke it with `git log` and `git bisect`.
- Print what the value is. Do not reason about what it must be. Put one unusual word in every line you add, so that you can find them all and take them out.
- Look at what is stored before you blame the code: an old file, a cache, a setting, a process left running.
- With two guesses, choose the test that comes out differently for each. If both predict the same, it teaches you nothing.

Write one sentence: "When …, … happens, because …". After "because" goes something you saw happen, not the fault said again. "The list was empty" is a symptom. "The second request overwrote the first" is a cause. Then find something your sentence predicts that you have not looked at yet, and look. If it is wrong, go back to the evidence, not to a second change on top of the first.

Do not edit until you have that sentence.

## 3. Write the test

Write it before the fix, and watch it fail for the reason in your sentence. If no test can reach the fault in the way it really happens, do not write a weaker one and call it covered. Say so. It is a finding about the code.

## 4. Fix it where it starts

Change the place that makes the wrong value, not every place that suffers from it. These hide a cause and do not remove one:

- a longer timeout, a retry or a sleep
- a check for empty where empty should be impossible
- a special case for the input that failed
- catching the error and carrying on
- a looser test, a skipped one, or a saved result taken again

Sometimes one of them is right, such as a retry on a network. Then say why.

Look for the same mistake elsewhere. If it was easy to make once, it was probably made twice.

## 5. Prove it

Watch the test pass. Take the fix out once and watch it fail again. Run the tests around it, and then the case from the first report, not only your small one.

For a fault that came and went, divide three by how often it failed, and run it that many times without a failure. For 3 in 20 that is 20 runs. After seven it still looks cured by luck one time in three.

After two fixes that did not work, stop fixing. Write down what both took for granted, and test that instead. After a third, report what you know, what you ruled out and what you would look at next.

## Report

Give the sentence, the change, the test, and anything you noticed but left alone.
