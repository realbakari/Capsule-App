import Foundation
import Observation

/*
 * The computers you aren't looking at. Each paired computer other than the
 * active one keeps its own connection, so an approval on your other Mac
 * still reaches you: it notifies, counts toward the badge in the computer
 * menu, and can be answered from the notification without switching.
 *
 * A watcher keeps only what that needs (threads, latest runs, pending
 * approvals). Opening one of its threads makes that computer the active one.
 */
@Observable
final class HostWatcher {
    let hostID: UUID
    private(set) var threads: [ChatThread] = []
    private(set) var latestRuns: [String: Run] = [:]
    private(set) var pendingApprovals: [Approval] = []
    private(set) var state: ConnectionState = .idle
    var isConnected: Bool { if case .ready = state { true } else { false } }
    private(set) var canControl = false

    @ObservationIgnored private let connection: Connection
    @ObservationIgnored private var listener: Task<Void, Never>?
    @ObservationIgnored private let notifier: Notifier
    @ObservationIgnored private var claims = AnswerClaims()

    /// The computer extended the pairing, or stopped answering at its address.
    @ObservationIgnored var onRenewed: ((Date) -> Void)?
    @ObservationIgnored var onUnreachable: (() -> Void)?
    /// A turn or its approvals changed, by thread.
    @ObservationIgnored var onChange: ((HostWatcher, String) -> Void)?

    init(host: PairedHost, token: String, notifier: Notifier) {
        hostID = host.id
        self.notifier = notifier
        connection = Connection(host: host, token: token)
    }

    var needsYou: Int { pendingApprovals.count }
    var working: Int { latestRuns.values.filter { $0.status.isLive && $0.status != .approvalRequired }.count }

    func start() {
        listener = Task { [weak self, connection] in
            for await signal in connection.signals {
                guard let self else { return }
                await self.handle(signal)
            }
        }
        Task { await connection.start() }
    }

    func stop() async {
        listener?.cancel()
        listener = nil
        await connection.stop()
        state = .idle
    }

    func checkNow() async { await connection.checkNow() }

    func relocate(to host: PairedHost) async { await connection.relocate(to: host) }

    /// Answers an approval on this computer, once.
    func resolve(approvalID: String, _ decision: Workspace.Decision) async -> Bool {
        guard isConnected, canControl, claims.claim(approvalID) else { return false }
        do {
            _ = try await connection.call("resolveApproval", [.string(approvalID), .string(decision.rawValue)])
            let runID = pendingApprovals.first { $0.id == approvalID }?.runId
            pendingApprovals.removeAll { $0.id == approvalID }
            if let runID { changed(run: runID) }
            return true
        } catch {
            claims.release(approvalID)
            return false
        }
    }

    private func handle(_ signal: Signal) async {
        switch signal {
        case .state(let state):
            self.state = state
            if case .ready(let scopes) = state {
                canControl = scopes.contains("control") || scopes.contains("write")
                await refresh(notifyNew: true)
            } else if state == .unauthorized {
                // The pairing is over: nothing here can be answered any more.
                canControl = false
                pendingApprovals = []
            }
        case .renewed(let expires):
            onRenewed?(expires)
        case .unreachable:
            onUnreachable?()
        case .event(let event):
            apply(event)
        default:
            break
        }
    }

    private func refresh(notifyNew: Bool) async {
        let asked = Date.now
        async let threads = connection.call("listSessions", as: [ChatThread].self)
        async let runs = connection.call("listLatestRuns", as: [Run].self)
        async let approvals = connection.call("listApprovals", [.string("pending")], as: [Approval].self)
        guard let threads = try? await threads, let runs = try? await runs, let approvals = try? await approvals else { return }
        let known = Set(pendingApprovals.map(\.id))
        self.threads = threads
        latestRuns = Dictionary(runs.map { ($0.sessionId, $0) }, uniquingKeysWith: { $0.createdAt >= $1.createdAt ? $0 : $1 })
        pendingApprovals = approvals
        notifier.removeSettledApprovals(from: hostID, before: asked) { [weak self] in self.map { Set($0.pendingApprovals.map(\.id)) } }
        for threadID in latestRuns.keys { onChange?(self, threadID) }
        guard notifyNew else { return }
        for approval in approvals where !known.contains(approval.id) { notify(approval) }
    }

    private func apply(_ event: ServerEvent) {
        switch event {
        case .run(let run):
            let previous = latestRuns[run.sessionId]
            if run.supersedes(previous) { latestRuns[run.sessionId] = run }
            onChange?(self, run.sessionId)
            if previous?.status.isLive == true, !run.status.isLive {
                notifier.runSettled(run, thread: thread(run.sessionId), visible: false, hostID: hostID)
            }
        case .approval(let approval):
            pendingApprovals.removeAll { $0.id == approval.id }
            if approval.status != .pending { notifier.approvalSettled(approval.id) }
            if approval.status == .pending {
                pendingApprovals.append(approval)
                notify(approval)
            }
            changed(run: approval.runId)
        case .state:
            Task { await refresh(notifyNew: false) }
        default:
            break
        }
    }

    private func changed(run runID: String) {
        if let threadID = latestRuns.values.first(where: { $0.id == runID })?.sessionId { onChange?(self, threadID) }
    }

    private func notify(_ approval: Approval) {
        let sessionID = latestRuns.values.first { $0.id == approval.runId }?.sessionId
        notifier.approvalRequested(approval, thread: sessionID.flatMap(thread), visible: false, hostID: hostID)
    }

    func thread(_ id: String) -> ChatThread? { threads.first { $0.id == id } }
}
