# Capsule on iPhone and iPad

The mobile app follows your conversations from anywhere your phone can reach your
computer. Replies and tool steps appear as they stream. You can see what each
turn changed, and with a phone pairing you can send messages, stop a run,
answer approvals, and commit and push. Agents keep running on your computer; nothing runs on the
phone.

## Pair your phone

1. On your computer, open **Settings → Devices & access**.
2. Set **Who can reach it** to **This network**. Use **This computer** only if
   the phone is a simulator on this computer.
3. Under **Phone**, choose **Pair a phone**. A code appears. It works once and
   expires in five minutes.
4. In the app, tap **Pair with your computer** and point the camera at the
   code. The screen lists these steps too. You can also use the Camera app, or
   copy the link and paste it into the box at the bottom. A code or link opened
   from outside the app shows the computer's name and address first; choose
   **Pair** only if you just created it. If you turned camera access off, the
   app offers **Open iOS Settings**.

The app shows your conversations as soon as pairing finishes.
- **How long it lasts.** A phone pairing lasts thirty days from the last time
  the phone connected, so a phone you use stays paired. Restarting or
  updating Capsule on your computer doesn't end it.
- **If your computer's address changes.** The app finds it again on the same
  network by itself. For a VPN or private-network address, set it under
  **Settings**: tap the computer, then choose **Edit address**.
  Enter the computer's IP address, such as 192.168.1.20, with the port in its
  own field. A computer paired with a phone code doesn't answer to a name.
  Either way, the app checks the computer's identity before it sends
  anything.
- **Ending pairings.** Turning remote access **Off** ends every pairing.

### Why a phone code instead of the browser link

The phone code carries your computer's address and a fingerprint of its
security certificate. The app connects encrypted and checks the certificate
against that fingerprint. Nobody else on the network can read the connection
or pretend to be your computer, and that is why a phone paired this way can
send messages, answer approvals, and commit and push over your home or office
network.

A browser link pasted into the app also works, but over plain HTTP it is
**read only**, as it is in a browser.

## What you can do

The list opens with **Waiting on you**: every conversation whose agent has
stopped until you answer. Each one says what it asks in a sentence, such as
"Run `npm test` in weather-app", or shows its question. A short request with no
warning can be answered right there with **Deny** or **Allow once**; anything
longer, risky or a question opens with **Review** or **Answer**. The line under
your computer's name counts what needs you and what's working. Projects without an image use initials, with a steady tint that
tells similar names apart. Reduce Motion keeps activity indicators steady and
skips animated panel changes.

- **While you were away.** When you come back to the app, the conversations
  whose turns finished, failed or stopped since you left come next, each with
  the first line of what the agent said. Opening one moves it to **Recent**;
  **✕** moves them all.
- **Recent** holds the rest: what failed and you haven't opened, then what you
  pinned, then the others, newest first. A line shows its project's icon, its
  title, when it last changed and a small mark for its agent. A second line
  appears when there's news: **Working** and for how long, **Done** and what
  came of it, or **Failed** and why. A bold title marks what's new since you last looked.
  **Group by project** in the **…** menu lists conversations under their
  project instead. **Snoozed** and **Settled** conversations fold away at the end; tap
  either to see them.
- **Follow a goal.** When an agent works toward a goal, it sits above the message
  box with how it stands. Tap it for the whole goal and the last check. **Resume** and
  **✕** work with a control pairing. Start one with `/goal` and what should be true.
- **Tidy the list.** Swipe right to pin or mark as read or unread; swipe left
  to settle, snooze or archive. Touch and hold for **Rename**, and the same actions. Each one
  offers **Undo** for a few seconds. Deleting a conversation stays on your
  computer.
- **Settle and snooze.** **Settle** a conversation when it's done: it moves to **Settled**
  until its agent starts a new turn or you choose **Return to active**. **Snooze** hides one
  until later today, this evening, tomorrow, next week or a time you pick; **Wake
  now** brings it back early. A conversation that is working or waiting for you can't be put
  away. What you settle, snooze and read here shows the same way on your computer.
- **Search** looks through conversation titles and, while connected, the text of
  every message. Tap a message result to open the conversation at that message.
  Project and archive filters apply to both lists. Tap **Clear filters** to
  widen the search. If message search fails, you can retry without retyping.
- **Conversation header.** The conversation's title is at the top with its project under
  it. Tap the title to rename, pin, settle, snooze, archive or mark the conversation as unread. Open
  **…** to browse the project, copy the title or link, or review the latest
  changes when available.
