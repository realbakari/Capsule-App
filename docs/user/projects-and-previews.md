# Projects and worktrees

A project is a folder that your conversations work in.

## Add or clone a project

Choose **Add project** in the sidebar, then one of these:

- **Open a folder** adds a folder on this computer. `⌘O` does the same.
- **New project** makes an empty folder from a name and starts Git in it. It goes in
  **Documents/Capsule**, or in the folder you chose for conversations without a
  project.
- **Git URL** clones an HTTPS or SSH address.
- **GitHub repository** clones by `owner/repo`. The address of any page in the
  repository works too, such as a branch or a pull request.

You can also paste a whole `git clone` or `gh repo clone` command, as long as it
holds the address and nothing else.

For a clone, pick the parent folder and choose **Clone and open**.

A clone can **Continue in background**. If it fails and leaves a folder behind,
Capsule names the folder and does not delete it.

Capsule uses the icon it finds in the project, such as a favicon, an app icon or
a logo. To give a project another name or icon, open it in **Settings > Projects**.
**Choose image** starts in the project's folder. **Automatic** goes back to the icon
Capsule finds.

**Inbox** is the name for conversations that have no project, so a folder called
Inbox is added as **Inbox 2**.

## Work with more than one folder

In the project's settings, **Add folder** adds another folder, such as a shared
library or your docs. New conversations are told about it, and under **Auto** the
agent reads it without asking. Changing a file there still asks, unless Claude
Code's own review lets it go ahead. Conversations keep working in the first
folder.

Review, checkpoints, worktrees and pull requests cover the first folder only. When
an agent changes a file in an added folder, look at it and commit it there
yourself.

## When a project's folder has moved

If a project's folder was moved or renamed, or its drive is not connected, the
message box says so. Choose **Find folder** and pick where it is now. The
project keeps its conversations and settings. A worktree conversation keeps its
own folder.

## Choose where a conversation works

In a Git project, pick the workspace under the message box before the first
message:

- **Current checkout** works in the project folder.
- **Worktree** gives the conversation its own branch and folder, so several
  agents can work without changing each other's files. The repository needs at
  least one commit.

The choice is fixed after the first message. To move work you have started into a
worktree, choose [**Fork into a new
worktree**](checkpoints.md#fork-a-conversation) in the last turn's menu. The new
conversation starts with the files as that turn left them, and the project folder
keeps its own copy. Set the default in **Settings >
Agents > New conversations > Workspace**.

If the folder is not a Git repository, open **Details** in the title bar and
choose **Start Git in this folder**.

<!-- figure: worktrees -->

### Pick the branch a worktree starts from

A worktree starts from the remote's default branch, usually `origin/main`, and
not from what the project folder has checked out. If Capsule cannot fetch, it
uses the copy it fetched earlier. A project with no `origin` starts from its
current commit.

Use **from** under the message box to pick another branch before the first
message. A branch without the project's folder cannot be picked. To change the
default for a project, set **Worktree base** on the project page.

**Settings > Source control > Worktree location** stores new worktrees in
another folder or drive. Existing worktrees do not move.

### Apply a worktree to your checkout

Choose **Apply to local checkout** in **Details** or in the conversation's menu.
The worktree's commits, edits and new files arrive in the project folder as
unstaged changes.

If both sides changed the same lines, the files get conflict markers. You can
then choose **Open Review**, **Ask the agent to resolve** or **Undo apply**.

You can undo an apply until the conversation's next turn. Undo restores the
files the apply touched, and discards any edits you made to those files since.

You cannot apply during a turn, or while the project folder has a merge or
rebase in progress. A paired device cannot apply.

### What happens to a worktree when you delete a conversation

Capsule removes a clean worktree and keeps one that has uncommitted changes, or
a merge or rebase in progress. See
[What archiving and deleting clean
up](organizing-conversations.md#what-archiving-and-deleting-clean-up).

### Folders with spaces and remote Gateways

A Gateway on this computer reaches a folder with spaces through an alias to the
same files. A Gateway on another machine needs a path that it can read there,
without spaces.

## Switch branches

Open **Details** and select the branch to switch or create one. Before the first
message, you can also use the branch menu under the message box. Capsule does
not switch branches while a conversation or an action is working in that folder.

Search reads spaces, `-`, `_` and `/` alike, so "fix login" finds `fix-login`.
**Folder missing** marks a branch whose worktree folder no longer exists. Restore
the folder, or run `git worktree prune` in the project to use the branch again.

## Open in another app

Open **Details** and choose an app beside **Open in**. It becomes your
favorite, and `⌥⌘O` opens the conversation's folder there. If your editor is
missing, choose **Add app…**. Manage the list in **Settings > Projects > Open
in**.

A file opened from Review, or from a link to a line, opens at that line when the
editor can do it. On a Mac that covers editors based on VS Code, Zed, Sublime
Text and the JetBrains editors.

## Write instructions for agents

Project settings list the instruction files in the project, such as `AGENTS.md`
and `CLAUDE.md`. [Each agent reads its own](customizing.md#write-agentsmd). Capsule marks files over 200 lines **worth
trimming**, because every line uses context on every turn.
