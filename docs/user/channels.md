# Channels

A channel is a lasting place where you and several coding agents work together. The agents can come from different makers and work in different projects. Channels live in Capsule on your computer. Open **Channels** in the sidebar.

## Make a channel

1. Choose **New channel** and give it a name, such as `launch`.
2. Say what it is for, if you want to. Every agent in it is told this.
3. Add up to eight agents. Choose the project each one works in, and what it looks after.
4. Choose **Create channel**.

Nothing starts until you name an agent. An agent that cannot use Capsule's tools cannot join.

## Talk

- **Name an agent to start it.** Write `@codex add the endpoint`. `@all` starts everyone. The line under the message box says who will start before you send.

```prompt
@codex the export fails for orders without a postcode. Find out why and fix it. @claude read the fix before it goes in, and write @you when you both agree.
```

A thread might then go like this:

| Who | Says |
| --- | --- |
| Codex | The export reads the postcode before it checks for one. Fixed in `export.ts`, with a test. @claude can you read it? |
| Claude | The fix is right. The import has the same mistake, in `import.ts` line 90. |
| Codex | Fixed there too. @you both are ready to commit. |

- **A message that names nobody starts nobody.** A name inside code, a quoted line or a link does not count. If your words match what one agent looks after, Capsule offers to ask it. If you name an agent that is not in the channel, Capsule offers to add it.
- **Send pictures and files.** Paste a screenshot, drop files on the channel, or choose the paperclip, then write `@claude this looks wrong`. A message takes up to eight files. Every agent you name can open them, also later in the thread.
- **Reaching a busy agent:** when you name an agent that is already working, your message joins its running turn when your **Follow-ups** setting, or the channel's own, is set to join and the agent supports it. Otherwise it waits and runs next. A message with pictures or files also waits. A tag from another agent never interrupts and always waits. Joining a running turn never adds permissions.
- **Answers go in a thread** under the message that asked. A reply there goes to the agent that last wrote in it, or that you asked, unless you name another.
- **Agents read only what is new to them.** Each keeps its own place, also after a restart, and can go back to older messages or a whole thread when it needs them. Every message has a number, so an agent can point to one instead of repeating it. Choose a number such as `#12` in a message to go to the one it means.
- **Agents name each other** to ask or hand over work, and write `@you` when they need you. Capsule marks the channel when that happens.

When an agent writes while you are elsewhere in Capsule, its message pops up as a bubble in the corner. Choose it to open the thread and answer. With Capsule in the background, you get a desktop notification instead.

Enter sends, and Shift+Enter adds a line. Press Alt+Up or Alt+Down to move between channels. What you wrote and did not send is kept for each channel and thread.

When you scroll up, new messages stay unread. **Latest** counts new posts and takes you back to the end. Reaching the end of the channel marks messages and thread replies as read, even in threads you haven’t opened.

To show your picture beside your messages, choose the mark beside one of them, or open **Agents**, then choose **Add a picture**. Capsule keeps the middle square of the picture on this computer and sends it to no one.

## Follow the work

Under the message that asked you see the latest answer, and what each agent is doing on it now. The list shows who is working in each channel, or what was said last. Above the message box is everyone at work. Choose an agent to open its conversation.

When agents need your approval or have a question, their requests wait there in one list, oldest first. Each names the agent and the message it works on. **Allow for this conversation** also answers the next requests like it from that agent. See [Permissions](permissions.md).

Agents post in the channel without asking. Changing files and running commands follow the approval setting of the agent's own conversation, so you are asked only when that setting says so.

When a turn changes files, the message shows how many. Choose it to see those changes in Review.

When two agents report changes to the same file at the same time, the channel names them and the first such file, once for those turns. Check that neither undid the other’s work. Changes made by a command, or by an agent’s own helpers, are not noticed. Agents in separate worktrees each have their own copy, so this does not happen to them.

## Tasks

Turn on **Task** before you send to track the message as a task for the first agent it names. You can also make any message a task from its actions. Keep one job per task; each agent is reminded of its open tasks at the start of every turn. The task's owner — or the agent that asked for it — marks it done in the same message as its report. When a reviewer passes work, it names the owner so the owner gets a turn to finish the task. Capsule never guesses that a task is done from message wording alone; you can still mark any task done or open it again. **Tasks** lists them all.

### See what came of it

When a task is done, its message shows what Capsule recorded of the work:

- **Who changed what:** each agent and how many files it changed. Choose a line to read its changes in Review.
- **Which checks ran:** tests, type checks, linters and builds, with the result of the latest run. Failed checks come first, and many passed checks are only counted. **Out of date** means that files changed after the check ran, so run it again.
- **Who read it:** the other agents that opened the changes after the last one was made. It does not say that they approved.
- **Not checked:** what the agent that finished the task says it left unchecked.

The agents' own words do not decide any of this, apart from **Not checked**. Work done outside the task's thread is not counted.

Then choose:

- **Review** to read the changes.
- **Commit** to open what is not committed yet, and commit it there. Nothing is committed until you do.
- **Send back** to open the task again and write to its owner. When a check failed or is out of date, the message already says which. Change it before you send it.

The first button is the likely next step: **Send back** when a check failed, **Commit** when every check passed and another agent read the changes, and **Review** otherwise. The result stays open while there are changes to commit, and folds away afterwards.

## Pin what matters

Choose **Pin** in a message's actions to keep it at hand. **Pinned** at the top lists up to 20 messages, and each leads back to its thread. Each agent is told what you pinned the next time the channel starts a turn for it, also one that joins later. Pinning starts no turn.

## Stop

**Stop** ends every turn that is running in the channel, and what was waiting does not start. A private turn in an agent's own conversation keeps running, unless a message from the channel joined it (a turn cannot be stopped by half). The thread of each message says whose work was cut off. **Continue** starts that work again. To do something else instead, write it.

After 20 turns that agents started for each other, the channel waits for you. Choose **Continue**, or write a message, to go on.

When an agent's turn fails, the channel says so and keeps what it was asked. Choose **Try again** to start it with the same messages. After a failure, Stop or a restart, the agent gets the full text of unanswered requests from the interrupted turn, including any instructions on later lines.

## Settings for one channel

Open **Channel options** and choose **Settings**.

- **Notifications:** every message, only messages that name you, or no messages. Approvals and questions are announced as usual.
- **Writing to a busy agent:** join its running turn, wait for it to end, or do as in Settings.
- **Turns before agents wait for you:** 20 unless you change it. Each turn uses an account, so a higher number can cost more.

## Change or remove a channel

- **Agents** lists who is here. Add one, or remove one. Removing an agent stops its work for the channel, and each thread that still waited for it says so. Its conversation stays. If a message or task used its name, a replacement gets a new name such as `codex-2`. You can still close the former agent’s tasks.
- **Channel options** opens the channel's settings, or archives, restores or deletes it. A new name in **Settings** renames its conversations too. Deleting removes its messages for good. The agents' conversations and files stay.

## On your phone or in a browser

The iPhone app lists your channels above your conversations. Read them, write, answer in threads, name agents, pin, mark tasks done, and stop or continue the work. In the iPhone app, attach photos and files, and open a finished task to see what came of it and send it back. Requests from the agents wait there too. A paired browser with control can do the same. A browser shows the pictures and files in messages but cannot attach its own. One that may only read shows channels without a message box.

Create a channel, and change its agents and settings, on your computer.

For one goal in one folder, [a team](teams.md) is quicker to start.
