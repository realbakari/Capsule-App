# Restore or fork a turn

In a Git project, every turn saves a checkpoint of the project folder when it
ends, even if it failed or you stopped it. You can return the files, the
conversation or both to that point. Projects without Git have no checkpoints.

<!-- figure: checkpoints -->

## Restore a turn

> [!WARNING]
> Restoring files replaces everything changed since that turn, by the agent and by
> you. Capsule asks first and keeps a copy for [Redo](#redo-a-restore) only until
> your next message.

A restore covers files in this folder only. It does not undo what a command did
elsewhere, such as in a database, in another folder or online.

Only files that differ from that turn are written. The rest are not touched.

1. Stop agents, actions and terminals in the folder, and any other app that is
   changing files there.
2. Hover over a prompt or reply and open its turn menu, or choose **Restore this
   turn…** on the changed-files card.
3. Choose what to restore:
   - **Files** returns the folder to how the turn left it. Messages stay.
   - **Conversation** hides every later turn. Files stay. The agent starts a new
     session with the turns you kept.
   - **Both** does the two together.
4. Choose **Compare** to see what would change in your files, then confirm.

If another conversation changed the same folder since then, Capsule refuses and
names it. To avoid this, give each conversation its own
[worktree](projects-and-previews.md#choose-where-a-conversation-works).

To reject only part of the latest turn, open **View diff** under it and use
**Reject** on that block of changes. See [Review and commit](review.md).

## Redo a restore

After a restore, choose **Redo** in the banner, or **Redo last restore** in the
command palette. It returns the files, the hidden turns and, where the agent can
resume, its session.

Your next message removes Redo, the hidden turns and the saved copy for good.

## Fork a conversation

Choose **Fork from here** in a turn's menu to start a new conversation with the
history up to that turn. The original does not change. Both conversations work
in the same folder, so choose **Fork into a new worktree** if both will change
files.

Where conversations part, a row such as **Branch 2 of 3** switches between them.

## Edit an earlier prompt

Hover over your prompt and choose:

- **Edit from here** to return the prompt to the message box and remove it and
  every later turn. Files stay.
- **Edit and restore files** to also return the folder to how that prompt found
  it.

You can Redo either one until you send.

## What checkpoints do to your repository

- Your staged changes, branches, tags and commit history stay as they are. After
  a restore, staged content can differ from the files, so review before you
  commit.
- A checkpoint holds every file that Git does not ignore, including untracked
  ones. It stays on this computer, and normal pushes leave it out.
- New files over 50 MB that Git does not track yet are left out. The turn names
  them, and a restore does not touch them.
- On Windows, files behind a junction, which is a link to another folder, are
  left out too. A restore does not change them, and **Discard** and **Reject**
  refuse to.
- A project that is your whole home folder gets no checkpoints.
- Deleting a conversation deletes its checkpoints. A fork keeps its own copies.

If a checkpoint could not be saved, for example because the folder is too large,
the turn says so. You cannot restore files to that turn.

Restore, Redo and fork are available only in the desktop app.
