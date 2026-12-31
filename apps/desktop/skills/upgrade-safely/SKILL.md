---
name: upgrade-safely
description: Move a project to a newer version of something, or from one library or pattern to another, in steps that each leave it working. Use to update a dependency, a framework or a language version, to migrate to another one, or to rewrite old code in a new language.
---

# Upgrade safely

One thing at a time, with the project working after each. An upgrade that touches everything at once cannot be tested, only hoped for.

## 1. Know where you stand

- See which database and services the checks use. If they are not made to be thrown away, stop and ask.
- Run every check, save the whole output in a file, and note what already fails. If there is other work not committed, ask the person what to do with it.
- Write the exact version now and the one you want. Say why: a fix, support that is ending, something you need. "Newer" is not a reason. Look at today's date and at when support for each version ends: one that installs may be out of support.
- Read the maker's own notes for every version between the two. Write down only the changes that touch this project, and search the code for each. Look hardest for changes that give no error: sort order, letter case, dates, rounding, encoding, a new default. Write a test for those first.
- See what else has to move with it: the language, the build, other packages that depend on it.

## 2. Go in steps

1. Repair what already gives a warning, on the old version.
2. Small versions first, then one large version at a time.
3. Change the version and what it forces. Nothing else: no tidying, no new features.
4. Run every check. Then use the product, because much of what breaks is not covered: dates, styles, sign-in, builds for release.
5. Compare with the saved output. Explain every result that differs, also a test that now passes.
6. Leave each step where it can be undone alone. Commit it if you were asked to commit.

If the maker has a tool that rewrites code, run it on a clean copy and read everything it did.

## Moving from one thing to another

- Do one typical place completely, not the easiest. Write down each step, each surprise and the command that proves it.
- If it is the same work many times, make that into a script, and prove the script by getting the same result on that first place.
- Then do four, then more. If a third of a group fails, stop and mend the recipe, not the places.
- List every place that has to move. Move them in groups that can each be released, and keep the count: 14 of 52.
- Do not leave both for good. A half-finished move costs more than either end. Decide when the old one goes, and take it out.
- Keep behavior the same. If the new way is different, say so to the person instead of letting them find out. To write old code again in another language or framework, read `upgrade-safely/rewrite`.

## Packages

- Before adding one, see whether the project or the language already does it. Look at who maintains it, when it was last released, its license, its size and what it brings along.
- Commit the lock file. Read what changed in it. One update that brings two hundred changes needs a reason.
- Do not force past a conflict or a failed check. It is telling you what does not fit.

## Report

From and to, what had to change, what you used by hand and saw working, what still gives warnings, and how to go back.
