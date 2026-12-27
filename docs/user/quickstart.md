# Quickstart

Make your first change with a coding agent and review it. You need an account with an agent's provider and a project folder you can edit.

## Install Capsule

[Download Capsule](https://cpcl.dev/#download) for an Apple Silicon Mac, or try the [Windows preview](windows.md). On a Mac, open the disk image and drag Capsule to Applications. Capsule is free. Your agent's provider handles its own sign-in and charges.

## Choose an agent and folder

1. Under **Agent**, choose **Install** if your agent is missing, or **Sign in**. See [installing and signing in](providers.md#installing-and-signing-in) if it is not ready.
2. Under **Folder**, open a folder on your computer or clone a repository. Use one you don't mind changing.
3. Choose **Start a conversation**.

## Send a small task

Check the row under the message box. It shows where the agent works and, at the end, its permissions: **Ask**, **Auto** or **Full**. **Ask** is the most careful.

Paste this into the message box:

```text
Read the README and suggest one improvement to the setup instructions.
Show me the proposed change before editing anything.
```

If you like the suggestion, ask the agent to apply it. When it asks for approval, read the file or command, then choose **Approve once** or **Deny**.

## Review and commit

Open **Details** in the title bar. The first line says what changed. Choose it, and **Review** opens with the diff. Keep or reject each change, then write a message and commit there. For code changes, [run a check](verification.md) first.

## Next

- [Your first conversation](getting-started.md) covers setup choices, the terminal and the sidebar.
- [Restore a turn](checkpoints.md) if you want the files back as they were.
- [Pair a phone](mobile-app.md) to follow work away from your desk.
