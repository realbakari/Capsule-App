---
name: start-project
description: Begin a new project from nothing. A running first version, a few choices written down, and room to grow without being rebuilt. Use when the folder is empty or somebody has only an idea.
---

# Start a project

The first day decides what is easy for years. Get one real thing working from end to end before anything is made general.

## 1. Agree what it is

Write three lines and show them: who uses it, the one thing they do with it, and how you will know that works. Ask only what changes the shape of the work, such as whether it needs accounts, works offline or handles money. Give the answer you would pick with each question.

## 2. Choose little, and choose what is proven

- Take what the person already knows or runs. Then take what is widely used, well documented and still looked after.
- Check the current version and its start command in its own documentation. What you remember may be a year old. Look up when support for it ends.
- Add a part when something needs it today. No queue, cache, second service or state library "for later".
- One database, one language and one place it runs is enough for almost every start.
- Say each choice in a line with what it costs, and which would be hard to change: the language, the shape of the data, how people sign in.

## 3. Build one thin slice

One path a person can walk: open it, do the thing, see the result, come back and find it still there. Use real words and data. Leave out settings, roles and themes until the slice works.

Name folders after what the product is about, such as `invoices`, not after kinds of file.

## 4. Put the basics in on the first day

- One command to install and one to run. Both work on a clean machine, so try them from a fresh copy.
- Formatting, types and one real test, run by one command and by whatever checks each push.
- Secrets in the environment. Commit a sample file with the names only, and ignore the real one before the first commit.
- A README with what it is, how to run it and how to check it. An `AGENTS.md` with the commands and the rules an agent would get wrong.
- Steps only a person can do, such as making an account or a key, in a list: the page to open, what to press, and where the value goes. Read them off the real page. Never make up what a dashboard looks like.
- Errors somebody can see: a clear message on screen, and a log that says what failed.

## Report

What runs now and how to see it, the choices with their costs, and the next slice you suggest. Say what is pretend, such as sample data or a sign-in that lets everybody in.