- **Transcript.** A finished turn reads as your message, one line such as
  **Worked for 3m** (or **You stopped after 40s**) with the time it ended,
  and the agent's answer. Tap that line to see what happened in between, in
  order: each step, the agent's reasoning, its plan, and any notes it wrote
  along the way. A step says what it was for when the agent explained it, and how
  many lines it added and removed. Tap a step to see the command it ran, the
  lines it changed, what came back and, for a command that failed, its exit
  code. A very long turn shows its most
  recent steps first, with **Show earlier** for the rest. A running turn
  shows its current step on one line at the end; tap it for the steps before. The line
  under the title says whether the agent is **Working** or **Needs you**. Asking the agent to
  `/compact` shows as a single **Context compacted** line. Days are marked as
  the transcript crosses midnight, and touching and holding a message shows
  when it was sent.
- **Long messages.** A long message you sent shows its first lines, with
  **Show full message**. A message too long to load at once is marked
  **Shortened here**; **Show all** loads the rest from your computer. **Copy** under
  a reply always copies all of it.
- **Files in replies.** When a reply names a file in code, such as
  `src/app.ts:42`, tap it to open the file, at that line when it names one.
- **Charts and mockups.** Tap a chart to read the values there, or the table
  button for every number. A mockup is a still page, with scripts and links off.
- **Jump back down.** When you scroll up, a button takes you to the end. It
  says **Approval waiting** or **Question waiting** when that's what's down
  there.
- **Failed turns.** A failed turn shows why, and the latest one offers
  **Retry** to send the same message again, with the photos or files sent
  from this phone. If files came from your computer, Retry says so and sends
  nothing; try it again there. A turn that finished without an answer, or was
  interrupted when Capsule quit on your computer, says so and offers **Send
  again**. When an agent's usage limit stopped the turn, it
  says so, and when the limit resets if the agent gave a time.
- **Images.** Photos and screenshots sent with a message show as
  thumbnails; tap one to zoom or share it. The phone shows the computer's
  preview of the image, not the full-size file. An image in an agent's reply
  loads only when you tap it, so a reply can't make your phone fetch
  anything on its own. If the image is in the project, tapping opens it from your
  computer.
- **Changes.** Opens the files a turn changed, grouped by folder. Each file
  shows its kind, its added and removed line counts, and a letter for how it
  changed: **A** added, **M** modified, **D** deleted, **R** renamed. With many
  files, pull down to filter them by name. The title menu switches to an
  earlier turn or to the project's uncommitted changes.
- **Viewed.** Swipe right on a file, or use **Viewed** at the top of its diff,
  to mark it viewed; the list counts what's left. A mark belongs to that turn,
  so a file changed again in a later turn shows as unviewed. The filter menu
  hides viewed files and marks them all at once.
- **A file's diff.** Lines are numbered in the new file; a removed line shows
  its old number in red. Sections start with the lines they cover, such as
  "Lines 26–32", and the function they're in. Long lines wrap; turn off
  **Wrap lines** in the **⋯** menu to scroll them sideways instead. The same
  menu hides whitespace-only changes, copies the path, opens the file as it
  is now, and asks about the whole file. The arrows at the top step to the
  previous or next file. Code is coloured, and within a changed line the
  words that changed are highlighted.
- **Ask and comment.** Tap lines to select them (tap another line to extend
  the selection), then **Ask about** to quote them in the message box, or
  **Comment** to leave a note on them. Notes appear under their lines and
  wait in that turn's Changes list, even if the app closes, until you tap **Add to message**, which
  puts them all in the message box as one list.
- **Code.** Code in replies and in project files is coloured for common
  languages.
- **Send into a turn, or queue.** Type in the message box and send. While a turn is
  running, a message goes into that turn and the agent reads it at its next
  step. Touch and hold the send button for **Send after this turn**, which
  queues it: it waits and is sent when the turn finishes, even if you close the
  app. Messages with files or a skill, commands that start with `/`, and agents
  that can't take a message mid-turn always queue. If your computer is set to
  queue follow-ups, sending queues and touching and holding offers **Send into this
  turn**. If the agent can't take a message after all, it's queued and the app says so. The **queued** strip above the box
  lets you reorder, edit, remove or send into the turn what's waiting, and names any files going with it.
  **Edit** puts the message in the box; send to save it, or tap **Editing queued
  message** to leave it as it was. What you were writing comes back afterwards. If the
  message went to the agent first, your changes stay in the box. A message with
  files from your computer can only be edited there.
  **Undo** puts a removed message back for a few seconds. **Stop** is the round button in
  the message box; once you type something, it sits beside Send. If the agent
  is still going several seconds after Stop, a line above the box says **Not
  responding to Stop** and offers **Force stop**, which asks you to confirm
  and then ends the agent on your computer.
