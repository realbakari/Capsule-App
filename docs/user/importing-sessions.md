# Import sessions from a terminal

Bring a session that you ran in a terminal into Capsule, with its prompts and final replies.

1. Open the project's menu in the sidebar and choose **Import sessions…**. The command palette has it too.
2. Find the session. The list shows those that ran in the project's folder, newest first. You can filter by agent.
3. Choose **Import**. If you imported it before, choose **Open**.

If a session is missing, check that the project has the folder it ran in. The dialog says how many files it could not read.

## What your next message does

The dialog tells you which applies before you import:

- **Resumes the agent's own session.** On this computer, Capsule reopens the session, so the agent remembers everything in it. If the session is still open in a terminal, close it there first. Two agents writing to one session can lose work.
- **Read-only history.** Through a Gateway, or for a session that Codex archived, the original cannot be reopened. Through a Gateway, your next message starts a new session that gets the transcript as context.

A resumed session also brings how full its context is, so the context meter shows at once. If the agent compacted the session last, the meter shows what that left. For Claude Code the limit is the one Claude last reported in Capsule for the same model. Until it has reported one, the meter waits for the first reply.

## What is copied

Capsule copies the prompts you typed and the reply that ended each turn. Tool calls, output, reasoning and subagent work stay in the agent's own files. Capsule only reads those files and never changes them.

You can import only from Claude Code and Codex.
