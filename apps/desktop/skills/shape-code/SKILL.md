---
name: shape-code
description: Decide how code should be divided before writing it. Data, states, boundaries and interfaces that make the wrong thing hard to do. Use for a new feature or module, a data model, an API, an architecture choice or code that has become tangled.
---

# Shape the code

Most bad code is good lines in the wrong arrangement. Settle the arrangement while it costs a page of notes.

## Begin with the facts

1. Read how the project does this kind of thing now. Follow it unless you can say what it costs.
2. Write down the things this is about, what belongs to what, and what must never be true, such as a paid order with no amount.
3. Write how it will be read and changed: how often, how much, by whom, and by how many at once.

## Let the data carry the rules

- Give each state its own shape. `loading`, `failed with a reason` and `ready with rows` cannot disagree. Three true-or-false flags can.
- Keep each fact in one place and work the rest out from it.
- Check what comes from outside once, at the edge. Inside, trust the type.
- When the same `if` appears in three files, a table or a type is missing.

## Draw few boundaries, deep ones

- A good part has a small front and a lot behind it. If using it means knowing how it works, the line is in the wrong place.
- Divide by what changes together, not by step or by kind of file.
- Keep decisions apart from the network, disk, clock and screen, so they can be tested with plain values.
- Things point one way. If two parts need each other, one of them is in the wrong place.
- Wait for the second real use before you make something general.

## For anything others call

An API, a command, a library or an event is a promise.

- Name things as the caller sees them. One word for one idea, everywhere.
- Errors say what was wrong and what to do, with a code a program can read.
- A call that changes something can be repeated safely, because it will be. Take a key from the caller, or work towards an end state.
- Lists come in pages from the first day. Times carry their zone. Money is a whole number of the smallest unit, with its currency.
- Add, do not change. If something must go, run old and new side by side, move the callers, then remove it.

## Try to break it on paper

Sketch two arrangements that really differ. Walk each through the usual case, a failure halfway, two people at once, and the change most likely to be asked for next. Take the one with less to explain.

Leave a short note where the code lives: what was decided, what else was considered, and what would make you change your mind.
