---
name: design-interface
description: Design and build a screen, page or app that looks decided rather than generated. Covers websites, Mac, iPhone, Watch, TV, Vision and Android, from the first directions to the last check. Use for anything people will see that is new or being redesigned. If the screen is there and only looks unfinished, use refine-interface.
---

# Design an interface

Good design is a set of choices made once and kept. Make them on purpose, then hold every screen to them.

## Begin with what is there

1. Find the project's colors, type sizes, spacing and components: CSS variables or a theme on the web, an asset catalog or theme file in an app. Use them by what they are for ("muted text"), never by the nearest value: two can be the same gray today and mean different things. If none fits, do not write a value into the screen. Say what is missing and ask. A product keeps its own fonts, colors and voice.
2. If there are none, write a short list first and show it: two or three backgrounds, two or three text colors, one line color, one accent, and only the status colors it needs. Give each its use and what it is never for: "muted: captions and dates, never a disabled label".
3. Say in one sentence what a person came to this screen to do. That gets the most room and the strongest ink.
4. List every state it can really be in: first use, loading, empty, one, many, partly failed, no permission, offline, done. Find them in the code. A screen drawn only for the good day is a third of the work.

A screen that is already there shows what the project does, not that it is right. When sources disagree, the person's aim comes first, then the project's written rules, then what most of its screens do.

## Open what the work needs

The files beside this one go further. Ask for one by its full name, such as `design-interface/web`.

- **The platform, before you draw:** `web`, `mac`, `iphone`, `android` or `devices`
- **The kind of screen:** `settings`, `assistant` or `data`
- **The finish, before you call it done:** `type`, `words`, `motion`, `access` and `edge-cases`
- **The rules behind all screens:** `system`

## Show directions before you polish one

For a new screen or a redesign, offer two or three that differ in layout, density or what leads. Two that differ only in color are one direction. Name each by what it is ("Quiet", "Dense"), use real words and numbers in all of them, and say when each is the right choice and what it costs. Build them inside the real screen, beside its real header and data, with a small switch that never ships. Alone on an empty page every direction looks fine. If two come out alike, begin one again from another idea.

Then stop and let the person pick. The answer is often "the top of this with the list of that". Build that properly, and remove the rest. Do not blend them on your own.

## When there is a design already

Work from the file or picture you were given. Before any code, write a table: each part, its size, spacing, type and color, and which component of the project it is. Say where the design and the project disagree, and ask which wins. Take logos and icons from the source and never redraw them. Then put your screen beside the design, at the same size and in the same light or dark, and go down the table row by row.

## Hold to these

- **Color is a signal.** Gray does the layout. One accent means "selected" or "look here". Amber means it waits on the person. Red means it failed or will destroy something. Use red for decoration once and people stop believing it.
- **One thing speaks.** One filled button and at most one moving thing to a screen. When several things are true, the most important one gets the voice.
- **Do the reading for them.** Give the answer before the details, name the step instead of "Working", and hand over one clear thing to decide.
- **Space before lines.** Use 2, 4, 6, 8, 12, 16, 20 and 28. Leave 8 inside a group and 20 or more between groups. Reach for a line only when space is not enough, and for a box last.
- **Few sizes.** At most seven text sizes, two weights and three corner radii. An outer corner is the inner corner plus the padding between them.
- **Real content.** Real names, numbers and dates. Every button is a verb. A disabled one says why, but keep the button that sends a form enabled, so that pressing it shows what is missing.
- **Everything answers.** A press shows at once, a menu grows from its button, and a label that changes keeps its width.

## Use the platform's own controls

A menu, dialog, sheet, date picker or long list hides months of focus, keyboard and screen reader work. Take the system's, or the library the project already uses, before you draw one.

- Two or three choices that never change are shown side by side, not hidden in a menu.
- Open a detail in its place before you reach for a dialog, and never put a dialog on a dialog.
- A good default beats another setting.
- What goes somewhere is a link. What does something is a button.

## Leave these out

Gradient text, a purple glow, a colored stripe down a card, emoji as icons, a card inside a card, three equal feature boxes, a badge over every heading, everything centered, a sparkle on anything clever. Cream paper with a serif and a clay accent. Near black with one acid color. The same round card with the same soft shadow, again and again. An arrow on every link.

Each is what a screen gets when nobody decided, and this list will be out of date soon. So test your plan: is it what you would draw for any product like this one? Change the parts that are the same, unless the person asked for them. Put a decision there: one strong heading, one real picture of the product, plain type and space.

## Before you call it done

Look at it running, at its real size, in light and dark.

1. Half close your eyes. Is the subject seen first, and what waits on the person second?
2. Count the colors that are not gray. There is one accent, plus the statuses really present.
3. Try a long name, nothing at all, one item, a thousand items, and the largest text.
4. Go through it with only the keyboard, then with reduced motion on.
5. Watch each change of state. Nothing jumps, and no empty screen flashes by.
6. Point at each line, box, icon and label, and say what a person would miss without it. Take out what has no answer.

Say what you changed, largest first, and what you could not check, such as "not seen on a phone".
