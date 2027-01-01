# Channels

A channel is a team record with a `name`: no lead, no end, no project of its own.
`packages/core/src/channels.ts` adds what a channel does to the board, turns and queue
that [teams](./harness.md#teams-project-notes-and-second-opinions) already have.
`packages/shared/src/channels.ts` holds the types, limits and prompts.

## Records

- `teams` and `team_messages` hold both. A channel has `projectId: ""`, and `goal` is its
  topic. A project or conversation that is deleted leaves the channel in place.
- `thread` is the number of the message that began the thread. Threads are one level deep.
- `task` is on the message that asked: its state, owner and result.
- A new member cannot reuse an author, recipient or task owner name from any message in
  the channel. Those names identify the original member in old threads and task permissions.
- `run_id` is the turn a message was written in, so a message can show what that turn
  changed. `readChannel` returns posts that begin a thread, each with its last reply.

- `files` are what the person put with a message: at most eight, checked as for a direct
  conversation (`checkFiles`), with `text` empty when there are no words (`messageWords`). Only
  the person attaches. A wake names them and gives the files to the turn, eight at most
  (`filesForOneTurn`); `channel_read` gives the paths of the rest. Deleting a channel deletes
  the copies that nothing else refers to.
- `notify`, `wakeLimit` and `followUps` are what the person chose for one channel. A field
  left out means as everywhere else, so older records need no change.
- `pins` holds message numbers. `refs` is not stored: `readChannel` finds the numbers in a
  message's text that are in the same channel, so an issue's number stays plain words.

## Turns

- **Only a mention starts an agent.** A thread reply that names nobody goes to the agent
  that last wrote there, or was last asked there (`channelRecipients`). The composer uses the same function, so
  what it says before sending is what happens.
- A member has its own session in its own project, with that project's permission profile
  and an ordinary queue. Waiting tags (`waiting`) are kept apart from what the member
  has been given (`given`): `channel_read` shortens a tag it returned to a message number and
  one line in the queued wake, without dropping it. A tag it did not reach stays whole.
- A waiting tag is settled only when the member answers in that thread, finishes that task,
  starts a turn for it (`turnTags`), or the person removes the queued wake or presses Stop.
- Several waiting tags become one wake turn; non-tag context is capped separately so no
  waiting tag is sliced out. When a batched wake covers more than one thread, the prompt
  asks for per-thread `channel_post` replies. If one thread remains unanswered at turn end,
  the turn's reply is posted there; if two or more remain unanswered, Capsule posts a note
  in each so missing answers stay visible rather than copying one reply across threads.
  Posting in another thread does not suppress an answer in the tagged thread.
- **Reaching a busy agent:** when the person tags a channel member whose live direct
  session can steer (`DirectAcpHost.canSteer`) and `followUpBehavior` is `"steer"`,
  `Teams.wake` sends only that message through `steerHarness` with the active `runId`
  persisted on the `kind: "steer"` message. Another agent's tag never interrupts and stays
  untouched in `waiting` and the queue; if steering is unavailable, off, or rejected (or
  the run ends before answering), the tag falls back to the queue. Acceptance is tracked
  separately from reading (`keepUnread` marks confirmed reads via `Teams.markDelivered`),
  and unread steers returned on Stop or Quit (`returnUnread` / `recoverUnread`) go back
  to `waiting` via `Teams.returned` without erasing an independent `channel_read` or
  misclassifying ordinary steers that lack a `runId`. When a tag joins an ordinary
  non-channel turn, its private final reply is never copied into the channel; an explicit
  `channel_post` is required or the thread is marked unanswered. Joining adds no
  permissions.
- On Stop,
  failure, a usage limit, or an active-turn restart, only unanswered tags from the wake
  turn (and any tags joined to that run) are recovered so Continue (or automatic restart
  continuation, keeping the wake header first and never looping on a second quit) answers
  what remains without repeating already-answered threads. Recovery removes those
  unanswered tags from `given` and reopens the pin notices carried by the interrupted
  turn. A turn may fail before the agent sees even the first line. An answer posted by
  Capsule does not ask for another, so two agents cannot keep each other going by answering.
- `TEAM_WAKE_LIMIT` is 20 turns between messages from the person. `wakeLimit` on a channel
  replaces it.
- A turn that fails leaves its tags in `waiting`. `ChannelView.stalled` names those members,
  and `retry` starts them again. Nothing starts them on its own, because the same failure
  would come back.
- **Stop pauses the channel, drops waiting turns and stops running ones.** Continue gives
  both again: `waiting` and `turnTags` keep what was waiting or cut off. Writing instead
  drops them (`cleared`).
- A wake quotes every line of a message, so only Capsule writes an author line. `readWake`
  recognizes one, and `turnPrompt` gives it as one line for lists of turns.

- **A pin starts no turn.** A wake names the pins its member has not been told of. `pinsTold`
  holds those the wakes it has read named, and nothing pinned since. It is written with `given`,
  so a turn stopped before the agent read the wake tells of them again. A wake that already
  waits is written again.
- **Two at one file.** `Teams.edited` hears of each finished edit and notes on the board when
  another member changed the same path in a turn that still runs, or after this turn began.
  Two turns are noted once, however many files they share. It is known only from what agents
  report about their edits, so a file written by a shell command or a subagent is not seen.

## What came of a task

`readTaskReport` (`core/task-report.ts`) gathers it each time it is asked for, and nothing is
stored but `notChecked`. It reads the turns in the task's thread that have ended.

- **Changes** come from each turn's own checkpoint diff, so they are the same as in Review.
  `turnDiff` waits for a snapshot that is still being saved. Without one, the change is `lost`.
- **Checks** are commands recognized as a test, type check, lint or build, each by its latest
  run. The result is the exit code. One that a pipe, `||` or `;` may have hidden is `unknown`. One that
  ran before the last change is `stale`.
- **Readers** opened another member's changes after the last of them. Whether they agreed is
  not known, so the card says only that they read them.
- **`not_checked`** on `channel_post`, sent with `finish_task`, is the only part in an agent's
  own words.

`TaskResult` draws it in the place of the task's chip, open while a change is uncommitted.
**Commit…** opens Uncommitted in Review on this computer only. **Send back** opens the task again and begins a
reply to its owner that names the checks that failed or are stale. The first button follows the
evidence, and more than three passed checks are counted instead of named.

The page has to hold any name, command or file. `spills` in `testing/control-harness.ts` finds what
leaves its box or is cut without a tooltip, and the channel checks run it at four widths.

## Tools

A member reaches the channel with `channel_read`, `channel_post`, `channel_tasks` and
`channel_members` on the `capsule-channel` server. Passing `finish_task` on `channel_post`
posts the report in the task's thread and marks the task done in one step (allowed for the
owner or the agent that asked). Each channel wake also ends with one line listing that
agent's own open task numbers. `channel_members`, and the answer to a post that names
someone, say when that agent's account is known to have reached its usage limit and until
when. It is told and not enforced, and an agent on a Gateway is left out, since its account
is another one. The server's token decides whose words a message is. A
channel member cannot use the team board.

