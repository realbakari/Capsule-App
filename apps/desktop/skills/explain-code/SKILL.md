---
name: explain-code
description: Explain how a part of this project works and why it is built that way, so that somebody can change it safely afterwards. Use when somebody asks how something works or why it is there, or meets an unfamiliar part. When something is broken, use find-the-cause.
---

# Explain the code

Read, do not edit. The person should be able to change this part afterwards without asking you again.

## Find out

1. Say in one line what you take the question to be, then begin. Do not ask unless two readings lead to different parts of the project.
2. Start where it starts: the press, the request, the command, the timer. Follow one real case through to what the person sees or what is stored. Open every file on the way. A name is not evidence.
3. Note who owns each piece of state, where it can fail, and what surprised you.
4. If the question is why, read the history of those lines with `git log -L` or `git blame`, and the pull requests they name. Quote what the author wrote. Where the record is silent, say so and mark your own guess as a guess.

## Tell it

Match the length to the question. One function takes a paragraph. For a larger part, use this order and leave out what adds nothing:

- **What it is for**, in two sentences without a file name.
- **One case from start to end**, in order, with `file:line` at each step.
- **The few ideas needed to follow it.** Name each once and keep the name.
- **What to know before you change it:** what depends on it, what looks wrong but is on purpose, and what is wrong.

Say what happens, not what the code is like. "It keeps the last 50 results in memory" says more than "it has a caching layer". If more than three parts talk to each other, draw them, and add one part at a time.

End with what you did not read.
