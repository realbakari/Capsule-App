# Drafts, attachments, and prompt stash

Write in the message box and press `Enter` to send. Press `⇧Enter` for a new
line. To send with `⌘Enter` only, change **Send key** in **Settings > General**.

Capsule keeps an unfinished draft, with its attachments, for each conversation
on this computer. If a send fails, your text and files come back. If Capsule
warns that it cannot save a draft, copy the text before you quit.

If your message contains something shaped like an API key, a token or a private
key, a line under it says so. **Hide it** replaces the key with `[hidden key]`.
Capsule never blocks the message.

After a reply, the empty box may suggest a next message. `Tab` accepts it for
editing and `Esc` dismisses it. Capsule never sends one by itself. With Claude
Code, the suggestion is Claude's own guess at what you will ask next. With other
agents, Capsule works it out on this computer from the last turn.

## Choose the agent, model and effort

The control beside Send that names the agent and model opens the agents, their
models and the reasoning effort (`⇧⌘M`). Star a model to add it to your
favorites, and press `⌥⌘M` to move to the next favorite.

- You can change the model, the effort or the agent between turns. The change
  applies from your next message. You cannot change them during a turn.
- When you pick another agent, it gets the conversation so far with your next
  message: your prompts and the replies, shortened when they are long. It does
  not get the first agent's reasoning or tool output. The first agent closes,
  which also ends anything it left running. To start clean with a short summary instead,
  [hand off](#hand-off-to-a-new-conversation).
- Some models offer a faster **Speed** below the effort. It can use more of your
  plan or cost extra, so it stays on **Standard** until you change it. The
  control names the speed while a faster one is on. A model without one goes back
  to Standard.
- Capsule lists only what the agent reports. Through the Gateway, effort is not
  adjustable.
- If an agent cannot run, open **…**, then **Manage agents**. This opens
  **Settings > Agents**, where you install, sign in to and update agents.

## Set permissions

The control at the end of the row under the message box sets how much the agent
may do before it asks you. It is there before and after the first message. Press
`⇧⌘P` to open it.

| Mode | What happens |
| --- | --- |
| **Ask** | Every edit and command asks first. |
| **Auto** | The agent works on its own and asks before anything risky. |
| **Full** | Nothing asks. |

The choice belongs to the conversation. The starting one is **Permissions** in
**Settings > Agents**, under **New conversations**.

What a mode can enforce depends on where the agent runs:

- **On this computer**, Auto depends on the agent:
  - **Claude Code** reviews each action itself. It goes ahead with routine work,
    asks you when it is unsure, and refuses what it finds dangerous. A line in
    the reply says what it refused and why. Some models cannot review their own
    actions, and then Capsule decides as it does for other agents. Some commands
    always ask: deleting outside the folder, pushing or publishing, discarding
    uncommitted work, and anything run as administrator.
  - **Codex** works in a sandbox around the conversation's folder, with no
    network. Inside it, Codex edits, deletes and runs commands freely. It asks to
    go beyond it.
  - **Other agents** send Capsule their requests. Reads, edits and everyday
    commands inside the folder go ahead, such as tests, builds and local Git
    work. Installing, pushing, deleting, anything outside the folder and any
    command Capsule does not recognize ask first.
- Changing from Auto to Ask applies at once for Claude Code. Codex finishes the
  reply it is on first, and a line in the reply says so.
- If you have rules that deny or ask, or a hook that checks requests, Claude Code
  and Codex ask Capsule about every action, so that your rules see each one.
- **Through the Gateway**, the agent cannot show a prompt. Ask refuses tools
  that need approval, and Auto lets every command run as well as edits.

**Agent mode** and **Agent permissions** appear in the same panel when the agent
reports its own settings. Permissions can be changed only on this computer.

## Plan before changing files

Press `⇧Tab` or type `/plan`. The agent investigates and replies with a plan
instead of editing. Then choose **Act on this plan** or **Keep planning**. Click
the **Plan** chip to turn plan mode off.

Hover over the chip to see whether the plan is enforced. **Asked, not enforced**
means that the agent has no plan mode Capsule can switch on, so it could still
change files.

**Settings > Agents > Plan mode** starts new conversations in Plan and lists the
models saved for each mode. To save the current model for a mode, choose
**Plan** or **Act** under the model list.

## Answer a request

Approvals and questions appear at the end of the conversation, oldest first.

**Approve once** and **Deny** apply only to that request. **···** (**More
options**) holds wider permissions and **Deny and reply**.

A card turns red when the request deletes files, runs as administrator, discards
Git work, sends work out or writes outside the project. Capsule recognizes
common cases, not all of them, so read every card.

Press a number to pick a choice, then **Enter**. This works while the message box
is empty. In a message you have started, a number is ordinary text. To answer in
words that begin with a number, use the field on the card.

You can attach up to eight files to an answer, except to a secret question or
one that takes only its own choices. The agent may read those files without
asking again.

## Send while the agent works

**Settings > General > Follow-ups** decides what sending does during a turn:

- **Join the running turn** (the default) steers the agent, which reads your
  message at its next step. Claude Code and Codex on this computer accept this,
  and so do agents on a Gateway. Messages with attachments, skills or commands
  wait in the queue, and so do messages to any other agent.
- **Wait for the turn to end** queues the message.

`⌥Enter` does the opposite of your setting for one message.

If you stop the turn or Capsule quits before the agent reads a message you sent
into it, the message goes back to the front of the queue.

The queue holds up to twenty messages and survives a restart. You can edit,
move, remove or **Steer** each one. If a turn stops, fails or reaches a usage
limit, the queue pauses until you choose **Resume queue**, choose **Send now**,
or send another message.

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

## Attach local files

Use the paperclip, paste, or drop files on the conversation. You can also drop
them on a conversation in the sidebar, which opens it. Nothing is sent until you
send it. A message takes up to eight attachments and can have no text.

To name a file in your sentence, type `@` and pick one from the conversation's
folder. With nothing typed, the list shows files with uncommitted changes. The
agent reads the file itself, so the message can still join a running turn. A
picture is also attached.

- A file can be up to 50 MB. An agent on this computer takes about 2 MB per file
  and 3 MB per message. Pictures that are larger, or over 2,000 pixels on a side, are sent as smaller copies, and HEIC
  photos are converted. For any other large file, put it in the project folder
  and mention it with `@`.
- File types depend on the agent. For example, Claude Code reads PDFs and Codex
  does not.
- Pasted text between 32 KB and 2 MB becomes an attachment where the agent
  allows it. Press `⇧⌘V` to keep it in the message.
- Dropping a folder adds its path to the message, not its contents.
- A paired browser cannot attach local files.

## Attach context

Each of these becomes a chip that you can preview or remove before you send. An
attachment holds up to 200 KB and says when it was cut. They are available only
in the desktop app.

| Type | What it attaches |
| --- | --- |
| `@thread` | Another conversation's prompts and final replies, without tool steps. |
| `@diff` | **Branch changes** or **Uncommitted changes**. |
| `@diagnostics` | The output of the project's check command, which Capsule runs for up to three minutes. |
| `@url` and an address | The readable text of a web page. |
| `#` and a number or title | A GitHub issue, read with the account signed in on this computer. |
| `!` and a command | The command's exit code and last output. |

- **`@diagnostics`** uses the project action marked **Use as the project's
  check**. Without one, it uses the `typecheck`, `lint` or `check` script in
  `package.json`, in that order.
- **`@url`** sends no cookies or sign-in and refuses private network addresses.
  It does accept a server on this computer, such as `localhost:5173`.
- **`!`** must start the message, as in `!git log --oneline -5`. The command
  runs in the conversation's folder for up to sixty seconds, not through the
  agent. Strict sandbox blocks both `!` and `@diagnostics`.

To quote text from a terminal, a file preview or a browser page, select it and
choose **Send selection to conversation** from the right-click menu or the
command palette.

## Commands, skills and saved prompts

Type `/` for commands and `$` for skills. The `/` menu also lists the agent's
own commands when Capsule runs the agent on this computer. A Gateway agent does
not share its list. See [Commands](commands.md) to write your own.

- **`/init`** asks the agent to write or refresh `AGENTS.md`, and sends right
  away. To read the prompt first, choose **Write or refresh AGENTS.md** in the
  command palette.
- **Saved prompts** come from **Settings > General > Saved prompts** or the
  project's [capsule.json](project-file.md). Use `{{file}}` for a blank to fill
  in and `{{focus:bugs|performance}}` for a choice.

## Stash a prompt

Press `⌘S` to set the current draft aside. Press it again in an empty message
box, or type `/stash`, to search and restore drafts. Restoring never sends.

The stash holds 20 drafts on this computer. When it is full, delete one to make
room. Drafts marked **Until the app closes** could not be saved to disk, so
restore or copy them before you quit.

## Dictate a prompt

On a Mac, press `⇧⌘L` or the microphone, then speak. `Enter` keeps the text and
`Esc` restores the earlier draft. Dictation stops after two minutes.

Recognition runs on the Mac, and audio is never sent to a speech service. macOS
asks for microphone and speech recognition access the first time. If dictation
is unavailable, check **Settings > General > Voice**. Dictation is not available
on Windows, Linux or a paired browser.

## Set a goal

Type `/goal` and what must be true at the end, such as
`/goal every date test passes`. The agent works, checks its result and continues
until the goal is met. Claude Code and Codex on this computer support goals.

- A goal uses your plan for as long as it runs. Name a result that is easy to
  check.
- Use **Stop**, **Resume** or **Edit** above the message box. **✕** clears the
  goal and stops a running turn.
- **Goal met** is the agent's own verdict, so [check the work](verification.md).
- If Capsule quits, the goal pauses.
- A goal is text only, up to 4,000 characters, and does not run in Plan mode.

## Keep a note for every agent

Type `/remember` and a short note to give it to every agent that starts in this
project. See [What agents remember about a project](memory.md).

## Ask beside a conversation

Press `⇧⌘K`, or type `/side` and a question, to ask about the work without
adding to the conversation. It works while the agent is busy, with the same
agent, model and folder.

- A side chat asks before it changes anything, even when the conversation has
  full access.
- Capsule does not save it. It goes when you quit Capsule or delete the conversation,
  unless you choose **Keep**. Your agent may still list it in its own history.
- It uses your plan and takes text only.
- A device that can only read cannot ask, and the iPhone app does not show side
  chats.

## Read and reuse a reply

- `⌘F` finds text and `⇧⌘J` jumps to an earlier prompt.
- Select text in a reply to quote it, comment on it, or ask about it in a side
  chat or a new conversation.
- **…** beside a reply has **Quote reply**, **Read aloud** and **Copy as plain
  text**.
- Web links open in the browser panel. `⌥`-click opens your system browser.
- Double-click inline code to select all of it.
- **Type in terminal** on a one-line shell block types the command without
  running it.

Ask for a chart, a diagram or a mockup in your own words. Turn off **Settings >
Agents > Charts and mockups** to stop telling agents that replies can show them.

HTML previews run offline with scripts off. Turn on **Run scripts** only for
code you trust. Images from the web do not load inside replies. **Open** shows
one in the browser panel.

A finished turn is not a checked one. See [Checking a turn](verification.md).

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

## Free up context

The ring beside Send shows how much of the agent's context is in use. After you
switch agents it is hidden until the new agent reports its own use. If you set
Claude Code to compact earlier, the ring measures against that limit. For the
same task, choose **Compact conversation** or type `/compact`. For unrelated
work, start a new conversation. **Compact conversation** is unavailable when the
agent does not support it. In a Claude Code or Codex conversation that you
reopened or imported, you can compact before you send a message. Another agent
has to be running first, because only then does it say which commands it has.

## Pictures from an agent

A picture the agent makes appears under its reply. A picture it looked at, such
as a screenshot, is inside that step. Select either one to see it larger.

## Hand off to a new conversation

Choose **Hand off to a new conversation…** in the conversation's menu to
continue with a clean context, on the same agent or another. Capsule drafts a
summary from your prompts and the final replies without using a turn. Edit it
before you start.

The new conversation uses the same folder, and the summary goes with your first
message. The original does not change.