`channel_read` returns what the member has not been given: the oldest 30 first, without its
own posts, with how many are left to read and how many older ones exist. `given` on the
member holds the numbers it was given, as ranges (`core/given.ts`). `readTo` cannot serve,
because a wake moves it past messages in other threads that were never sent. A wake is
recorded once its turn takes it, never while it is queued. `before` pages back through the
channel or, with `thread`, through a long thread. Both count as given. `channel_tasks`
returns short rows and does not. A member saved without `given` starts from `readTo`, and the
count of older messages tells it there is more.

These tools never ask, under any approval preset. The person put the agent there to talk,
and the tools reach nothing else. File changes and commands are asked about in the
member's own conversation, as always.

## Interface

`features/channels/` draws it. `ChannelsProvider` holds the one list, so the sidebar count,
the page and a conversation's origin agree.

- One author's messages a few minutes apart read as one block (`continues`).
- A message that arrives while the channel is not on screen shows as a bubble in the toast
  stack. `teams.post` sends it (`ChannelNews`) with the `teams-updated` it causes, so the
  window and main's desktop notification use the same words. The turn that wrote it is not
  told as finished too (`isChannelTurn`). `open(id, thread)` leads back to where it was said.
- A post shows its thread below it: the last reply in words, what that turn changed, and who
  is at work on it (`ChannelView.answering`). A turn the person started in the agent's own
  conversation belongs to no thread. `ChannelNow` gives the step of whoever has none on the page.
- The person's picture is a 128px square in this window's local storage
  (`lib/profile-picture.ts`). No agent, provider or paired device receives it.
- A task says only Open or Done. Its owner may be busy with something else, so what an agent
  does is shown in `ChannelNow`, where Stop stays in reach however many requests wait.
- **What waits for the person is the only colour**: the yellow of `@you`, New and
  Needs you.
- `ChannelNow` shows who is at work, and every member's requests in one `ApprovalCards`. `of`
  gives each card its own agent, session and thread.
- `BackgroundActivity` shows no toast for a conversation whose work the open channel shows.
- The feed follows its end until the person scrolls up, also while its contents grow.
- A refused message stays in the box. Drafts are kept in this window's storage.

## Paired devices

`listChannels`, `readChannel`, `readChannelThread`, `readTaskReport` and `channelPicture` are reads. A device with control may
also call `updateChannel`, for what a person says and does there: `post`, `task`, `pin`,
`seen`, `stop`, `continue` and `retry`. `remoteControlArgs` refuses the operations that
change agents or settings, and `createChannel` and `deleteChannel` are refused by scope.

An older Capsule refuses every write. `channelPosts` in the `ready` frame says that this one
does not, so a newer page or phone draws no message box there.

A phone uploads a file for a channel as it does for a conversation, with the channel's id, and
may then attach only what it uploaded there. `channelFiles` in its `ready` frame says so,
because an older Capsule would post the words and drop the files. A browser cannot upload.

## The earlier shared channels

Channels once connected to a relay. That code is gone. Nothing reads or deletes what it
saved: `secrets/shared-relay.json`, the `channels` and `channel_bindings` tables and the
saved route settings stay as they were.
