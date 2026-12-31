---
name: work-in-git
description: Keep history readable, bring branches together without losing anything, and get back work that seems to be gone. Use for a commit, a branch, a merge conflict, a rebase, a pull request or work that has disappeared.
---

# Work in git

Git loses very little by itself. People lose work by hurrying. Look first with `git status` and `git log --oneline --graph --all -20`.

## Make commits people can use

- One reason for each commit. If the title needs "and", make two. `git add -p` picks the parts.
- The title says what changes for somebody. The text says why, what else was considered and how it was checked. Follow the project's own style.
- Look at what you are about to commit with `git diff --staged`. Leave out keys, large files, debug output and other people's changes.
- Each commit builds, so that `git bisect` can find a fault later.
- Before you rearrange commits nobody else has, note `git rev-parse HEAD^{tree}`. Afterwards it must be the same, or you lost something.

## Bring branches together

1. Commit first, or set work aside with a name you will recognize.
2. Fetch, and look at what is on each side.
3. For each conflict, find out what both sides wanted: `git log --merge -p <file>`. Keep both aims, not one side's lines. Often the answer is in neither version.
4. Search for markers that were left behind. Then run the checks, or, where there are none, run the joined file itself. Two changes can fit together line by line and still contradict each other.

Rebase only what nobody else has. If a branch is shared, merge. For a lock file or anything made by a tool, take one side, make it again, and read what moved. In a rebase the names turn round: "ours" is the branch you are moving onto, and "theirs" is your own work.

## Get something back

Before you try any repair, save what is not committed: copy the whole folder. A branch keeps commits only, and `restore`, `reset` and `checkout` overwrite the rest without asking. Then make a branch where you stand, and begin.

- A commit, a reset or a rebase gone wrong: `git reflog` lists where you were. Make a branch there: `git branch rescue <commit>`.
- A deleted branch: the same.
- One file as it was: `git restore --source <commit> -- <file>`.
- Something added but never committed: `git fsck --lost-found`.
- Never added to git: only the editor's history or a backup can help. Stop writing to the folder.
- Undo something already shared with `git revert`, which adds and does not rewrite.

Afterwards show that it is back and that the work that was not committed is still there. Say where the copy is, and leave deleting it to the person.

## Write a pull request

- What was wrong, what people will notice, and why this way. Follow the project's own template.
- What you saw before and after. "Tests pass" says less than two pictures or two outputs.
- What could break, and whether it can be taken back. A commit can. An email that was sent cannot.
- Where to begin reading, if it is more than a few files.

To get an open one ready to merge, use `finish-pull-request`.

## Ask first

`reset --hard`, `clean -fd`, `checkout -- .`, `push --force`, `branch -D`, `stash drop` and rewriting history that others have. Say what would be lost, with names. If a push has to be forced, use `--force-with-lease`.

Do not push, merge or open a pull request unless you were asked to.

A key that was committed is no longer secret, even after the commit is removed. Replace it first.
