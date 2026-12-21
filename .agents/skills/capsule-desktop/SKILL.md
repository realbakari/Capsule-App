---
name: capsule-desktop
description: Build and exercise the Capsule Electron workspace, shell, conversation, remote viewer or reload behavior in an isolated profile.
---

Use pnpm build and the binary returned by resolveElectronBinary in scripts/electron-path.mjs. Launch as `"$ELECTRON" --user-data-dir="$SANDBOX" apps/desktop/out/main/index.js` with an absolute, disposable profile. Preserve the original profile and process. Use populated fixtures first. When user data is needed, use SQLite VACUUM INTO a private sandbox and never copy back.

Exercise the 52px titlebar, sidebar, centered thread and composer. Stop belongs in the composer. Details opens a popover, Terminal toggles its dock and the inspector shows one surface with one header, maximize and close. Check contextual Review and Simulator availability, More, Files tree and preview against docs/internals/desktop.md.

Send a turn, inspect the run and output, reload while waiting for a decision and check the same request returns exactly once. Confirm the window paints and recovers after close and reopen. Check the read-only remote viewer separately from a control pairing. Never display its token in logs or captures.
