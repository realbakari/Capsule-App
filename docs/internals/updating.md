# Update delivery

The desktop main process owns `electron-updater`. It uses the GitHub provider
configured in `electron-builder.yml`; the library remains responsible for
download hashes and native signature verification. Capsule does not replace
that mechanism with a shell download or disable macOS security checks.

`Updater` distinguishes checking, offered, downloading, downloaded, installing
and unavailable states. A failed download retains its offer; a rejected restart
retains its downloaded file. Repeated checks and installs are coalesced or
refused while the action owns the state. `mergeUpdateStatus` is the canonical
projection for IPC replies and read-only status snapshots.

Packaged apps check on launch and every six hours, retrying failed checks after
15 minutes. This timer belongs to main and survives closing a macOS window.
`autoDownloadUpdates` defaults to true and can be disabled in General settings.
Automatic installation on quit is disabled. `UpdateRestart` makes one press
enough: it restarts at once, or waits for turns, verification, saved actions,
Inspector commands, restores and in-flight writes, and publishes what it waits
for as `waiting`. It looks every two seconds and needs two quiet looks, because
a queued message starts right behind a turn. Programs in a terminal never finish
by themselves, so they are asked about at the press. Restart admission still
rejects the same work at the last moment, and waits at most ten seconds for
pending checkpoint writes. In-flight IPC writes
(including Git operations and harness creation) also block admission. The same
guard wraps local and remote handlers; unlisted channels default to writes.
Core separately blocks background execution while the restart reservation is
held. It stops work to make the update eligible only after **Restart now**.

macOS quits for an update only once every window has closed, and the quick task
window hides instead of closing. `leaving` therefore destroys every other window
and marks the quit as confirmed just before `quitAndInstall`. If the app is still
here ten seconds later it quits, which also applies the staged update.

On macOS the library's downloaded event means its local ZIP proxy is ready,
not that Squirrel has staged the replacement. `NativeUpdateStager` waits for
Electron's native downloaded event before calling the library's quit method.
New work stays blocked throughout that wait. Native failures and a two-minute
timeout abandon the attempt and release admission, without leaving a deferred
quit callback behind. A retry joins an outstanding native check or reuses the
staged update; it does not start a second download just because a waiter timed
out. Attempt identity prevents a stale preparation from installing or unlocking
a later retry. The library still owns the feed, hashes and signature checks.

Immediately before `quitAndInstall`, the attempt writes `update-install.json`
(`{ from, target }`) to userData. The next packaged launch reads and removes it
once; if Capsule is still on `from` and `target` differs, the status carries
`notApplied` until another install starts, and the window reports the failed
install once with a Retry that checks and downloads again. A record naming
another version (a manual install in between) is dropped silently, and a
failure to write the record never blocks the restart.

The renderer's shared hook subscribes before reading current status, rejects
out-of-order reads and uses the same actions in Sidebar and both About surfaces.
It reports each action the user started to an optional `onSettled` callback
with the canonical status read afterwards; the sidebar turns that into a toast,
so background checks never raise one. A build that cannot install is
`development` from the first status read, because `Updater` starts in the
unavailable state rather than waiting for a check.
No update control automatically navigates to a release page. The page remains
an explicitly labelled secondary link for release notes and manual recovery. The merged status's `url` names
the release page for the version on offer (the GitHub check's page, or the
tag page built from `latest`), so Release notes lands on that version.
Status remains readable remotely; checking, downloading, installing and settings
changes still require write scope.

Release CI requires signing and notarization, uploads the DMG, ZIP, blockmaps
and `latest-mac.yml`, then publishes a draft release. The ZIP is required by the
macOS updater, even when the initial install used the DMG. Both the installed
app and its replacement must have compatible signatures. Unsigned development
builds are not evidence that native replacement works.

The Windows x64 job is an explicitly unsigned NSIS preview. It runs native
command/PTY/ACP and renderer fixtures, then installs into a disposable directory,
smoke-tests the installed executable using its own profile, and uninstalls.
Both platform jobs must succeed before creating the draft. Windows artifacts
include `.exe`, its blockmap and `latest.yml`; macOS retains `latest-mac.yml`.
Checksums include both installers. Hashes do not authenticate an unsigned
publisher. This gate does not claim every provider login or an old-to-new
Windows update was tested. Windows 10/11 x64 is the target; CI uses Windows
Server 2022, so end-user OS coverage remains a preview limitation.

Release validation and local packaging require the root and desktop manifest
versions to match. Electron's `app.getVersion()` supplies the running version
to update status, About and diagnostics; workspace-library versions do not.
The built-app smoke check verifies that runtime version against the manifests.
Renderer regressions exercise both About entry points and clipboard output with
a different available release and an offline update check.

Unit and renderer regressions cover state transitions, failed download/restart
recovery, duplicate actions, initial snapshot races and the About entry point.
Deferred native-event regressions exercise the installed macOS updater's quit
implementation with an inert native emitter; no app or real installer is run.
A production delivery gate remains a signed old-version → new-version test in
an isolated profile, including restart and version verification. Do not test
installation against a developer's open Capsule profile or publish a release
just to exercise the updater.
