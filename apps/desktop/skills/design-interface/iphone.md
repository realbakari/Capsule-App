# iPhone and iPad apps

Held in one hand, looked at for seconds, often interrupted. Each screen does one job.

## Layout

- The main action sits low, where a thumb reaches. Targets are at least 44 by 44 points, with the hit area larger than the drawing when needed.
- Content runs behind the bars to the edges of the screen, while text and controls stay inside the safe area. Nothing important sits under the island or the home indicator.
- A tab bar holds two to five places, and never an action. A stack goes deeper. A sheet is a short task that returns to where it began. Swiping back always works.
- Large titles on top-level screens, small ones below. One filled button.
- On iPad use the width: a sidebar and two columns, a pointer and a keyboard, not a stretched phone.

## Windows that change size

A window changes size while the app runs: on iPad, in split view and on a folding phone.

- Ask how much room this view has (its size class, `ViewThatFits`), never which device it is or how big the screen is. Do not lock the direction or ask for the full screen.
- Read the safe area where you use it, every time. Its left and right can differ, a bar can stay on one side, and it can change when the size does not. Never store it or write a bar's height as a number.
- On a folding phone the closed screen is one column and the open one shows the list and the item together. Opening or closing it keeps the selection, the draft and the place in the list, and every action exists on both.
- Nothing pressed or typed into sits on the fold. A grid with an even number of columns splits cleanly there. `NavigationSplitView` and the system's bars handle the rest, including moving a bar to the side, so do not force one to the bottom.
- Say which toolbar actions must stay when room runs out, and let the system put the others in its menu. Give each a name, because that menu shows words.

## Text and access

- Use text styles (`.body`, `.headline`), never a fixed size, so the person's own text size works. At the largest sizes rows stack and scroll instead of cutting text off or shrinking it, so no fixed height around words. `@ScaledMetric` grows the spacing with it.
- Every icon button has a label for VoiceOver, in words a person would say. A row reads as one sentence, titles are marked as headers, and pictures that only decorate are hidden. State is never color alone.
- Anything tapped is a `Button`. A tap gesture on a plain view is invisible to VoiceOver and to a keyboard.
- Text has a contrast of at least 4.5 to 1, or 3 to 1 when it is large. Work it out with any see-through layer included, in light and in dark.
- Put a whole sentence in one string with its values inside. Pieces joined together cannot be translated. Use leading and trailing, never left and right.
- Support bold text, Increase Contrast, Reduce Motion and Reduce Transparency.

## System parts first

- `NavigationStack`, `TabView`, `.sheet` with `.presentationDetents`, `Menu`, `.confirmationDialog`, `.searchable`, `.refreshable`, `.swipeActions`, `ShareLink`. Built with the current SDK, bars and sheets get the system's look by themselves, so do not paint over them.
- Glass is for floating controls, never for the content. Related buttons share one piece.
- SF Symbols at the weight of the text beside them.

## Touch

- A press shows on touch-down. While a finger drags, the thing follows it exactly. On release a spring takes over at the finger's speed.
- Decide where a flick lands from where it was heading. A short, fast flick counts as much as a long drag.
- Haptics mark a real moment: something snapped, landed or failed. Not every tap.
- A swipe is a shortcut. The same action is also somewhere visible.

## Keyboard and forms

- The right keyboard and `textContentType` for each field, so codes, names and passwords fill themselves. The return key says what it does. The field in use is never under the keyboard.
- Ask for as little as you can. Offer a picker or a scan before typing.

## Permissions, waiting and offline

- Ask for a permission when the person taps the thing that needs it, and say why in one line first. If they refuse, the rest still works.
- Show the last content at once and refresh quietly. Say so when it is old or offline. Work typed without a connection is kept.
- Keep the person's place when they come back after an hour.

## Check

The smallest and largest phone, a window dragged narrow and wide, a folding phone open and closed, largest text, dark, landscape if you allow it, with the keyboard open, with one hand. A simulator does not show heat, a dropped frame or how a gesture feels. Say if you have not used a real phone.
