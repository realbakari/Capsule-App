# Working on Capsule

Read [ARCHITECTURE.md](ARCHITECTURE.md) before substantial changes and flag intentional departures.
[CONTRIBUTING.md](CONTRIBUTING.md) covers setup. [Verification](docs/internals/verification.md) covers commands and evidence.

## Protect the developer’s environment

- Preserve running apps, uncommitted work, worktrees, profiles and credentials. Ask before destructive actions, publishing, sending, deployment or increasing permissions.
- Stop only a process whose PID you captured at launch and whose disposable path you verified. Never kill by name, pattern or discovered PID.
- Never launch against or write to the live profile at `~/Library/Application Support/@capsule/desktop`. Put `--user-data-dir="$SANDBOX"` **before** Electron’s app path. Seed a private profile with representative data. For a live database use SQLite VACUUM INTO, never an open-file copy. Data flows into the sandbox only.
- Keep pairing links and tokens out of logs, reports, screenshots and source control. Use supervised, disposable projects for authorized live tests.
- Respect review-only and plan-first requests. Never open a pull request unless asked.

## Product and architecture

- Capsule is a workspace. Reuse OpenClaw for agent loops, providers, session management, channel protocols, plugin execution and scheduling. Add only thin abstractions where needed. Map channel → session → run.
- Use public Gateway client, protocol and plugin SDK paths. Never import OpenClaw internals. OpenClawAdapter alone constructs GatewayClient. BuzzAdapter filters channel rows. FilesystemAdapter confines paths to the project root.
- The renderer may use only @capsule/shared and @capsule/ui from the workspace. Keep Node, SQLite, Keychain, filesystem and Gateway access in main via @capsule/core. Add named IPC channels in shared with validated handlers in main. Never expose a generic shell.
- Treat new channels as writes unless explicitly classified as reads. Verify remote scope, authorization and denial on the host. Preserve the read-only viewer.
- Keep the default UI simple, with governance behind disclosure. Use original, generic examples. Keep personal projects and competitor comparisons out of product copy, fixtures, docs and commits.
- Keep files focused. Extend the owning adapter or domain package before adding responsibilities to core.

## Runtime vocabulary and invariants

- The user works in a project folder. An agent is a coding CLI. A harness records its binary, readiness, login and spawn behavior.
- A thread (Session) keeps its original route and openclawSessionKey. Gateway uses OpenClaw’s ACP bridge. Direct speaks ACP over stdio to the CLI.
- A turn includes a user message and the resulting activity. Record meaningful executions as runs with events, status, result, verification and applicable contracts, artifacts and checkpoints. A checkpoint is a hidden Git ref for diff and restore.
- Control commands are bookkeeping. Keep them out of transcripts on both reply and run-result paths.
- Keep Gateway minProtocol and maxProtocol at 4. Use @capsule/harness and OpenClawAdapter. Create a session then send `/acp spawn <id> --bind off`. Never use bind here, pass runtime acp to sessions.create or add a Capsule ACP server.
- Preserve dedicated projects’ live harness sessions and official acpx presets. Keep mock mode available without a Gateway. Label mock results explicitly.

## Workflows

Use the relevant [project skills](.agents/skills/) when they apply.

| Workflow | Scope |
| --- | --- |
| product-review | Product positioning, copy and reachable feature coverage |
| interface-quality | Visual inspection, accessibility, themes, motion and recovery |
| capsule-desktop | Isolated Electron, panels, remote viewer and reload |
| capsule-ios | Native testing, pairing, approvals and reconnect |
| capsule-agents | Harness lifecycle, presets, mock scenarios and live routes |
| verify | Gates, regression evidence and reporting |
| recover | Failure diagnosis, bounded repairs and environment recovery |

## Acceptance and delivery

1. Establish observable outcomes. Carry refinements forward and check related entry points, reverse actions, unavailable states, both routes and affected harnesses.
2. For desktop UI follow [the spec](docs/internals/desktop.md). Preserve the 52px titlebar without an app mark, collapsible sidebar, centered thread, glass composer and single inspector. Use rem for readable text, graphite and off-white, no purple. Keep Stop, slash commands, mentions, skills and permissions in the composer.
3. Reproduce failures, repair the cause, rerun the failing check and regressions. After three distinct unsuccessful repairs report the blocker and continue independent work. Never weaken tests or permissions.
4. Run pnpm test, pnpm typecheck and pnpm lint. For UI also run pnpm build and exercise project → conversation → send → run → artifact. Check running views and relevant devices. Report any unavailable checks and distinguish live tests from fixtures.
5. Update [docs](docs/README.md) with behavior changes. Write user-facing instructions in docs/user without repo paths or developer tooling. Keep technical decisions in docs/internals, UI in desktop.md, mobile in mobile.md, and routing in harness.md or openclaw.md.
6. When committing, keep one concern per conventional title. Explain the problem, reasoning and evidence. Measure performance claims. Omit attribution trailers and model or tool credits.
