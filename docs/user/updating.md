# Update Capsule

Capsule checks for updates when it starts and while it runs, and downloads them in the background. It restarts only when you ask. To download yourself, turn off **Download updates automatically** in **Settings → General**.

## Install an update

A button appears at the foot of the sidebar when an update is ready to download or install.

<!-- figure: update -->

Press the button, or choose **Restart & install** in **Settings → About**. One press is enough:

- **Nothing is running.** Capsule restarts at once.
- **Something is running.** The button turns into a clock and Capsule restarts when your agents, checks, actions and commands finish. Press it again to choose **Restart now**, **Don't restart** or **Keep waiting**.
- **A program runs in a terminal.** Capsule asks first, because the restart ends it. On Windows, Capsule cannot tell whether a terminal is busy, so it does not ask.
- **A file could not be saved.** Capsule asks first, because the restart would lose your changes.

Drafts and queued messages come back after the restart.

To check now, choose **Check for updates** in **Settings → About** or the command palette. Release notes are at [cpcl.dev/updates](https://cpcl.dev/updates). You can update only on the computer that runs Capsule, not from a paired device.

## If an update does not install

| What you see | What to do |
| --- | --- |
| **Retry download** | The download failed. Try again. |
| **Retry restart & install** | The restart failed. Capsule keeps the download. Try again. **Settings → Diagnostics** says why. |
| **Retry update** | Capsule restarted on the old version. Capsule downloads the update again before it asks to restart. |
| **Retry update check** | The last check failed. Check your network. |
| **Check for updates** is dimmed | This build cannot update itself. **Settings → About** says why. |
| The old version still opens | Quit it, then open Capsule from Applications and not from a mounted disk image. |

You can also open **Release notes** in **Settings → About** and download the version yourself. Do not turn off security checks to get past a signature warning you cannot explain.

**Settings → About** shows the version that is running, not the newest one available. If Capsule cannot open your workspace, the error screen has the same update button.