- **Model.** Choose **+ → Model** to see which model the conversation uses and pick
  another. It takes effect from your next message and can't change while a turn
  runs. If the agent isn't running yet, your computer starts it for a moment to
  read its list.
- **While reconnecting.** The message box stays open, and what you type
  stays there. Only the send button waits, and the banner at the top says the
  app is offline; nothing is sent until you tap it.
- **Dictate.** The microphone beside the send button transcribes on your
  phone. The words go into the message box for you to edit and send; nothing
  is sent while you speak. The screen stays on while it listens. The first time, iOS may need to download speech
  recognition for your language; it says **Preparing dictation…** meanwhile. The box can't be typed in until you finish. If a call
  or an error stops it, the microphone goes off and what was heard stays. **✓** keeps what was heard, **✕** puts the box
  back the way it was.
- **Agent commands.** Typing **/** also lists the commands the conversation's agent
  says it accepts, such as `/review`. Picking one puts it in the message; the
  agent runs it when you send.
- **The message box.** The empty box names the agent. Tap **+** to attach
  a file or photo or choose a skill when available. The microphone and
  **Send** sit beside your draft. At accessibility text sizes or during
  dictation, the draft gets its own row.
- **Under a reply.** Each finished answer has **Copy**. Touch and hold any
  message to copy it, or a reply to share it. To hear one read, use iOS
  **Speak Selection** or **Speak Screen**.
- **Plan and skills.** **+ → Plan first** asks the agent for a plan before it
  acts. **Plan** then shows above the message box; tap it to let the agent
  act. **+ → Skill** opens a
  searchable list of the project's skills, with the ones you used lately at
  the top. Use **Collection** to narrow the list to a provider. An attached
  skill appears once, with a removal action. Its icon follows it from the
  list to your draft. Tap the info button to read the full description and check the provider.
  Attach from there or tap a row to select it directly. You can also type
  **/** and part of a skill's name or provider. The phone requests the list
  for the current conversation so worktrees can have different skills. The computer
  reads the selected instructions when you send the message.
- **Attach.** With a phone pairing, **+** attaches photos from your library,
  a photo from the camera, or a text file, up to 3 MB each. Photos are
  reduced to 2048 pixels before they're sent. A picked photo shows at once, and the
  message waits until it has loaded. If one doesn't upload, tap it to
  try again or remove it; the message waits so nothing is left out unnoticed. You can also paste an
  image with **+ → Paste image**, or drag pictures and text files onto the box.
  Files and a chosen skill stay with the conversation, even if the app closes, for up
  to thirty days. Files go to a folder Capsule
  keeps on your computer for that conversation; nothing else on your computer can
  be attached from the phone.
- **Point at a file.** Type **@** and part of a file's name to pick it from the
  project; its path goes into the message.
- **Approvals.** The card's first line is what would happen: "Run `npm test`
  in weather-app". Under it comes which agent asks, and why. A request worth a
  second look has a red edge and says what to look at, such as **Deletes
  files**, **Runs as administrator** or **Sends work out**. No warning only
  means Capsule didn't recognise one, not that a request is safe. When several requests wait, each has its own
  card, oldest first. A long command scrolls inside the card; **Show all**
  opens it out. A shortened preview is marked. If you need more
  context, check the full request on your computer before allowing it.
  **Approval waiting** takes you back to a request that is off screen.
  Choose **Allow once** or **Deny**. A card ignores taps for a moment after it
  appears, so you can't answer one you haven't seen. The **···** button beside them (**More choices**) has **Deny and
  reply**, to decline and tell the agent what to do instead in your next
  message, and with a phone pairing **Allow for this
  conversation**, which lasts until that agent session ends. It isn't offered for
  agents that ask again for every request, and when an agent offers no
  **Allow once**, only **Deny** is shown (on the card, in the notification
  and on the Lock Screen). You can answer from the notification too:
  **Allow once** and **Deny** ask you to unlock first. If an answer can't be
  confirmed, the app tells you and doesn't resend it. Standing permissions
  are changed on your computer.
- **Questions.** When an agent stops to ask, a card shows its question with
  the choices it offers. Pick one (or several, when it allows), or type your
  own answer, then **Send answer**. With several questions you answer one at
  a time. The photo button beside your own answer adds photos, which go with
  your answer or answer on their own; it appears when the paired computer's
  Capsule can take them. **Don't answer** lets the agent carry on with its own judgement.
  An answer the agent marked secret is hidden as you type.
