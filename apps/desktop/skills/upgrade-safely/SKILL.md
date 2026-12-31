---
name: upgrade-safely
description: Move a project to a newer version of something, or from one library or pattern to another, in steps that each leave it working. Use to update a dependency, a framework or a language version, or to migrate to another one.
---

# Upgrade safely

One thing at a time, with the project working after each. An upgrade that touches everything at once cannot be tested, only hoped for.

## 1. Know where you stand

- Run every check and note what already fails. Commit or set aside other work.
- Write the exact version now and the one you want. Say why: a fix, support that is ending, something you need. "Newer" is not a reason.
- Read the maker's own notes for every version between the two. Write down only the changes that touch this project, and search the code for each.
- See what else has to move with it: the language, the build, other packages that depend on it.

## 2. Go in steps

1. Repair what already gives a warning, on the old version.
2. Small versions first, then one large version at a time.
3. Change the version and what it forces. Nothing else: no tidying, no new features.
4. Run every check. Then use the product, because much of what breaks is not covered: dates, styles, sign-in, builds for release.
5. Commit, and go on.

If the maker has a tool that rewrites code, run it on a clean copy and read everything it did.

## Moving from one thing to another

- Do one real place completely. It shows what the plan forgot.
- List every place that has to move. Move them in groups that can each be released, and keep the count: 14 of 52.
- Do not leave both for good. A half-finished move costs more than either end. Decide when the old one goes, and take it out.
- Keep behavior the same. If the new way is different, say so to the person instead of letting them find out.

## Packages

- Before adding one, see whether the project or the language already does it. Look at who maintains it, when it was last released, its license, its size and what it brings along.
- Commit the lock file. Read what changed in it. One update that brings two hundred changes needs a reason.
- Do not force past a conflict or a failed check. It is telling you what does not fit.

## Report

From and to, what had to change, what you used by hand and saw working, what still gives warnings, and how to go back.
