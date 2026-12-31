---
name: write-docs
description: Write the guide, README, reference or decision note a project is missing, checked by doing what it says. Use when there is no explanation, or the one there is wrong. To make text that is already right easier to read, use clear-words.
---

# Write documentation

People do not read documentation. They look for one thing, and leave.

## Choose one kind

| The reader wants to | Write | It has |
| --- | --- | --- |
| get started | a first lesson | one path that works, with something to see after each step |
| do a certain thing | a how-to | the steps, and nothing about why |
| look up a fact | a reference | every option, its default and its limits, in the same order each time |
| understand | an explanation | the reason, what else was possible, what it costs |

Mixing them is why most pages fail. Link from one to another instead.

## Find out what is true

Read the code and run the commands. Do not write from memory or from the old page. Copy names, defaults and messages exactly. If the code and the old page disagree, find out which is wrong and say so.

Make what you can from the code itself. A list kept by hand is wrong within a month.

## Write it

- The title is what the reader would search for: "Restore a backup", not "Backup subsystem".
- First line: what this gets them. Then what they need before they start.
- One action in each step, as a command, with what they should see. Put a warning before the step it is about.
- Examples that run as they are, with believable values. Say what to replace.
- The usual case first, special ones after, and what to do when it fails, with the real message.
- Say what is missing or does not work yet.

## A README

What it is in a sentence, and what it looks like. How to run it. How to check a change. Where things are. Where to ask. Everything else goes somewhere else.

## A decision note

One page kept beside the code: the situation, the choice, what else was considered and why not, what gets harder because of it, and when to look again. Date it. When it changes, write a new one and link them.

## A page about how things stand

The time it was true, at the top. Then what changed since the last one, and what waits on somebody. Take each fact from its source again. If one cannot be fetched, show the old one and its date. Never fill it in from memory.

## Check

Follow it word by word in a clean folder, doing only what it says. Every place where you knew something it does not say is a hole. Try each link and command. Then remove a third: background, repeated warnings, sentences that announce the next one.

Say which pages you changed, what you could not try, and which old ones are now wrong.
