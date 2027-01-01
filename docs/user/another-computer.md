# Continue on another computer

Take a conversation and its unfinished work to another computer that has Capsule.
Both computers need a copy of the same Git repository.

1. Wait for the agent to finish, or stop it.
2. Open the conversation's menu and choose **Continue on another computer…**.
   Save the file.
3. Move the file to the other computer, for example with AirDrop or a USB drive.
4. There, open the project's menu and choose **Import sessions…**, then
   **From a file…**.

The conversation opens in its own worktree, on a new branch. Nothing in your
project folder changes, and the original conversation stays as it was. Opening
the same file again shows the conversation it already made.

## What goes along

- The messages, and the files you sent with them.
- Commits you have not pushed.
- Files you changed or added and have not committed.

What the agent did in earlier turns, such as its commands and file changes, is
listed only in the original. Your next message starts a new agent session that
gets the messages as context. When they are too long, the newest are kept.

## What stays behind

- Files that Git ignores, such as `.env`. Copy those yourself.
- The conversation's permissions. On the other computer it starts with the ones
  you use there.
- All project files, when the folder is not a Git repository. Only the
  conversation is then in the file.

## Keep the file private

The file is not encrypted. Anyone who has it can read the conversation and the
work in it. Delete it when you are done.

Open only files you trust. Nothing in a file runs when you open it, but an agent
will read it, and your project's own commands can run code that came with it.

## If it does not open

- **It worked in another repository.** Open the file from the project that holds
  a copy of the same repository.
- **This project does not have the commits.** Push from the first computer, save
  the file again, and open the new one.
- **It was made by a newer Capsule.** Update Capsule on this computer.
