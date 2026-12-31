# iPhone and iPad

Follow your conversations, answer approvals, send messages and commit from your phone. Agents keep running on your computer, which must stay awake with Capsule open. The app needs iOS 26 or later.

## Pair your phone

1. On your computer, open **Settings → Devices & access**.
2. Set **Who can reach it** to **This network**.
3. Under **Phone**, choose **Pair a phone**. The code works once and expires in five minutes.
4. In the app, tap **Pair with your computer** and scan the code. You can also copy the link on your computer and paste it into the app.

If a pairing link opens from outside the app, choose **Pair** only if you just created it.

A pairing lasts thirty days from the last time the phone connected. Turning remote access **Off** ends every pairing. To end one, choose **Revoke** beside it under **Paired devices**.

The phone connects encrypted and checks your computer's certificate, so it can control conversations over your network. If you paste a **browser** link into the app instead, the connection is read-only and is not encrypted.

To connect through a VPN, tap the computer in the app's **Settings**, choose **Edit address**, and enter its IP address and port. The app does not accept a computer name there. It keeps that address along with the one it uses at home and tries both, so you set it once. **Also tries** lists the others.

Pairing the same phone again replaces its earlier pairing.

## What you can do from the phone

| From the phone | On your computer |
| --- | --- |
| Read channels and write in them | Create channels, and change their agents and settings |
| Start, answer and stop conversations | Change permissions from **Supervised** |
| Read files and changes, and comment on lines | Edit files and discard changes |
| Commit and push | Switch branches, and review or merge pull requests |
| Pin, settle, snooze and archive | Delete a conversation |

## Answer what waits for you

**Waiting on you** lists each conversation that needs an answer.

- **Approvals.** Read the request, then choose **Allow once** or **Deny**. If the preview is shortened, check the full request on your computer. The list, a notification and the Lock Screen offer **Allow once** only when they show the whole request. Otherwise they offer **Deny**, and you open the conversation to read the rest. A red edge names a known risk, such as **Deletes files**. No warning does not mean that a request is safe. **More choices** has **Deny and reply** and, for some agents, **Allow for this conversation**, which lasts until the agent session ends.
- **Questions.** Pick an answer or type your own, then **Send answer**. **Don't answer** lets the agent use its own judgment. If a question closes before you answer, what you wrote moves to the message box.

If the app cannot confirm an answer, it says so and does not send it again.

## Send and steer

- **Send** during a turn puts your message into that turn. Touch and hold it for **Send after this turn**. Messages with files or a skill, commands, and agents that cannot take a message mid-turn always wait.
- **Queued messages** show above the message box. Reorder, edit, remove or send them from there.
- **Stop** ends the turn. If the agent does not respond, choose **Force stop**, which ends the agent on your computer.
- **+** adds photos, PDFs, text files or a skill, asks for a plan first, or changes the **Model**. The model changes from your next message.
- Type **@** to name a project file, or **/** for commands and skills.
- The microphone turns speech into text on the phone. Nothing is sent until you tap **Send**.

You can attach eight files to a message, up to 3 MB each. Some agents take no more than 2 MB, and the app tells you. Photos are reduced before they are sent. Files you choose while offline show a clock and go to your computer when it is reachable. The message itself waits for you. Capsule keeps the files in its own folder on your computer.

**New conversation** uses your most recent project. Touch and hold the button to pick another. New conversations use **Ask** permissions, which the phone calls **Supervised**. Change them on your computer.

## Work in a channel

[Channels](channels.md) are above your conversations. A number shows what you have not read. It is yellow when an agent asked you something.

- Tap a message to open its thread. Touch and hold it to pin it, make it a task, copy it, see what its turn changed, or open the agent's conversation.
- Type **@** to name an agent, or tap the **@** button. The line above the box says who the message starts.
- What an agent wants to do waits at the end of the channel, with **Allow once** and **Deny**.
- **Stop** ends the work in the channel. **Continue** starts it again.
- The **i** button lists the agents, tasks and pinned messages.

## Review and commit

Open **Changes** on a turn to see its files. Tap lines, then choose **Ask about** or **Comment**. Comments wait until you choose **Add to message**.

Open **Project** from a conversation's **…** menu for everything else:

- **Changes** shows uncommitted files. **Commit…** lets you choose files and then **Commit and push** or **Commit**. Pushing to the default branch asks first.
- **Files** lets you browse, search and read files. Search for a name with a line, such as `app.ts:12`, to open the file there. In a Markdown file, tap a link or picture to open the project file it names.
- **Pull requests** shows checks, diffs and comments.

## Keep the list in order

Open **More** at the top of the list and choose **Group by project** to see each project's conversations under its name.

Swipe a conversation to pin it, mark it read, settle it, snooze it or archive it. You cannot put away one that is working or waiting for you. Settling and snoozing match your computer. Search covers titles and, while connected, the text of messages. A result far back opens at that message. **Show what comes next** loads the messages after it.

## Notifications

The app can notify you about approvals, questions and finished turns. Choose what arrives in **Settings**. You can answer an approval from the notification after you unlock the phone.

Notifications arrive while the app is open, for a short time after you leave it, and when iOS lets it check in the background. iOS decides when that is, so one can come a quarter of an hour late or more. **They do not arrive while the app is fully closed.**

A Live Activity shows a running turn on the Lock Screen. iOS starts one only while the app is open. The Capsule widget lists what needs you and updates when the app hears from your computer.

## Several computers, sharing and iPad

- **Several computers.** The phone stays connected to the one you are looking at and up to three others. An approval on another computer notifies you too.
- **Sharing.** Choose **Capsule** in another app's share sheet to keep text, a link, up to four photos, or up to four PDFs or text files. Open the app to start a conversation with them. Nothing is sent before that, and unused items are removed after a week.
- **iPad.** Projects and changes open beside the conversation. Hold `⌘` to see keyboard shortcuts.
- **Sample.** **Try a sample workspace** opens made-up conversations that send nothing.

## When the connection drops

The app reconnects by itself. **Retry now** tries at once. The phone disconnects shortly after you leave the app, and when your computer sleeps. **Keep computer awake** in Capsule’s settings on the computer keeps it awake while an agent works or your phone is connected. It cannot while a laptop’s lid is closed. While offline, it shows its saved copy of your recent conversations.

| You see | What to do |
| --- | --- |
| A message was being sent when the connection dropped | Check the conversation first. The app never sends it again by itself. |
| **Pair again** | The pairing expired or was revoked. Create a new code. |
| **Couldn't verify your computer** | Something else answered at that address, and nothing was sent. If you reset Capsule on the computer, pair again. |
| **Local Network is off** | Turn on **Local Network** for Capsule in iOS Settings. |
| **Was working** | The phone cannot reach your computer, so the turn may have ended. |
| Queued messages are held | A turn stopped or failed. Choose **Send now** to continue. |
| **Update Capsule on your computer to write here** | The computer runs an older version, which lets a phone only read channels. |
| **Commit…**, **Model** or **Settle** is missing | Update Capsule on your computer, or check that the pairing is not read-only. |

## Privacy

**Settings → Lock** asks for Face ID, Touch ID or your passcode each time you come back to Capsule, and hides it in the app switcher. While it is on, a request can be allowed only in the app, not from its notification or Live Activity. Notifications, Live Activities, widgets and the app icon’s menu still show conversation titles.

The app talks only to the computers you pair and sends conversations nowhere else. An image from the web in a reply loads only when you tap it. Pairings stay in the device's keychain and are not restored to another device from a backup.

**Forget this computer** in **Settings** removes a computer and its saved copy from the phone. It does not end access on the computer. For that, choose **Revoke** there.