- **New conversation.** The compose button starts a conversation in your most
  recent project, ready for your message; touch and hold it to pick another.
  The card at the top shows the project, its folder, the agent and, for agents that
  offer a choice, the model; tap one to change it. Type or dictate what to do and send. **+** adds photos, text files and
  a skill, or turns on **Plan first**. If the first message doesn't go, the
  conversation opens with everything still in its message box. The conversation is
  named after your first message, and you can rename it later. Conversations run under supervised permissions.
- **Conversation links.** **Copy link** in a conversation's **…** menu gives a link that
  opens the conversation on any device paired with that computer. On a device
  that isn't, the app says so and offers to pair. If the conversation was
  deleted, it says **Conversation not found**.
- **Project.** From a conversation's **…** menu, or by touching and holding a
  conversation in the list, open its project. Three tabs:
  - **Changes**: the branch, how many files changed, and whether there are
    commits to push or pull. Below is every uncommitted file with its
    line-by-line diff; the arrows at the top step to the previous or next file.
    **Commit…** opens a sheet with every file chosen: tap a file to leave it
    out, say what changed, then choose **Commit and push** or **Commit**.
    **Push** sends commits that are waiting. Pushing to the project's
    default branch asks you first, by name. If a commit fails, your message
    stays.
  - **Files**: browse, or search by name at the bottom, and read the project's
    files.
    Markdown files show formatted, with a switch to the source. **Ask about
    this file** starts a message that mentions it; **Copy path** copies its
    path.
  - **Pull requests**: open pull requests, each with the thing to know first,
    such as **Checks failing** or **Approved**. Tap one for its
    description, every check, the files it changes with their diffs, and the
    conversation. Merging and reviewing stay on your computer.

  Editing files, discarding changes and switching branches stay on your
  computer. A read-only pairing can't commit or push. If you don't see
  **Commit…**, **Model** or **Settle**, update Capsule on your computer.

The app needs iOS 26 or later.

### From the Lock Screen and Home Screen

- **Live Activity.** While a turn you started or watched from the app is
  running, it shows on the Lock Screen and in the Dynamic Island: the conversation,
  the step the agent is on, and how long it has been going. When the agent
  asks for an approval, the request and the command appear with **Allow
  once** and **Deny**; both ask you to unlock first. A question shows there
  too, but you answer it in the app. When the turn ends it
  shows how it finished for a few minutes, then goes away. If the app can no
  longer hear from your computer, it shows when it last did instead of a
  running clock. Turn it off in
  **Settings → Live Activities**.

  iOS only lets the app start one while it's open, so a turn that starts
  while Capsule is closed doesn't get one.
- **Widget.** The Capsule widget shows how many conversations need you and how
  many are working, and lists them on the larger size. Tap one to open it.
  It's also available on the Lock Screen. It updates when the app hears from
  your computer.
- **Quick actions.** Touch and hold the app icon to open one of your three
  most recent conversations.

### More than one computer

With more than one computer paired, the phone stays connected to up to three
others as well as the one you're looking at. An approval on another computer
notifies you, shows under **On your other computers** at the top of the list,
and puts a dot on the computer menu, which also shows each computer's state.
Computers that share a name show their address or port as well.
You can answer from the notification without switching; opening the conversation
switches to that computer.

### Sharing into Capsule

Choose **Capsule** in another app's share sheet to keep text, a link, up to
four photos or up to four text files (3 MB each) for a new conversation. The next time you open Capsule it offers them in
**New conversation**, one after the other, where you pick the project and start it. Nothing is sent until
you do. If you cancel, choose **Keep for later** to be offered it again the next
time you open Capsule, or **Discard**. Shares you don't start are removed after
a week. Photos and files need a phone pairing.

### On iPad

The project and a turn's changes open in a column beside the conversation;
the conversation list steps aside while it's open. **Open in New Window** from a
conversation's context menu puts it in its own window.

### Try it without a computer

**Try a sample workspace** on the welcome screen, or in **Settings** until you pair a computer, opens a
made-up project with a few conversations. You can open a diff, answer an approval,
make a pretend commit and send a message; the "agent" replies from the app itself. Nothing is sent
anywhere. Choose **Exit** at the top of the conversation list or **… → Exit sample
workspace** in a conversation to leave it.

Read-only pairings show everything above but say **Read only** where the
message box would be.

### With a keyboard

| Keys | Action |
| --- | --- |
| ⌘↩ | Send |
| ⌘. | Stop the running turn |
| ⌘N | New conversation in the most recently active project |
| ⌘F | Search |
| ⌘1 – ⌘9 | Open one of the first nine conversations |
| ⌘R | Refresh |
| ⇧⌘D | Latest turn's changes |
| ⇧⌘P | Project |
| ⌘, | Settings |
| Esc | Close a sheet |

