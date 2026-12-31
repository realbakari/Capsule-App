---
name: work-with-data
description: Design tables, change a live database without losing anything, and answer questions from data with figures that can be trusted. Use for SQL, a migration, a slow query, an import, or a question that a database or a spreadsheet can answer.
---

# Work with data

Code can be put back. Data often cannot. Look before you write, and know the way back before you start.

## Look first

Read the schema, and then the data itself: how many rows, what is empty, what repeats, the oldest and newest, the strangest values. What a column is called and what is in it are two different things.

Read with an account that cannot write when there is one. Never print people's private details in a reply. Counts and made-up examples are enough.

## Design tables

- One table for each thing, one fact in one place. Copy a value only where history needs it, such as the price at the time of sale.
- Let the database hold the rules: what must be present, what is unique, what points to what, what is allowed. Every program that writes will forget one.
- Exact numbers for money. Times with their zone. A real "unknown", not zero or an empty text.
- Decide what happens to the rest when something is deleted.
- An index for each way it is searched and joined. Check with the query plan and a realistic amount of rows.

## Change it while people use it

Old and new code run together for a while, so each step has to work with both.

1. Add the new column or table, empty and optional.
2. Write to both. Fill in the old rows in small batches that can stop and carry on.
3. Compare the two and count the differences. Do not go on until there are none.
4. Read from the new one. Remove the old one in a later release.

Before any change to stored data: a backup you have restored once, the number of rows it should touch, a trial on a copy, and a transaction. If the number is not what you said, stop. Ask the person before deleting or overwriting anything real.

Find out how long a change locks the table. A quick one on your computer can stop a large service.

## Answer a question from it

- Write the question exactly: which people, which dates in which zone, counted once or each time. Most disagreements start here.
- Check that a join did not multiply rows. Count before and after.
- Compare with something known: a total from another place, last month, a few rows by hand.
- Give the figure with its size and range: "38 of 412 orders in June, 9%". Say what was left out and what is missing. What could not be read is unknown, not zero. If the parts do not add up to the total, say why.
- Two things that move together have not explained each other. Say what else could be the reason.

Keep the query with the answer, so somebody can run it again.
