# A design system

A system is a set of decisions somebody else can follow without asking you. That somebody is now often an agent, and an agent fills every gap with something plausible.

## Write down what each value is for

| Name | Value | Use it for | Never for |
| --- | --- | --- | --- |
| `text-muted` | gray 500 | captions, dates | a disabled label |

- Name a color for its job, not its look. Two jobs can share a value today and part tomorrow.
- "Never for" does more than "use for". It stops the wrong guess.
- Light and dark have the same names with values of their own.
- Keep it in one file the code really uses. A table beside the code is out of date in a month.

## When nothing fits

Do not write the value into the screen, and do not take the nearest one. Say what is missing and where, and ask: a new value for everybody, or an exception here with its reason written beside it?

## Look at what is there

Count before you change anything:

- **Missing:** the same loose value in many places, with no name
- **Not connected:** a name exists, and screens do not use it
- **Out of date:** the note says one thing and the code another
- **Double:** two components for one job. Give both with the number of places that use them, and ask which stays.

Before you change a shared part, find every place that uses it. Look at the first, the middle and the last on that list, so that you do not pick the ones that look right.

## Components

- Few, each with a job in one sentence, and the states it must have: rest, hover, focus, pressed, busy, disabled, failed.
- Offer choices that mean something, such as `danger`, not `red`. If a screen has to override a component, the component is missing something.
- A new one needs two real places that want it.

## Let a check hold it

- A rule that a machine can test goes into the linter: loose colors, sizes off the scale, a home-made button.
- The message says what to use instead, and what to do if that does not fit.
- Turn it on where there are no faults yet, then folder by folder, with a count that only goes down. A check that fails everywhere on its first day gets switched off.

## Try it

Give a new conversation only what is written, and ask for a screen. Then ask for something the system does not have. It passes if the first looks like yours, and if the second time it says what is missing instead of inventing it.
