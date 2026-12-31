---
name: shape-code
description: Decide how code should be divided before writing it. Data, states, boundaries and interfaces that make the wrong thing hard to do. Use for a new feature or module, a data model, an API, an architecture choice, or to refactor code that has become tangled.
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

## Do much with little

Every file is one more place to look, to keep in step and to get wrong. A project slows down from what was added, seldom from what is missing.

1. Look for what does this already, or nearly: search by the idea, in several words. Extend that. A second helper, component or type for the same thing is a fault, even when it is better.
2. Put new code in the file that already owns the subject. Start a new file when the subject is new, or when part of the old one is read and changed on its own. Length alone is no reason, and neither is tidiness.
3. Leave out the folder with one file in it, the file that only passes calls on, the interface with one user, the setting nobody asked for, and the page that differs from another by a word.
4. When you replace something, remove the old one in the same change.

To see whether it worked, follow one feature from the screen to the data. If that takes more than about five files, ask what each one is for. At the end, count the files and lines you added and removed. If the number surprises you, look again.

## For anything others call

An API, a command, a library or an event is a promise.

- Name things as the caller sees them. One word for one idea, everywhere.
- Errors say what was wrong and what to do, with a code a program can read.
- A call that changes something can be repeated safely, because it will be. Take a key from the caller, or work towards an end state. Ask what is left if it stops after each line, and whether the next try would recognize it.
- Lists come in pages from the first day. Times carry their zone. Money is a whole number of the smallest unit, with its currency.
- Add, do not change. If something must go, run old and new side by side, move the callers, then remove it.

A command that agents or scripts will run needs a flag for every question it asks, real examples in its help, a way to show what it would do, and a result a program can read.

## Change the shape of code that already works

1. Hold its behavior still first. Record what it does for real inputs, the odd ones too, or write tests on the old code. Types are not enough.
2. Name the shape you would build today, in a few lines. If it is not clearly easier to read or to change, stop here.
3. Remove what is not needed, and join files that always change together. Then move in small steps, with the record matching after each.
4. Move every caller in the same go. After a rename, search the text, the settings and the documents too.
5. If you find a bug, keep it, and report it apart. A change of shape that also changes behavior can no longer be checked.

Compare old and new at the end, by running both. If the result does not read better, take it out.

## Try to break it on paper

Sketch two arrangements that really differ. Walk each through the usual case, a failure halfway, two people at once, and the change most likely to be asked for next. Take the one with less to explain.

Leave a short note where the code lives: what was decided, what else was considered, and what would make you change your mind.
