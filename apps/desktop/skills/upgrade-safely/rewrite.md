# Write old code again, and show that it does the same

Moving to another language or framework is not an upgrade. Nothing carries over by itself, and what the old program does is often written down nowhere but in the program.

## Before you start

Ask what only the person knows: all of it or one part, whether the old one still builds and runs here, what was tried before, what is off limits, and which of its odd habits people rely on.

## 1. Learn what it does

- Write each rule with real values and where it stands: "Orders over 500 ship free, `cart.pl:212`". Open those lines again before you trust a rule. A comment alone proves nothing.
- The old program is the reference, also where it looks wrong. Copy the odd result and raise it apart. Somebody may depend on it.
- Say what will be left behind, and get a yes.

## 2. Record the old one

Run it on real inputs in a safe place, and keep what goes in and what comes out. Take keys and private details out of the recordings. Cover each rule, each kind of error, and the edges: empty, largest, rounding, dates, sorting, letter case, accents.

If the old one cannot run, say so plainly. Then sameness is not proven, only likely.

## 3. Build one part from end to end

Choose a typical part, not the easiest. Write the tests from the recordings before the new code. Write new code the way its own language is written, not the old lines word for word.

## 4. Compare by machine

- Send the same inputs through both, and let a script list the differences.
- Each difference is a fault or a decision. Only the person accepts one.
- Add at least ten inputs that nobody used while building.
- Break one line of the new code in a copy, and see the comparison fail. If it does not, it compares nothing.

## 5. Move over in parts

Run both side by side where you can, with the old one still in charge. Then hand over one part at a time, with a way back. Keep a table from old to new: moved, left behind on purpose, not done yet. Take the old one out when the table is full, not before.

## Report

What was moved, how many inputs were compared and how many differed, which differences the person accepted, and what could not be compared.
