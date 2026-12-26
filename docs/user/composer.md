# Drafts, attachments, and prompt stash

Scrolling up through a conversation rests the composer to a single prompt
line with attach and send on that same row, so the dock does not cover the
transcript. On a new conversation the workspace row (folder, branch) stays
under it. The model control tucks away. Scrolling back to the latest
messages restores the full composer. A multiline draft, attachments, an
open picker, a selected skill, a warning about a key, or a file drop keeps it
expanded. Focusing the field while
reading history does not grow it back.

## Writing a message

You can start typing without clicking the message box first. When nothing else
is waiting for your keys, the first letter, or a paste, lands in the message.

After a reply, the empty box may suggest a next message in grey, such as fixing
a check that failed. `Tab` puts it in the box for you to edit, and `Esc` or
typing something else dismisses it. Nothing is sent until you send it. The
suggestion is worked out on this computer from what the turn did.

A new line after a list item starts the next one, numbers included. A second
new line on the empty item ends the list.

If a message contains something shaped like an API key, a token or a private
key, a line under it says so before you send. **Hide it** replaces the key with
`[hidden key]`; **Keep** leaves your text alone. Your message is never blocked.

## Reading while the agent works

When you send a message at the end of a conversation, your message moves up
near the top of the view and the reply fills in below it, so the start of the
answer stays in place as it streams. Once the reply is long enough to fill the
view, the conversation keeps showing its newest lines. When the turn ends, the
spare room below a short reply goes away, so the conversation ends at the
reply.

Opening or closing something in the conversation, such as **Worked for**, a
tool's details, **Show full message**, **Show all lines** on long code, or **Turn details**, keeps what you
clicked where it was and stops following new messages, so the details you
opened are not pushed out of view. The button that goes back says what has
arrived since you left: **New reply** or **Failed**. **Scroll to end**, or scrolling back down
to the newest messages, follows them again.

`Page Up` and `Page Down` in the message box page through the conversation,
unless your draft is long enough to scroll itself that way. Neither the page
keys nor **Scroll to end** take the caret out of your draft.

With a screen reader, Capsule announces when a reply finishes, when a turn
fails or stops, and when the agent asks for approval or asks a question. It
does not read the reply as it streams.

Attachment and send controls stay beside the agent controls in the expanded
composer. The compact prompt keeps the workspace row entirely below it.
The prompt and toolbar use consistent spacing as the pane narrows or text size
increases. Secondary settings move into named menus; text does not shrink to fit.
Task lists reflect the agent's latest plan, including a cleared plan. After a
turn ends, tasks it did not finish are labelled **Incomplete**, not **Running**.
A finished turn keeps the plan it ended with under its prompt: each step marked
done, in progress or waiting, with how many were done. While a turn runs, the
task list above the message box is the live view instead; it goes when the turn
ends. Its one line names the
current step; select it to see the whole list.

Capsule keeps an unfinished draft for each conversation on this Mac. Switching
projects or conversations and returning later restores its prompt and selected
attachments. A successful send clears that draft. Quitting keeps it too. If you
quit while editing a queued message, your edit is in **Stash** when you return.

If local storage cannot save a draft, Capsule keeps a bounded temporary copy
for switching conversations in this window. A warning asks you to copy it before
quitting. If that temporary space is full, copy the current edits before switching
conversations too; Capsule does not claim those edits were saved.

Screen-reader heading navigation can move from the conversation title to each
message's author, then through headings inside the reply. Steering messages and
attachment-only prompts have author headings too; these labels do not add visual
clutter or appear in copied message text.

Sent image attachments show a thumbnail in the conversation, including when
you reopen older messages. Select it to open the local file. Previews load only
near the visible conversation and are not a separate saved copy of the image.
If the source was removed, replaced with an unreadable file, or is too large,
the filename remains visible with **Image preview unavailable**. Other files
keep their compact name and size. Read-only paired viewers can see these
previews without getting write access.

Hover a message you sent for **Copy**, **Edit from here** and **Turn actions**.
That menu has **Continue in a new conversation**, which opens a fresh thread in the same project with that prompt ready to
edit and send. A run of tool calls in a reply folds into one line that says
what the agent did, such as "Read 6 files, ran 2 commands (1 failed), edited
3 files". A file read twice counts once, and a failure is always named next to
the work that failed. Open the line to see each step, and open a step to see
the command and its output.

A conversation long enough to scroll shows a column of short ticks at its left
edge, one for each prompt you sent. The ticks for the turns on screen are
brighter, and the turn you are reading is a little wider. Point at a tick to
see its prompt and how the reply ended, and click it to go to that turn. The
arrows above and below the ticks step to the previous or next turn. With the
keyboard, `Tab` to the ticks, move with the arrow keys, `Home` and `End`, and
press `Enter` to go. Scrolling over the ticks scrolls the conversation. The
ticks hide when the window is too narrow to fit them beside the messages.

To find a prompt by its words, press `⇧⌘J` or choose **Jump to a prompt…** in
the command palette. It lists this conversation's prompts, newest first. Type
to filter, use the arrow keys, and press `Enter`: the conversation scrolls to
that turn and outlines it for a moment. If older messages are not loaded yet,
**Load earlier prompts** brings them in.

If a send fails, your draft and attachments return to the composer. Once the
failed turn is recorded, its error appears once below the work log rather than
also appearing at the top. Dismiss hides that attempt's error; a later attempt
can still show its own failure. Sign-in guidance remains visible until dismissed.
Cancellation acknowledgements are controls, not replies, and do not appear as
agent messages. Previous records remain stored.

If you have already typed or attached something new while sending, that new
draft stays untouched, including while the first conversation is being created.
The failed submission goes to **Stash**, and a notice tells you where to recover
it. If local storage fails, the entry is labelled **Temporary · until app closes**;
copy or restore it before quitting. Capsule does not claim it was saved to disk.

Live work-log updates are grouped into short batches while completion appears
promptly. They do not reload the whole workspace on every event. Older messages
you have opened keep their associated run details after a reconnect, and
overlapping saved and live events are shown once.

