---
name: write-tests
description: Write tests that catch real mistakes and stay quiet otherwise. What to test, at which level, and how to know that a test can fail. Use for new tests, untested code, or tests that fail for no reason or never fail.
---

# Write tests

A test is worth keeping if it fails when something people rely on breaks, and at no other time.

## Choose what to protect

Ask what would hurt if it went wrong without anybody noticing: money, lost work, who may see what, the main path. Test that well. Then the edges where mistakes gather:

- nothing, one, many, and one too many
- the first and last of a range, zero, below zero, and text where a number belongs
- the same thing twice, or two at once
- a failure in the middle, and trying again after it
- time: midnight, another zone, the end of a month, the day the clocks change

Skip what the language or a library already promises, and code with no decision in it.

## At the lowest level that can show it

- **Plain function:** rules and calculations. Fast, and most tests belong here.
- **Real parts together:** queries against a real database, a handler with its real checks. A pretend database agrees with whatever you believe.
- **The whole product:** a handful of paths that must never break. Slow, so keep them few.

Copy how the project's own tests are written, run and named. Replace only what is slow, costs money or cannot be controlled: the network, the clock, chance.

## Write each one

- The name is a sentence about behavior: "refuses a refund larger than the payment".
- Arrange, act, check. One reason to fail.
- Check what somebody outside can see, not which inner function was called. A rewrite that keeps the behavior should not break a test.
- Use values that explain themselves. The reader should not have to calculate the expected answer.
- Each test makes its own data and cleans up. It passes alone, in any order and beside the others.
- Wait for the thing itself, never for an amount of time.

## Prove that it can fail

Break the code on purpose and watch the test go red with a message that says what is wrong. Put the code back. A test nobody has seen fail is a guess. This matters most when you wrote the code first.

## Leave the set better

A test that fails now and then is a bug, in the test or in the product. Find out which, and do not just run it again. Never loosen a check to make it pass. If the behavior changed on purpose, change the test and say why.

Report what is now protected, what is not, and how long the tests take.
