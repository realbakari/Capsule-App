# Review and commit

**Review** shows what changed in the conversation's folder. You keep or reject
each change, commit, push and open pull requests there. Press `⇧⌘D` to open it,
or choose the first line in **Details**.

## Choose what to compare

The menu at the top of Review sets the comparison.

| Scope | Shows | You can |
| --- | --- | --- |
| **Uncommitted** (the default) | Everything not yet committed, staged or not | Keep, Unstage, Reject |
| **Staged** | Only what is staged for the next commit | Unstage |
| **Unstaged** | Only what is not staged, new files included | Keep, Reject |
| **Turn N** | What one turn of this conversation changed | Read only |
| **Branch** | Everything since the branch left its base, plus uncommitted changes | Read only |
| **Commit** | What one commit on this branch changed | Read only |

Branch measures from the branch your worktree started from, or the default
branch. It uses the newer of your copy and the remote's, so work others landed
does not count as yours.

With Branch or a commit chosen, use **against** to pick another base. A turn is
listed only if it saved a [checkpoint](checkpoints.md).

## Read the changes

Removed lines start with **−** and added lines with **+**. When a line was
edited, a bar runs under the words that changed. A line that was mostly rewritten
has no bars. A change that lets a file run as a program, or stops that, is named
beside the file.

A change comes with three lines on each side. The arrow at the start of its
heading shows 20 more above it, and one under the last change shows more below.

The **View** menu puts the old and new code side by side or wraps long lines.
Drag the panel's left edge to give the code more room. From the keyboard, `Tab`
to the edge and press `←` to widen the panel, `→` to narrow it, or `Home` and
`End` for its limits. Double-click the edge to reset it.

Tick **Viewed** on a file to fold it. If the file changes again, it opens and the
tick goes. Files you folded and your View choices are still there when you come
back from another panel, until you quit Capsule.

The **View** menu can also hide whitespace changes and test files. While whitespace
is hidden, Keep, Unstage and Reject are off, because the diff is not the exact
patch.

A very large change lists some files under **files not shown**, so check that
list before you commit.

## Get a second opinion

After a turn finishes, choose **Second opinion** at the foot of Review and pick
an agent. It reads the changes in a conversation of its own. It is told what you
asked for, but not how the first agent explained its work. It works in Plan and
asks before it changes anything. A review of a temporary conversation is temporary
too.

When it finishes, choose **Send findings to** the first agent. That agent checks
each point, fixes the ones that are right and says which it leaves.

## Keep or reject changes

Each block of changes says which lines it covers and has its own buttons:

- **Keep** stages it for the next commit.
- **Unstage** takes it out of the next commit and leaves the file alone.
- **Reject** puts that part of the file back to the last commit, staged or not.
  Under **Unstaged**, it undoes only what is not staged.
  A notice offers **Undo**.

Rejecting a whole new file moves it to the Trash after asking. To stage or
discard a whole file, or a binary file, use the buttons on its header. A file
marked **UTF-16** is shown as text, but its blocks have no buttons.
Discarding a changed file returns it to the last commit.

If the file changed in the meantime, nothing happens and Capsule offers **Reload
diff**.

From the keyboard, `Tab` to a block's heading. Then use `j` for the next block,
`k` to keep, `u` to unstage and `x` to reject.

## Leave notes for the agent

Point at a line and choose **+** to write a note. To cover several lines, hold
`⇧` and choose **+** on another line while the note is open. **Add to message** puts all
your notes into the message you are writing, with their file and line. Capsule
does not send it. Notes last until you quit Capsule.

## Commit

Write a message at the foot of Review and choose **Commit**. **Commit…** in the
command palette opens Review with the message focused. The first line is the
subject, and `⌘Enter` commits.

- If anything is staged, only the staged changes are committed.
- If nothing is staged, every changed file is committed. Open **Choose files** to
  leave some out.

**Commit and push** does both. If the push fails, the commit stays on this
computer.

If a hook stops the commit, its output appears, your message is kept and what
you had staged stays as it was. Hooks can take up to ten minutes, and **Cancel**
stops them.