Agent updates around tool steps stay as separate messages within the same turn,
so progress does not run into the final answer. Consecutive streamed text stays
intact, including words and code. This applies to new replies; previously saved
text is not rewritten to guess where missing breaks belonged.

Opening an existing conversation shows a loading placeholder until its history
arrives, not the new-conversation welcome screen. A failed history read offers
**Retry** and keeps any messages already on screen. Switching conversations
opens at the latest loaded messages; reading an older turn in one conversation
does not change that behavior in another.

`⌘F` finds text in the conversation's loaded messages. It searches the text
replies show, not their Markdown, counts every occurrence, and highlights each
one, with the current match brighter. **Enter** goes to the next match and
**Shift-Enter** to the previous one. The conversation scrolls to the match and
opens what hides it: a turn's **Worked for** section or a long prompt. **⌘G** and
**⇧⌘G** also go to the next and previous match. Diagrams, typeset math and images are not searched, and a chart or mockup is
found by its title. When older
messages are not loaded yet, the find bar says **Searching loaded messages**
and offers **Load older**. If nothing loaded matches, **Search older** (or
**Enter**) reads back until it finds a match; **Stop** ends the search.

A very long message shows its beginning, with **Show all** for the rest. Copying
or quoting it always uses the whole message.

Right-click text for **Copy**, and in the message box for spelling suggestions,
**Cut**, **Paste** and **Select all**. A table has its own copy button. An opened picture has **Copy** and
**Save**.

Hebrew, Arabic and other right-to-left text starts on the right, in replies and
in the message box. Code always reads left to right.

Message and code copy buttons confirm **Copied** only after the clipboard accepts
the text. If copying fails, the button offers a retry. Copy controls appear on
hover or keyboard focus and remain visible on touch devices.

Replies support nested lists, read-only task lists, tables, quotes, and code
examples inside quotes. Wide tables scroll inside the message. Code uses
language-aware colors in dark and light themes, follows the conversation text
size, and wraps long lines; **Wrap** on a block's bar turns wrapping off for
that block so long lines keep their shape and scroll sideways. Unknown languages
and very large code blocks remain readable as plain text. Copying a code block
copies its source, not its colors, and without the final line break, so a
pasted command waits for Return. A finished one-line shell block (`sh`, `bash`,
`zsh`, `console` and similar) also has **Type in terminal**: it opens a new
terminal with the command typed and not run, for you to read and press Return.
Blocks with more than one line or with control characters never offer it, and a
paired device never does.
Completed code blocks and open review disclosures stay in place as more text
arrives. Unusually deep Markdown nesting is shown as readable source instead of
preventing the conversation from opening.

Web links in replies open in the browser panel. Option-click a link to open
it in your system browser instead. Right-click a link for **Open**, **Open in
system browser** and **Copy link**. On a paired device there is no browser
panel, so a link opens in a new tab of that device's browser, and its menu
offers **Open** and **Copy link**.

Named file links in replies open Files while keeping the agent's descriptive
label. Local file URLs and Windows drive paths are supported; the file must
still be inside the conversation's allowed workspace. Image links open a file
preview or web destination only when clicked, without loading remote images
automatically. Review links continue to resolve against their web page.

Replies can draw charts, diagrams and mockups, typeset math and show images:

- A **chart** shows numbers as bars, lines, areas or dots. Point at it to read
  the values, or focus it and use the arrow keys. **Table** shows every number,
  and the copy button copies them for a spreadsheet. A chart Capsule cannot
  draw shows what the agent wrote, with the reason.
- A **mockup** shows a first look at a screen inside the reply. It is a still
  page: scripts, links and web files are off. **Source** shows the HTML, and
  the expand button opens it larger, where **Run scripts** is up to you.
- A `mermaid` code block appears as a diagram once the block is complete, in
  the current light or dark theme. **Source** shows the text behind it, the
  expand button opens it larger, and a diagram with a syntax error shows its
  code with a short reason.
- `$x^2$` typesets inline math; `$$ … $$` on its own lines and `math` code
  blocks typeset display math. Prices such as "$5 and $10", shell variables
  such as `$HOME`, and anything in code stay as written. If a pair of dollar
  signs is read as math by mistake, write `\$` instead.
- An image that points to a file in the conversation's folder shows inline.
  Images from the web do not load inside replies; their placeholder shows the
  address and an **Open** button that shows the image in the built-in browser.
  Click an image to see it larger, switch between **Fit** and **100%**, and
  press Escape to close.
- An `html` code block has a **Preview** button. The preview runs offline in an
  isolated frame with scripts off. Turn on **Run scripts** only for code you
  trust; even then the page cannot reach the network, Capsule, or your files.

Ask for one in your own words, such as "chart the build times for the last two
weeks". Capsule tells the agent at the start of a conversation that a reply can
show these. To stop that, turn off **Charts and mockups** in **Settings →
Agents**; charts and mockups already in a conversation still show.

Paragraph spacing, list markers and medium-weight emphasis keep long replies
readable without changing your chosen conversation text size or rewriting
saved messages.

Long conversations keep a bounded display window: up to 300 messages and about
4 MB of text and attachment metadata. Scrolling up, or **Load older messages**,
moves through saved history without loading the whole thread. Once newer messages fall outside that
window, **Return to latest** brings them back. Sending from an older window also
returns to the latest page. Very large messages show a labelled excerpt; the full
message remains in the local database. Only nearby turns are mounted on screen.

Long runs keep a recent activity window so the conversation stays responsive.
**Recent activity** means the visible counts do not cover the whole run. When a
turn fails, open **What the agent reported** in its **Turn details** and use
**Older events** and **Newer events** to inspect recorded history. Oversized
diagnostic payloads are shortened and labelled; these logs are not a complete
copy of tool output. Agent replies remain separate from this diagnostic limit.

## Model, effort, and permissions

The composer's footer holds attach on the left and, on the right, the agent
and model with its reasoning effort after it in a quieter tone ("Opus High"),
then dictation and send. The **Plan** chip, and a permissions chip while the
conversation's approvals differ from your default, sit just left of the model.

