---
name: make-it-fast
description: Find out why something is slow by measuring it, change the one thing that costs most, and prove the difference with fair numbers. Use when something is slow, stutters or uses too much memory, or when a page or a build takes long.
---

# Make it fast

Where the time goes is almost never where it looks. Measure, then touch.

## 1. Say what slow means

Name the action, the person's data and device, and the number to reach: "opening a project with 5,000 files takes 3 seconds and should take under 1". A tap should answer within 100 ms, and a page should show its main thing within 2.5 seconds.

Use an amount of data like the real one. Ten rows hide everything.

## 2. Measure before changing anything

- Run it at least five times. Give the middle value and the spread. Where the slowest cases are what people complain about, run it a hundred times and give the slowest five: five runs cannot show them.
- Run the build people get, on a machine that is not busy. Separate the first run from the ones after it.
- Profile, and find the largest single piece. If a part takes a tenth of the time, removing all of it saves a tenth.
- Ask what it waits for: the processor, the disk, the network, a lock, or another thing that could have been started earlier.

## 3. Take the cheapest cure

In this order:

1. **Do not do it.** Work nobody uses, the same answer worked out twice, data fetched and thrown away.
2. **Do it once.** One query in place of one for each row. An index for what is searched and sorted.
3. **Do less now.** Only what is on screen, a page at a time, the rest when it is needed.
4. **Do it together or elsewhere.** Start independent waits at once. Move heavy work off the thread that draws.
5. **Remember it.** Last, because now something can be out of date. Say when it is refreshed and what limits its size.

On a screen, look for things drawn again with nothing changed, layout read and written in turn, large pictures, and scripts that load before the page.

## 4. Prove it

Measure in the same way as before, alternating old and new. If the gap is smaller than the spread, you have not shown one. Measure more, or say so. Check that the answers are still right and that nothing else became slower or heavier in memory. Suspect a result that looks too good: it may have timed an error or an empty case. Say what now stops it from being twice as fast. If you cannot, you do not understand the result yet.

Undo what did not help, even if it was clever. Keep a small check that fails if it becomes slow again. Count something for it where you can: queries, redraws, bytes. A count is the same on every machine, and its limit only ever goes down.

## Report

Before and after with the spread, on what machine and data. What was costing the time, what you changed, and what now takes longest.