### Have the message written for you

The sparkle button asks Claude Code or Codex to write the message from what you
are about to commit. It does not commit. The agent gets the changes, your notes
and your recent commit style, with no tools and no access to the project. It
uses your plan or account.

Capsule names files that usually hold secrets, such as `.env`, without showing
them, and removes anything shaped like a known key.

Set the style with **Commit instructions** and **Pull request instructions** in
**Settings > Source control**.

## Push and pull

- **Push** sends your commits. **Publish** does so for a branch that has never
  been pushed.
- **Pull** appears when the remote has commits you lack. Pull before you push.
  If the remote branch was deleted, Capsule says so and names it.
- **Rebase onto** appears when both sides have new commits. If it meets a
  conflict, Capsule stops and leaves your branch as it was.

Pushing to the default branch asks first and offers a new branch instead.

If GitHub refuses a push, Capsule says why: a protected branch, a file that is
too large, or something that looks like a secret.

Capsule refuses to pull or switch branches while a conversation or an action is
working in that folder.

If a merge or rebase stopped part-way, resolve and stage the files, then choose
**Continue**. **Abort…** returns the branch to how it was and loses the
conflicts you resolved. If no branch is checked out, choose **New branch**
before you commit.

## Open a pull request

Pull requests need the GitHub CLI (`gh`), installed and signed in. Choose **Pull
request** in Review, check the title, description and target branch, then choose
**Open pull request**. This pushes the branch and opens the pull request on
GitHub. Uncommitted files stay out.

If the project is on a host that `gh` is not signed in to, you can still commit
and push, and Capsule does not offer to open a pull request.

## Work with open pull requests

**Open pull requests** in Review lists up to 50 for the repository. Select one
to read its summary, checks, comments and code. A required check that has not
started is listed as **Pending**. **Merge blocked** beside the checks means they
passed and GitHub still waits for something else, such as a review.

When you work on a pull request in a worktree and already have its branch,
Capsule uses your branch if it is only behind. If yours has commits of its own or
is open somewhere else, Capsule leaves it alone and makes a second branch.
Pushing from either one updates the pull request.

- To check it out, choose **Work on this**. **New worktree** leaves the project
  folder alone. **Project folder** switches that folder and needs it to have no
  uncommitted changes.
- To hand it to the agent, open **···** and choose **Fix failing checks** or
  **Address review comments**. Each writes a draft for you to send.

### Post a review

In **Code**, with **All commits** chosen, use **+** on a line to comment. Then
open **Review**, pick **Comment**, **Approve** or **Request changes**, and
choose **Post to GitHub**.

Capsule asks once more and posts as the account `gh` is signed in to. If new
commits arrived, nothing is posted. If GitHub does not confirm in time, refresh
before you try again, because the review may have been posted. An agent never
posts a review this way.

### Merge, close or re-run checks

Open a pull request and choose **Merge…**, **Ready for review…**, **Run failed
checks again…** or, in **···**, **Close pull request…**. For a stack, use
**Merge stack**, which merges that pull request and every open one below it, or
**Rebase stack**, which updates the remote branches.

Capsule asks first and says if checks are failing. If commits were pushed since
you read it, nothing changes and you need to refresh. Capsule cannot undo a
merge. An agent cannot do any of these through Capsule.

**Settings > Source control > Pull requests** sets the merge method. It can also
have Capsule ask the agent to fix failing checks and push, or merge when checks
pass. Each worktree's pull request is watched on its own, and **Stop** ends the
watch for that conversation only. When a fix does not work, Capsule asks again,
up to three times, then says it has stopped. A check that is run again and fails
again on the same commit counts as one of those times. It starts again after the checks
have passed.

## On another device

A paired device with conversation control can commit and push. A device that can
only read sees every comparison. Everything else on this page needs the desktop
app.

## When Git status cannot be read

**Details** in the title bar gets a dot, and opening it shows the reason. In
iCloud Drive with **Optimize Mac Storage** on, the repository may not be
downloaded. In Finder, Control-click the folder and choose **Download Now**, or
keep projects in a folder that does not sync.
