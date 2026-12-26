# Your first conversation

## Set up your project

1. Pick an agent and a folder. On a new installation, Capsule opens one setup
   page with both. Under **Agent**, install any agent that is missing or sign
   in to one; under **Folder**, open a folder on this computer or clone a
   repository. When your agents' own session history shows steady recent work
   in some folders (three or more sessions in the last 30 days), those are
   listed first, all chosen. **Add** makes each a project in one step, and
   **Bring in their recent conversations** also imports the last month's
   sessions into them. Setup stays open until they are all added, and names any
   that could not be. It then starts in the project you used most recently;
   choose another from the list beside it. The list comes from files on this computer only. **Start a conversation** opens a conversation in that folder
   with the cursor in the message box. It says which agent the conversation
   starts with: the one you use when it is ready, otherwise the first ready
   one. If no agent is ready yet, you can still start, and the conversation
   shows how to install or sign in. Capsule notifies you when a turn finishes
   or needs you; change that under **Notifications** in **Settings → General**. **Set up later**
   skips setup and leaves a **Finish setup** checklist in the sidebar;
   **Set up Capsule** in the command palette opens it again. Capsule installs
   an agent only when you press **Install**, and it does not supply a
   subscription. See [Installing and signing in](providers.md#installing-and-signing-in).
2. To add another project, use the sidebar's folder-plus control. A
   conversation with no folder offers **Open a folder** and **Clone a
   repository** in the same place, because agents work inside a folder. Start
   with a disposable repository when trying a new agent or permission mode.
3. Choose the agent in the composer. Open **Agents** and **Check this agent**
   if it reports a missing prerequisite. Gateway-only agents need a connected
   OpenClaw Gateway with ACP enabled. New installations default to local agents
   in Direct mode, without a Gateway connection. Existing preferences are kept;
   choose **Settings → Agents → New conversations → Advanced → Where agents
   run** to change the default for new conversations. See [Providers and credentials](providers.md).
4. Start a conversation. Choose **Local** for the existing checkout or
   **Worktree** for a separate Git branch and folder. Review the permission
   description before sending a small, specific task.
5. Watch the reply and work log. If a direct agent asks for approval, inspect
   the request and approve once or deny. **Stop** asks the active agent to stop;
   an unconfirmed stop is reported, not shown as completed work, with
   **Close agent** to end the agent's process.
6. Review the changed-files card and the Review panel. Save a test/build command
   through **Add project action** in Conversation details (**Details** in the titlebar), then select it in the turn's Verification section to
   record a local check. A reply or green tool indicator alone is not proof.

A failed send keeps your draft. The first message in a new conversation opens
it at once; if the send fails, the draft returns to that conversation's
composer. Sending and starting another conversation only advances after the
send is accepted. Review the diff and relevant checks before
committing or pushing.

New conversations take a short, readable title from the first prompt's first
line, or the first attachment's name when no text was sent. This happens locally
without another agent request. Later prompts do not rename the conversation;
your own title is preserved.

During a turn, compact tool groups sit between the agent's progress updates.
Expand a group for its reported steps. If the agent reports a plan or todo
list, a **Tasks** card sits above the composer with the current step, a
completed count, and an expandable list. It goes when the turn ends; the turn keeps the finished plan. After that, everything
between your prompt and the final answer folds under one row: the tool groups
and the progress notes the agent wrote along the way. The row reads **Worked
for…** with the time the turn ended, or **You stopped after…** when you stopped
it. Expand it to read the progress again; the turn's checks sit at its foot.
The fold also keeps the agent's reasoning as closed **Thought** rows (open one
to read it; Settings › reasoning set to hidden leaves them out), and a line for
each approval you answered: **Allowed**, **Denied**, **Not answered**, or
**Answered** with your answer. A secret answer is never written down. When the
agent compacts its context on its own during a turn, a **Context compacted
automatically** divider stays in view outside the fold. Missing tool completion is shown as unknown rather than inferred from the
turn finishing.

Expand a tool step for its command and output. Long output keeps its first
and last lines, where errors usually are, and says how many it shows; the lines
between are not kept. A command that failed shows its exit status, such as
**exit 1**, when the agent reports one. A turn that failed, or ended without an answer, keeps a **Turn
details** row of its own. Only recently loaded activity is shown inline in long
histories.

