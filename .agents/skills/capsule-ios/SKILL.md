---
name: capsule-ios
description: Build, pair and verify Capsule on an iOS simulator, including chat, approvals and reconnection to the desktop host.
---

Read docs/internals/mobile.md. Use an explicitly requested or already booted test iPhone. Identify the destination by UDID and avoid changing unrelated devices. Keep project.yml, the generated project and shared scheme aligned.

Run pnpm verify:ios on the test device. The UI test launches sample data and terminates the app. Restore the requested live view afterward.

For an authorized live test, use a disposable desktop project, pinned phone pairing and supervised permissions. Keep pairing secrets private. Confirm the host and thread on both screens. Request a harmless marker in that project from desktop and allow once on iOS. Request a different marker from iOS and deny on desktop. Check actual file presence, run states, both transcripts and absence of duplicate requests after reload. Never grant standing access in a test. Reconnect after interruption and verify an uncertain answer is not automatically sent again.
