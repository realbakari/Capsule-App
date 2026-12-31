# Type

Most of a screen is words. If the type is right, little else is needed.

## Begin with the kind of page

| Page | Body text | Line height | Width of a line |
| --- | --- | --- | --- |
| A tool used all day | 13 to 15 px | 1.35 to 1.6 | up to 640 px |
| Something to read | 16 to 18 px | 1.5 to 1.65 | 45 to 65 characters |
| A page that sells | 16 to 18 px, headings 32 to 64 | 1.5 to 1.6, headings 1.05 to 1.15 | headings by phrase |

A tool needs small steps at the small end: 11 for shortcuts, 12 for file names, 13 for help, 14 for labels, 15 for text. Four to six sizes are enough for a screen. The project's own scale wins over every number here.

## Make the order visible

- Use one lever, seldom two: space, then size, then weight, then color. If everything is loud, nothing is.
- A heading belongs to what follows it. Leave three to four times more space above it than below. Even at the size of the text it then reads as a heading.
- Put 4 pixels between a label and its help, and about 24 between one row and the next. When that works, the line between them can go.
- Half close your eyes. You should see the groups as gray blocks before you read a word.

## Tune it to its size

- Large type is set tighter: letter spacing of -0.02em at 32 px, -0.03em from 48. Small capitals need more, 0.06em to 0.09em.
- Give line height without a unit, so it grows with the text.
- Two fonts at one size do not look the same size. Compare the height of a small x. Code inside a sentence is about 0.875em. A serif beside a sans often needs 15 to 20% more.
- Before you choose a font, set your smallest label in it. Can you tell I, l and 1 apart? Does "rn" look like "m"?
- One family is enough. A second one has a job, such as code or headings.

## Lines and breaks

- `text-wrap: balance` for headings, `pretty` for paragraphs. Break a large heading where a speaker would pause.
- Keep a number with its unit, using a space that does not break. Short labels, tabs and table headings stay on one line.
- Do not justify narrow columns.
- Cut with CSS, not with three dots typed in the text. Where a box hides what overflows, look at the tails of g, p and y.
- Digits that change or line up have equal widths: `tabular-nums`.

## Loading

The page must not jump when the font arrives. Give the fallback the same width with `size-adjust`, or let the framework do it. Send only the scripts the page uses. Names in a language menu use the system font, or one word loads a whole alphabet.

## Chinese, Japanese and Korean

- Put the Latin font first in the list, so that letters and digits come from it.
- The characters fill their square. Give prose a line height of 1.7 to 1.85 and 30 to 40 characters to a line. Nothing under 12 px.
- Never tighten the letter spacing, and use no italics. Weight or quotation marks give emphasis.
- Set `lang`, because one character is drawn differently in each country. `line-break: strict` keeps a full stop off the start of a line.

## Check

Look at it at the real size, in light and dark, at 375 pixels wide, and with text at 200%. Read one full paragraph. If you lose your place at the end of a line, it is too long or too tight.