A message's time and its actions (copy, edit from here, branch, rate) appear
when you hover it. A time from an earlier day says which: **Yesterday 10:42**,
the weekday within the past week, then a short date. Hover the time for the full
date. A long prompt folds to its first lines, but only when that hides at least
as much as it shows; **Show full message** opens the rest.

Learn more: [Drafts and attachments](composer.md), [projects and previews](projects-and-previews.md),
[checking a turn](verification.md), and [restoring a turn](checkpoints.md).

## Terminal and side panels

The terminal icon in the title bar opens a terminal drawer under the
conversation, in the conversation’s folder. You can also use **Show terminal**
in the command palette, or `⌘J`. Hiding the drawer (the chevron at its right,
or `⌘J` again) keeps running shells; closing a tab ends its shell.

Tabs are named **Terminal 1**, **Terminal 2** and so on; **+** opens another
in the same folder, and a closed tab's number is used again. Pointing at a tab
shows the folder its shell is in. Typing `exit` or pressing `Control-D` closes
the tab, as in any terminal app. A shell that ends with an error keeps its tab,
marked with the exit code, so you can read what it printed before closing it.

Drag the drawer's top edge to resize it, or focus that edge and use the arrow
keys. Double-click it to go back to the standard height. The drawer never
covers more than three quarters of the window. The terminal keeps the last
10,000 lines of output, uses your code font (including a custom one from
**Settings → Appearance**), and follows the light or dark theme as soon as it
changes. **Settings → Appearance → Terminal font size** sets its size; open
terminals change at once.

Links in terminal output are underlined when you point at them, and a hint
says what a click does. A click keeps you inside Capsule; `⌘`-click leaves it.

- **A local server** (`localhost`, `127.0.0.1`, `0.0.0.0`, `*.localhost`):
  click to open it in this conversation's **Browser**. `⌘`-click opens your
  default browser instead.
- **Any other web address** needs `⌘`-click, which opens your default browser.
  A plain click does nothing, so selecting text never sends you away.
- **A file**, such as `src/app.ts:12:3` from a compiler or test runner: click to
  open it in **Files**, scrolled to that line with the line marked. Paths are
  read from the shell's folder, and only files inside this conversation's
  folders become links.

A link that wraps onto the next row is still one link. On Windows and Linux,
use `Ctrl` where these notes say `⌘`.

To ask about some output, select it. **Add to chat** appears beside the
selection; click it, press `⌘L` (`Ctrl+Shift+L` on Windows and Linux), or
right-click and choose **Add Selection to Chat**. The text lands in the message
you are writing, at the cursor, as a code block named after the folder (and the
tab, when more than one is open), and
the cursor moves to the message so you can type your question. A selection
longer than 200 lines or 12,000 characters keeps its end, where errors usually
are, and says how much was left out. **Attach Selection as Context** attaches
the selection to the message as context instead of typing it in. The
right-click menu also has **Copy**, **Paste**, **Select All**, **Scroll to
Bottom** and **Clear**.

The last icon opens the panel beside the conversation, which shows one thing at
a time: **Review** for changed files, **Browser**, **Files** or **Agents**. Pick one
from the list, or press its letter; the name at the top of the panel switches to
another. **Simulator** joins the list on a Mac when the project is an iPhone or
iPad app (an Xcode project, a Swift package, or a React Native, Flutter or Expo
app) or a simulator is attached to the conversation, and is always in the menu at
the top. **Details** shows this conversation's details: where it runs, its
branch, what changed, how full its context is once the agent reports it, and what
is running. A dot on it means Capsule could not read the folder's Git status; the
reason is in the details. Press the changed-line counts there to open **Review**.
While an agent works, and for a minute after, Capsule keeps your computer from
sleeping; the display can still turn off. **Keep computer awake** in Settings
turns that off.

## Organize conversations