Open the model control for one panel in three columns. While an agent has not
reported any models, it shows only the agents and why there is nothing to
choose.

- **Agents** on the left: a star for your favorite models, then one icon per
  agent, the selected one marked by a short bar. Point at an agent that cannot
  run to see why, such as a missing sign-in. **…** lists every agent and your
  profiles.
- **Models** in the middle, with a search field. Each row is the model's name;
  the current one has a check. Point at a row to star it. Under the list, **Use
  … for** saves the current model for Plan or Act. `⌘1` to `⌘9` pick the first nine rows while the panel is open. **Show
  more** reveals models the agent marks as legacy; search always looks at all
  of them.
- **Reasoning** on the right, headed by the current model: the effort levels
  the agent reports, with a check on the current one. When there are none to
  choose, the column says why. On the Gateway route effort is not adjustable;
  the agent uses its own default.

The agents beside the list are the one in use, then those ready to start, with
the ones you used last first. **…** lists every agent.

In a conversation that has started, **Permissions** under the columns names the current approval mode with its
icon. It opens a small panel: the three modes as icons (a lock for Ask, a
shield with a check for Auto, a struck-through shield for Full), the selected
mode's name and what it means here, and, when the agent reports them, its own
**Agent mode** and **Agent permissions**. When Approvals already sets the
agent's own permission mode, as it does for Claude Code, Agent permissions is
not shown, so the two can't disagree.

Use the arrow keys to move through models; Right moves to the Reasoning column
and Left comes back. Enter picks, or takes the first match while you are
searching. Each word you search for can match on its own. Escape closes the panel and returns to the
composer. `⇧⌘M` opens the panel, `⇧⌘E` opens it on the current effort level,
and `⇧⌘P` opens Permissions.

Plan mode, compacting and agent commands are not in this panel: use the
**Plan** chip, `⇧Tab` or `/plan`; `/compact` or the context ring; and `/` in
the message box for the agent's own commands. The agent's capabilities are in
**Agents**.

Search the selected agent's models or star favorites from the same panel.
For local Claude Code and Codex conversations, Capsule uses the installed CLI
and discovers its models automatically; a separate ACP adapter is not needed.
Older conversations created through an ACP adapter keep that connection. Start
a new conversation to use the native connection without changing old history.
OpenCode, Qwen, Kimi, Kiro, Qoder and Kilo can also use their installed CLI's
built-in ACP support. Model availability and sign-in still belong to each agent;
Capsule only offers the choices that installation reports.
Favorites are saved with your settings, so every window and a paired device
see the same stars. `⌥⌘M` moves to the next favorite of the selected agent,
skipping any model the agent no longer offers. **All agents** opens a named list with
installation status, and **Manage agents** opens setup. Legacy models are grouped only when the agent
identifies them as legacy. A running conversation keeps its agent; start a new
conversation to use another one.

Before the first turn, Capsule automatically loads the selected local harness's
reported models and settings. There is no separate Start button and your draft
is not sent during discovery. Choose a model, reasoning effort, permissions, or
agent mode before sending; those choices are applied before the first prompt.
Unsupported controls stay hidden. Missing installations link to setup, and failed
discovery offers Retry. Other settings remain in **Agents**.

Changes apply to the next turn and leave the draft untouched. Once applied to an
agent session, they are saved with the conversation for restart. Draft choices
stay scoped to the selected harness and reset when you leave that draft.
Model changes reset draft settings to the new model's defaults and can change the available effort
levels. Controls are unavailable during a turn. A paired browser with
conversation control can change the model; the other settings, and everything in
a read-only viewer, stay on the computer.
Rejected settings show an error rather than claiming success.

### Approvals: Ask, Auto and Full

**Approvals**, under **Permissions**, sets how much the
agent may do before you say yes. It applies to the conversation; **Settings →
Agents → New conversations → Permissions** sets the starting choice.
Under a new conversation's composer, the row beside the branch names the mode
and opens the Permissions panel. Once the conversation has started,
**Permissions** is in the model control instead, and a chip beside that control
shows a choice that differs from the default. The command palette offers **Approvals: Ask**, **Auto** and **Full** too.

- **Ask**: every edit and command asks first.
- **Auto**: reads, edits and everyday commands inside the conversation's folder
  go ahead: looking around, running tests and builds, and local Git work such as
  status and diff. So does reading a public web page at a plain address.
  Installing, pushing, sending data, anything outside the folder, and any
  command Capsule does not recognise ask first.
- **Full**: nothing asks.

Point at or move to a mode to read how this agent and route carry it, because
they differ:

- **On this computer**, Capsule answers the agent's own permission requests from
  your choice and shows you the rest. A change applies to the next request, even
  mid-turn. The agent's own mode still decides what it asks about: Claude Code's
  default mode asks for edits and commands, so all three choices hold. Codex in
  its own auto mode edits workspace files and runs sandboxed commands without
  asking, so under Ask and Auto those never reach you; set its agent mode to
  read-only for every edit to ask. The menu names the agent mode that matches
  each choice where Capsule knows it.
- **Through the Gateway**, the agent cannot show a prompt. Ask refuses tools that
  need approval instead of asking, and Auto lets commands run as well as edits.
  Full approves everything.

Auto-approved work is recorded in the turn's activity as "Allowed under Auto"
or "Allowed under Full". A paired read-only viewer sees the choice but cannot
change it.

Some agents also report their own permission or mode setting, such as Codex's
sandbox. Those appear in the Permissions panel as **Agent permissions** and
**Agent mode**, with the agent's own names. Capsule does not translate them.
To inspect the session's raw status, open **Agents**, expand **Advanced**
under the agent, press **Refresh status**, and expand **Session diagnostics**. Diagnostics stay
with that session and are collapsed by default.

Switching to a different harness starts it with its own default model. A model
override from the previous harness is not carried across. The new agent has
not seen the conversation, so its first message carries the earlier messages
and your standing instructions. A very long conversation is shortened to its
latest part.

