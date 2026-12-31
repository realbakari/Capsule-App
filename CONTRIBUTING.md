# Contributing to Capsule

Thanks for wanting to help. Capsule is a local-first desktop workspace for AI agents, sitting above OpenClaw.

## Before you open a PR

Read [ARCHITECTURE.md](ARCHITECTURE.md). Capsule should not grow an agent runtime or a messaging protocol.

For anything beyond a small fix, say what problem you are solving and which package owns the change.

## Setup

| Tool | Version |
|------|---------|
| OS | macOS Apple Silicon or Windows 10/11 x64 (preview) |
| Node.js | 22+ |
| pnpm | 10+ |
| Optional OpenClaw Gateway | `openclaw gateway` on `127.0.0.1:18789` |

```bash
git clone <this-repo> && cd Capsule
pnpm install
pnpm dev
```

`pnpm install` downloads the Electron binary. If `pnpm dev` still says `Electron uninstall`, run:

```bash
node scripts/ensure-electron.mjs
pnpm rebuild electron
```

On macOS, development and production builds compile the native dictation
helper with `xcrun swiftc`. Install the Xcode command-line tools if the
compiler is missing. The helper targets macOS 12 or later and the host CPU.
Its generated binary and compiler cache are ignored. Windows builds skip it.
Voice tests use fixture processes and do not request microphone permission.

If the app opens but the engine fails with `NODE_MODULE_VERSION`, rebuild SQLite for Electron:

```bash
node scripts/ensure-native.mjs
```

Normal launches do not substitute a mock when the Gateway is unavailable.
Connect a Gateway for Gateway-only harnesses, or use direct mode with a native
ACP CLI. Tests select mock execution explicitly with `autoConnect: false`;
the engine first-flow tests need no provider account. To drive turns in a
built app the same way, launch it with `CAPSULE_MOCK_RUNTIME=1` against a
throwaway profile; the [harness workflow](.agents/skills/capsule-agents/SKILL.md) lists the mock scenarios.

See [local verification](docs/internals/verification.md) for focused checks, device selection and the combined suite.

The live Gateway integration test is opt-in. Set `CAPSULE_TEST_GATEWAY_URL`
and, when required, `CAPSULE_TEST_GATEWAY_TOKEN` for a disposable test Gateway
with acpx configured. It creates an operator session there. Ordinary `pnpm test`
does not discover or connect to the developer's running Gateway; transport and
ACP fixtures remain enabled without credentials.

Direct-session unit fixtures must stub both process liveness and transport calls.
Make unexpected native spawns fail immediately: a saved session key alone does
not represent a running process. Protocol integration tests should launch only
their own fixture process, never a signed-in CLI from the developer's PATH.

Every copy of the mark, in the app, on the site and on the iPhone, is drawn from the shapes in `scripts/generate-icons.mjs`. Change it there, never a picture, then draw them again on a Mac:

```bash
pnpm icons
```

## Commands

```bash
pnpm test
pnpm lint
pnpm typecheck
pnpm build
pnpm package:mac
pnpm package:windows # Native Windows x64 host only
```

## Code style

Windows native-module builds require Visual Studio C++ build tools, the Windows
SDK and Python. Project actions use PowerShell on Windows and zsh on macOS;
write actions for the host OS rather than assuming shell syntax is portable.
Release CI tests command shims, native PTYs, ACP fixtures, a mock first flow,
renderer interactions and an actual NSIS install/start/uninstall on Windows.
The full macOS suite remains a separate gate. Windows credentials are not
required for the explicitly unsigned preview; macOS signing remains mandatory.

The pinned command-launch dependency has a small patch so global `.cmd` and
`.bat` wrappers receive the same second-pass escaping as local npm shims. Keep
the native async/sync argument tests when updating it.

Executable script modules use LF checkouts on every host: CRLF shebangs break
the test runner's import transform before renderer tests can start. Patch files
also keep LF so their lockfile integrity hash is stable across platforms.

- TypeScript, strict, ESM
- Renderer: no Node, no OpenClaw, no secrets
- Explicit IPC only
- Tests for domain logic (contracts, policies, verification, engine flow)

## Pull requests

One logical change. New behavior has tests. User-facing UI includes a short description of the flow you exercised. Architecture or protocol changes update `ARCHITECTURE.md` and `docs/internals/openclaw.md`. User-visible desktop behavior updates `docs/internals/desktop.md`. ACP / harness behavior updates `docs/internals/harness.md`. Do not ship a feature the docs do not describe — that is how the product drifts.

## License

MIT. By opening a PR you offer the change under the same license.
