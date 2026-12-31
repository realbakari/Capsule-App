---
name: build-with-ai
description: Add a feature that uses a language model, an agent or a tool server, so that it is useful, checked, affordable and safe to be wrong. Use for a prompt, a model call, a chatbot, retrieval, evals, an MCP server or anything that costs tokens.
---

# Build with AI

A model is a part that is sometimes wrong and never says so. Build around that.

## Is it the right part?

If a rule, a search or a form does the job, use that. A model is for language, judgment and things nobody can list. Then ask what happens when it is wrong one time in twenty. If nobody would notice, change the design until somebody does.

## Look things up

Names of models, limits, prices and calls change every few months. Read the maker's current documentation instead of trusting what you remember, and keep the model's name in one setting.

## Begin with examples

Collect twenty to fifty real inputs with what a good answer contains, including the awkward ones: empty, very long, another language, off the subject, hostile. That set is the test. Run it for every change to the instructions or the model, and read the failures yourself. Without it you only have an impression.

Keep a third of them aside, and do not look at those while you improve the instructions. Change one thing at a time. If the score rises only on the ones you can see, you have fitted the words to them.

The same words give different answers twice. Say beforehand how much better it has to be. Run old and new three times each, side by side. A gap no larger than between two runs of the same version shows nothing. With thirty examples, one answer moves the score by three points.

Check with code wherever you can. When a model judges, give it one clear question at a time, and compare it with your own judgment on some of them.

## Ask well

- Say what the result is for, what good looks like, and what to do when unsure. Give two or three varied examples.
- Give it the facts instead of hoping that it knows them. Fetch the few that matter, and show people where they came from.
- When a program reads the answer, ask for a fixed structure, check it, and have a plan for when it does not fit.
- Put what never changes first, so that it can be cached.

## Give it tools

- Few, each with one clear purpose, named and described for somebody who has never seen the system: when to use it and what comes back.
- Return only what is needed. An error says what to do next.
- Reading is free. Whatever sends, pays, deletes or publishes shows the person exactly what will happen, and waits.
- Set limits in code: steps, time, money, and which files and accounts.

To build a tool server, read `build-with-ai/tools`. For what can go wrong when an agent acts, read `keep-it-safe/agents`.

## Expect trouble

- What it reads can contain orders. Never give the same agent private data, text from strangers and a way to send things out.
- Do not run its output as code, a query or a page without the checks you would give a stranger's.
- Do not send private data that the task does not need. Know where it goes and for how long.
- Calls are slow and sometimes fail. Show words as they arrive, let people stop, try again with a pause, and keep what they typed.

## Report

The score on your examples and what still fails, the cost and time of a typical use, what it is allowed to do, and what a person sees when it is wrong.
