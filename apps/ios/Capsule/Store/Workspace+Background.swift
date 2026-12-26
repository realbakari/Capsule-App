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
        // First: iOS can end a suspended app without a word, and what came in since the last save goes with it.
        rememberElsewhere()
        await saveCopy()
        guard !isForeground else { grace.end(); return }
        let timer = Task {
            try? await Task.sleep(for: .seconds(25))
            // Back on screen, or left again since: that visit has its own timer.
            guard !Task.isCancelled, !isForeground else { return }
            await saveCopy()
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

    /// Whether a background check has heard all it can: the computer in view, and each of the others.
    nonisolated static func haveAnswered(active: Bool, others: [Bool]) -> Bool { active && others.allSatisfy { $0 } }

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
        connect()
        // Give every computer a moment, whichever one is in view: it may be the one asleep. Background time is short.
        for _ in 0..<40 where !Self.haveAnswered(active: isConnected, others: watchers.values.map { $0.lastRead != nil }) {
            try? await Task.sleep(for: .milliseconds(250))
        }
        // Reading the lists again tells of what happened meanwhile; the others do it as they connect.
        if isConnected { await refresh(); await saveCopy() }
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
