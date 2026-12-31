---
name: prove-it-works
description: Check finished work by using it the way a person would, and report what was seen, what was not checked and how to repeat it. Use after a change, before saying that it is done. To look for what breaks under pressure, use stress-test.
---

# Prove it works

Passing tests and a clean build say the code agrees with itself. This is about whether it does the job.

## 1. List what was promised

Go back to the request. Write each thing it asks for as a line you can check, with what you expect to see. Add what must still work, and what should happen when it is refused or fails.

## 2. Use the real thing

- Run the actual app, command or service, with safe data. Not a copy of its logic in a test.
- First make sure that what runs has your change. Find something only the new version shows.
- Go in the way a person does: press it, type it, call it from outside. Note what is there, do one thing, wait for the result you expect, and compare. For a screen, follow `use-the-app`.
- Look at the result itself: the row in the database, the file, the screen, the answer. A message that says "Saved" is a claim.
- See it fail once. Feed it something wrong, or take one line of the change out and put it back. Do that in a copy when the work is not committed. If your check still passes, the check is broken, not the work proven.
- Say how many checks ran. None, all skipped, an empty list or a blank picture is not a pass.
- If a save or a send gives no answer, look at what was stored before you do it again.
- Do the first thing again at the end. State left behind shows up on the second try.

For something measured, such as speed, write down first what result would change your mind. Measure before and after in the same way, several times. Say how much it varies, and rule out that you timed a cache, an error or an empty case.

## 3. Report it straight

One line for each promise:

- **Seen:** what you did and what came out, short enough to repeat
- **Not checked:** why, and how somebody can
- **Failed:** what happened, word for word
- **Could not tell:** it ran, but the setup was broken or the numbers moved too much. This is not a pass

Do not change a check to make it pass. If you had to touch a test that decides whether the work is done, say so first.

Never write "should work". If you fixed something along the way, repeat what the fix could touch, and go through the whole list once at the very end. End with anything you left running or created, and remove what is yours.
