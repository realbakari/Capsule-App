# Figures, tables and charts

## Figures

- Use the platform's formatter (`Intl` on the web, `.formatted()` in Swift), never strings joined by hand. Follow the person's language and region.
- Separate thousands in numbers people compare, not in years, ports or identifiers. Shorten (12.4K) only when space is tight.
- Show no more decimals than were measured. Progress rounds down, so 100% means finished. A small share reads "<0.1%", not zero.
- Durations use the two largest units: 1h 20m. A running clock uses 4:07.
- Recent times are relative ("5 min ago", "Yesterday"), then a date. The exact time is a hover or a tap away.
- Unknown is "—". Zero means zero.
- Use − for minus, – for a range, × for dimensions, and a space that does not break before a unit.
- Digits that change or line up have equal widths.

## Tables

- Numbers align right and words left, and each heading follows its column. The heading row stays in view.
- Sorting goes up, down, then back to the first order. Empty values are last both ways.
- Refreshing keeps the old rows until the new ones are ready.
- What to do with chosen rows floats over the table and never pushes it down.
- Too wide for the screen: scroll the table, not the page, or turn each row into a small list.

## Charts

- Ask whether a sentence or one large number says it better.
- Change over time is a line. Comparing amounts is a bar, from zero, sorted unless the order means something. Parts of a whole are one stacked bar, not a pie with nine slices.
- One scale to a chart. Two measures are two charts.
- Color says which or how. Passed is green and failed is red. Otherwise give one series the accent and leave the rest gray. Six at most.
- Label the line itself when there is room. Three to six round marks on the axis. Faint grid, or none.
- Every value can be read without a mouse and without color, for example in a table one click away.
- Say what it shows in the title: "Build time fell by a third", not "Build time".
