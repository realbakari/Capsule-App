---
name: prove-it-works
description: Check finished work by using it the way a person would, and report what was seen, what was not checked and how to repeat it. Use after a change, before saying that it is done.
---

# Prove it works

Passing tests and a clean build say the code agrees with itself. This is about whether it does the job.

## 1. List what was promised

Go back to the request. Write each thing it asks for as a line you can check, with what you expect to see. Add what must still work, and what should happen when it is refused or fails.

## 2. Use the real thing

- Run the actual app, command or service, with safe data. Not a copy of its logic in a test.
- Go in the way a person does. Click it, type it, call it from outside.
- Look at the result itself: the row in the database, the file, the screen, the answer. A message that says "Saved" is a claim.
- See it fail once. Undo the change or feed it something wrong. If your check still passes, the check is broken, not the work proven.
- Do the first thing again at the end. State left behind shows up on the second try.

For something measured, such as speed, write down first what result would change your mind. Measure before and after in the same way, several times. Say how much it varies, and rule out that you timed a cache, an error or an empty case.

## 3. Report it straight

One line for each promise:

- **Seen:** what you did and what came out, short enough to repeat
- **Not checked:** why, and how somebody can
- **Failed:** what happened, word for word

Do not change a check to make it pass. If you had to touch a test that decides whether the work is done, say so first.

Never write "should work". If you fixed something along the way, start the list again. End with anything you left running or created, and remove what is yours.
