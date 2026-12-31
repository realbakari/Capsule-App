---
name: plan-change
description: Turn a request into a short plan of steps that can each be checked, with the risky part first and the choices left to the person named. Use before a change that touches several files, has more than one good answer or is hard to undo.
---

# Plan a change

Write the plan and stop. Do not begin the work until the person says so.

If the whole thing is one obvious edit, say that no plan is needed and what the edit is.

## Learn enough to decide

1. Read the code it touches and how the project already does something similar.
2. Write what will be true when it is done, as something a person can see or run. "Search is better" cannot be checked. "Typing `inv` lists the three invoices" can.
3. Write what stays as it is. This is where most plans go wrong.
4. Think of two ways to do it that really differ, not one and a straw man. Choose the one with less to maintain, and say in a sentence what the other did better.

Look up what you can. Ask only what the code cannot tell you and the plan depends on, all at once, each with the answer you would pick.

## Order the steps

- **Put the doubt first.** If one part might not work at all, try that before building on it.
- **Remove before you add.** What is in the way goes first, as its own step.
- **Make each step whole.** After it the project runs and a check passes. If a step needs "and" twice, split it.
- **Mark what cannot be undone.** Data that changes shape, something published, something deleted. Say how to go back, or that there is no way back.

## Write it

Keep it to one page:

- **Done when**
- **Not included**
- **Steps**, numbered: what changes, in which files, and the check that ends it
- **Risks**, with what you will do if they happen
- **Your decision**, only if there is one

No code, unless a type or a format is the decision itself.
