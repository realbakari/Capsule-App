import Foundation
import Testing
import UserNotifications
@testable import Capsule

private func run(_ status: RunStatus, thread: String = "t", id: String? = nil, created: String = "2026-01-01T10:00:00Z", updated: String = "2026-01-01T10:00:00Z") -> Run {
    Run(id: id ?? "run-\(thread)", sessionId: thread, status: status, createdAt: created, updatedAt: updated)
}
private func approval(_ id: String, thread: String = "t") -> Approval {
    Approval(id: id, runId: "run-\(thread)", action: "Run a command", target: "npm test", reason: "", status: .pending, createdAt: "2026-01-01T10:00:00Z")
}
private func thread(_ id: String) -> ChatThread {
    ChatThread(id: id, projectId: "p", title: "Thread \(id)", createdAt: "2026-01-01T09:00:00Z", updatedAt: "2026-01-01T09:00:00Z")
}

@Suite("Catching up after the connection was away", .serialized)
@MainActor
struct CatchUpTests {
    /// Making a store takes over as the notification delegate; hand that back to the app's own.
    private let appDelegate = UNUserNotificationCenter.current().delegate

    private func store() -> (Workspace, () -> [UNNotificationRequest]) {
        let workspace = Workspace(preview: true)
        UNUserNotificationCenter.current().delegate = appDelegate
        final class Box { var sent: [UNNotificationRequest] = [] }
        let box = Box()
        workspace.notifier.deliver = { box.sent.append($0) }
        workspace.setForeground(true)
        return (workspace, { box.sent })
    }

    private func read(_ workspace: Workspace, runs: [Run], approvals: [Approval] = []) {
        workspace.take(Lists(threads: runs.map { thread($0.sessionId) }, runs: runs, approvals: approvals),
                       asked: Asked(runs: workspace.latestRuns, approvals: workspace.pendingApprovals))
    }

    @Test func anApprovalFirstSeenOnReconnectingAlertsOnce() {
        let (workspace, sent) = store()
        let id = UUID().uuidString
        workspace.show("a")
        read(workspace, runs: [run(.completed, thread: "a"), run(.running, thread: "b")])
        #expect(sent().isEmpty)
        for _ in 0..<2 { read(workspace, runs: [run(.completed, thread: "a"), run(.approvalRequired, thread: "b")], approvals: [approval(id, thread: "b")]) }
        #expect(sent().map(\.identifier) == ["approval-\(id)"])
    }

    @Test func aTurnThatEndedWhileReconnectingAlertsOnce() {
        let (workspace, sent) = store()
        read(workspace, runs: [run(.running, thread: "b")])
        for _ in 0..<2 { read(workspace, runs: [run(.completed, thread: "b", updated: "2026-01-01T10:05:00Z")]) }
        workspace.notifier.flushTurns()
        #expect(sent().map(\.identifier) == ["run-run-b"])
    }

    /// Opening the app is met by "while you were away", not by a notification for each old turn.
    @Test func whatIsKnownFromBeforeTheAppWasOpenedIsNotAnnounced() {
        let (workspace, sent) = store()
        read(workspace, runs: [run(.running, thread: "b")])
        workspace.setForeground(false)
        workspace.setForeground(true)
        read(workspace, runs: [run(.completed, thread: "b", updated: "2026-01-01T10:05:00Z")])
        workspace.notifier.flushTurns()
        #expect(sent().isEmpty)
    }

    @Test func aBackgroundCheckTellsOfTurnsThatEnded() {
        let (workspace, sent) = store()
        read(workspace, runs: [run(.running, thread: "b")])
        workspace.setForeground(false)
        read(workspace, runs: [run(.failed, thread: "b", updated: "2026-01-01T10:05:00Z")])
        workspace.notifier.flushTurns()
        #expect(sent().count == 1)
    }

    @Test func whatArrivesDuringTheReadingStays() {
        let (workspace, _) = store()
        read(workspace, runs: [run(.running, thread: "a"), run(.running, thread: "b")], approvals: [approval("old", thread: "a")])
        let asked = Asked(runs: workspace.latestRuns, approvals: workspace.pendingApprovals)
        let answers = Lists(threads: workspace.threads, runs: [run(.running, thread: "a"), run(.running, thread: "b")], approvals: [approval("old", thread: "a")])
        workspace.apply(.run(run(.completed, thread: "b", updated: "2026-01-01T10:05:00Z")))
        workspace.apply(.approval(approval("new", thread: "a")))
        var done = approval("old", thread: "a")
        done.status = .denied
        workspace.apply(.approval(done))
        workspace.take(answers, asked: asked)
        #expect(workspace.latestRuns["b"]?.status == .completed)
        #expect(workspace.pendingApprovals.map(\.id) == ["new"])
    }

