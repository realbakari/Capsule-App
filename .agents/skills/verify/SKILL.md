---
name: verify
description: Choose and run Capsule verification commands and report evidence for code changes or regression fixes.
---

Read docs/internals/verification.md for scope and prerequisites. Start with the failing case. Confirm it fails for the reported reason. Recheck it after repair and add a regression test that catches the original fault.

Run pnpm verify:quick during iteration. Add verify:agents for transports, verify:desktop for the built renderer and verify:ios for native behavior. Use verify:full for the combined suite on a Mac with a dedicated booted iPhone. Otherwise run the applicable quality gates separately and say which could not run.

Check the final diff and relevant docs. A passing fixture or a receipt only proves the checks it exercised. Report build, test counts, live provider, device, observed result and any gaps concisely. Never create receipts by hand.
