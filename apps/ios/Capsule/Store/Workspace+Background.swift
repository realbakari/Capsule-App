import Foundation
import UIKit

/*
 * Leaving and checking in from the background.
 *
 * iOS closes sockets soon after an app leaves the screen. Rather than let
 * that happen at random, the app keeps the connection for a short grace
 * period (so a turn finishing as you lock the phone still notifies), then
 * disconnects cleanly. Occasional background refreshes reconnect briefly,
 * compare what changed, and post the same notifications.
 */
extension Workspace {
    func enterBackground() async {
        let app = UIApplication.shared
        let grace = GraceTask()
        grace.id = app.beginBackgroundTask(withName: "capsule.grace") { grace.end() }
        graceTimer?.cancel()
        let timer = Task {
            try? await Task.sleep(for: .seconds(25))
            // Back on screen, or left again since: that visit has its own timer.
            guard !Task.isCancelled, !isForeground else { return }
            liveActivities.connectionEnding()
            await disconnect()
            await stopWatchers()
            // The Home Screen says how old its counts are from here on.
            publishWidget(now: true)
        }
        graceTimer = timer
        await timer.value
        grace.end()
    }

    func enterForeground() {
        graceTimer?.cancel()
        graceTimer = nil
        setForeground(true)
        // One kept through the grace period may have died while the app was away.
        let kept = connectionState != .idle
        connect()
        if kept { Task { await checkConnections() } }
    }

    /// Whether a turn ended since the last look: one that was running, or one that began and ended
    /// in between. With nothing known from before, old turns aren't news.
    static func endedMeanwhile(_ run: Run, before: Run?, known: Bool) -> Bool {
        guard known, !run.status.isLive, run.status != .unknown else { return false }
        guard let before else { return true }
        return before.id == run.id ? before.status.isLive : run.createdAt > before.createdAt
    }

    func backgroundCheck() async {
        guard activeHost != nil, !isSample else { return }
        // Opened meanwhile: the connection belongs to what's on screen.
        func finish() async {
            guard !isForeground else { return }
            liveActivities.connectionEnding()
            await disconnect()
            await stopWatchers()
            publishWidget(now: true)
        }
        let before = latestRuns
        let knownApprovals = Set(pendingApprovals.map(\.id))
        connect()
        // Give the connection a moment; background time is short.
        for _ in 0..<40 where !isConnected {
            try? await Task.sleep(for: .milliseconds(250))
        }
        guard isConnected else { await finish(); return }
        await refresh()
        for (sessionID, run) in latestRuns {
            if Self.endedMeanwhile(run, before: before[sessionID], known: !before.isEmpty) {
                notifier.runSettled(run, thread: thread(sessionID), visible: isVisible(sessionID), hostID: notificationHost)
            }
        }
        for approval in pendingApprovals where !knownApprovals.contains(approval.id) {
            let sessionID = latestRuns.values.first { $0.id == approval.runId }?.sessionId
            notifier.approvalRequested(approval, thread: sessionID.flatMap(thread), visible: isVisible(sessionID), hostID: notificationHost)
        }
        // Background time may end before the burst timer fires.
        notifier.flushTurns()
        await finish()
    }
}

/// Ends a background task exactly once, from its expiry handler or from the app.
private final class GraceTask {
    var id = UIBackgroundTaskIdentifier.invalid
    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}
