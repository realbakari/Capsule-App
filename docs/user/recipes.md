# Recipes

Common jobs from start to finish. Copy a message, change the words to fit your
project, and send it. Each recipe says what to expect and how to check it.

## Understand a project you didn’t write

Set permissions to **Ask**, so that nothing changes while you look around.

```prompt
Explain how this project is put together. Start with what happens when someone opens the app, name the files involved in order, and finish with the three places that are easiest to break. Don’t change anything.
```

File names in the reply open in Capsule. To ask something small without adding to
the conversation, press `⇧⌘K` for a [side chat](during-a-turn.md#ask-beside-a-conversation).

**To keep what you learned,** type `/init`. The agent writes `AGENTS.md`, and
every agent reads it from then on.

## Fix a bug

Say what you did, what you saw and what you expected. Paste the error in full, or
type `!` and a command to attach its output.

```prompt
Choosing “Pay” twice quickly makes two orders. Write a test that shows it first, then fix the cause and run the test again. Don’t just disable the button.
```

**Check it:** open **Review** and read the test before the fix. A test that also
passes on the old code proves nothing.

## Fix a test that fails only sometimes

```prompt
The test “sends one email per order” fails about one time in ten. Run it 30 times and note how often it fails. Find out what differs when it does. Fix the cause, not the test’s waiting time, then run it 100 times and show me the count.
```

**Check it:** the reply gives two counts. If the second is not 0 of 100, the cause is
still there.

## Add tests to code that has none

```prompt
Write tests for src/billing/invoice.ts. First list what it promises to the people who call it. Test those promises, not how it works inside. If you find a mistake, write the test for the right result, leave it failing and tell me.
```

**Check it:** break one line of the code on purpose. A test must fail.

## Clean up without changing what it does

Turn on [a check after each turn](verification.md#let-the-agent-fix-a-failed-check)
first, and work in a worktree.

```prompt
src/orders/list.ts has grown to 900 lines. Split it by what each part is for. Don’t change behavior, names that other files use, or the order of anything people see. Move first, tidy after, and keep those as two commits.
```

**Check it:** in **Review**, hide whitespace changes. What is left should be moved, not
rewritten.

## Add a feature

1. Ask for a plan first.

   ```prompt
   /plan Let people save a search and open it again from the sidebar. Look at how recent projects are stored and follow that. Ask me about anything you aren’t sure of.
   ```

2. Answer its questions, then choose **Act on this plan**.
3. Read the change in **Review**. Point at a line and choose **+** to say what
   should be different, then choose **Add to message** and send.

**Check it:** ask for a [second opinion](review.md#get-a-second-opinion). Another
agent reads the change without having seen how the first one explained it.

## Work on two things at once

Start a conversation for each, and choose **Worktree** under the message box. Each
gets its own copy of the project on its own branch, so the two cannot overwrite
each other.

<!-- figure: worktrees -->

When one is ready, commit it in **Review** and open a pull request, or [apply it to
your checkout](projects-and-previews.md#apply-a-worktree-to-your-checkout).

## Get several attempts at one problem

Use this when there is more than one good answer, such as a design or a tricky
speed problem. In a new conversation, choose **Run on…** and pick two to four
agents.

```prompt
The dashboard takes four seconds to load. Find the slowest part and fix it with the smallest change you can. Tell me what you measured.
```

**Check it:** **Compare** puts the results side by side. Read the diffs as well as
the replies, then choose **Keep this one**. Each agent uses its own plan, so three
attempts cost about three times as much. See [Compare agents](best-of-n.md).

## Give a large job to a team

One agent leads and hands out the parts. Choose **Run on…**, then **Team**, and say
what each one looks after.

```prompt
Add refunds. The lead owns the API and the database. One of you owns the refund page, and one writes the tests from the API’s description before it is finished. Agree on the API on the board first.
```

**Check it:** the **Team** panel shows who is doing what and when one of them needs
you. See [Agent teams](teams.md).

## Review a branch

Type `@diff` and pick **Branch changes** to attach everything since the branch
began.

```prompt
Review these changes as if you had to support them for a year. List only real problems, the worst first, each with the file, the line and what would go wrong. Say so if there are none.
```

**To use it again,** save it as a [command](commands.md#a-review-your-whole-team-can-run).

## Understand a change before you accept it

Use this when a diff is long, or in a part of the code you don't know.

```prompt
Explain this change to someone who knows the app but not this code. Begin with what a person using it will notice. Then go through it in the order things happen, not file by file. Name the two places most likely to be wrong, and tell me how to undo it. Don’t change anything.
```

**Check it:** open the two places it named. If you still can't say what the change does,
ask for a smaller one.

## Turn repeated corrections into rules

At the end of a long conversation, or with a few attached through `@thread`:

```prompt
List each correction I made more than once in these conversations, and how often. For each one, say where it belongs: a test, a permission rule, AGENTS.md or nowhere. Change nothing until I choose.
```

**Check it:** a rule a test can enforce should be a test. Everything in `AGENTS.md` is
read in every conversation, so keep it short.

## Upgrade a dependency

```prompt
Upgrade React from 18 to 19. Read the migration notes first and list what affects us. Then change one thing at a time, and run the tests after each step. Stop and ask me if something needs a decision about the product.
```

Work in a worktree, so that you can throw the attempt away.

**Check it:** turn on [a check after each
turn](verification.md#let-the-agent-fix-a-failed-check). A failed test then goes
back to the agent without you.

## Match a design

Paste a picture or drop it on the conversation.

```prompt
Make the empty state on the projects page look like this picture. Use the colors and spacing we already have, not new ones. Check it at phone width and in dark mode.
```

**Check it:** start your dev server from **Details** and [open the page in
Capsule](run-and-preview.md). If the change has signs of an unfinished design,
**design notes** in Review names the lines.

## Write the release notes

Type `!git log --oneline v1.4.0..` to attach the commits since a version, with your
own tag in place of `v1.4.0`, then add:

```prompt
Write release notes from these commits for the people who use the app. Group them as New, Better and Fixed. Leave out anything they would never notice, and don’t use words from the code.
```

## Have a chore done every morning

In **Settings → Automations**, choose **New automation** and pick a schedule.
Capsule must be open when it runs.

```prompt
Look at the tests that failed on the main branch since the last run. For each one, say whether the test or the code is wrong and why. Don’t change anything.
```

The result waits as an unread conversation. See [Automations](automations.md).

## Undo a turn that went wrong

Point at the reply, open its menu and choose **Restore this turn…** on the last
turn you were happy with. You can return the files, the conversation or both, and
**Compare** shows what would change first. See [Restore or fork a
turn](checkpoints.md).
