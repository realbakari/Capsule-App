---
name: refine-interface
description: Take a screen that works and make it look finished. Spacing, type, color, states and wording, checked up close in light and dark. Use when a screen works but looks plain, uneven, crowded or slightly wrong. For a new screen or a redesign, use design-interface.
---

# Refine an interface

Change how the screen looks and reads, not what it does. If you find a bug on the way, name it at the end and leave it.

## Look before you edit

1. Run the app and open the screen with real content: a long name, an empty list, a full one, an error.
2. Take one picture of the whole screen and one of each part at twice its size. Faults of one or two pixels only show up close.
3. Say in one sentence what a person came here to do. That should be the first thing the eye lands on. If it is not, fix that before anything smaller.
4. Find the project's own tokens and components, and use them. A choice the project makes everywhere is its style. If the same thing is done two ways, count the places for each and ask which stays.
5. Before you change a shared part, find every screen that uses it. Look at the first, the middle and the last on that list afterwards, so that you do not pick the ones that look right.

## Work from large to small

**Order.** One leading element and one filled button to a screen. Make the rest quieter by size, weight or color, one of them at a time.

**Space.** The gap between groups is at least twice the gap inside one. Use space before a background, and a background before a line. Left edges line up down the whole screen, and icons share one box size so their labels do too.

**Shape.** An outer corner is the inner corner plus the padding between them. Center by eye where the numbers look wrong: a play triangle, or a button with an icon at one end. Borders divide, shadows lift.

**Type.** Two weights and three sizes at most in one area. Lines of 45 to 65 characters. Text of three lines or more needs a line height of 1.4. A heading has three to four times more space above it than below. Numbers that change or line up use tabular figures. Text that is cut off can be read in full somewhere.

**Color.** Measure contrast on the background that is really behind the text: 4.5 to 1, or 3 to 1 for large text, icons and the edge of a field. A color has one meaning, and never carries it alone. Dark mode gets its own values, with raised surfaces lighter.

**States.** Rest, hover, focus, pressed, busy, disabled and failed, all the same size. Focus is visible from the keyboard. The part you can hit is at least 24 points, or 44 for a finger. Hover styles apply only where there is a pointer.

**Words.** A button names the action: "Delete branch", not "OK". An error says what to do next. An empty screen says how to fill it.

## Leave these out

The list in `design-interface` holds here too. The usual ones are a card inside a card, a badge on everything and a line under every row.

When two fixes work, take the one that deletes something.

## Finish

Take the same pictures again in light and dark, at the narrowest and widest size, and with large text. Compare them with the first ones, at twice the size. For the type, read `design-interface/type`. Report what changed, largest first, one line each, and what you could not check.
