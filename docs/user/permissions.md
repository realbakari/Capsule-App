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
| **Full** | Nothing asks. |

The choice belongs to the conversation. The starting one is **Permissions** in
**Settings > Agents**, under **New conversations**.

What a mode can enforce depends on where the agent runs:

- **On this computer**, Auto depends on the agent:
  - **Claude Code** reviews each action itself. It goes ahead with routine work,
    asks you when it is unsure, and blocks what it finds dangerous. A blocked
    command stays in the reply, marked **Blocked**, with the full command and the
    reason. You can copy either one. Some models cannot review their own
    actions, and then Capsule decides as it does for other agents. Some commands
    always ask: deleting outside the folder, pushing or publishing, discarding
    uncommitted work, and anything run as administrator.
  - **Codex** works in a sandbox around the conversation's folder, with no
    network. Inside it, Codex edits, deletes and runs commands freely. It asks to
    go beyond it.
  - **Other agents** send Capsule their requests. Reads, edits and everyday
    commands inside the folder go ahead, such as tests, builds and local Git
    work. Installing, pushing, deleting, anything outside the folder and any
    command Capsule does not recognize ask first. So do files that usually hold
    keys or passwords, such as `.env`, and links that lead out of the folder.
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
change files. **Edits blocked, commands are not** means that the agent stops its
own edits, but a command it runs could still change files.

**Settings > Agents > Plan mode** starts new conversations in Plan and lists the
models saved for each mode. To save the current model for a mode, choose
**Plan** or **Act** under the model list.

Planning holds whatever permission you picked. With **Full**, an agent that is
planning still asks before it changes a file or runs a command that could.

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
