# While an agent works

You can keep writing, stop the agent, or ask about its work without waiting for
it to finish.

## Send while the agent works

**Settings > General > Follow-ups** decides what sending does during a turn:

- **Join the running turn** (the default) steers the agent, which reads your
  message at its next step. Claude Code, Codex and OpenCode on this computer
  accept this, and so do agents on a Gateway. Messages with attachments, skills or commands
  wait in the queue, and so do messages to any other agent.
- **Wait for the turn to end** queues the message.

`⌥Enter` does the opposite of your setting for one message.

If you stop the turn or Capsule quits before the agent reads a message you sent
into it, the message goes back to the front of the queue.

The queue holds up to twenty messages and survives a restart. You can edit,
move, remove or **Steer** each one. If a turn stops, fails or reaches a usage
limit, the queue pauses until you choose **Resume queue**, choose **Send now**,
or send another message.

If the same step fails five times in a row, the conversation says so once. Stop
the turn, or tell the agent what to try instead.

## Follow the agent's plan

When an agent writes itself a list of steps, it shows in the conversation while
the agent works, with the current step marked. Click **Plan** to close it to one
line. After the turn it stays under your message. Not every agent makes one.

To copy, quote or listen to a note the agent wrote along the way, point at it
and choose **⋯** in the margin.

## See what subagents did

Choose **Subagents** in the command palette, or in the panel's title menu. The
panel lists each task the agent handed to a subagent, with what it is doing, how
long it took and why it failed. Tasks are grouped by turn, newest first. Click a
turn to go to it in the conversation. The list has only what the agent reports.

A Claude Code subagent can keep asking for approval after the reply ends. A
Codex subagent's request is declined at that point, and the turn says so.

## Stop a turn

Press `Esc` in the message box, or `⌘.` anywhere. If the agent does not stop
within eight seconds, choose **Force stop**, which ends the agent. Your next
message starts it again. **Stop waiting** means that Capsule cannot end that
agent, so it may still be working.

## When a turn fails

A failed turn shows its reason and **Retry**. **Send again** appears when
Capsule quit during the turn or the agent finished without a reply. **Open
Agents** opens the sign-in settings. For the full error, expand **What the agent
reported** in **Turn details**.

When a provider's usage limit stops a turn:

- **Resume at reset** sends the prompt again when the limit lifts, if the
  provider gave a time. Capsule must be running.
- **Retry now** sends it again immediately.
- **Continue with another agent** hands the work to a different agent.

**Resume after usage limits** in **Settings > General** schedules the resume for
you. It stops after three limits in a row.

## Read and reuse a reply

- `⌘F` finds text and `⇧⌘J` jumps to an earlier prompt. Typing
  there searches the whole conversation, from its first message.
- Select text in a reply to quote it, comment on it, or ask about it in a side
  chat or a new conversation. In a comment, `Enter` adds it to your message and
  `⌘Enter` sends it at once.
- A quote sits above what you type, two lines tall. Click it to read all of it,
  or **×** to take it out. `⌘Z` right after puts it back. You can add several, each with its own comment. The
  agent gets the full text.
- **…** beside a reply has **Quote reply**, **Read aloud** and **Copy as plain
  text**.
- Web links open in the browser panel. `⌥`-click opens your system browser.
- Double-click inline code to select all of it.
- **Type in terminal** on a one-line shell block types the command without
  running it.

Ask for a chart, a diagram or a mockup in your own words. Turn off **Settings >
Agents > Charts and mockups** to stop telling agents that replies can show them.

When an agent offers you options, they appear side by side with what each gains
and costs. **Choose** writes your answer in the message box, and you send it. The
iPhone app shows the options as plain text.

HTML previews run offline with scripts off. Turn on **Run scripts** only for
code you trust. Images from the web do not load inside replies. **Open** shows
one in the browser panel.

A finished turn is not a checked one. See [Run checks](verification.md).

## Pictures from an agent

A picture the agent makes appears under its reply. A picture it looked at, such
as a screenshot, is inside that step. Select either one to see it larger.

## Set a goal

Type `/goal` and what must be true at the end, such as
`/goal every date test passes`. The agent works, checks its result and continues
until the goal is met. Claude Code, Codex and OpenCode on this computer support
goals.

- A goal uses your plan for as long as it runs. Say how to check the result, and
  when to give up.
- Use **Stop**, **Resume** or **Edit** above the message box. **✕** clears the
  goal and stops a running turn.
- **Goal met** is the agent's side of the story. Claude Code has a smaller model
  judge it from the conversation, and that model runs nothing itself. So [check the
  work](verification.md).
- If Capsule quits, the goal pauses.
- A goal is text only, up to 4,000 characters, and does not run in Plan mode.

```prompt title="Vague"
/goal make the app faster
```

```prompt title="Clear"
/goal The orders page opens in under one second with 10,000 orders, measured with `pnpm bench:orders`, and `pnpm test` passes. Change nothing outside web/orders. Stop after five attempts and tell me what you tried.
```

## Ask beside a conversation

Press `⇧⌘K`, or type `/side` and a question, to ask about the work without
adding to the conversation. It works while the agent is busy, with the same
agent, model and folder.

- A side chat asks before it changes anything, even when the conversation has
  full access.
- Capsule does not save it. It goes when you quit Capsule or delete the conversation,
  unless you choose **Keep**. Your agent may still list it in its own history.
- It uses your plan and takes text only. On a Mac you can
  [dictate](composer.md#dictate-a-prompt) the question.
- A device that can only read cannot ask, and the iPhone app does not show side
  chats.

## Free up context

The ring beside Send shows how much of the agent's context is in use. After you
switch agents it is hidden until the new agent reports its own use. If you set
Claude Code to compact earlier, the ring measures against that limit. With Claude
Code, opening the ring also lists what fills the context and which instruction
files it read. For the
same task, choose **Compact conversation** or type `/compact`. With Claude Code you can
say what to keep, as in `/compact keep the API decisions and the failing test`. Pictures
you sent earlier are gone afterwards, so attach one again if the agent still needs it.
For unrelated work, start a new conversation. **Compact conversation** is unavailable when the
agent does not support it. In a Claude Code or Codex conversation that you
reopened or imported, you can compact before you send a message. Another agent
has to be running first, because only then does it say which commands it has.

## Hand off to a new conversation

Choose **Hand off to a new conversation…** in the conversation's menu to
continue with a clean context, on the same agent or another. Capsule drafts a
summary from your prompts and the final replies without using a turn. Edit it
before you start.

The new conversation uses the same folder, and the summary goes with your first
message. The original does not change.
