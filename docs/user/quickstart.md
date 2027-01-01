# Quickstart

Make your first change with a coding agent and review it. You need an account with an agent's provider. Capsule can make the project folder for you.

## Install Capsule

[Download Capsule](https://cpcl.dev/#download) for an Apple Silicon Mac, or try the [Windows preview](windows.md). On a Mac, open the disk image and drag Capsule to Applications, or run `brew install --cask realbakari/tap/capsule` if you use Homebrew. Capsule is free. Your agent's provider handles its own sign-in and charges.

## Choose an agent and folder

1. Under **Agent**, pick one that you have an account for. If one is ready already, only that one is listed, and **Set up another agent** shows the rest. The line under each name says what it needs. Choose **Install** if it is missing, and its sign-in opens when it is ready. Otherwise choose **Sign in**. See [installing and signing in](providers.md#installing-and-signing-in) if it is not ready.
2. Under **Folder**, choose **New project** to start empty with only a name, **Open a folder** for work already on this computer, or **Clone a repository**. If your agents have worked on this computer before, their folders are listed and ticked: untick what you don't want, then press the **Add** button. Start in one you don't mind changing.
3. Choose **Start a conversation**.

## Send a small task

Check the row under the message box. It shows where the agent works and, at the end, its permissions: **Ask**, **Auto** or **Full**. **Ask** is the most careful.

The first conversation in a project suggests a few things to ask, above the message box. Choose one to fill the box, change the words if you like, then send it. Nothing is sent until you do.

In a project with files, **Suggest three small fixes** is a good start: the agent waits for you to pick one before it edits anything. When it asks for approval, read the file or command, then choose **Approve once** or **Deny**.

<!-- figure: approval -->

To ask in your own words, say what you want and how you will know that it worked:

```prompt
Find one place where an error is hidden from the person using the app. Show me the lines and explain what they would see. Then fix it with the smallest change you can.
```

## Review and commit

Open **Details** in the title bar. The first line says what changed. Choose it, and **Review** opens with the diff. Keep or reject each change, then write a message and commit there. For code changes, [run a check](verification.md) first.

## Next

- [Ask for the right work](asking.md) shows what to put in a message, with examples.
- [Recipes](recipes.md) has messages to copy for common jobs.
- [Your first conversation](getting-started.md) covers setup choices, the terminal and the sidebar.
- [Restore a turn](checkpoints.md) if you want the files back as they were.
- [Pair a phone](mobile-app.md) to follow work away from your desk.
