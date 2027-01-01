# Keep track of conversations

A conversation with a finished turn you have not read shows a dot. Choose **Mark
unread** in its menu, or press `⇧⌘U`, to come back to it later.

## Settle

**Settle** moves a conversation you are done with to the **Settled** shelf of
its project. Its agent starting a new turn brings it back, or choose **Return to
active**.

`⇧⌘A` opens the next conversation waiting for you, requests before unread
replies. `⌘E` settles the open conversation and opens the next one that needs you. On the
[board](board.md), a settled conversation is **Done**, so cards that wait for it
can start.

When Capsule watches a pull request and it merges, Capsule settles the
conversation. Turn this off with **Settle merged conversations** in **Settings >
Source control**.

## Snooze

**Snooze…** hides a conversation until a time you pick. It wakes earlier if its
agent starts a new turn, and returns marked unread. You cannot hide a
conversation that is working or waiting for your decision.

## Mute

**Mute** in a conversation's menu stops the notices about its finished and failed
turns, here and on your desktop. A request for your approval and a question still
come through, because the agent waits for them.

Settle and Snooze offer **Undo** for a few seconds.

## Approvals and questions

A conversation that needs you moves to **Waiting on you** at the top of the
sidebar. Open it to [answer the request](permissions.md#answer-a-request).

When an agent asks a question, press a number and then **Enter**, or type an answer. **Don't
answer** lets the agent decide. Capsule does not keep your answers to secret
questions in the conversation. An agent that cannot ask this way asks in its
reply.

## Notifications

Capsule notifies you when a turn finishes, fails or reaches a usage limit, when
an agent needs an approval or an answer, when a command runs long, when an
agent writes in a [channel](channels.md), and when a snooze ends. While you work
in Capsule, notices appear in the corner. Otherwise you get a desktop
notification. A finished turn says nothing while another message is queued behind
it, because the conversation goes on by itself.

**Settings > General > Notify me** sets what reaches you in the background:

- **Everything** includes finished turns, approvals and long commands.
- **When I'm needed** notifies you only when an agent waits on you.
- **Only in the app** turns off desktop notifications and the Dock badge.

To answer without opening Capsule, choose **Reply** on the notification of a
finished or failed turn. Your message goes to that conversation. If it cannot go
yet, it waits above the message box. Anything typed while your computer is
locked waits there too, until you send it. A notification that covers several
conversations has no reply, because it could not say which one you mean.

A notification quotes the reply, the request or the error. If others can see your
screen, turn off **Show what was said**, and it names only the conversation.

To set each kind yourself, open **Advanced**. If desktop notifications do not
appear, choose **Send a test**, then **Open system settings**.

The Dock badge counts decisions, failures and finished turns you have not read. On
Windows, a red dot on the taskbar button says that something waits.
The menu bar icon counts decisions and failures.

## The menu bar

On a Mac, click the Capsule icon in the menu bar to see, without opening Capsule:

- **Needs you**: the conversations that wait for an answer, and what each one asks
- **Working**: the step each agent is on
- **Finished**: turns you have not read
- **Limits**: how much of its plan Claude Code, Codex or Muse has used, and when it
  resets. The tick on a bar is where even use would be by now.

Choose a conversation to open it. You answer requests there, where the whole
command is shown. Limits are what each agent last reported, so an older report
says when it was made. The arrow keys move through the list and **Esc** closes it.

Right-click the icon for a plain menu with **Quit Capsule**. On Windows, the icon
in the taskbar opens that menu. To hide the icon, turn off **Menu bar** in
**Settings > General**.

## Work that continues after a reply

Claude Code can leave a server or a subagent running after its reply, and Codex
can leave subagents working. A line above the message box says so. **Stop** ends
everything that conversation left running. To stop one thing and keep the rest,
open the **Subagents** panel, which lists each one with its own **Stop**.

When a Codex subagent finishes after the reply, its answer appears as a new
reply. If the agent closes before the work is done, the conversation says what
stopped, and the agent hears it with your next message.

Some agents, such as Kimi, say that they started a subagent in the background but
not when it ends. For those, the conversation says the work may have been cut off.

Quitting ends this work, and Capsule asks first. **Keep computer awake** in
**Settings > General** stops the computer from sleeping while it runs, and while your phone is connected.

## After a restart

Quitting Capsule stops running turns. With **Continue after a restart** on in
**Settings > General**, Capsule queues the interrupted prompt again when it
opens. You can remove it from the queue before it is sent. What you had queued behind it
follows once that turn finishes. A command of the
agent's own, such as `/compact`, is queued as you typed it, but not again if
Capsule quits during it a second time. Turns on a Gateway
are left alone, because they may still be running.
