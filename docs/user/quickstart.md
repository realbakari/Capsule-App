# Quickstart

Make your first change with a coding agent and review it in Capsule. You’ll need an agent account and a project folder you can edit.

## Install Capsule

[Download Capsule](https://cpcl.dev/#download) for an Apple Silicon Mac or try the [Windows preview](windows.md). On Mac, open the disk image and drag Capsule to Applications. Capsule is free. Your agent provider handles sign-in and usage charges.

## Choose an agent and folder

In setup, select **Agent** and sign in to an installed agent. If it needs an adapter, follow the [agent setup guide](providers.md#installing-and-signing-in).

Under **Folder**, open a local Git repository or clone one. Choose **Start a conversation**. Use **Local** to work in the current checkout, or **Worktree** to try changes on a separate branch.

## Send a small task

Check the agent and permission mode in the composer. In a project with a README, try this prompt.

```text
Read the README and suggest one improvement to the setup instructions.
Show me the proposed change before editing anything.
```

If the suggestion looks good, ask the agent to apply it. When an approval appears, check the file or command and the folder it affects. Choose **Allow once** or **Deny**.

## Review and verify

Open **Review** in the title bar to see the diff. Check the instructions against your project. Keep the change or reject it. For code changes, [run a check](verification.md) before you commit.

To try another approach, [compare or restore a checkpoint](checkpoints.md). To follow work away from your desk, [pair a browser](reading-from-another-device.md).

## Try the examples

You can explore a [sample project](https://cpcl.dev/) without installing Capsule.
In **Board**, mark the checkout fix done to start the two tasks that depend on it. **Reset example** returns both tasks to the queue.
In **iOS**, choose **Allow once** and then **View diff** to review the checkout fix.
In the cart example, choose **Keep changes** to try a solution and **Undo** to compare it with the other one. These examples run in your browser and leave your files untouched.
