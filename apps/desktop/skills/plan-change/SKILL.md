---
name: plan-change
description: Turn a request into a short plan of steps that can each be checked, with the risky part first and the choices left to the person named, then carry it out. Use before a change that touches several files, has more than one good answer or is hard to undo. For how to divide the code itself, use shape-code.
---

# Plan a change

**When to wait.** If you were asked for a plan, write it and stop. If you were asked for the work, write the plan short and carry on, unless it holds a choice that belongs to the person or a step that cannot be undone. Then ask about that first.

If the whole thing is one obvious edit, no plan is needed. Make it.

## Learn enough to decide

1. Read the code it touches and how the project already does something similar. Open the files yourself. Somebody's summary of them is not enough to plan on.
2. Write what will be true when it is done, as something a person can see or run. "Search is better" cannot be checked. "Typing `inv` lists the three invoices" can. Look that it is not true already.
3. Write what stays as it is. This is where most plans go wrong.
4. Think of two ways to do it that really differ, not one and a straw man. Choose the one with less to maintain, and say in a sentence what the other did better.

## Ask well

Look up facts yourself. Decisions are the person's, so never answer one for them quietly. Ask after you have read and before you choose. The usual holes are what happens when it fails, what becomes of old data, who may do it, and what is off limits.

- Ask everything that can be answered now in one go, numbered, each with your pick and worded so that "yes" accepts it. A question that hangs on another waits for its answer.
- If a small trial can settle it, run the trial in a scratch folder instead of asking.
- If it is about how something looks or feels, build a throwaway and let them react to that.

## Order the steps

- **Put the doubt first.** If one part might not work at all, try that before building on it.
- **Remove before you add.** What is in the way goes first, as its own step.
- **Make each step whole.** After it the project runs and a check passes. If a step needs "and" twice, split it.
- **Mark what cannot be undone.** Data that changes shape, something published, something deleted. Say how to go back, or that there is no way back.

## Write it

Keep it to one page. If it will not fit, the work is more than one piece: see `divide-work`.

- **Done when**
- **Not included**
- **Steps**, numbered: what changes, in which files, and the check that ends it
- **Risks**, with what you will do if they happen
- **Your decision**, only if there is one

No code, unless a type or a format is the decision itself.

## Carry it out

Take the steps in order, and run each check before you start the next. The first step should already do something real from end to end. When the plan turns out to be wrong, stop and say what you learned and what changes. A plan that is bent quietly is how a person gets something they did not agree to. At the end, go through "Done when" with `prove-it-works`.
