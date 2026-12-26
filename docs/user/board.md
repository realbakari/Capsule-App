# The board

The board shows your conversations as cards in columns, so you can see what is
waiting, what is working and what is finished at a glance. Every card is an
ordinary conversation, the same one the sidebar opens. Nothing on the board is kept anywhere else.

Open it from the sidebar's grouping menu (**Board**, next to Recent, By
project and By status) or from the command palette (**Board**). It shows the
current project; switch to **All projects** in the board's top bar to see
every project at once. Choosing a grouping in the sidebar menu returns to the
conversation.

## Columns

- **Draft** — a card with a prompt written but not sent.
- **Queued** — a card waiting for other cards to be marked done.
- **Running** — the agent is working.
- **Needs you** — the agent is waiting for an approval, the turn failed (even
  if it wrote something first), or the
  card is waiting on a card whose turn failed or was stopped.
- **Review** — the agent finished. The card stays here until you mark it done.
- **Done** — you marked it done, or settled the conversation. They are the same:
  a card marked done is settled in the sidebar too.

A card shows its agent, its branch when it has its own worktree, the latest
thing the agent did, and how long it has been running or since it last changed.
Conversations with no turns and no prompt written are not shown.

## Making a card

Press **New card** in the board's top bar, the `+` on the Draft column, or run
**New board card** from the command palette. Write the prompt, and optionally a
title, the agent, and whether the card works in its own worktree (the default
for cards, so several can run at once without touching each other's files) or
in the project folder. A project that sets its own default keeps it, and a
project that is not a Git repository always uses its folder.

**Start now** sends the prompt straight away. **Save as draft** keeps it for
later; press **Start** on the card when you are ready. If you close the form
with `Esc` or **×**, what you wrote is there when you open it again, until you
quit Capsule. **Cancel** throws it away. Sending a message
from the card's conversation also starts it.

## Chaining cards

A card can wait for other cards. Pick them under **Depends on** when you make
the card, use the card's **Depends on** menu, or ⌘-click the first card and
then ⌘-click the card that should come after it. Press Esc to cancel a ⌘-click
link. The card shows **After …** with the cards it waits for, and the same
menu removes a link. Links that would make two cards wait for each other are
refused. Linking a draft that waited on nothing makes it start on its own;
the **Depends on** menu has **Start on its own when these are done** to turn
that off or on again.

A chained card starts on its own only when every card it waits for has been
**marked done** by you. An agent finishing its turn is not enough: the card
before goes to Review, and the next one waits until you have looked at the
work and pressed **Mark done**, or settled its conversation. Turn off **Start on its own** when you make
the card to keep it for starting by hand instead.

If a card it waits for fails or is stopped, the waiting card moves to Needs
you and says **Blocked by …**. Fix the earlier card and mark it done, or press
**Start anyway**. **Reopen** moves a done card back to Review; cards that
already started because of it keep going. A new message in a done conversation reopens
it too.

Chains keep working with the window closed, and a card that was ready to start
when Capsule quit starts the next time it opens. A card that could not be sent
says why on the card and waits for you to press **Start** again. A card
waiting on a conversation you archived keeps waiting until you restore it or
remove the link. Deleting a conversation removes it from every card that waited
for it, and those cards wait for you to start them.

## Cards an agent creates

An agent can put follow-up work on the board from inside a conversation: a
card with its own prompt, optionally waiting for other cards. The card says
**Created by** and the conversation it came from, and opening it shows the same
note with a link back.

By default every card an agent creates waits in **Draft**, even when it is
chained, so nothing runs until you press **Start**. To let agents start the
cards they create in a project, open **Agent tasks** in the board toolbar
(with that project shown) and turn on **Let agents start the tasks they
create**. Then a card with nothing to wait for starts at once, and a chained
one starts when its cards are marked done. An agent can only start cards it
created, and only in its own project. Delete a card you do not want, like any
other conversation.

Which agents can create cards: only agents Capsule starts itself that accept
its tools. Claude Code, Codex and Muse Code, and every conversation on the
OpenClaw Gateway, cannot yet. The **Agent tasks** panel says the same.

## Keyboard

Tab to the board, then use the arrow keys to move between cards and Enter to
open one.

## On another device

A paired device sees the board and can open cards. Making, linking, starting
and marking cards done on the board happen on this computer only. A device with
conversation control can settle a conversation, which moves its card to Done.