Hold ⌘ on an iPad keyboard to see these. With a pointer, rows and buttons
highlight under it.

### Accessibility

- **VoiceOver.** VoiceOver announces when a turn in the conversation you're reading
  finishes or fails, and when an approval arrives. On an approval card, the
  **Actions** rotor offers **Allow once**, **Deny** and, where available,
  **Allow for this conversation**.
- **Contrast.** With **Increase Contrast** on in iOS Settings, text, outlines and
  button backgrounds are stronger.
- **Text size.** Text follows your text size setting. At the largest sizes,
  conversation rows put the project and agent on their own lines instead of
  cutting them off.
- **Feedback.** The phone gives a light tap when an approval arrives and when
  a turn finishes in the conversation you're reading.

## When the connection drops

- **Settings** lists the computer in use first, each with how it's doing.
  When several pairings have ended, they fold into one line; tap it to see them.
- Tap a computer for its status and the next step: **Reconnect**, **Use this
  computer** or **Pair again**. Below are its address, when the phone last
  connected, and how much space the saved copy takes, with **Clear saved
  copy**. If a pairing ended, **Show saved conversations** opens what was kept.
- If the computer couldn't load something, the screen says so and offers
  **Try again**, rather than showing an empty list.
- **Settings → About** shows the version of Capsule on your computer, and
  asks you to update it if it's too old for this app.

- The app keeps a copy of your recent conversations and shows it while offline,
  with a note saying when it was saved.
- It reconnects on its own, sooner when your network comes back or you
  return to the app. **Retry now** reconnects at once. **This device is
  offline** means the phone itself has no network.
- Anything you were sending when the connection dropped is **not** sent again
  automatically. The message stays in the box; check the conversation before
  sending it again. The same goes when your computer takes too long to
  confirm a message: it may have arrived. If it turns up in the conversation or its
  queue, the app takes it out of the box for you.
- If the pairing expired or was revoked on your computer, the app says so and
  offers **Pair again**.
- **Couldn't verify your computer** means something else answered at its
  address, so nothing was sent. The app keeps looking for your computer. If you
  reset Capsule there, pair again.
- **Was working** beside a conversation means the app can't reach your computer, so
  that turn may have ended since.
- If queued messages are held because a turn was stopped or failed, the reason
  is shown above the message box. Choose **Send now** to let them go.
- A conversation that is working or waiting for you can't be archived. Answer it or
  stop it first.
- Links to web pages and email addresses open from a reply. For any other link
  the app shows the address instead. An address such as localhost is on your
  computer, so open it there.
- What you type and attach in a new conversation is kept for that project if you close the sheet.
  If you change the project and that one has a draft too, both are kept.
- The widget shows the time its counts are from when the app isn't connected.
- Pairing the same computer again keeps its conversations and notifications working.
  Half-finished answers to an agent's question stay until you send them or the
  app closes.
- **Local Network is off** means iOS is keeping the app off your network. Turn
  on **Local Network** for Capsule in iOS Settings.

## Notifications

The app can tell you when an agent needs an approval or has a question, and
when a turn finishes or fails. It checks while open, for a short time after you leave it, and
occasionally in the background when iOS allows. Notifications don't arrive
while the app is fully closed; that needs a push service, which is planned.
Each notification is titled with the conversation's name and says what happened:
what the agent wants to do, its question, why a turn failed (the first line
of the error), or when a usage limit resets. Replies are never shown.
Stopping a turn yourself doesn't notify. Turns that end together arrive as
one notification, such as "2 conversations need you", which opens the most urgent
one. A question's notification opens the conversation to answer it. An
approval answered elsewhere takes its notification away the next time the app
connects, and opening a conversation clears what was said about its turns. In
**Settings** you can see whether iOS itself is blocking them, turn notifications off, turn off approval and question
notifications, or have finished turns notify **All**, **Only failures** or
**None**.

## Settings

- **Display** has **Theme** (System, Light or Dark). Text uses the system
  font and follows your text size and **Bold Text** settings.
- **Usage limits** shows each agent's limits as last reported by a running
  agent: its short window (such as the **5-hour window**) and its **Weekly
  window**, which conversation reported them, and when ("As of 14:05 · 3 min
  ago"). A report more than a few minutes old is marked **May be out of
  date**. It isn't a live balance.

## Privacy

The app talks only to the computers you pair. Conversations are not sent to
any other server. Pairings are stored in the device's keychain and are not
restored to other devices from a backup. **Settings → Forget** removes a
computer and its saved copy from the phone. To cut off access on the computer
too, choose **Revoke** next to the device under **Paired devices**.
