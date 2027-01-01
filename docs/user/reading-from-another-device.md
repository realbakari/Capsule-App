# Another browser

Open your workspace in a browser on another device, or send someone one conversation to read. To control conversations from a phone, use the [mobile app](mobile-app.md) instead.

## Pair a browser

1. Open **Settings → Devices & access**.
2. Set **Who can reach it**. The choice takes effect at once.
3. Set **Browser link permission**.
4. Choose **Create link**. Capsule copies the link.
5. Open the link on the other device.

A link works once and lasts five minutes. A paired browser stays paired for twelve hours, then needs a new link.

| Who can reach it | Meaning |
| --- | --- |
| **Off** | Nothing is listening. This is the default. |
| **This computer** | Only this computer can open the page. |
| **This network** | Anything on your network can load the page, but it must pair to see anything. |

## Choose what the device may do

| | Read only | Conversation control |
| --- | --- | --- |
| Read conversations, diffs, project files, Git status and settings | Yes | Yes |
| Send messages, start conversations, stop a turn, choose a model | No | Yes |
| Write in channels, pin, mark tasks done, and stop or continue the work there | No | Yes |
| Approve or deny a request once | No | Yes |
| Settle and snooze | No | Yes |
| Commit and push | No | Yes. Pushing to the default branch asks first. |
| Terminals and their output, file edits, discarding changes, pulling, branches, pull requests, new project folders, attachments, settings, a channel’s agents | No | No |

In the settings a device reads, the values of an agent's variables and extra arguments are hidden, and an MCP server shows only its host or its program.

An agent can still edit files and run commands under its conversation's permissions, so give control only to a device you trust. New conversations started from a browser use **Ask** permissions and the project folder.

**Conversation control** is available on **This computer**. A browser on **This network** is always read-only, because the connection is not encrypted. For control from another device's browser, run a trusted HTTPS proxy or private tunnel on this computer, then enter its address in **HTTPS address**.

## Work on another computer over SSH

If you can already sign in to another computer with SSH, you can run agents there from your own browser. Capsule must be open on that computer.

1. On the other computer, open **Settings → Devices & access**. Set **Who can reach it** to **This computer** and **Browser link permission** to **Conversation control**.
2. Note the number at the end of **Address**, such as `52961`.
3. On your own computer, run this with that number and your own sign-in, and leave it running:

   ```bash
   ssh -N -L 52961:127.0.0.1:52961 you@other-computer
   ```

4. On the other computer, choose **Create link** and send the link to yourself privately.
5. Open the link in a browser on your own computer within five minutes.

Use the same number on both sides, or the page refuses to connect. Capsule keeps its number after a restart unless another app has taken it. The agents, files and Git on that page are the other computer's. SSH encrypts the connection, and closing it ends your access until you run the command again.

## Use the web app at cpcl.dev

The web app is the same workspace, opened from cpcl.dev instead of from your computer's address. It is off until you turn it on.

1. In **Settings → Devices & access**, set **Who can reach it** to **This computer**.
2. Turn on **Allow the web app at cpcl.dev**.
3. Choose **Create link**, then **Copy web app link**.
4. Open the link, check that the address is your computer's, and choose **Connect**.

These steps connect a browser on the same computer. For another device, also set **HTTPS address** to an HTTPS proxy or private tunnel that runs on this computer. While it is set, phones cannot pair or connect.

cpcl.dev serves the page, and your work then goes straight between the browser and your computer. You are trusting that page with whatever the link allows, so leave the setting off if you do not need it. Turning it off ends its sessions at once.

Safari does not let a secure page reach an address on your own computer, so the web app cannot connect there without an **HTTPS address**. Use another browser, or your computer's own link.

## Before you use This network

- **The connection is plain HTTP.** Anyone on the network who can intercept traffic can read your conversations and files. On a network you do not control, use **This computer** and a tunnel you trust.
- **The pairing link is the credential.** Anyone who has it within five minutes can pair. Send it privately.
- **The paired browser keeps a secret.** Anyone who copies it can read your workspace until it expires or you revoke it.

## Take access away

**Settings → Devices & access** lists every device under **Paired devices**, with what it may do. **Revoke** ends a pairing at once and closes its connection. **Revoke all** ends every pairing. Setting **Who can reach it** to **Off** does too.

**Disconnect** in the browser only forgets that tab's credential. None of these stops work that an agent has already accepted.

## Share one conversation

A share link opens a single conversation, read-only: its messages, tool activity, changes and artifacts. It shows no other conversations, projects, files or settings.

1. Open the conversation's menu and choose **Share read-only link…**.
2. Under **Expires after**, choose **1 hour**, **1 day**, **7 days** or **Never**.
3. Choose **Create link**. Capsule copies it and shows it once.

Anyone with the link can open it, more than once, until it expires or you revoke it. It reaches only as far as **Who can reach it** allows. Revoke it in the same dialog or in **Settings → Devices & access**. Deleting the conversation revokes it too.

A link stops loading if your computer's address changes, or if another app takes Capsule's port. Create a new one.

## See who is viewing

The title bar shows when another device has the conversation open, such as **Also open on iPhone**. **Settings → Devices & access** lists every connected device and the conversation it is reading.

## Start it from a terminal

On a Mac, `--remote` turns this on for one launch and prints a read-only pairing link:

```bash
open -a Capsule --args --remote
```

`--remote=network` opens it to your network. Until Capsule quits, you cannot change the choice in Settings.

## If it does not work

- **The address does not load on another device.** Set **Who can reach it** to **This network**.
- **The page says to use another address.** Use the one shown under **Address**.
- **The page cannot reach the computer.** Wake the computer, join the same network and choose **Try again**. The link is not used up.
- **The link is invalid.** It was used, is older than five minutes, or was made before **Who can reach it** or the HTTPS address changed. Create another.
- **The page shows the public website.** It was opened without a pairing link. Create one.
- **It stopped updating.** The page reconnects by itself. If it does not, Capsule has quit or access is off. Anything you were sending is not sent again, so check the conversation first.
- **Capsule could not turn access off.** It keeps showing the error. Change the setting again.
