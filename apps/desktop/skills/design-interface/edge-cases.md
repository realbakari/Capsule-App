# When the content is not kind

Sample data flatters a design. Put awkward but real data through it before someone else does. Change the data, not the view, and keep it as a test.

## Try these

- **Names:** one letter, 35 letters with a hyphen, accents stacked high (Đặng Thị Ngọc Hân), no spaces (王秀英), right to left (نور الهدى), an emoji first, none at all.
- **Things that do not break:** a long email address, an address with a query, a hash, a file name whose ending matters.
- **Numbers:** 0, 1 ("1 items"), 1,284,000, a negative, more than 100%, missing, 99 turning into 100 while you watch.
- **Lists:** none, one, a full page and one more, a thousand, one item ten times as tall, two with the same name.
- **Time:** just now, last year, tomorrow, never, close to midnight in another time zone.
- **Pictures:** missing, slow, very wide, very tall, dark on dark.
- **State:** loading, failed, partly loaded, not allowed, offline, out of date.
- **Room:** the narrowest window, the widest, largest text, 200% zoom, high contrast, dark, right to left, touch without hover.

## What to do with long text

- Wrap what names a thing. Two lines are fine.
- Cut the end of secondary text, with a way to read it all.
- Cut the middle where the ends differ: files, paths, addresses.
- Never cut a number, an amount or a date.
- Never shrink text to fit.

## Usual causes

- Pushed off the edge: a flexible child needs `min-width: 0`, or a layout priority in SwiftUI. The button beside it must not shrink.
- An icon squashed to an oval: fix its size.
- An avatar that floats beside three lines: align to the first line.
- Clipped accents: more line height, and no fixed heights around text.
- A blank line for a missing value: leave the line out.
- Wrong initials: split by what people see as letters, not by code units.

Report what you saw, worst first: broken, ugly, or one step from breaking. Say what held up too.