Open **Agents**, expand **Advanced**, then **What Capsule can change on this
session** to inspect the selected harness and runtime route's model,
permission, steering and browser support. Browser
describes its agent-tool limitations.
Manual browsing is separate from an agent's ability to control that browser.

Expand **Reported by agent** to inspect bounded, negotiated capability and option
metadata for the current session. A report does not enable a control that the
runtime route cannot carry. Missing information stays labelled as not reported.

Under a new conversation's composer, a quiet row says where it will run: the
folder or checkout mode on the left, and the branch and permissions mode on the
right. For Git folders, **Current checkout**
or **Worktree** also offers **Change folder**. An empty worktree conversation
also shows **from**, the branch its worktree starts from; choose another or
search for one before the first message. Once the conversation has started,
the row shows the branch and how many files have changed there; click it to
open Review. **Conversation details** in the title bar shows its folder,
branch and changes. Click the branch there to switch to another branch: type
to filter the list, pick a remote branch to check it out as a local branch
that tracks it, or choose **Create branch** to start a new one from what you
typed. A branch already checked out in another worktree says so; when one of
your conversations works there, choosing it opens that conversation. A paired
device sees the branch name without the menu. In compact panes the workspace and branch labels become
icons; their names remain in tooltips and menus. Menus support keyboard
navigation and Escape; closing one returns focus to its trigger.

## Plan mode

Plan mode decides what the next turn does. While it is on, the agent reads and
investigates, then replies with a numbered plan instead of changing files, and
a **Plan** chip sits beside the model control. Otherwise the agent acts with
the conversation's permissions, and nothing extra is shown. Press `⇧Tab` in the
prompt, type `/plan`, or use **Switch to Plan mode** in the command palette. Click the **Plan** chip to turn
it off. Each conversation keeps its own
choice; **Settings → Agents → Plan mode → Start in Plan mode** makes new
conversations begin in Plan.

Hover the chip to see how a plan turn is held to planning:

- **Enforced by Claude Code** uses Claude Code's own plan mode. When Claude
  finishes its plan, the plan is the reply and the turn ends; nothing is edited.
- **Read-only, enforced by Codex** runs the plan turn in Codex's read-only
  sandbox without approval prompts.
- **Enforced by** another agent means the agent reported a plan mode of its own,
  and Capsule switches it on for the plan turn and back for Act. This works on
  the Gateway route too.
- **Asked, not enforced** means the agent has no plan mode Capsule can switch.
  Capsule asks it to plan without editing, but cannot stop it from changing
  files. The chip's border is dashed in this case.

When a plan turn finishes, **Act on this plan** switches to Act and asks the
agent to implement the plan above. **Keep planning** stays in Plan and returns
you to the prompt. Both appear under the plan.

In the model control, point at a model's row and press **Plan** or **Act** to
save it for that mode. Switching mode then switches to that model too. Saved choices are listed,
and can be cleared, in **Settings → Agents → Plan mode → Plan and Act models**.
When a conversation starts in Plan, the agent starts with the Plan model.

A paired browser without conversation control sees the plan, not the chip,
the switch or the buttons.

## When a turn doesn't finish

A failed turn shows its reason with **Retry**. If the agent needs signing in,
**Open Agents** takes you there. If the agent stopped partway through a reply,
the reply stays, with a note that it stopped before finishing. A turn cut off
because Capsule quit, or one that finished without replying, offers **Send
again**.

## Answer a request

An approval or question appears at the end of the conversation, after what the
agent has done so far. When several requests wait, each has its own card, oldest
first, and a late one goes last so the cards never move under your pointer. If
you have scrolled up, the button that returns you to the end says **Approval
needed** or **Question waiting**. A card ignores clicks for a moment after it
appears, so a double click never answers a request you have not read. An
unfinished answer is kept if you look at another conversation, and picking a
choice keeps what you typed: click it to answer with it instead.

In your own answer, Enter sends it and Shift-Enter starts a new line.

Show an agent what you mean by attaching files to an answer: paste a screenshot,
drop files on the card, or use the paperclip beside your own answer. They go with
a choice or with typed text, or answer on their own, up to eight in all. The agent
is given each file's location and may read that file without asking again. An
answer marked secret, and a question that takes only its own choices, carry no
files. Attach files from the desktop app or the iPhone app, not from a browser.

A card starts with what will happen, such as "Run `npm test` in weather-app", then
says which agent asks and why. A card turns red when the request deletes files,
runs as administrator, discards Git work, sends work out or writes outside the
project, and says which. Capsule recognizes common cases, not every one, so read
a card without a warning too.

**Approve once** and **Deny** apply only to that card. The **···** button beside
them (**More options**) holds wider permissions and **Deny and reply**. Press
Escape to close it without choosing one.
If the answer fails, the card shows the error and lets you retry.

## Read activity accurately

While an agent works, one line at the end of the conversation says what it is
doing now and for how long. Click it for the step's details. When the agent needs
your answer, the request card takes its place. Check context usage in the ring beside Send. Once the turn ends, expand the time
row for progress and tool activity, including tools that finished after
the reply. The row also counts the steps and any that failed, such as **Worked
for 2m · 14 steps, 2 failed**. While the agent works, the row says when nothing
has arrived for a minute or more, and names any helpers it has running. Hover over the finished row to see when the turn ended.

Expand the activity row to see its steps and, when the project has a saved
check or the turn has a result, **Verification**. Collapsing it preserves your
check inputs.

Each step says what it was for, in the agent's own words when it gave them, or
names the file, page or command. A step on its own is one row; several in a row
fold into one, such as **Edited 3 files, ran 2 commands**. Steps that changed
files show how many lines they added and removed. Open one to read the change,
with line numbers and a link to the file. Changes made by a command, such as a
formatter, are not counted on its step; **Review** has every change.

