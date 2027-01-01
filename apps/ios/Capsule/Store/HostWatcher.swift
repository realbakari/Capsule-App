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
    private(set) var state: ConnectionState = .idle {
        didSet { let now = Standing(state); if now != standing { standing = now } }
    }
    private(set) var standing: Standing = .idle
    var isConnected: Bool { if case .ready = state { true } else { false } }
    private(set) var canControl = false

    /// What a list says of this computer. One that is offline reads as offline until it answers:
    /// a change at every attempt would rebuild an open menu, which jumps to its top and loses the tap.
    enum Standing { case idle, connecting, offline, untrusted, ended, connected

        init(_ state: ConnectionState) {
            self = switch state {
            case .idle: .idle
            case .connecting(let attempt): attempt > 1 ? .offline : .connecting
            case .waiting: .offline
            case .untrusted: .untrusted
            case .unauthorized: .ended
            case .ready: .connected
            }
        }
    }

    @ObservationIgnored private let connection: Connection
    @ObservationIgnored private var listener: Task<Void, Never>?
    @ObservationIgnored private let notifier: Notifier
    @ObservationIgnored private var claims = AnswerClaims()

    /// The computer extended the pairing, or stopped answering at its address.
    @ObservationIgnored var onRenewed: ((Date) -> Void)?
    @ObservationIgnored var onUnreachable: (() -> Void)?
    @ObservationIgnored var onReached: ((PairedHost.Place, [PairedHost.Place]) -> Void)?
    @ObservationIgnored var onRelay: ((PairedHost.Place?) -> Void)?
    @ObservationIgnored private let reading = OneAtATime()
    /// A turn or its approvals changed, by thread.
    @ObservationIgnored var onChange: ((HostWatcher, String) -> Void)?

    /// When this computer's lists were last read; nil until its first answer.
    @ObservationIgnored private(set) var lastRead: Date?
    @ObservationIgnored private var settledApprovals: Set<String> = []

    /// `lastRuns`: how its turns stood when it was last connected.
    init(host: PairedHost, token: String, notifier: Notifier, mobileData: Bool, lastRuns: [String: Run] = [:]) {
        hostID = host.id
        latestRuns = lastRuns
        self.notifier = notifier
        connection = Connection(host: host, token: token, mobileData: mobileData)
    }

    var needsYou: Int { pendingApprovals.count }
    /// Nothing is known to be running before the first answer.
    var working: Int { lastRead == nil ? 0 : latestRuns.values.filter { $0.status.isLive && $0.status != .approvalRequired }.count }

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
    func networkChanged(mobileData: Bool) async { await connection.networkChanged(mobileData: mobileData) }

    func relocate(to host: PairedHost) async { await connection.relocate(to: host) }

    /// Answers an approval on this computer, once.
    func resolve(approvalID: String, _ decision: Workspace.Decision) async -> Bool {
        guard isConnected, canControl, claims.claim(approvalID) else { return false }
        do {
            _ = try await connection.call("resolveApproval", [.string(approvalID), .string(decision.rawValue)])
            let runID = pendingApprovals.first { $0.id == approvalID }?.runId
            settledApprovals.insert(approvalID)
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
                // Not waited for: events keep coming, and the connection holds only so many.
                Task { await refresh(notifyNew: true) }
            } else if state == .unauthorized {
                // The pairing is over: nothing here can be answered any more.
                canControl = false
                pendingApprovals = []
            }
        case .renewed(let expires):
            onRenewed?(expires)
        case .unreachable:
            onUnreachable?()
        case .reached(let place, let reports):
            onReached?(place, reports)
        case .relay(let place):
            onRelay?(place)
        case .event(let event):
            apply(event)
        default:
            break
        }
    }

    private func refresh(notifyNew: Bool) async {
        let asked = Asked(runs: latestRuns, approvals: pendingApprovals)
        async let threads = connection.call("listSessions", as: [ChatThread].self)
        async let runs = connection.call("listLatestRuns", as: [Run].self)
        async let approvals = connection.call("listApprovals", [.string("pending")], as: [Approval].self)
        guard let threads = try? await threads, let runs = try? await runs, let approvals = try? await approvals else { return }
        take(Lists(threads: threads, runs: runs, approvals: approvals), asked: asked, notifyNew: notifyNew)
    }

    func take(_ lists: Lists, asked: Asked, notifyNew: Bool) {
        let known = Set(pendingApprovals.map(\.id)), before = latestRuns
        threads = lists.threads
        latestRuns = CatchUp.runs(lists.runs, asked: asked.runs, now: latestRuns)
        pendingApprovals = CatchUp.approvals(lists.approvals, asked: asked.approvals, now: pendingApprovals, settled: settledApprovals)
        lastRead = .now
        notifier.removeSettledApprovals(from: hostID, before: asked.at) { [weak self] in self.map { Set($0.pendingApprovals.map(\.id)) } }
        for threadID in latestRuns.keys { onChange?(self, threadID) }
        for (threadID, run) in latestRuns where Workspace.endedMeanwhile(run, before: before[threadID], known: !before.isEmpty) {
            notifier.runSettled(run, thread: thread(threadID), visible: false, hostID: hostID)
        }
        guard notifyNew else { return }
        for approval in pendingApprovals where !known.contains(approval.id) { notify(approval) }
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
            if approval.status != .pending { settledApprovals.insert(approval.id); notifier.approvalSettled(approval.id) }
            if approval.status == .pending {
                pendingApprovals.append(approval)
                notify(approval)
            }
            changed(run: approval.runId)
        case .state(let command):
            if ServerEvent.changesLists(command) { reading.ask { [weak self] in await self?.refresh(notifyNew: false) } }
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
