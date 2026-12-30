# The message box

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
  applies from your next message.
- During a turn you can pick another model. The turn finishes on the one it
  started with, and the next message, queued ones included, uses your choice.
- A line in the conversation marks where another agent or model took over.
- When you pick another agent, it gets the conversation so far with your next
  message: your prompts and the replies, shortened when they are long. It does
  not get the first agent's reasoning or tool output. The first agent closes,
  which also ends anything it left running. To start clean with a short summary instead,
  [hand off](during-a-turn.md#hand-off-to-a-new-conversation).
- Some models offer a faster **Speed** below the effort. It can use more of your
  plan or cost extra, so it stays on **Standard** until you change it. The
  control names the speed while a faster one is on. A model without one goes back
  to Standard.
- Capsule lists only what the agent reports. Through the Gateway, effort is not
  adjustable.
- If an agent cannot run, open **…**, then **Manage agents**. This opens
  **Settings > Agents**, where you install, sign in to and update agents.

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
  allows it. Press `⇧⌘V` to keep it in the message. Text over 2 MB is not pasted,
  so save it as a file and attach that.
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

On a Mac, press `⇧⌘L` or the microphone, then speak. The words appear in the
message as you say them. `Enter` keeps them and `Esc` restores the earlier draft.
Nothing is sent until you send it. You can also hold the keys or the microphone
down while you talk, and let go to finish. Dictation stops after five minutes.
If you cancel a longer one by mistake, choose **Put back**.

Say names the way you would to a colleague. Capsule knows the files in the
project and the code names in the conversation, so "workspace dot T S X" becomes
`workspace.tsx`. This needs macOS 26 or later to work best.

While you speak, a trace of your voice takes the place of the controls. Dots mean
silence. If it says **No sound yet**, check the microphone under **Sound** in
System Settings.

Recognition runs on the Mac, and audio is never sent to a speech service. macOS
asks for microphone access the first time, and before macOS 26 for speech
recognition too. If dictation
is unavailable, check **Settings > General > Voice**. Dictation is not available
on Windows, Linux or a paired browser.