Expand a tool group, then a step, to inspect its
reported command, text output and files. **Copy command preview** and **Copy output
preview** copy only the displayed text. Large previews are shortened and labelled.
Reported files open in that turn's checkout; workspace file-access checks still
apply. Scrolling long output stays inside the tool details. These controls inspect
work; they do not rerun commands or grant agent permissions. Commands use syntax
colors, with output beneath them. A step without readable details has no expand
control; it becomes expandable if details arrive later. Images and opaque
provider objects are not shown as raw data.

**Sending** means Capsule is submitting the prompt, not that the agent is
already running. **Stopping** means a cancellation request is pending; a failed
stop returns to the reported run state and shows its error. If the agent has not
stopped eight seconds after you pressed Stop, the line says **Not responding to
Stop** and offers **Force stop**. Force stop records the turn as stopped and
ends the agent: a direct agent's process exits, and an agent on the Gateway has
its session closed there. Your next message starts the agent again. Where the
Gateway runs the agent without a session Capsule can close, the button reads
**Stop waiting**: Capsule stops waiting for the turn but cannot end the agent. **Completed** does
not mean verified: **Verified** requires a passing recorded check for that run.
Failed, cancelled, blocked and stale-check states remain distinct. For a failed
or blocked turn, expand **What the agent reported** in its **Turn details** for
diagnostics rather than reading raw status messages as agent replies.

When the selected route needs an offline Gateway, one connection row appears
inside the composer. Use **Connect**, or **Retry connection** after an error;
you can still prepare a draft. Direct agents do not require this connection.
Missing-login and installation guidance remain separate from connection recovery.

## Attach local files

Send waits while attachments are being prepared. Concurrent pastes and file
selections share the eight-file limit rather than silently dropping excess files.

Pastes between 32 KiB and 2 MiB become text attachments when the runtime route
supports them. The current selection is removed only after attachment succeeds.
Use **Shift–⌘V** (or **Shift–Ctrl–V**) to keep a paste inline. Smaller, larger and
unsupported pastes stay inline. If saving or validating the attachment fails,
the pasted text goes to **Stash** and the existing draft stays untouched.

Type `@` to search the current
conversation’s folder. A name with spaces works: keep typing after the space. Before you type a name it lists the files that have
uncommitted changes; in results, those are marked **Changed**. It opens at the start of a word, and also right after an
opening bracket or quote, so `(@src` works; an address like `me@host` does not
open it. Results show the file name and parent path. Enter or Tab
attaches the selected file without sending your draft; Escape closes the picker.
File paths with spaces are preserved. Search failures and empty results are
labelled, and an older search cannot replace a newer result. Files selected here
use the same validation and removable chips as the paperclip.

Choose the paperclip or drop files anywhere on the conversation. Text dragged onto the
composer is inserted where you drop it, not attached. Selected files appear as
removable chips before you send and as openable attachments in the timeline.
Click an attached picture to see it full size. A folder dropped from inside the
project becomes a mention of that folder. One from elsewhere is written into
the message as its address.
If you open another conversation while files are being attached, or while an `@`
source or `!` command is still running, the result goes to the draft you started
it from.
An attachment-only message is allowed. If one of several files cannot be attached, the others still are, and
Capsule says which was left out and why.

On the direct route, compatible agents receive image bytes as native image
prompts and other files as embedded text or binary resources. Which files work
depends on the agent: Claude Code reads PDFs, Codex does not, and an agent that
cannot take a file reports what could not be sent. Direct delivery reads at most 2 MiB per file and about 3 MiB
combined with prompt text, with a final 4 MiB encoded-message limit. A picture
over the limit is sent as a smaller copy, and an iPhone photo in HEIC is converted;
your own file is not changed. Another file over the limit is refused when you
attach it, by name. Files are rechecked when read, so a missing,
changed-to-special-file or oversized attachment cannot silently become a path-only
substitute. Gateway attachment handling depends on its host and bridge.

Pasting files uses the same attachment validation as dropping them. Pasted
clipboard images are saved locally first. Attachments are desktop-only; a
paired read-only viewer cannot attach files or send messages.

Beside attach, the dock shows **Plan** only while plan mode is on, and the
permissions chip only while this conversation's mode differs from the default.
To get a plan, you can also just ask the agent for one. The context ring beside Send appears once the agent reports usage. It stays
neutral, then turns amber and red as the context fills. Its card says so and offers **New
conversation** beside **Compact conversation**: compact to keep going on the
same task, start fresh for something unrelated. `/compact` compacts at any time.

A new conversation's message box reads "Describe the work, in a line or a page",
and one you have already started reads "What’s next?". While a turn is running it
asks what your message would do: "What should happen after this?" when it will
wait its turn, or "What should change now?" when it will steer the running one.
While the agent waits on a single question, what you type and send is its
answer.

Beside attach, **@** mentions a file and **/** opens commands and skills. Typing
@, $ or / in the message does the same. `/` alone lists the commands and
**/skills**, which browses every installed skill; keep typing to find a skill by
name. Two skills with the same name show where each comes from, and exact copies
of one skill are listed once.

While a turn is running, Send stays as long as there is something in the
prompt, and queues or steers that message: its arrow becomes a clock when the
message will wait in the queue. With an empty prompt it becomes **Stop**.

`⌘Enter` sends, the same as `Enter`; with **Send with ⌘Enter** chosen it is the
only key that does. `⌘⇧Enter` sends and then opens a new conversation; during a
turn it queues or steers the message here first. `⌥Enter` during a turn sends
the message the other way: into the turn when `Enter` would queue it, or into
the queue when `Enter` would steer. `⌥⌘Enter` sends the first queued message
now. Both can be changed in **Settings › Shortcuts**.

Enter sends whenever an open `/`, `@` or `$` menu has nothing to pick, so a
`/` that matches nothing is sent as written. A word that is a path, such as a
pasted `/Users/me/app.log`, does not open the `/` menu, and an amount such as
`$5` does not open the skill menu.

On a phone or tablet, Return starts a new line and the send button sends; the
keyboard's Return key is labelled accordingly.

