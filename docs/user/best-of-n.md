# Running one prompt on several agents

Send one prompt to two, three or four agents, let each work in its own worktree,
and keep the best result. The project must use Git.

## Start a comparison

1. In a new conversation, choose **Run on…** under the message box, or **Run on
   several agents…** in the command palette.
2. Pick two to four agents. To compare models, pick the same agent more than
   once and give each a different model.
3. Write the prompt and send it.

Each agent gets its own conversation, worktree and branch, and uses its own plan
or account. If one fails or asks for approval, the others carry on. You cannot
pick an agent that is not ready.

## Compare the results

**Compare** opens beside the conversation. To reopen it, use **Compare** on the
comparison's row in the sidebar, or **Compare candidates** in the command
palette.

Each card shows the agent's status, time, changed files and lines, check
results, reported tokens or cost, and the start of its reply.

- **View diff** opens Review on that agent's worktree.
- **Same file** shows how each agent changed one file.

## Keep one

Choose **Keep this one**. Capsule applies that agent's changes to your project
folder as unstaged changes. If both changed the same lines, you get the conflict
choices in [Apply a worktree to your
checkout](projects-and-previews.md#apply-a-worktree-to-your-checkout). To choose
a different one, undo the apply first.

## Set the others aside

After you keep one, choose **Set aside the others…**. Capsule archives their
conversations, saves their files and removes their worktrees. Terminals and
actions there stop. Files that Git ignores, such as `.env`, move to the Trash,
and ones an install makes again, such as `node_modules`, are deleted.

To bring one back, restore its conversation from the
[archive](organizing-conversations.md#archived-conversations).

A paired device can view a comparison but cannot start one, keep a result or set
the others aside.

To have several agents share one task, see [Working with a team of
agents](teams.md).
