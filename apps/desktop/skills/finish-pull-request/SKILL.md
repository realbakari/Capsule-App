---
name: finish-pull-request
description: Take an open pull request to the point where a person can merge it, through conflicts, review comments and failing checks. Use when CI is red, when there are comments to answer, or to get a branch ready to merge.
---

# Finish a pull request

Ready is a list, not a feeling. On the newest commit: no conflicts, every check has run and passed, every comment is answered, and the description still says what the change does.

Merging is the person's. So are pushing and answering in their name, unless they asked for that. If they only asked where it stands, look, report and stop.

## 1. Look at all of it first

Read the request the change came from, the whole difference, every comment with its replies, and every check. Write down what stands between it and ready.

## 2. Conflicts first

Bring in the main branch and keep what both sides wanted (see `work-in-git`). Everything after this is judged on the joined code, so doing it last means doing the rest twice.

## 3. Each comment is a claim

Check it before you agree with it. Is it still true on the newest commit? Run the case it names. Then choose one:

- **Fix it.** The smallest change that answers the cause, with a test. Look for the same mistake elsewhere in the change.
- **Answer it.** It does not hold. Say why, with the line or the test that shows it.
- **Ask.** It changes what the product does, or two reviewers want opposite things. That is the person's to decide.

Be careful with advice that makes the warning go away and the code worse: catching every error, loosening a type, checking for what cannot happen. A machine's comment gets the same test as a person's, no more and no less.

## 4. Each red check has a first error

- Open the log and find the first real error. Later ones often follow from it.
- Run that check here, in the same way. If it passes here, the difference is the finding: a version, a missing file, the order of tests, the time zone.
- Did this change cause it? If the main branch fails too, say so. Do not hide a repair for it in this change.
- A check that fails now and then may be run once more. Write its name down. The second time it is a bug.
- Never skip a check, delete a test or switch a rule off to get to green.

## 5. Go round again

New commits can start new checks and new comments, so look at the whole list each time. Push before you answer, so that the answer can name the commit. After four rounds without getting closer, stop and say what is in the way.

Then read the whole difference once more as a stranger. Fixes for comments leave odd ends.

## Report

Ready, or what is missing and who has it. Each comment with what you did about it. The checks that ran, on which commit. Anything you left for later. Waiting for an approval is not something to work around.