**Settings › General › Follow-ups** decides what sending during a running turn
does. **Join the running turn** (the default) steers it where the agent supports
that; **Wait for the turn to end** queues the message. A steered message joins the conversation at once,
and the agent reads it at its next step. Claude Code and Codex take one on this
computer; so do agents on a Gateway. Attachments, skills and commands always
queue. So does every message to an agent that cannot be steered; that is quiet,
not an error. A paired device with conversation control follows the same setting. If you stop the turn before the
agent has read a message, it goes back to the queue. If an agent that could steer
refuses, the message is queued and a note says it will send when the turn
ends. The composer clears as soon as you send, so pressing Enter twice does
not queue or steer the same text twice.

Send waits while an `@` source or a `!` command is still being attached, and
its tooltip names what it is waiting for, so the message never goes without
the context you asked for.

**Settings › Appearance** sets the **Time format** (system, 12-hour or 24-hour)
for message times, and whether **Tool calls** start folded to one line or
listed in full.

**Settings › General › Conversations**: deleting a conversation asks first
unless you turn that off; archiving can ask first too (off by default, since
Archive offers Undo). Deleting a project always asks.

Press **Esc** in the composer to stop the turn that is running, the same as the
Stop button. Esc closes whatever is open first: the stash, a menu, or a queued
message you are editing. An Esc right after one that closed something does not
stop the turn, and neither does holding Esc down, so dismissing twice in a row
never cancels work by accident. `⌘.` stops the turn from anywhere.

One turn runs in a thread at a time, but you do not have to wait to send the
next message. A prompt that does not go into the running turn joins a queue above
the composer and goes out, in order, as soon as the thread is free. Each queued
follow-up can be edited, moved up or down when there is more than one, removed, or, on routes that can
steer, sent into the running turn with **Steer** (a message with files or a
skill waits for its turn instead). Editing opens the message in the composer
in its place in line: the composer says **Editing queued message**, the send
button becomes **Update queued message**, and **Cancel** or Esc puts back
whatever you were writing before. If the message goes out before you save,
your edit stays in the composer as a new message and the earlier draft is kept
in Stash. Opening another conversation, editing another queued message, or
removing the one you are editing also keeps your edit in Stash. A message sent while the agent is still starting joins the queue too.

A queue of more than four shows the first three, with **Show all** for the rest.

When a turn is stopped, fails or hits a usage limit, the queue waits instead of
sending the next message on its own, and says why ("Paused after the turn was
stopped." or "…failed."). Sending a message yourself lets the queue continue
after that turn; **Resume queue** lets it go now, and **Send now** on a row
sends that message first. Automations and channel messages never let a paused
queue go. A scheduled resume after a usage limit still goes at its time, ahead
of the waiting messages, which stay paused. It is dropped if you have sent
something else in the meantime.
The queue belongs to its conversation, holds up to twenty messages, and
survives a restart. Queued messages go out when their conversation is free
even if you have switched to another one or closed the window. While the
thread cannot send, for example while the Gateway is disconnected or the
agent needs a login, the next message waits at the front of the queue and the
queue says why ("On hold: …"); it is tried again every thirty seconds. If it
keeps being refused, or a try leaves a failed turn in the conversation, the
queue pauses with the reason instead of sending the same message again. An
archived conversation sends nothing until you restore it. If Capsule quits
during a turn, the messages behind it wait for you too. A
paired device that can only read sees the queue without its controls. Press
`↑` in an empty prompt to recall what you asked before, and `↓` to come back.
Recall goes back through the whole conversation, not just the part on screen.
In a recalled prompt of several lines, the arrows move through its lines and
step to the next prompt only from the first line (`↑`) or the last (`↓`).
Recalling, picking from a menu, filling a saved prompt and restoring a stash
are ordinary edits, so `⌘Z` takes each one back.

The agent, model, effort and approval mode you pick for a conversation that has
not started yet are kept with its draft, so switching away or restarting
Capsule does not reset them.
The first message in a new conversation opens that conversation straight
away, so the message, the agent starting and **Stop** appear together. If that
message is rejected you stay in the new conversation with your text back in
the composer. Send-and-new-conversation only moves on once the send is
accepted. A refresh failure after an accepted send does not restore an
already-sent draft.

Capsule validates the file again at send time and gives the agent its exact
local path. A missing file is refused instead of being silently omitted. Each
turn accepts up to eight files, with a 50 MB limit per file. The harness still
applies the conversation's permission mode when it reads those paths.

## Attach context

Besides files, the composer can attach a conversation, a diff, the project's
check output, a web page, a selection or a command's output. Each becomes a
chip under the prompt that says what it is. Hover or focus a chip to preview
the start of it, or click it to keep the preview open; **×** removes it. Each
attachment is Markdown, at most 200 KB, and counts toward the eight-attachment
limit. While one is being prepared its chip shows a spinner; if it fails, the
chip says why and stays until you dismiss it. Nothing is sent until you send.

These sources are offered only in the desktop app. A paired browser does not
see them, because each one reads from this computer, runs a command or
reaches the network.

### @thread

Type `@thread` (or `@th` and pick it) and choose another conversation. This
project's conversations come first, then the rest. The attachment holds that
conversation's prompts, steers and final replies, oldest first, without tool
steps or progress messages. A long conversation keeps its most recent turns
and says how many earlier messages it left out.

### @diff

Type `@diff` and choose **Branch changes**, everything since this branch left
the default branch, or **Uncommitted changes**, staged and unstaged edits
against the last commit. A diff with nothing in it is reported instead of
attached. A long diff is cut to fit and says so.

### @diagnostics

Capsule does not run a language server, so it does not invent diagnostics.
`@diagnostics` runs the project's own check command in the conversation's
folder and attaches its exit code and the end of its output. The check is the
project action marked **Use as the project's check** (or `"check": true` in
`capsule.json`). Without one, Capsule uses the `typecheck`, `lint` or `check`
script in `package.json`, in that order, run with the project's package
manager. If there is none, the chip says **No check command found** and links
to **Project actions**. The check stops after three minutes. Strict sandbox
blocks it.

### @url

