# Windows preview

Capsule runs on **Windows 10 and Windows 11, x64**. Windows on ARM and agents inside WSL are not supported.

## Install

Download the `.exe` installer from the [release page](https://github.com/realbakari/Capsule-App/releases/latest) and run it. It installs for your account only. Remove it in Windows Settings. Your conversations and settings stay after you uninstall.

**The installer is unsigned**, so Windows may warn about an unknown publisher or show SmartScreen. Check that the file came from Capsule's own release page before you run it. The published SHA-256 checksum detects a damaged download, but does not prove who made it. Do not turn off Windows security protections to install Capsule.

## Agents and terminals

- Capsule finds agents on your PATH. Restart Capsule after you change PATH. See [Set up your agents](providers.md).
- The agent must have a Windows version. Not every signed-in agent has been tested on Windows.
- Project actions and the terminal use PowerShell. An action written for zsh or Bash may need a Windows version.
- Keyboard shortcuts use `Ctrl` where these guides show `⌘`.

## Close and update

If an agent is working, a device can connect or an automation is due, closing the window hides it. Click Capsule's icon in the taskbar to bring it back, or choose **Quit** there to stop everything. Otherwise, closing the window quits Capsule.

An update restarts Capsule only when you press the button. Updates are unsigned too. See [Update Capsule](updating.md).
