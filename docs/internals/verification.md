# Local verification

Run commands from the repository root. Use the smallest check that reproduces the issue, then run the release-relevant gates on the final changes.

| Command | Coverage |
| --- | --- |
| `pnpm verify:quick` | Typecheck, lint, renderer import guard, verification state, IPC scopes, announcements and timeline |
| `pnpm verify:agents` | Harness, transport, host and remote-control fixtures |
| `pnpm verify:desktop` | Engine and paired browser flows, renderer, showcase, browser regressions, build and Electron smoke |
| `pnpm verify:ios` | Xcode unit tests and a sample approval UI launch and relaunch |
| `pnpm verify:e2e` | Desktop followed by native checks |
| `pnpm verify:full` | Typecheck, lint, all Vitest tests, build, desktop smoke and native checks |

The native commands require macOS, Xcode and a booted test iPhone. If several are running, set `CAPSULE_SIMULATOR_ID` to its UDID. The UI test launches and terminates Capsule on that device. Avoid interrupting a live test. Restore the requested view afterwards.

The interface checks run as four Electron windows side by side. Each runs the opening checks, which set up what the rest share, then its own part. To find a wait that is too short, slow the page down and run them again:

```bash
CAPSULE_TEST_SLOWDOWN=6 pnpm test scripts/renderer-regressions.test.mjs
```

The desktop smoke test uses an isolated profile and checks a painted reload. The browser test pairs over loopback, sends a mock turn, reads a host-inserted artifact fixture and verifies refusal of administrative calls. Neither proves live provider behavior. For an authorized device test, follow the [pairing workflow](../../.agents/skills/capsule-ios/SKILL.md). Report which route, provider, permission decision and filesystem effect were observed.

## On GitHub

A pull request runs its checks on eleven machines at once.

| Job | Machine | Coverage |
| --- | --- | --- |
| Types and lint | Linux | Typecheck and lint |
| Tests 1 to 4 | Linux | Every test except the interface checks, a quarter each |
| Mac interface 1 and 2 | Mac | Renderer, browser, feature and shell checks in Electron, split between the two |
| Mac files | Mac | Git, worktrees, large folders and running programs |
| Mac programs and controls | Mac | Terminals, agents, the simulator, the main process, and the control, sidebar, showcase, whole app and media checks |
| Mac app | Mac | Build and the desktop smoke test |
| Windows interface | Windows | Renderer checks in Electron |

After a merge, `main` also runs the remaining tests on a Mac. A test that depends on macOS belongs in one of the Mac jobs too, or it is first checked there after the merge.

A test that opens an Electron window goes in `scripts/<name>-regressions.test.mjs`, which the Linux jobs leave out, and is named in a Mac job in `ci.yml`. `scripts/verification.test.mjs` fails if either is missing.

Electron and its compiled native modules are cached by system and locked version. Releases do not use that cache.

## Verification state

A successful command writes a per-checkout receipt under `~/.cache/capsule-verify`. It records scope by filename, time and a digest of selected project sources. Changed inputs during the check prevent a receipt. Environment files, local settings, build products and symlink targets are excluded. A receipt cannot establish environment equivalence, authorization or a live test result.

The optional local hook uses reviewed copies of scripts/verification-hook.mjs and scripts/verification-state.mjs in a private directory outside the checkout. It reads events on standard input and never runs project commands. The untracked .claude/settings.local.json binds a local Node executable to the copied hook with the absolute checkout path as its second argument. Review both files before refreshing a copy. Restart the session after changing hook configuration.

- UserPromptSubmit retires cancelled work. PostToolUse tracks Write, Edit and MultiEdit in this checkout, limited to source directories and selected root configuration.
- Stop checks current receipts produced since the first tracked edit. It requests quick checks for non-native work, additional desktop checks for renderer edits and native checks for iOS. Full covers all. A matching e2e result covers desktop and native.
- Missing results return exit 2 with repair instructions. Repeated unchanged attempts stop, with at most three reminders per request. An unresolved check must be reported. A failed tool, missing dependency or unavailable device never authorizes a permission change.
- Shell-only changes, documentation, other clients and other worktrees still require manual gates. This local reminder does not enforce CI, automatically accept permissions or alter branch policy.

To disable, remove only these project-specific hook entries from local settings and restart the client. Keep unrelated local settings. The commands work independently.