Type `@url`, then an address, and press Enter. Capsule fetches the page,
keeps its readable text (headings, paragraphs and lists, not scripts or
navigation) and attaches up to 200 KB of it. Pages that do not answer within
ten seconds, are not text, or are larger than 1 MB are refused or cut, and the
chip says which. Addresses on a private network (your router, another
machine on the LAN, a cloud metadata address) are refused, including when a
public page redirects to one. Type `localhost`, `127.0.0.1` or `[::1]` to
fetch a server on this computer. The request carries no cookies or sign-in.

### GitHub issues

Type `#` and part of a number or title to attach an issue from the project's
GitHub repository, with its title and text. It uses the GitHub account already
signed in on this computer, and the list is refreshed every few minutes. A
heading such as `# Notes` does not open it.

### Send selection to thread

Select text in the terminal, in a file preview or on a page in the browser,
then right-click and choose **Send selection to thread**, or choose it from the
command palette. A file selection is quoted with its path and line range, such
as `src/app.ts:12-30`. A page selection is quoted with the page's address.

## Run a command with !

Start the prompt with `!`, as in `!git log --oneline -5`, and press Enter.
Capsule runs the command in the conversation's folder instead of sending it to
the agent, then attaches the exit code and the last part of the output as a
chip. The prompt is cleared so you can write what you want the agent to do
with it. A hint under the prompt says what Enter will do. Commands stop after
sixty seconds; a failed start puts the command back in the prompt. Strict
sandbox blocks commands, and a paired browser cannot run them.

## /init

`/init` asks the agent to write or refresh `AGENTS.md`, the file coding agents
read at the start of every turn. The prompt names the instruction files the
project already has (`AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md`,
`.claude/CLAUDE.md`, `GEMINI.md`) so the agent reads them first and refreshes
rather than duplicates. It asks for verified commands, layout and conventions,
in under 200 lines. Choosing `/init` sends it right away. **Write AGENTS.md**
(or **Refresh AGENTS.md**) beside the instruction files in the project's
settings, and **Write or refresh AGENTS.md** in the command palette, start a
new conversation with the same prompt drafted so you can read it first.

## Saved prompts

Type `/` to see saved prompts alongside commands. A project's own, from its
`capsule.json`, are marked **Project**; your own, from **Settings › General ›
Saved prompts**, are marked **Personal**. A prompt can have blanks:
`{{file}}` asks for text and `{{focus:bugs|performance}}` asks you to pick.
Choosing a prompt with blanks opens a small form above the prompt; **Insert
prompt** fills them in and puts the text in the composer, after anything you
already wrote. A prompt without blanks goes straight in. Nothing is sent
until you send.

## Dictate a prompt

On a Mac, press the microphone beside the paperclip, or `⇧⌘L`, and speak.
Recognition runs on the Mac itself: audio is never sent to a speech service.
The words appear where the cursor was, or replace the text you had selected,
and they refine as you keep talking. The prompt is read-only while you dictate.

- `⇧⌘L` again, **Done**, the microphone button or `Enter` keeps the text.
- `Esc` or **Cancel** stops listening and puts the draft back exactly as it was.
  While you dictate, `Esc` cancels dictation rather than stopping a running turn.
- Dictation stops on its own after two minutes. The last 15 seconds count down
  beside the recording dot, and what you said so far is kept.

**Settings → General → Voice** says whether speech recognition is available on
this Mac and opens the Microphone, Speech Recognition and Keyboard pages of
System Settings.

The first time, macOS asks to allow the microphone and speech recognition. If
either is turned off, or speech recognition is not available for your language
on this Mac, the composer says so and offers **Open Settings**, which opens the
right page of System Settings. A build of Capsule that macOS will not give
speech recognition to (a development copy, not the installed app) says to
dictate from the installed app instead. Dictation uses your system language when the Mac can
recognize it on device, and US English otherwise.

Switching to another conversation stops dictation.

A paired browser cannot dictate: its microphone button explains that dictation
runs on the Mac. On Windows and Linux the button explains that dictation is not
available.

## Stash a prompt

Press `⌘S` on Mac or `Ctrl+S` on Windows to save the current draft for later.
A bookmark beside Attach shows how many prompts you’ve saved. Open it,
type `/stash`, or use the shortcut again with an empty composer.

Search by prompt, project, skill, or filename. Press Enter to restore the
first match, or use the arrow keys to choose a different one. If you already
have a draft, choose **Stash draft** first. Restoring moves the message,
attachments, and skill back into the composer without sending anything.

The stash holds the 20 most recent drafts on this device. If the list is
full, Capsule asks you to free a slot instead of dropping the oldest. To free one, use the trash button and confirm **Delete**. Prompts marked
**Until the app closes** are temporary.

## Thread agents

Open **Agents** from the inspector’s launcher or **Show thread agents** in the
command palette. It lists the delegated tasks the agent reported for this
thread’s latest turn, in stable order. Use **Turn** to inspect an earlier loaded
turn, which also shows the agent that ran it, then choose **Latest turn** to return.
Historical activity is read only when selected; loading failures offer **Retry**.

This is not a complete roster of the agent’s internal subagents. Some harnesses
and Gateway versions do not report delegation details or task token usage.
A value the agent does not report is left out rather than guessed. A
subagent marked **Started in the background** has been launched, not finished, and ending the parent turn
does not mark every child complete. Task status is not verification.

Each task shows how long it took, or how long it has been going, and a failed one
says why when the agent gave a reason.

When a subagent needs your approval, the request names it. One that is still
working after the reply ends can keep asking in Claude Code. In Codex such a
request is declined, and the turn says so.

The panel uses a bounded recent event window and labels partial history. It
does not start agents or control child sessions. **Manage agents** opens the
Agents view.

## Agent commands

Type `/` to see the commands the conversation's agent offers, under the
agent's name after Capsule's own. A command that needs no input runs as a
separate turn when you pick it, and your prompt, attachments and skill stay in
the composer. A command that takes input goes into the prompt for you to
finish and send. A command named like one of Capsule's (`/compact`, `/init`)
stays Capsule's in the menu. **Agent commands** in the command palette opens
the same menu, and what you were writing goes to **Stash**. Commands wait for any active turn to finish. Rejected
commands show an error and are recoverable in **Stash**.

