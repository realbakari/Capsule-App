# Organize conversations

**Group conversations**, beside Search in the sidebar, lists conversations by
recency, project, status or tag. To settle or snooze them, see [Keep track of conversations](staying-on-top.md).

## Focus on a few projects

Open **Group conversations**, choose **Filter projects…**, and select the
projects to show. The filter stays until you choose **Clear project filter**.

## Act on several at once

`⌘`-click or `⇧`-click conversations in the sidebar, then right-click one to
settle, snooze, tag, archive or delete all of them. On Windows and Linux, use
`Ctrl`-click.

Settle, Snooze and Archive offer **Undo**. Delete asks first and cannot be
undone. This does not work on a paired device.

## Tag conversations

Choose **Tags…** in a conversation's menu, type a tag and press `Enter`. A
conversation can have up to 12.

- Search for `#name` in the sidebar or the command palette. Add text or more
  tags to narrow the list, as in `login #bug`.
- Rename or delete a tag everywhere in **Settings > General > Tags**. If you
  rename a tag to one that exists, they merge.

## Start from a GitHub issue

Choose **New conversation from a GitHub issue…** in the command palette. The
conversation gets its own worktree and branch, with the issue's text in the
message box for you to edit and send. This needs the GitHub CLI (`gh`),
installed and signed in, and works only on this computer.

## Start a temporary conversation

Choose **New temporary conversation** in the command palette, or right-click
**New conversation**.

- Capsule never saves it. It is gone when you quit, unless you choose **Keep
  this conversation**.
- It works in the project folder and has no checkpoints, so you cannot restore
  files or fork from it.

## Pause a worktree conversation

Choose **Pause** in the menu of a conversation that has its own worktree.
Capsule saves its uncommitted work, stops its terminals and project actions, and
blocks sending. Finish or stop a running turn first.

**Resume** puts the saved work back if it was lost. If the worktree changed in
other ways, Capsule leaves it alone and keeps the saved copy. Start your actions
again yourself.

Deleting a paused conversation also deletes its saved work.

## Pull request marks

A conversation with its own worktree shows its pull request as **Open**,
**Draft**, **Checks failing**, **Merged** or **Closed**. The mark can be out of
date until you open the conversation.

## Archived conversations

An archived conversation leaves the sidebar and keeps its messages. To open it,
type its name or something said in it in the command palette, or choose
**Archived conversations…** there. Then choose **Restore** to continue, or
**Delete…**. Search in the sidebar leaves archived conversations out.

**Archive inactive conversations** in **Settings > General** archives old ones
for you. It skips any that are running, pinned or unread.

## What archiving and deleting clean up

Both close the conversation's agent. Archiving leaves the agent running if it is
still working, waiting for you or has queued messages. Deleting stops a running
turn first.

**The worktree.** Capsule keeps the folder if it has uncommitted changes,
commits that are on no branch, or a merge or rebase that has not finished.
Otherwise it stops terminals and actions there and removes the folder. Files that Git ignores, such as `.env`, move to the
Trash. Ones that an install makes again, such as `node_modules`, are deleted.

**Unsent text and files.** Archiving keeps your unsent message. Deleting removes
the message, the conversation's [checkpoints](checkpoints.md), and the images,
pasted text and phone uploads that Capsule saved for it. Capsule never deletes
files you attached from your own folders.

You can delete conversations only on this computer.
