---
name: teach-agents
description: Write down how this project works for the next agent, in AGENTS.md or a skill, so the same mistake is not made twice. Use to write or shorten AGENTS.md or CLAUDE.md, or after the same correction was needed twice.
---

# Teach the next agent

An agent arrives knowing a great deal and nothing about this project. Tell it only what it would otherwise get wrong.

## Decide where it goes

- **A check that runs by itself:** best, when a rule can be tested. A test or a lint rule never forgets, and nobody has to read it. Look first for one that exists and is not connected. Its message says what to do instead. Show that it catches the mistake that really happened, and that it lets good code through. If it cannot tell for certain, or needs exceptions every week, use words instead.
- **`AGENTS.md`:** what matters in nearly every task: the commands, the traps, what must not be touched. It is read every time, so each line costs something every time.
- **A note in one folder:** an `AGENTS.md` there, for what matters only there. Not every agent opens it by itself, so name it in the main one.
- **A skill:** a way of working that is needed now and then, with several steps.
- **Nowhere:** what the code already shows, and what happened only once.

## Write `AGENTS.md`

- The exact commands to install, run, test and check, with how long they take if they are slow.
- Rules with their reason: "Do not edit `generated/`. It is written by `make types`." The reason lets an agent judge the case you did not think of.
- What to ask about first: money, live data, publishing, deleting.
- What finished means here.
- Each skill the project has, with the moment to open it: "Before you change a screen, open `product-screens`." Agents often leave a skill unopened that they only know exists.

Say what to do, not only what to avoid. If people here use a word in their own way, give it one line: what it means, and which words not to use for it. Leave out praise, history and general advice such as "write clean code". If something is broken often, look at whether the rule is unclear before you write it in capitals.

Read what is there first. Correct or remove an old line before you add a new one.

## Turn repeated corrections into rules

Start with one kind of work where the same remark keeps coming back. Collect real cases from reviews and finished changes, and link each one.

- Write what can be seen: "The button that deletes names the thing: Delete project." "Buttons are clear" helps nobody.
- Give each rule its reason, where it applies, its exceptions, and one bad and one good example.
- One remark, one picture or one finished screen is not a rule. Neither is what the code happens to do today.
- Keep apart what you saw, what you conclude and what is still open. The person accepts a rule. You only propose it.

## Shorten an old one

Go through it line by line. Take out tours of the folders, advice such as "think carefully", cures for faults that are gone, and whatever a test or a formatter already checks. Look for two lines that disagree, here or in a skill, and ask which one holds. Give each rule that stays its reason:

- Before: `NEVER touch the billing folder!!!`
- After: `Ask before you change billing/. Its totals go to the bank each night, and a wrong one cannot be called back.`

## Write a skill

A folder with a `SKILL.md`: a name, a description, then the steps.

- The description decides whether it is ever used. Say what it does and when to reach for it, in words people use when they ask.
- One job. Under a page or two, with rare details in files beside it.
- Give the judgment, not only the steps: how to choose, when to stop, what good looks like.
- Put work that is the same each time into a script.
- Keep a short list of traps, and add a line each time the skill goes wrong.
- No keys, no private names, no paths that exist on one computer.

## Try it

For a skill, write five requests that should start it and five that should not, as people type them, with file names and half the story. Let the second five be near misses that belong to another skill. Try each three times, because one try shows luck. If two skills fight over a request, say in each description what belongs to the other.

Give a new conversation a real task with the text, and another the same task without it. Compare what comes out, not how the text reads. What both get right was not the text's doing. Take out lines that keep making no difference. If the agent still goes wrong, first see whether it opened the skill at all. If not, mend the description. If it did, mend the text where it left the path.

A skill from somebody else is a program that runs with your rights. Read all of it first, with its scripts.

When you look back at finished work for lessons, point to the moment that taught each one. Without such a moment, leave it out.

Show the person the text before you save it, and say what you removed.