    @Test func theLaterOfTwoOverlappingReadingsStands() {
        let first = run(.running, updated: "2026-01-01T10:01:00Z"), second = run(.approvalRequired, updated: "2026-01-01T10:02:00Z")
        #expect(CatchUp.runs([second], asked: [:], now: ["t": first])["t"]?.status == .approvalRequired)
    }

    @Test func aBackgroundCheckWaitsForTheComputersThatAreAwake() {
        #expect(!Workspace.haveAnswered(active: false, others: [true]))
        #expect(!Workspace.haveAnswered(active: true, others: [true, false]))
        #expect(Workspace.haveAnswered(active: true, others: []))
    }

    @Test func howAnotherComputerStoodIsKeptUntilTheNextLook() {
        let id = UUID()
        defer { Persistence.deleteSnapshot(id) }
        var kept = run(.running)
        kept.prompt = "Private words"
        Persistence.setRunsElsewhere(["t": kept], for: id)
        #expect(Persistence.runsElsewhere(id)["t"]?.status == .running)
        #expect(Persistence.runsElsewhere(id)["t"]?.prompt == nil)
        Persistence.deleteSnapshot(id)
        #expect(Persistence.runsElsewhere(id).isEmpty)
    }

    @Test func whatTheComputerNoLongerHasGoes() {
        let (workspace, _) = store()
        read(workspace, runs: [run(.running, thread: "a"), run(.running, thread: "b")], approvals: [approval("old", thread: "a")])
        read(workspace, runs: [run(.running, thread: "a")])
        #expect(workspace.latestRuns.keys.sorted() == ["a"])
        #expect(workspace.pendingApprovals.isEmpty)
    }

    @Test func anotherComputersFinishedTurnAlerts() {
        let host = PairedHost(id: UUID(), name: "Studio", host: "192.168.1.9", port: 1, fingerprint: nil, usesTLS: true, scopes: ["control"],
                              pairedAt: .now, expiresAt: .now.addingTimeInterval(3600))
        let notifier = Notifier()
        UNUserNotificationCenter.current().delegate = appDelegate
        var sent: [String] = []
        notifier.deliver = { sent.append($0.identifier) }
        let watcher = HostWatcher(host: host, token: "t", notifier: notifier)
        watcher.take(Lists(threads: [thread("b")], runs: [run(.running, thread: "b")]), asked: Asked(), notifyNew: true)
        watcher.take(Lists(threads: [thread("b")], runs: [run(.completed, thread: "b", updated: "2026-01-01T10:05:00Z")]),
                     asked: Asked(runs: watcher.latestRuns), notifyNew: true)
        notifier.flushTurns()
        #expect(sent == ["run-run-b"])
    }

    /// The computer menu stays as it is while a computer that is off is tried again and again.
    @Test func anOfflineComputerReadsTheSameAtEveryAttempt() {
        #expect(HostWatcher.Standing(.connecting(attempt: 1)) == .connecting)
        let retries: [ConnectionState] = [.waiting(retryAt: .now, reason: "Timed out"), .connecting(attempt: 2),
                                          .waiting(retryAt: .now.addingTimeInterval(4), reason: "No route"), .connecting(attempt: 3)]
        #expect(retries.allSatisfy { HostWatcher.Standing($0) == .offline })
        #expect(HostWatcher.Standing(.ready(scopes: ["read"])) == .connected)
        #expect(HostWatcher.Standing(.unauthorized) == .ended)
    }

    @Test func aSteadyStreamOfChangesStillSaves() async {
        let pacer = Pacer(pause: .milliseconds(150))
        var saves = 0
        for _ in 0..<20 {
            pacer.request { saves += 1 }
            try? await Task.sleep(for: .milliseconds(40))
        }
        #expect(saves >= 2)
        #expect(saves < 8)
    }

    @Test func theWidgetHearsOfATurnWhileAnotherIsStillWriting() {
        let (workspace, _) = store()
        workspace.startSample()
        workspace.publishWidget(now: true)
        let before = WidgetSnapshot.load()?.working ?? 0
        workspace.apply(.run(run(.running, thread: SampleData.weatherThread, created: "2030-01-01T10:00:00Z", updated: "2030-01-01T10:00:00Z")))
        #expect(WidgetSnapshot.load()?.working == before + 1)
        workspace.widgetPublisher.clear()
    }
}
