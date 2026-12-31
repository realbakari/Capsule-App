# Motion, touch and speed

## Should it move?

| How often it is seen | Do this |
|---|---|
| Hundreds of times a day, or from the keyboard | Nothing |
| Tens of times a day | A change of tint, 150 ms or less |
| Now and then: a dialog, a panel, a notice | One plain move |
| Once: first use, a first success | Room for something special |

Name the reason in a word: it heard the press, it came from there, it changed state. If no word fits, leave it still. Text and figures people are reading do not move.

## How long and what curve

| What | Time |
|---|---|
| Press, to 0.97 of its size | 100 to 160 ms |
| Menu or popover, from 0.96 and clear | 150 to 200 ms |
| A label or icon that swaps | about 220 ms |
| A section that folds | up to 260 ms |
| Panel or sheet | 300 to 340 ms |

- Start fast and land softly: `cubic-bezier(0.23, 1, 0.32, 1)`. For something already on screen, `cubic-bezier(0.77, 0, 0.175, 1)`. Constant speed is for progress only. A slow start feels late, so do not use ease-in.
- Leaving takes about a fifth less time, by the way it came.
- A menu grows from its button and a dialog from its center. Nothing grows from zero.
- Bounce only after a flick, and little.

## Several at once

Pick the one thing that moves and let the rest come with it. A panel arrives with its rows already in it. Stagger only when the order means something, 30 to 80 ms apart and 300 ms in all, never on something opened often. Everything goes at once.

## It can be interrupted

- Anything that can happen twice in a second turns around from where it is. CSS transitions and springs do, but keyframes start over.
- Never block a click while something moves.

## Dragging

- Follow the finger exactly, from the point it grabbed. No easing until release.
- On release, use the speed as well as the distance. Give the speed to the spring.
- Past the end, resist instead of stopping.
- Set `touch-action` and capture the pointer on the web.

## Reduced motion

It means gentler, not broken. Keep fades and color, and drop movement, growth and loops. Build it with the animation, not after. Never leave something invisible because its entrance was turned off.

For everyone: whatever moves by itself for more than five seconds has a pause button, and nothing flashes more than three times a second.

## Every frame lands

- Move with transform and opacity. Width, height, margin, shadow and large blurs cost a layout or a repaint each frame.
- Name the properties, never `all`.
- Do not store a drag in app state on each move. Set it on the one thing that moves.
- When it stutters, find the cause first: what animates, what else is busy, what redraws, whether it gets worse with more rows. Add layer hints last, and measure.

## Waiting

Show nothing under 100 ms. A spinner comes after 300 ms and stays at least 500. Better are rows in the shape of what is coming. Progress never goes back.
