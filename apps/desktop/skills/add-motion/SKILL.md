---
name: add-motion
description: Decide whether something should move, then build the motion so it is quick, can be interrupted and respects reduced motion. Use when something should animate, open, slide or feel alive, or when an existing animation feels slow or wrong.
---

# Add motion

Motion explains a change: where something came from, where it went, or that a press was heard. If it explains nothing, do not add it.

## Decide first

| How often a person sees it | What to do |
| --- | --- |
| Hundreds of times a day, or from the keyboard | No motion |
| Tens of times a day, such as a menu in a tool | A change of tint, or a fade of 150 ms or less |
| Now and then: a dialog, a panel, a notice | One plain move, 150 to 350 ms, longer for larger things |
| Once: a first run, a finished job | Up to a second, and the person can go on without waiting |

Then finish this sentence: "It moves so the person can see that …". If you cannot, stop and say so. Taking an animation out is also a good result.

## Build it

Use the project's own curves, times and library where it has them.

1. **Use the cheapest tool that works.** A CSS transition for a change of state, because it can turn round halfway. Keyframes only for what runs by itself. A library for a gesture, a spring, or one thing becoming another.
2. **Move `transform` and `opacity`, and name them.** Never `transition: all`. Width, height and margin make the page lay itself out again on every frame.
3. **Start fast and settle.** An ease-out such as `cubic-bezier(0.23, 1, 0.32, 1)` for what appears, ease-in-out for what crosses the screen. Never ease-in for something a person is waiting for. A spring is for what a finger moves. It bounces only after a flick, and little.
4. **Begin close to the end.** A menu scales from 0.96, a dialog from 0.98, never from 0. Travel 4 to 12 pixels. Grow from the button that opened it.
5. **Leave faster than you arrive**, by about a fifth, and the way it came.
6. **Never block.** The control works from the first frame, and focus moves at once.
7. **Be still at the start.** What is on the screen when it first opens does not animate in, unless that is the point.

A press scales to about 0.97 at once and returns on release. Several items start 30 to 80 ms apart and finish within 300 ms, and only when their order means something. For times by size, read the motion chapter of the design-interface guide.

## Reduced motion

Under `prefers-reduced-motion`, drop travel, scale and anything that loops. Keep a short fade where it still explains the change. A stylesheet rule does not reach motion made in JavaScript, so check both. Read how long the thing moves and how far, with the setting off and then on. If the numbers are the same, the setting is ignored. Nothing may depend on the motion to be understood.

## Check it

Click it five times quickly. It should turn round from where it is. Then set the playback rate to 0.1 in the browser's animation tools, or record it and go through the frames, and watch each way once: a jump at the first or last frame, text that blurs or stretches, something behind that shows through. Then watch it at full speed on a busy page.

Report your sentence, the time and curve, and what happens under reduced motion.
