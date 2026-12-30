# Projects, actions, and local previews

A project is a folder that your conversations work in.

## Add or clone a project

Choose **Add project** in the sidebar, then one of these:

- **Local folder** adds a folder on this computer. `⌘O` does the same.
- **Git URL** clones an HTTPS or SSH address.
- **GitHub repository** clones by `owner/repo`. The address of any page in the
  repository works too, such as a branch or a pull request.

You can also paste a whole `git clone` or `gh repo clone` command, as long as it
holds the address and nothing else.

For a clone, pick the parent folder and choose **Clone and open**.

A clone can **Continue in background**. If it fails and leaves a folder behind,
Capsule names the folder and does not delete it.

To give a project another name or icon, open it in **Settings > Projects**.
**Inbox** is the name for conversations that have no project, so a folder called
Inbox is added as **Inbox 2**.

## Choose where a conversation works

In a Git project, pick the workspace under the message box before the first
message:

- **Current checkout** works in the project folder.
- **Worktree** gives the conversation its own branch and folder, so several
  agents can work without changing each other's files. The repository needs at
  least one commit.

The choice is fixed after the first message. Set the default in **Settings >
Agents > New conversations > Workspace**.

If the folder is not a Git repository, open **Details** in the title bar and
choose **Initialize Git in this folder**.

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

## Write instructions for agents

Project settings list the instruction files that agents read on every turn, such
as `AGENTS.md` and `CLAUDE.md`. Capsule marks files over 200 lines **worth
trimming**, because every line uses context on every turn.

## Run project actions

An action is a saved command, such as `npm run dev`.

1. Open **Details** and choose **Add project action**.
2. Enter the command, and a preview URL if it starts a server.
3. Run it from **Details**, or from the command palette as **Run project action:
   …**.

The action runs in the conversation's folder, in its own terminal tab. Press
`⌃C` or close the tab to stop it. With a preview URL, the browser panel opens
that address and waits up to a minute for the server to answer.

- An action can also run when a conversation gets its own worktree. Turn on
  **Wait for this before the first message** to hold the agent until it
  finishes. See [Preparing a worktree](project-file.md#preparing-a-worktree).
- An action marked **shared** comes from the project file, so change it there.
- A project holds up to 24 local actions, each up to 2,000 characters.
- Actions do not run in Strict sandbox or from a paired device.

## Preview a local app

Open **Browser** in the panel (`⇧⌘B`). It lists the web servers running on this
computer. Select one, or type an address. For an iOS app, use the [iOS
Simulator](simulator.md).

- **Device size** switches between **Responsive**, **iPhone**, **iPad** and
  **Desktop**. It does not emulate touch.
- **Appearance**, in the same menu, shows the page in **Light** or **Dark**
  without changing Capsule's theme. **System** goes back.
- **Inspect element** attaches the element you select to your message, with its
  selector, HTML, styles and a screenshot.
- **Capture screenshot** copies the page as an image. Choose **Attach to
  message** in the notice to add it to your message.
- `⌘F` finds text on the page.
- A page can copy text from its own buttons, and full screen fills the panel.
  Downloads, reading the clipboard, and the camera, microphone and location are
  blocked. Use **Open in system browser** when a page needs them.
- If a server on this computer uses its own HTTPS certificate, choose **Open
  anyway**. Capsule remembers that until you quit it or clear cookies and site
  data. If the certificate changes, it asks again.

All browser pages in Capsule share cookies. **Clear cookies and site data** in
**More options** can sign you out of every site.

### Let an agent use the page

An agent running on this computer can use the page if you allow it. Open **Agent
control** (the shield) and choose **Allow agent control**, or choose **Allow**
when the agent asks. That is the only question: Capsule does not ask again for
each click, except while the agent is planning.

The agent can read the page, click, hover, drag, type, choose from lists, press
keys, scroll, go back and forward, and take screenshots. It can also change the
page's size and appearance. On pages served by this computer it can run a script
to check something.

This gives the agent access to what is visible, including pages you are signed
in to. Access ends when you turn it off, switch conversations or close or hide
the browser. Agents cannot enter passwords, card numbers or one-time codes,
upload or download files, or answer a page's alerts.

To let agents work without your page, turn on **Agents use their own browser
page** in **Settings › General**. Each conversation then gets a hidden page with
none of your sign-ins, and nothing to allow first. It is off until you turn it
on.

Gateway agents do not get these tools. Their browser access depends on the
Gateway.

### Keep a page open in the background

Under **Agent control**, expand **Background page** and choose **Start from
address bar**. This opens a separate page without your sign-ins. It closes after
30 minutes, when you close it, when you archive or delete the conversation, or
when Capsule quits. Up to four can run at once.

- **Allow background agent control** gives the conversation's agent that page
  instead of the visible one.
- **Share preview with paired viewers** sends the page's address and screenshots
  to your paired devices, including anything sensitive on it. Stopping does not
  erase what a device already received.

## Browse and edit files

Open **Files** in the panel. Right-click a file or folder to open, mention or
copy its path. **Copy file** copies a file itself, to paste in Finder, File
Explorer or an email. Files that Git ignores are dimmed.

Edits save automatically. If the file changed on disk while you had unsaved
text, Capsule asks you to reload or overwrite. If a save fails, the text stays
in the window only until Capsule quits, so copy it or save again before you
quit.

- `⌘P` finds a file by name. Return opens it, and `⌘Return` mentions it in your
  message. A few letters in order are enough: `fpv` finds `FilePreview`.
  Paste a line with the name, as in `src/app.ts:12`, to open the file there.
- `⇧⌘F` searches inside files. It lists 60 matching lines, three per file, and
  you can show more. Match case, whole words or a regular expression with the
  buttons beside the search. Binary files and files over 400 KB are skipped.
- Markdown files, `.mdx` included, open formatted, with a button for the source.
  Images from the project show in place. A link to another file opens it here,
  and a link to a section goes to its heading.
- PDFs, sound and video open in the panel on this computer. A paired device
  shows only their name and size.
- A text file over 1 MB shows its first part and cannot be edited. Images over
  6 MB do not preview.
- **Follow agent** opens each file the agent reads or edits, if the agent
  reports it. Opening a file yourself pauses it for that turn.

## Use the terminal

Press `⌘J` to open a terminal in the conversation's folder. Shells keep running
when you hide the terminal or switch conversations. They end when you close the
tab or quit Capsule.

Capsule asks before it closes a tab, a window or the app while a command is
running. Windows cannot tell Capsule that a command is running, so there it may
close without asking.

- You can keep eight tabs per folder. At eight, **+** is off until you close one.
  Each keeps 10,000 lines.
- A shell that prints faster than Capsule can show may be stopped with an error.
- Strict sandbox blocks new commands and input. It does not stop commands that
  are already running, and it does not sandbox the agent.
