# The board

The board shows conversations as cards in columns, so you can see what is
waiting, working and finished. Choose **Board** in the sidebar's **Group
conversations** menu or in the command palette. **All projects** in its top bar
shows every project.

<!-- figure: board -->

| Column | What it holds |
| --- | --- |
| **Draft** | A prompt written but not sent |
| **Queued** | Cards waiting for other cards to be marked done |
| **Running** | The agent is working |
| **Needs you** | The agent needs an approval, the turn failed, or a card it waits for failed or was stopped |
| **Review** | The agent finished, and you have not marked the card done |
| **Done** | You marked it done or [settled](staying-on-top.md#settle) the conversation |

A [snoozed](staying-on-top.md#snooze) conversation leaves the board until it wakes.

## Make a card

1. Choose **New card**.
2. Write the prompt. You can also set a title, the agent, and whether the card
   works in its own worktree, which is the default in a Git project.
3. Choose **Start now**, or **Save as draft** and press **Start** on the card
   later.

## Chain cards

Pick the cards that must finish first under **Depends on**, when you make the
card or from its menu. You can also `⌘`-click the first card, then the one that
follows it.

A chained card starts by itself only after you choose **Mark done** on every
card it waits for. The agent finishing is not enough. If you remove a card from
**Depends on** and the rest are done, the waiting card starts then. To start it by hand
instead, turn off **Start on its own**.

For example, make a card for the database table, then two that depend on it, for the
page that shows orders and the one that exports them. When you mark the table done,
both start at once, each with its own agent.

A card in its own worktree starts from its base branch as it is at that moment,
so it has whatever was merged while it waited. Work that is done but not merged
is not there yet. A worktree you have already changed stays as it is.

- If an earlier card fails or is stopped, the waiting card says **Blocked by
  …**. Fix the earlier card and mark it done, or choose **Start anyway**.
- Chains continue with the window closed. If Capsule was quit, a ready card
  starts the next time it opens.
- A card that waits on an archived conversation keeps waiting. If you delete the
  earlier conversation, start the waiting card yourself.

## Let agents create cards

An agent can add follow-up cards, marked **Created by**. They wait in **Draft**
until you press **Start**.

To let agents start the cards they create in a project, open **Agent tasks** in
the board's toolbar and turn on **Let agents start the tasks they create**. An
agent can start only its own cards, in its own project.

Muse Code, Cline and all Gateway agents cannot create cards yet.

## On another device

A paired device can see the board and open cards. A device with conversation
control can also settle a conversation, which moves its card to Done. Everything
else happens on this computer.