Use **Group conversations** beside the sidebar search to switch between
**Recent** (the default), **By project**, **By status**, and **By tag**.
Capsule remembers the grouping on this device. To focus on a few projects
in any grouping, choose [**Filter projects…**](organizing-conversations.md#focus-on-a-few-projects).

- **Needs you** collects approvals, blocked turns and failed conversations.
  Each row still distinguishes an approval from a failure.
- **Working** includes running, queued and waiting turns.
- **Ready for review** means the latest turn completed with an answer, not that
  its work was verified or that you have not read it.
- **Other conversations** includes new, cancelled and other settled conversations.

Status rows include their project names. Search matches either the project or
conversation name. Waiting and working groups stay fully visible; settled groups
offer **Show more** and **Show fewer**, keeping the selected conversation visible.
Pins sort first within a status group. Return to **By project** to drag pinned
conversations into a custom order; switching views keeps project expansion state.

**Recent** lists every conversation across projects. The ones that need you sit
at the top under **Waiting on you**, each with the command it asks to run or its
question written out, and a red note such as **Deletes files** when it is worth a
second look. Every other conversation is one line: its project's icon, its title,
its agent's icon, and its age or its state, such as **Done** or **Failed**. Pinned ones come first,
then the latest. Hover a line to see its project, agent and branch, or why it
failed. Below the list, **Snoozed** and **Settled** hold what you have
put away, and **Projects** holds a row for each project, with its menu and a
button that starts a conversation there.

Every list orders conversations by their latest turn. Renaming, pinning or
generating a new title does not move a conversation up or make it read as new.
`⌃Tab` steps through the conversations the sidebar shows, top to bottom, in
whichever grouping you use; it skips folded projects and closed shelves. `⌘1` to
`⌘9` open the first nine; hold `⌘` for a moment to see each row's number. However
you reach a conversation (the palette, `⌃Tab`, Back, a notice), its project
unfolds and its row scrolls into view.

Folded projects and how far you opened each project's list with **Show more**
are kept when Capsule restarts.

Type in the sidebar search to filter. `↓` and `↑` move through the matching
conversations and then **Messages**, conversations whose text contains your
words. `Enter` opens the highlighted one (the first, if you have not moved), and
`Esc` clears the search. Opening a message match starts **Find in conversation**
on your words.

Beside the sidebar search sit its other controls: **Group conversations**,
**Add project**, and **New conversation** (`⌘N`). Right-click New conversation for
a temporary conversation or one from a GitHub issue.

Each conversation row shows its agent's mark and how long ago its latest turn ran.
The mark before a title is a dot for a reply you have not read, a pin, or a
branch for a conversation in its own worktree. Hover over a conversation or focus it with the keyboard to reveal **Settle** (see
[keeping track of conversations](staying-on-top.md)) and the **···** menu, which
holds pin, archive and everything else. A pinned conversation's pin unpins it
when clicked, with **Undo** in the notice that follows, which puts it back in the
same place among your pins. Press `F2` on a focused conversation or project to rename it.
An empty title is refused with a notice, and the old title stays. A folded project shows how many conversations it holds and whether
one is working, failed, or waiting for your approval; hover it for its pull
requests, **New conversation** in that project, and its **···** menu. Pause on a conversation to see its full title and project, its agent, whether it is
paused, working or waiting for you, and its worktree branch. A project
preview shows its folder and conversation count. Press Escape to dismiss a preview.
The selected conversation stays visible even when older conversations are collapsed.

Pull request marks on worktree conversations are described in
[Organizing conversations](organizing-conversations.md).

## Conversation controls and activity

The model control at the left of the composer's footer holds the agent's
settings for the next turn, its reported commands and its capabilities. `@`
mentions files, `$` attaches a skill, and `/` lists commands. Individual tools
and connected tool servers are managed by your agent, not toggled here.

While work is running, the activity summary shows the current tool even when the
group is collapsed. Select that step to open its reported input, output, and
files in one click. Earlier failures remain marked without hiding ongoing work.
Expand the summary to inspect all reported steps. Missing output is labelled,
not treated as a successful result.

## Public preview

The website shows a sample workspace. Choose **Allow once** or **Deny** in the
sample turn to see how a review works. **Try again** resets the example.
The preview can’t run code or change files.

Open **Docs** to search the guides with **⌘K** or **Ctrl+K**. On small screens,
use **Menu** to reach **Docs**, then **Browse guides** to switch topics.
**Download** lists installers, release notes and a command for building from source.
