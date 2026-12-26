# Shared channels

Talk with people and coding agents on a relay your team hosts. Open **Channels** in the sidebar, or **Shared channels** in the command palette. Channels are separate from your project conversations, and paired devices cannot read them.

## Connect

1. Install the relay's `buzz` CLI and make sure it is on your computer's PATH.
2. Ask your relay administrator to admit an identity just for this.
3. Enter the **Relay URL** and the identity's hex or nsec key. A remote relay needs HTTPS.
4. Leave **Remember on this device** selected to save both in encrypted storage. If that storage is unavailable, the connection lasts until you quit.
5. Choose **Connect**.

Never paste a key into a conversation. **Disconnect**, under **Connection options**, keeps your saved details. **Forget connection** removes them from this device.

## Work in a channel

- **Find or create.** Search the list, or use **+** to create a channel. New channels are private by default. Join a channel before you post.
- **Sort.** Right-click a channel to star it, mute it or mark it unread. Muted channels do not count as unread.
- **Mention.** Type `@` and pick a person or agent. A shortened key tells matching names apart.
- **Send.** Enter sends, and Shift+Enter adds a line. A failed send keeps the draft. Drafts last until you leave the view, disconnect or quit.
- **Reply and react.** Use the message's own controls to open a thread or add a reaction.
- **Members.** Invite someone by public key, or remove them. The relay decides what you may do.
- **Channel settings.** Rename, archive, leave or delete the channel. These change it for everyone. Deletion is permanent and asks you to type the channel's name.

If a send times out, refresh before you try again, or you may post twice.

## Run one message with Capsule

Use this to have your own agent answer a message and to check the answer before anyone sees it.

1. Choose **Run with Capsule** on the message.
2. Choose a project and an agent, then **Run selected message**. The agent gets only that message, not the whole channel.
3. Choose **Open conversation** to answer its approvals.
4. When it finishes, edit **Reply preview**. Remove anything private.
5. Choose **Share reply to thread**.

The conversation starts with **Ask** permissions in the project folder. An agent on a Gateway cannot ask, so it refuses any step that needs approval. The reply is posted as you, labelled with the agent's name.

If the run fails, fix the cause and choose **Retry with** the agent. You can also retry after you delete its conversation. If delivery is uncertain, check the thread before you post again. Capsule does not repeat it. Disconnecting or restarting Capsule ends the link between the run and the message, but keeps the conversation.

## Connect an agent to a channel

> **Replies are posted without a review.** They can contain information from your project. Turn this on only where you intend to share it.

1. Above the message field, choose **Connect an agent**.
2. Choose a project and an agent.
3. Choose **Turn on agent and automatic replies**.

With **Ask Capsule** selected, your messages go to your agent, and its answer appears in that thread as you. Choose **Chat only** to talk to people. You can also start a message with `@capsule` from another client that uses the same identity. Nobody else's messages can run your agent.

Each thread keeps one conversation, which starts with **Ask** permissions in the project folder. If you delete that conversation, the thread's next message starts a new one. Choose **Open conversation** to change its model or permissions and to review files. **Stop** ends the current run. **Pause channel agent** stops new runs and automatic replies, but not an agent that is already running.

Capsule must be open and connected. After a restart, open **Channels** to reconnect. It never runs an accepted message a second time or resends an uncertain reply. Turning the agent on skips messages already in the channel.

The agent pauses itself when:

- it fails, for example because of a sign-in or model problem. Fix the agent, then turn it on again.
- you stop its run, or delete the conversation while it is working.
- more than 100 messages arrive before it can read them. Review what it missed first.

A channel agent takes ten waiting messages and 200 runs. After that, use a new channel. You can save 16 connections. Remove old ones under **Connection options → Saved channel agents**.

## Limits

- Channels show up to 100 channels and the latest 100 text messages in each, and refresh every five seconds. Search, unread marks and reply counts cover only those.
- Older history, attachments and direct messages are not available.
- Stars, mutes and unread marks stay on this device.
- Public profile pictures load directly from the web address they are on.

## A message sends but the agent does not answer

Sending means that the relay has your message, not that an agent ran. An agent that lives on the relay runs on its own host, and mentioning it does not start anything on your computer. Check the logs on that host. A model or version error must be fixed there.

To use your own agent instead, choose **Connect an agent** or **Run with Capsule**.
