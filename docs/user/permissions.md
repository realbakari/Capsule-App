# Permissions and approvals

You decide how much an agent may do before it asks. The choice belongs to one
conversation, and you can change it at any time.

## Set permissions

The control at the end of the row under the message box sets how much the agent
may do before it asks you. It is there before and after the first message. Press
`⇧⌘P` to open it.

| Mode | What happens |
| --- | --- |
| **Ask** | Every edit and command asks first. |
| **Auto** | The agent works on its own and asks before anything risky. |
| **Full** | Almost nothing asks. See [when Full still asks](#when-full-still-asks). |

<!-- figure: modes -->

This is what to expect from an agent on this computer, inside the project’s folder.
Some agents ask about more, as described below.

> [!TIP]
> Start with **Auto**. Use **Ask** in a project you do not know yet, and **Full**
> only where nothing can be lost, such as a worktree with no keys in it.

The choice belongs to the conversation. The starting one is **Permissions** in
**Settings > Agents**, under **New conversations**.

What a mode can enforce depends on where the agent runs:

- **On this computer**, Auto depends on the agent:
  - **Claude Code** has a second model look at each action. Routine work goes
    ahead. What looks dangerous is blocked, and Claude is told why, so it often
    finds another way. It asks you when it is blocked again and again. A blocked
    command stays in the reply, marked **Blocked**, with the full command and the
    reason. You can copy either one. Some models cannot review their own
    actions, and then Capsule decides as it does for other agents. Some commands
    always ask: deleting outside the folder, pushing or publishing, discarding
    uncommitted work, and anything run as administrator. Your computer's temporary
    folder counts as inside.
  - **Codex** works in a sandbox around the conversation's folder, with no
    network. Inside it, Codex edits, deletes and runs commands freely. It asks to
    go beyond it.
  - **Other agents** choose what to ask Capsule about. For requests these agents
    send to Capsule, reads, edits and everyday commands inside the folder go
    ahead, such as tests, builds and local Git work. Installing, pushing,
    deleting, anything outside the folder and any command Capsule does not
    recognize ask first. So do files that usually hold keys or passwords, such
    as `.env`, and links that lead out of the folder.
    Capsule can only answer what it is asked. These agents decide for themselves
    which steps to ask about, in **Ask** too, and some do not ask before they reach
    outside the folder. Check the agent's own settings, or use Claude Code or Codex
    where that matters.
- Changing from Auto to Ask applies at once for Claude Code. Codex finishes the
  reply it is on first, and a line in the reply says so.
- Your `deny` and `ask` [rules](settings-files.md#permission-rules) hold for every
  step Claude Code takes on this computer, also when it only reads a file. With
  such a rule, Codex asks Capsule about every action, so that the rule sees each
  one. A hook that checks requests does that to both.
- **Through the Gateway**, the agent cannot show a prompt. Ask refuses tools
  that need approval, and Auto lets every command run as well as edits.

**Agent mode** and **Agent permissions** appear in the same panel when the agent
reports its own settings. Permissions can be changed only on this computer.

### After a command is blocked

Read the reason in the reply. If the agent was right to try, say so in your own
words, and name what it may do:

```prompt
Yes, delete the old build folder on the test server. Only /srv/app/build, nothing beside it.
```

To allow the same kind of command from now on, add an `allow`
[rule](settings-files.md#permission-rules). To answer each one yourself, switch to
**Ask**.

### When Full still asks

Claude Code stops at a command that could delete a whole project, your home folder
or a disk, and Capsule passes the question on to you, also under **Full**.

Capsule also asks before a command an agent shows it runs Git in a folder whose own
Git settings start a program you have not allowed, or in a folder it cannot tell from
the command. [Trust the project](settings-files.md#trusting-a-project) to allow the
programs in its list. An agent under **Full** may run commands without showing them
to Capsule, and those are not checked.

## Plan before changing files

Press `⇧Tab` or type `/plan`. The agent investigates and replies with a plan
instead of editing. Then choose **Act on this plan** or **Keep planning**. Click
the **Plan** chip to turn plan mode off.

Hover over the chip to see whether the plan is enforced. **Asked, not enforced**
means that the agent has no plan mode Capsule can switch on, so it could still
change files. **Edits blocked, commands are not** means that the agent stops its
own edits, but a command it runs could still change files.

**Settings > Agents > Plan mode** starts new conversations in Plan and lists the
models saved for each mode. To save the current model for a mode, choose
**Plan** or **Act** under the model list.

Planning holds whatever permission you picked. With **Full**, an agent that is
planning still asks before it changes a file or runs a command that could.

## Answer a request

Approvals and questions appear at the end of the conversation, oldest first.

<!-- figure: approval -->

**Approve once** and **Deny** apply only to that request. **···** (**More
options**) holds wider permissions and **Deny and reply**.

**Allow for this conversation** also answers the next requests like it in the same
conversation, such as another `docker push`. Hold the pointer over it to see what it
covers. It lasts until Capsule quits or you change the approval setting. Capsule
does not offer it where you would be asked again anyway, such as for a rule that
always asks.

When you refuse, say why with **Deny and reply**, and the agent finds another way:

```prompt
Don’t delete the folder. Move the old build to the Trash instead.
```

The card says what will happen, then shows it in full: each step of a command on
its own line, or the lines a change adds and removes. A red warning appears when
the request deletes files, runs as administrator, discards Git work, sends work
out or writes outside the project, and the step it is about is marked. Capsule recognizes
common cases, not all of them, so read every card.

For a command that deletes files or puts them back, the card also counts them:

```text
Deletes 1,204 files, 17.3 MB. 3 are not committed.
```

The last part is the work that Git cannot bring back. Capsule counts without
running the command, and only inside the project. When it cannot be sure what a
command would reach, such as one that uses a variable, the card has no count.

Press a number to pick a choice, then **Enter**. This works while the message box
is empty. In a message you have started, a number is ordinary text. To answer in
words that begin with a number, use the field on the card.

You can attach up to eight files to an answer, except to a secret question or
one that takes only its own choices. The agent may read those files without
asking again.
