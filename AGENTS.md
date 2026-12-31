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
- Use public Gateway client, protocol and plugin SDK paths. Never import OpenClaw internals. OpenClawAdapter alone constructs GatewayClient. FilesystemAdapter confines paths to the project root.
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

## Code

Most of the work is reading, so write for the next reader.

- Learn why code is as it is before you change its design. If you cannot find the reason, say so.
- Do not rewrite what works. New and changed lines hold most faults, so look hardest at what your change adds. Leave those lines simpler, and report what lies beside them instead of widening the change.
- What worked before must work after: saved data, settings files, `capsule://` links and paired phones on an older version. If a behavior must change, the message says what to do now.
- Inside the workspace nothing is promised. Change a function and every caller together. Keep no old path beside the new one and no switch between them.
- Fix a fault where it starts, not where it shows. Write the least code that does the whole job, and delete what the change leaves unused.
- Check outside data once, where it enters: an IPC handler, an adapter, a file or an agent’s message. Pass typed values on from there without checking them again.
- Keep logic inline until it is used twice or its name explains more than the code would. Put helpers below the function they support, so the main one reads from top to bottom.
- Look at every error: handle it, pass it on, or say beside the `catch` why it can be ignored. Every way out, including failure and cancel, ends the processes, timers, listeners and temporary files it started.
- Remove a trap with a type, a lint rule or a test. A warning that people must remember is not enough.
- Return early instead of nesting. Prefer const, let types be inferred, and avoid any.
- Before adding code for an unlikely race or edge case, say what would fail, how likely it is and what the code costs. If you cannot name the failure, leave it out.
- Choose a CSS token for what it means, not for its color today. If no token has that meaning, add one for both themes.
- Some files are generated. Edit the source, then run the script:

| File | Script |
| --- | --- |
| schemas/settings.schema.json | node scripts/gen-settings-schema.mjs |
| packages/shared/src/theme-tokens.ts | node scripts/gen-theme-tokens.mjs |
| apps/desktop/src/renderer/src/lib/provider-marks.ts | pnpm icons:providers |
| apps/desktop/src/renderer/src/features/landing/policies.generated.ts | pnpm policies |

## Comments

Code says what is done. A comment says what code cannot: why it is so, what must stay true, and what was tried and rejected.

- **At the head of a file:** its one subject and how its parts work together. If another way was close, why it was not taken.
- **Above an exported name:** what the signature does not say, such as units, limits, what comes back for nothing or a failure, what it changes, and who disposes of it. Leave out how it works inside.
- **Inside a function:** only the reason for a surprise, such as an order that matters, a number that was measured, or a case that was once a fault. Try a better name or a simpler step first.
- **Beside a cast or a disabled lint rule in product code:** why it is true.
- **Where two places must change together:** each names the other.
- Use short, exact words: "at most 512", not "a reasonable limit". Put one thought in a sentence.
- A false comment is worse than none. Read each comment near your change and make it true.

## Tests

- While working, run only the tests that cover the change: `pnpm test packages/core/src/request-policy.test.ts`. Run every check once, on the final change.
- See a new test fail without the fix. Test the real code through its public path. Use the fixture agents and the mock runtime rather than mocks of your own, and never copy the logic into the test.
- Every fault gets a test. Then look for the same fault elsewhere.
- Test what must be refused as well as what must work: input that ends early, a false length, a wrong token, a cancelled turn.
- Say in the test where a captured fixture or a binary came from.
- When a change breaks a test, find out why before editing it. Repair a regression. Change the test only when the behavior was meant to change, and say so in the commit.
- Check a guess with a throwaway script in a temporary folder, then delete it.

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
4. On the final change, run pnpm test, pnpm typecheck and pnpm lint. For UI also run pnpm build and exercise project → conversation → send → run → artifact. Check running views and relevant devices. Report any unavailable checks and distinguish live tests from fixtures.
5. Update [docs](docs/README.md) with behavior changes. Write user-facing instructions in docs/user without repo paths or developer tooling. Keep technical decisions in docs/internals, UI in desktop.md, mobile in mobile.md, and routing in harness.md or openclaw.md.
6. When committing, keep one concern per conventional title, `type(scope): summary`, with one scope that names the area, such as `agents` or `composer`. Keep it small enough to read in one sitting. Explain the problem, reasoning and evidence. Measure performance claims. Omit attribution trailers and model or tool credits.
