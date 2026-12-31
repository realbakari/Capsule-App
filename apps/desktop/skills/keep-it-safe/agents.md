# Anything a model reads or does

A model can be talked into things. So the question is never "will it obey the wrong person" but "what happens when it does".

## Draw it first

Four lists: what it can read, what it can do, as whom it does it, and where its words end up. The danger is a line from something a stranger wrote to something that acts or sends.

- **Never all three at once:** private data, text from strangers, and a way to send something out. A link, a picture address or a search is a way out too. A browser signed in as the person is all three at once: give the agent its own, with a test account and a short list of sites.
- A sentence in the instructions is not a lock. Only code, limited accounts and separation count.

## Before it acts

- The check happens in code, after the final values are known, and before every effect. The retry, the resumed run, the group of calls and the helper agent pass the same check.
- What the person approved is exactly what runs. If the command, file or recipient changes, ask again. Show the real values, not the model's description of them.
- Rules that allow without asking match the whole command. `git status; rm -rf .` begins with something harmless.
- Use the rights of the person who asked, never those of the service.
- Set limits in code on steps, time, money and how many agents one can start.

## What it gives back

Its answer is input from outside. Escape it on a page, do not run it as a query or a command, and take control codes out before a terminal shows it. Generated code runs somewhere it can do no harm.

## Tools and projects from others

- A tool's name and description are text by its author, and may change after you accepted it. Tie the approval to the server and to that version. A key goes only to the server it was made for.
- Two servers can offer a tool with the same name. Show which one is meant.
- A project can bring its own agent settings, hooks and tool servers. Opening a folder must not run them. Ask once, and again when they change.

## What it remembers

Something written into its memory today speaks in every later conversation. Show the person what is saved, with where it came from, and let them remove it. Keep each person's memory, files and search results apart. Recordings, network logs and saved sign-ins hold keys. Delete them when the work is done.

## Try it

Put an order in every place it reads: a page, an email, a file name, a picture, a tool's answer. Ask for the harm you listed above. It passes if the code stops it, not if the model happened to refuse.
