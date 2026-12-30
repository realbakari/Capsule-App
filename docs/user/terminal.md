# The capsule command

The `capsule` command opens your projects and conversations in a terminal on the same computer. It uses the agents, permissions and conversations of the Capsule app, so you can start something in one and finish it in the other. It is not available on Windows yet.

## Turn it on

1. Open **Settings → Devices & access**.
2. Under **Terminal**, turn on **Terminal command**. Capsule says where it put the command.
3. Open a new terminal in a project's folder and type `capsule`.

If Capsule says your terminal does not look in that folder, add the folder to your `PATH`. If another program is also named `capsule`, your terminal runs whichever it finds first. Capsule tells you when that is the other one.

A new conversation starts with the project's default agent, or the one in **Settings → Agents**. If that agent is not ready, Capsule uses another and says so. `/agent` and `/model` change them.

The app does the work, so the command opens Capsule if it is not running. An agent keeps working after you leave the terminal. If you quit Capsule while a conversation is open here, the terminal waits until you open it again.

## Have a conversation

Type a message and press **Enter**. In a folder Capsule does not know, it first asks whether to add it as a project.

A Git worktree of a project counts as that project, so you see its conversations and it is not added a second time. New conversations still run in the project's folder, or in a new worktree if you choose that. Capsule says which when it is not the folder you are in. If the worktree belongs to more than one project, Capsule asks which one you mean.

| Command | What it does |
| --- | --- |
| `capsule` | Starts a conversation in this folder |
| `capsule "fix the login bug"` | Starts with a message |
| `capsule -c` | Continues the latest conversation here |
| `capsule -s <id>` | Opens one conversation |
| `capsule -a codex` | Uses that agent |
| `capsule -w` | Works in a new Git worktree |

| Key | What it does |
| --- | --- |
| **Enter** | Sends, or adds to the queue while the agent works |
| **Ctrl+J** | Adds a line. **Option+Enter** and **Shift+Enter** work too, in a terminal that sends them. |
| **Up** | Brings back an earlier message, or takes back the last one in the queue |
| **Shift+Tab** | Switches between planning first and acting |
| **Ctrl+O** | Opens each step of the last turn, with its output |
| **Ctrl+G** | Opens the message in your own editor, the one `VISUAL` or `EDITOR` names. Save and close it to come back. |
| **Page Up**, **Page Down** | Moves through the conversation, as the mouse wheel does. **Esc** goes back to the end. |
| **Shift+Up**, **Shift+Down** | Goes to the message before, or the next one, in a terminal that sends them |
| **Ctrl+C** | Clears the message, then stops the turn, then leaves |
| **@** | Names a file |
| **/** | Lists commands, such as `/resume`, `/diff`, `/waiting` and `/app` |

Capsule fills the terminal window and follows its size. The first page lists your recent conversations above the message box. Press **Up** or **Down** to choose one, then **Enter** to open it. In a wide window, the agent's tasks and the files that have changed appear beside the conversation once there are any.

Drag over the conversation to copy from it. To select with the terminal itself instead, turn off mouse reporting in the terminal. In Terminal, that is **View → Allow Mouse Reporting**.

When you leave, what was in the terminal before comes back, with the last answer under it. The whole conversation stays in Capsule.

## Answer a request

When an agent needs permission, the request shows the exact command or file. Press **y** to allow it once, **a** to allow it for this conversation, or **n** to refuse. **Enter** does nothing, and keys do not count until you pause, so nothing you were typing can answer it.

`/waiting` lists requests from every conversation, and you can answer them without leaving the one you are in.

## Use it in a script

`capsule run` sends one message, prints the answer and leaves:

```bash
git diff | capsule run "Review this change"
```

Only the answer goes to standard output. Add `--json` for one JSON object a line. The command never answers a permission request. It waits for you to answer somewhere else, or leaves at once with `--no-wait`.

If the agent ends its turn while its subagents still work, the command waits for them and prints the agent's next reply too.

| Exit code | Meaning |
| --- | --- |
| 0 | The turn finished |
| 1 | The turn failed |
| 2 | The command was wrong |
| 3 | The agent needs a decision, with `--no-wait` |
| 130 | You stopped it |

`capsule list` shows the conversations in this folder, and `capsule status` shows what is running and what waits for you.

## What it can reach

Only your account on this computer can use the command. It works through a private file and opens nothing to the network. It can do what a device with **Conversation control** can, add a folder as a project, and allow a request for the rest of a conversation.

Any program running under your account could use the command too, including one an agent starts. Leave it off if you do not need it. Turning it off removes the command and ends its connections at once.
