# Project memory

A project's memory is a short list of notes, such as "Run the tests with
`make check`". Capsule gives it to every agent at the start of a conversation in
that project, so what one agent learned reaches the others.

## Add a note

- Type `/remember` and the note in the message box.
- Or open **Project settings**, find **Memory**, write the note and choose
  **Add**.

Conversations that have already started do not get new notes.

## Decide on a suggestion

An agent can suggest a note when it learns something useful. The suggestion
appears over the message box and in **Project settings**. Choose **Keep** to use
it or **Dismiss** to drop it. A suggestion reaches no other conversation until
you keep it. An agent in a temporary conversation cannot suggest one.

## What to keep here

Use memory for short facts. Put rules that belong with the code in `AGENTS.md`,
which is shared through Git. Notes stay on this computer.

| Good to keep | Leave out |
| --- | --- |
| “The test database is on port 5433.” | “Write good code.” An agent can do nothing with it. |
| “`make check` takes six minutes. Run one file’s tests while you work.” | “The API is in `src/api`.” The agent can see that. |
| “Never edit `generated/`. Change the schema and run `make gen`.” | A password or a key. Capsule refuses those. |

A project holds up to 60 notes of 600 characters. Capsule refuses a note that
looks like it holds a password or key. If the notes are too long to send whole,
the newest go first.
