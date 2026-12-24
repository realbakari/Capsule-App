---
name: capsule-agents
description: Implement or test Capsule harnesses, Gateway and direct routes, session lifecycle, mock turns and approval behavior.
---

Read docs/internals/harness.md and openclaw.md. Keep Gateway protocol min and max at 4. Use @capsule/harness and OpenClawAdapter for doctor, dedicate, spawn, steer, cancel, status, permissions, model, cwd, timeout, set-mode and close. Create a Gateway session and send `/acp spawn <id> --bind off`. Never pass runtime acp on sessions.create or bind here. Preserve Grok’s native grok agent stdio registration.

Check each affected preset including Claude Code, Codex, Grok Build and other supported acpx ids. Verify capability discovery, unavailable state and the session route on resume. Check both reply and run result paths. Keep control commands out of transcripts. A dedicated project must use its live harness session.

Use pnpm verify:agents for transport fixtures. Mock scenarios include [approval], [question], [fail], [verify], [multi], [long], [buzz], [tool], [visual] and [work]. Identify simulated results. Live tests require an authorized provider and disposable project. Confirm refusal, cancellation and timeout do not escalate or retry a decision.