Only agents Capsule runs directly report their commands. An agent reached
through the Gateway shares no command list, so its commands do not appear and
Capsule says so if you try one from the palette. Paired viewers can put a
command in the prompt but cannot run one directly.

The `/` and `$` menus put the closest match first: an exact name, then names
that start with what you typed, then a word inside a name, then letters inside
a name, then a match in the description.

## Usage limits

When a turn stops because the provider's usage limit is reached, the
conversation says so and, when the provider named a time, when the limit
lifts. **Resume at reset** schedules that prompt to be sent again at that
time; it joins the follow-up queue when the moment comes, and a line above
the error shows the plan with **Cancel**. **Retry now** sends it again
immediately. Both send the turn's attached files again too. Turn on
**Resume after usage limits** in Settings → General to schedule these stops
without asking; an automatic resume waits at least a minute, and after three
limit stops in a row it stops and leaves the next try to you. Capsule must be
running when the reset arrives. Limits that name no time offer only Retry now.
**Continue with another agent** opens the hand-off dialog with a different
ready agent chosen, so a second subscription can carry the work on now.

## Compacting a long conversation

The context ring beside Send opens a card with the context window in use.
**Compact conversation** asks the agent to summarize its context into less,
when the agent offers that command; the card says when it does not. After
five idle minutes the card notes that the prompt cache has likely expired, the
cheapest moment to compact.

When the context is nearly full, a line in the composer says so and offers
**Compact**, when the agent has it, and **New conversation**. Dismiss it and it
stays away for that conversation.

A compaction shows in the conversation as one divider, **Compacting context**
while it runs and **Context compacted** once done, rather than as a message and
a reply. When an agent compacts on its own in the middle of a turn, the turn
shows **Context compacted automatically** where it happened. Claude Code reports
this on this computer, and Gateway agents report it when the Gateway sends a
compaction update; agents that do not report it are not shown.

## Handing off to a new conversation

**Hand off to a new conversation…** starts a fresh conversation from a
summary of this one. It is in the context ring's card, the conversation's menu and the
command palette. The dialog offers:

- **Agent.** The same agent by default, or any other, so you can hand the
  work to a different agent with a clean context.
- **Summary.** Capsule drafts it from the conversation's prompts and final
  replies, newest kept when it is long. Edit it down to what the next
  conversation needs.

The new conversation opens in the same folder, titled "(continued)", with a
link back to the one it came from. The summary goes with your first message
there, once; until you send it, you can read it at the top of the thread. The
original thread is not changed.

The summary is written from the transcript rather than asked of the agent, so
it works for every agent, on direct mode and through the Gateway, and whether
or not the agent is still running. It costs no turn.

## Setting a goal

Type `/goal` and what should be true when the work is done, such as
`/goal every date test passes`. The agent works, checks its own result against the
goal and starts its next step until the goal is met. Claude Code and Codex keep
goals when they run on this computer.

The goal sits above the message field with how it stands. Click it to read the
whole goal and what the last check said. The checks are also in the turn's work
log.

- **Stop** pauses the goal. **Resume** picks it up again, and so does `/goal resume`.
- **Edit** puts the goal back in the message field so you can change it and send it.
- **✕** clears it. While the agent works, that also stops the turn.
- **Goal met** is the agent's own verdict, so look at the work before you rely on
  it. **Blocked** shows why the agent gave up.
- If Capsule quits during the work, the goal is paused and nothing continues on
  its own.

A goal uses your plan for as long as it runs, and can run for a long time. Be exact
about the finish line: a test that passes is easier to check than "make it better".
A goal is text only, up to 4,000 characters, and needs Act rather than Plan. The
next ordinary message puts a met goal away.

## Asking beside a conversation

A side chat answers a quick question about the work without adding to it or
interrupting it. Open **Side chat** in the panel, press ⌘⇧K, or type `/side` and
your question in the message field and send it. `/btw` does the same. It works
while the main agent is still busy.

- The side chat uses the same agent, model and folder as the conversation. With
  each question it is given what the conversation has done since your last one,
  including a turn that is still running.
- It asks before changing anything, even when the main conversation has full
  access. If it needs an approval, the request appears in the side chat.
- Close the panel and the answer still arrives. Capsule tells you when it does.
- Point at an answer and choose **Quote in the main conversation** to bring it
  into your next message there.
- **Keep** saves the side chat as a conversation of its own. **Start over**
  closes it for a fresh one.

A side chat is not saved, does not appear in the sidebar or in search, and goes
when you quit Capsule or delete its conversation. Its turns use your plan like any
other. It takes text only. A project command named `side` or `btw` keeps its name.
A device that can only read shows an existing side chat but cannot ask one, and
the iPhone app does not show side chats yet.

## Working with a reply

Select part of an agent's reply for a small toolbar:

- **Quote** puts the text in your message as a quote, where your cursor was.
- **Comment** lets you write a note on it first; the quote and the note go into
  your message together. Add as many as you like, then send them at once.
- **Copy** copies exactly what you selected.
- **Ask on the side** opens the [side chat](#asking-beside-a-conversation) with
  the quote in it, ready for your question.
- **Ask in new conversation** starts a conversation with the quote in it.

Quote and Comment complete a word you selected only part of. The toolbar works
within one reply at a time.

The **…** beside a finished reply has **Quote reply**, **Read aloud** and **Copy as
plain text**. Reading aloud uses a voice installed on this computer, mentions code
without reading it out, and stops with **Stop reading** or when you start dictating.

Point at a table for its copy button. Pasted into a spreadsheet it becomes
cells; pasted into a text field it is Markdown. Right-click a file named in a
reply for the same actions the file has elsewhere. Code longer than 40 lines
shows its start, with **Show all lines** below it.

In a conversation that runs over several days, the day is shown where a new one
begins.
