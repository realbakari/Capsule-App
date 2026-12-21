---
name: recover
description: Diagnose a failing Capsule build, test, reload, simulator connection or native module and recover without damaging local work.
---

Record the exact failed command, first actionable error and affected environment. Isolate the failure with a small test. Separate tool installation, resource contention and service availability from product defects.

- For a missing Electron binary use node scripts/ensure-electron.mjs. For NODE_MODULE_VERSION use node scripts/ensure-native.mjs and rerun tests under Electron via pnpm test.
- For a blank window inspect preload, navigation, renderer readiness and painted content in an isolated profile. Preserve existing sessions and drafts.
- For pairing, verify the destination and host first. Do not reset the device, discard trust, change permission scopes or resend uncertain decisions.

Change one cause at a time, rerun the original check, then nearby regressions. After three distinct unsuccessful repairs to a fault, preserve evidence and explain the blocker. Continue independent work. Never hide the failure with a skipped test, weaker assertion or permission change.
