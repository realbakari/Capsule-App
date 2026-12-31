# Your first conversation

The [quickstart](quickstart.md) takes you from install to a reviewed change. This page covers the choices along the way.

## Set up your project

- **Folders you already use.** Setup lists folders where Claude Code or Codex ran at least three sessions in the last 30 days. **Add** makes each one a project. Select **Bring in their recent conversations** to import that month's sessions too. The list comes from files on this computer.
- **Set up later.** This skips setup and leaves **Finish setup** in the sidebar. **Set up Capsule** in the command palette (`⌘K`) opens it again.
- **More projects.** Choose **Add project** beside the sidebar search. **New project** there makes an empty folder from a name.
- **No agent ready.** You can still start a conversation. It shows how to install the agent or sign in.

## Choose where the agent works

Before the first message, the row under the message box sets the folder:

- **Current checkout** edits the project folder directly.
- **Worktree** gives the conversation its own Git branch and folder, so your checkout stays as it is.

The control at the end of that row sets permissions, before and after the first message. **Ask** asks before every edit and command, **Auto** asks only before something risky, and **Full** asks nothing. How closely an agent follows each one depends on the agent; the menu says so. See [Permissions and approvals](permissions.md).

## While the agent works

- Send a message to steer Claude Code, Codex or OpenCode during the turn. Other agents read it when the turn ends.
- **Stop** asks the agent to stop. If it has not answered after a few seconds, **Force stop** appears.
- Everything an agent does between two messages is one line, such as **Read 3 files, ran 2 commands**. Open it to see each step, and a step to see its output. When the turn ends, the lines fold under **Worked for…**. Long output keeps only its first and last lines.
- If a send fails, your draft comes back to the message box.
- **Keep computer awake** in **Settings → General** stops your computer from sleeping during a turn, and while your phone is connected.

A finished reply does not prove that the work is correct. [Review the changes](review.md) and [run a check](verification.md) before you commit.

## Terminal and side panels

Press `⌘J`, or choose **Terminal** in the title bar, for a terminal in the conversation's folder. In a narrow window it takes the place of the side panel. Hiding it keeps its shells running. Closing a tab ends that shell. The terminal keeps its last 10,000 lines.

| To | Do this |
| --- | --- |
| Open a local server in Capsule's browser | Click its address. `⌘`-click opens your default browser. |
| Open any other web address | `⌘`-click it. |
| Open a file, such as `src/app.ts:12` | Click it. Only files in the conversation's folders are links. |
| Ask about some output | Select it, then choose **Add to chat** or press `⌘L`. Past 200 lines or 12,000 characters, only the end is kept. |

On Windows, use `Ctrl` for `⌘`, and `Ctrl+Shift+L` to add a selection.

**Panel** in the title bar opens **Review**, **Browser**, **Files** or **Side chat** beside the conversation. On a Mac, iPhone and iPad projects also get **Simulator**. Each one says what is in it, such as how many files changed or which page is open, and pressing the underlined letter in its name opens it. **Details** leads with what changed, then shows the folder, the branch and what is running. See [Run and preview your project](run-and-preview.md).

## Organize conversations

**Group conversations**, beside the sidebar search, sorts the list:

- **Recent** lists every conversation, latest turn first. Those waiting for an answer are at the top under **Waiting on you**.
- **By project** and **By tag** group the list. Drag pinned conversations into your own order in **By project**.
- **By status** groups by what each one needs. **Ready for review** means that the latest turn ended with an answer, not that anyone checked the work.

Type in the sidebar search to find a conversation by its title, its project or the text of its messages.

Useful keys: `⌘N` starts a conversation, `⌃Tab` steps through the list, `⌘1` to `⌘9` open the first nine, and `F2` renames the focused one. A new conversation takes its title from your first message, without asking an agent.

To filter, tag, pause or archive, see [Organize conversations](organizing-conversations.md) and [Keep track of conversations](staying-on-top.md).
